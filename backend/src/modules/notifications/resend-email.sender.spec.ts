import { isSyntheticEmail, ResendEmailSender, resendConfigured } from './resend-email.sender';
import { config } from '../../config/env';

const mockSend = jest.fn();

jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: { send: mockSend },
  })),
}));

describe('ResendEmailSender', () => {
  const prevKey = process.env.RESEND_API_KEY;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.RESEND_API_KEY = 're_test_123';
    config.reload();
    mockSend.mockResolvedValue({ data: { id: 'email-1' }, error: null });
  });

  afterAll(() => {
    if (prevKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevKey;
    config.reload();
  });

  it('detects synthetic phone emails and skips sending', async () => {
    expect(isSyntheticEmail('96890001111@phone.emtyazapp.com')).toBe(true);
    expect(isSyntheticEmail('teacher@emtyazapp.com')).toBe(false);

    const sender = new ResendEmailSender();
    await sender.send('96890001111@phone.emtyazapp.com', 'Verify', 'Hello');
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('sends real emails via Resend with from and replyTo', async () => {
    expect(resendConfigured()).toBe(true);
    const sender = new ResendEmailSender();
    await sender.send('teacher@emtyazapp.com', 'Welcome', 'Hello world');
    expect(mockSend).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'Emtyaz <noreply@emtyazapp.com>',
        replyTo: 'support@emtyazapp.com',
        to: 'teacher@emtyazapp.com',
        subject: 'Welcome',
        text: 'Hello world',
      }),
    );
  });

  it('throws when Resend returns an error', async () => {
    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'Invalid domain' } });
    const sender = new ResendEmailSender();
    await expect(sender.send('teacher@emtyazapp.com', 'Subj', 'Body')).rejects.toThrow(
      'Resend error: Invalid domain',
    );
  });
});
