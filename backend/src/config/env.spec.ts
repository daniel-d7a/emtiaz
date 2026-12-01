import { AppConfig, parseEnv } from './env';

describe('AppConfig / parseEnv', () => {
  it('applies defaults for an empty environment', () => {
    const cfg = new AppConfig({});
    expect(cfg.nodeEnv).toBe('development');
    expect(cfg.port).toBe(3000);
    expect(cfg.frontendUrl).toBe('http://localhost:5173');
    expect(cfg.env.BETTER_AUTH_URL).toBe('http://localhost:3000');
    expect(cfg.env.R2_REGION).toBe('us-east-1');
    expect(cfg.env.ERROR_LOG_FILE).toBe('logs/error.log');
    expect(cfg.env.LOGIN_LOCKOUT_MAX).toBe(5);
    expect(cfg.env.LOGIN_LOCKOUT_WINDOW_MS).toBe(900_000);
    expect(cfg.env.LOGIN_LOCKOUT_MS).toBe(900_000);
    expect(cfg.env.RESEND_FROM).toBe('Emtyaz <noreply@emtyazapp.com>');
    expect(cfg.env.RESEND_REPLY_TO).toBe('support@emtyazapp.com');
    expect(cfg.env.ADMIN_NAME).toBe('Platform Admin');
    expect(cfg.env.SEED_DEMO).toBe(true);
    expect(cfg.docsEnabled).toBe(true);
    expect(cfg.logLevel).toBe('info');
    expect(cfg.sentryTracesSampleRate).toBe(1);
  });

  it('treats empty strings as undefined so defaults apply', () => {
    const cfg = new AppConfig({
      PORT: '',
      R2_REGION: '   ',
      SENTRY_TRACES_SAMPLE_RATE: '',
      SEED_DEMO: '0',
    });
    expect(cfg.port).toBe(3000);
    expect(cfg.env.R2_REGION).toBe('us-east-1');
    expect(cfg.env.SENTRY_TRACES_SAMPLE_RATE).toBeUndefined();
    expect(cfg.env.SEED_DEMO).toBe(false);
  });

  it('computes production defaults properly', () => {
    const cfg = new AppConfig({ NODE_ENV: 'production' });
    expect(cfg.isProd).toBe(true);
    expect(cfg.docsEnabled).toBe(false);
    expect(cfg.sentryTracesSampleRate).toBe(0.1);
    expect(cfg.publicBaseUrl).toBe('https://emtyazapp.com');
  });

  it('throws a descriptive error when validation fails', () => {
    expect(() => parseEnv({ PORT: 'not-a-number' })).toThrow(/Invalid environment configuration/);
    expect(() => parseEnv({ NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
    expect(() => parseEnv({ SENTRY_TRACES_SAMPLE_RATE: '2' })).toThrow(/SENTRY_TRACES_SAMPLE_RATE/);
  });
});
