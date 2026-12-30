import { NotificationsService } from './notifications.service';
import { whatsappCloudConfigured } from './whatsapp-cloud.sender';
import { config } from '../../config/env';
import { WhatsAppSender } from './whatsapp-sender';
import { EmailSender } from './email-sender';
import { logger } from '../../lib/logger';
import { NotificationSettingsService } from './notification-settings.service';
import { TelegramService } from './telegram.service';
import { TelegramSender } from './telegram.sender';

function service(
  sender: WhatsAppSender,
  email: EmailSender = { send: jest.fn() },
  enabled = true,
) {
  const settings = { isEnabled: jest.fn().mockResolvedValue(enabled) } as unknown as NotificationSettingsService;
  return new NotificationsService(sender, email, settings);
}

describe('NotificationsService', () => {
  it('skips sending when the recipient has no phone number', async () => {
    const send = jest.fn();
    await service({ send }).sendWhatsApp('', 'hi');
    expect(send).not.toHaveBeenCalled();
  });

  it('never lets a sender failure bubble into the primary flow', async () => {
    const send = jest.fn().mockRejectedValue(new Error('provider down'));
    const spy = jest.spyOn(logger, 'error').mockImplementation(() => {});
    await expect(service({ send }).sendWhatsApp('+96890000000', 'hi')).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('channel settings', () => {
  it('passes the notification type to the settings gate', async () => {
    const send = jest.fn();
    const isEnabled = jest.fn().mockResolvedValue(false);
    const svc = new NotificationsService(
      { send },
      { send: jest.fn() },
      { isEnabled } as unknown as NotificationSettingsService,
    );
    await svc.sendWhatsApp('+96890000000', 'hi', 'ADMIN');
    expect(isEnabled).toHaveBeenCalledWith('whatsapp', 'ADMIN');
    expect(send).not.toHaveBeenCalled();
  });

  it('skips a disabled channel and sends when settings lookup fails', async () => {
    const send = jest.fn();
    await service({ send }, { send: jest.fn() }, false).sendWhatsApp('+96890000000', 'hi');
    expect(send).not.toHaveBeenCalled();

    const spy = jest.spyOn(logger, 'error').mockImplementation(() => {});
    const broken = new NotificationsService(
      { send },
      { send: jest.fn() },
      { isEnabled: jest.fn().mockRejectedValue(new Error('db down')) } as unknown as NotificationSettingsService,
    );
    await broken.sendWhatsApp('+96890000000', 'hi');
    expect(send).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('NotificationSettingsService split admin vs user channels', () => {
  const baseRow = {
    id: 'global',
    whatsappEnabled: true,
    telegramEnabled: true,
    emailEnabled: true,
    inAppEnabled: true,
    adminEnabled: true,
    adminWhatsappEnabled: true,
    adminTelegramEnabled: true,
    adminEmailEnabled: true,
    adminInAppEnabled: true,
    parentEnabled: true,
    teacherEnabled: true,
    supportEmail: null,
    supportPhone: null,
    supportWhatsapp: null,
    primaryColor: '#0F766E',
    secondaryColor: '#EA580C',
    logoUrl: null,
    yearlyPlanDiscountEnabled: false,
    referralPlanSlug: 'early-bird',
    referralGiftDays: 7,
    updatedAt: new Date(),
  };

  function settingsWith(overrides: Partial<typeof baseRow>) {
    const svc = new NotificationSettingsService();
    jest.spyOn(svc, 'get').mockResolvedValue({ ...baseRow, ...overrides });
    return svc;
  }

  it('keeps admin channels enabled when regular user channels are disabled', async () => {
    const svc = settingsWith({
      telegramEnabled: false,
      emailEnabled: false,
      whatsappEnabled: false,
      inAppEnabled: false,
      adminEnabled: true,
      adminTelegramEnabled: true,
      adminEmailEnabled: true,
    });
    expect(await svc.isEnabled('telegram', 'ADMIN')).toBe(true);
    expect(await svc.isEnabled('email', 'ADMIN')).toBe(true);
    expect(await svc.isEnabled('telegram', 'TEACHER')).toBe(false);
    expect(await svc.isEnabled('telegram', 'PARENT')).toBe(false);
    expect(await svc.isEnabled('email', 'SYSTEM')).toBe(false);
  });

  it('keeps regular user channels enabled when admin channels are disabled', async () => {
    const svc = settingsWith({
      telegramEnabled: true,
      emailEnabled: true,
      adminEnabled: true,
      adminTelegramEnabled: false,
      adminEmailEnabled: false,
    });
    expect(await svc.isEnabled('telegram', 'ADMIN')).toBe(false);
    expect(await svc.isEnabled('email', 'ADMIN')).toBe(false);
    expect(await svc.isEnabled('telegram', 'TEACHER')).toBe(true);
    expect(await svc.isEnabled('email', 'PARENT')).toBe(true);
  });

  it('disables all admin channels when adminEnabled master switch is false', async () => {
    const svc = settingsWith({
      adminEnabled: false,
      adminTelegramEnabled: true,
      adminEmailEnabled: true,
      telegramEnabled: true,
    });
    expect(await svc.isEnabled('telegram', 'ADMIN')).toBe(false);
    expect(await svc.isEnabled('email', 'ADMIN')).toBe(false);
    expect(await svc.isEnabled('telegram', 'TEACHER')).toBe(true);
  });
});

describe('email', () => {
  it('skips empty recipients and swallows provider failures', async () => {
    const email = { send: jest.fn().mockRejectedValue(new Error('smtp down')) };
    const spy = jest.spyOn(logger, 'error').mockImplementation(() => {});
    await service({ send: jest.fn() }, email).sendEmail('', 'Hi', 'Body');
    expect(email.send).not.toHaveBeenCalled();
    await expect(service({ send: jest.fn() }, email).sendEmail('a@b.om', 'Hi', 'Body')).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('whatsappCloudConfigured', () => {
  const keys = ['WHATSAPP_CLOUD_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));

  afterEach(() => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    config.reload();
  });

  it('is false without credentials and true with both', () => {
    delete process.env.WHATSAPP_CLOUD_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    config.reload();
    expect(whatsappCloudConfigured()).toBe(false);
    process.env.WHATSAPP_CLOUD_TOKEN = 'token';
    process.env.WHATSAPP_PHONE_NUMBER_ID = '123';
    config.reload();
    expect(whatsappCloudConfigured()).toBe(true);
  });
});

describe('TelegramService.syncBotAndWebhook', () => {
  const keys = [
    'NODE_ENV',
    'BETTER_AUTH_URL',
    'TELEGRAM_BOT_TOKEN',
    'TELEGRAM_BOT_USERNAME',
    'TELEGRAM_WEBHOOK_SECRET',
    'TELEGRAM_WEBHOOK_URL',
  ] as const;
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const origFetch = global.fetch;

  afterEach(() => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    config.reload();
    global.fetch = origFetch;
    jest.restoreAllMocks();
  });

  it('re-calls setWebhook even when getWebhookInfo already has the same URL so secret_token stays synced', async () => {
    process.env.NODE_ENV = 'production';
    process.env.BETTER_AUTH_URL = 'https://emtyazapp.com';
    process.env.TELEGRAM_BOT_TOKEN = '123456:test-token';
    process.env.TELEGRAM_BOT_USERNAME = '@WrongName';
    process.env.TELEGRAM_WEBHOOK_SECRET = 'valid_secret-123';
    delete process.env.TELEGRAM_WEBHOOK_URL;
    config.reload();

    const calls: Array<{ url: string; body?: unknown }> = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, body });
      if (url.endsWith('/getMe')) {
        return new Response(JSON.stringify({ ok: true, result: { username: 'EmtyazRealBot' } }), {
          status: 200,
        });
      }
      if (url.endsWith('/getWebhookInfo')) {
        return new Response(
          JSON.stringify({
            ok: true,
            result: {
              url: 'https://emtyazapp.com/api/public/telegram/webhook',
              last_error_message: 'Wrong response from the webhook: 401 Unauthorized',
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/setWebhook')) {
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const svc = new TelegramService(new TelegramSender());
    await svc.syncBotAndWebhook();

    expect(svc.getEffectiveBotUsername()).toBe('EmtyazRealBot');
    const setCall = calls.find((c) => c.url.endsWith('/setWebhook'));
    expect(setCall).toBeDefined();
    expect(setCall?.body).toEqual({
      url: 'https://emtyazapp.com/api/public/telegram/webhook',
      secret_token: 'valid_secret-123',
      allowed_updates: ['message', 'channel_post'],
    });
  });

  it('rejects TELEGRAM_WEBHOOK_SECRET containing characters forbidden by Telegram Bot API', async () => {
    process.env.NODE_ENV = 'production';
    process.env.BETTER_AUTH_URL = 'https://emtyazapp.com';
    process.env.TELEGRAM_BOT_TOKEN = '123456:test-token';
    process.env.TELEGRAM_WEBHOOK_SECRET = 'bad+secret/with=chars!';
    config.reload();

    const errSpy = jest.spyOn(logger, 'error').mockImplementation(() => {});
    const fetchMock = jest.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/getMe')) {
        return new Response(JSON.stringify({ ok: true, result: { username: 'EmtyazRealBot' } }), {
          status: 200,
        });
      }
      return new Response('{}', { status: 200 });
    });
    global.fetch = fetchMock as typeof fetch;

    const svc = new TelegramService(new TelegramSender());
    await svc.syncBotAndWebhook();

    expect(errSpy).toHaveBeenCalled();
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/setWebhook'))).toBe(false);
  });
});
