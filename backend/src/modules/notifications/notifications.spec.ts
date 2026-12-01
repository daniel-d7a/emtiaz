import { NotificationsService } from './notifications.service';
import { whatsappCloudConfigured } from './whatsapp-cloud.sender';
import { config } from '../../config/env';
import { WhatsAppSender } from './whatsapp-sender';
import { EmailSender } from './email-sender';
import { logger } from '../../lib/logger';
import { NotificationSettingsService } from './notification-settings.service';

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
