import 'dotenv/config';
import { z } from 'zod';

const emptyToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((val) => (typeof val === 'string' && val.trim() === '' ? undefined : val), schema);

const optionalString = () => emptyToUndefined(z.string().trim().optional());
const optionalUrl = () => emptyToUndefined(z.string().trim().url().optional());

const envFlag = (defaultValue: boolean) =>
  emptyToUndefined(
    z
      .enum(['0', '1', 'true', 'false'])
      .optional()
      .transform((val) => {
        if (val === undefined) return defaultValue;
        return val === '1' || val === 'true';
      }),
  );

export const envSchema = z.object({
  NODE_ENV: emptyToUndefined(z.enum(['development', 'production', 'test']).default('development')),
  PORT: emptyToUndefined(z.coerce.number().int().positive().default(3000)),

  DATABASE_URL: optionalString(),
  TEST_DATABASE_URL: optionalString(),
  MIGRATIONS_DIR: optionalString(),
  DB_POOL_MAX: emptyToUndefined(z.coerce.number().int().positive().default(20)),
  DB_POOL_IDLE_TIMEOUT_MS: emptyToUndefined(z.coerce.number().int().nonnegative().default(30_000)),
  DB_POOL_CONNECTION_TIMEOUT_MS: emptyToUndefined(z.coerce.number().int().positive().default(5_000)),

  FRONTEND_URL: optionalString(),
  BETTER_AUTH_SECRET: optionalString(),
  BETTER_AUTH_URL: emptyToUndefined(z.string().trim().default('http://localhost:3000')),
  GOOGLE_CLIENT_ID: optionalString(),
  GOOGLE_CLIENT_SECRET: optionalString(),
  GOOGLE_OAUTH_REDIRECT_URI: optionalUrl(),
  GOOGLE_OAUTH_ENCRYPTION_KEY: optionalString(),

  REDIS_URL: optionalString(),

  NEST_LOG: envFlag(false),
  ENABLE_API_DOCS: envFlag(false),
  LOG_LEVEL: emptyToUndefined(
    z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).optional(),
  ),
  ERROR_LOG_FILE: emptyToUndefined(z.string().trim().default('logs/error.log')),

  LOGIN_LOCKOUT_MAX: emptyToUndefined(z.coerce.number().int().positive().default(5)),
  LOGIN_LOCKOUT_WINDOW_MS: emptyToUndefined(z.coerce.number().int().positive().default(15 * 60_000)),
  LOGIN_LOCKOUT_MS: emptyToUndefined(z.coerce.number().int().positive().default(15 * 60_000)),

  R2_ACCOUNT_ID: optionalString(),
  R2_ENDPOINT: optionalString(),
  R2_PRESIGN_ENDPOINT: optionalString(),
  R2_ACCESS_KEY_ID: optionalString(),
  R2_SECRET_ACCESS_KEY: optionalString(),
  R2_REGION: emptyToUndefined(z.string().trim().default('us-east-1')),
  R2_BUCKET_NAME: optionalString(),

  EMAIL_WEBHOOK_URL: optionalString(),
  RESEND_API_KEY: optionalString(),
  RESEND_FROM: emptyToUndefined(z.string().trim().default('Emtyaz <noreply@emtyazapp.com>')),
  RESEND_REPLY_TO: emptyToUndefined(z.string().trim().default('support@emtyazapp.com')),

  WHATSAPP_CLOUD_TOKEN: optionalString(),
  WHATSAPP_PHONE_NUMBER_ID: optionalString(),

  TELEGRAM_BOT_TOKEN: optionalString(),
  TELEGRAM_BOT_USERNAME: optionalString(),
  TELEGRAM_WEBHOOK_SECRET: optionalString(),
  TELEGRAM_WEBHOOK_URL: optionalUrl(),

  SENTRY_DSN: optionalString(),
  SENTRY_ENVIRONMENT: optionalString(),
  SENTRY_RELEASE: optionalString(),
  SENTRY_TRACES_SAMPLE_RATE: emptyToUndefined(z.coerce.number().min(0).max(1).optional()),

  ADMIN_EMAIL: optionalString(),
  ADMIN_PASSWORD: optionalString(),
  ADMIN_NAME: emptyToUndefined(z.string().trim().default('Platform Admin')),

  APP_URL: optionalString(),
  ADMIN_MCP_API_KEY: emptyToUndefined(z.string().trim().min(32).optional()),
  ADMIN_MCP_ACTOR_EMAIL: emptyToUndefined(z.string().trim().email().optional()),

  SEED_DEMO_PASSWORD: emptyToUndefined(z.string().default('demo-password')),
  SEED_ADMIN_PASSWORD: emptyToUndefined(z.string().default('admin-password-123')),
  SEED_DEMO: envFlag(true),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(raw: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return parsed.data;
}

/** Validated, globally-available application configuration with defaults and derived helpers. */
export class AppConfig {
  env!: Env;

  constructor(raw: NodeJS.ProcessEnv = process.env) {
    this.reload(raw);
  }

  /** Re-parse environment variables (primarily for tests that mutate process.env). */
  reload(raw: NodeJS.ProcessEnv = process.env): this {
    this.env = parseEnv(raw);
    return this;
  }

  get nodeEnv() {
    return this.env.NODE_ENV;
  }

  get isProd() {
    return this.env.NODE_ENV === 'production';
  }

  get isTest() {
    return this.env.NODE_ENV === 'test';
  }

  get port() {
    return this.env.PORT;
  }

  get docsEnabled() {
    return !this.isProd || this.env.ENABLE_API_DOCS;
  }

  get logLevel() {
    return this.env.LOG_LEVEL ?? (this.isTest ? 'silent' : 'info');
  }

  get frontendUrl(): string {
    return this.env.FRONTEND_URL ?? 'http://localhost:5173';
  }

  get trustedOrigins(): string[] {
    return this.frontendUrl
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  /** Base URL used in public sitemaps/robots when FRONTEND_URL is not explicitly set. */
  get publicBaseUrl(): string {
    const fallback = this.isProd ? 'https://emtyazapp.com' : 'http://localhost:8088';
    return (this.env.FRONTEND_URL ?? fallback).replace(/\/$/, '');
  }

  /** Base URL used for generated account-claim and join links. */
  get appUrl(): string {
    return (this.env.APP_URL ?? this.env.FRONTEND_URL ?? this.publicBaseUrl).replace(/\/$/, '');
  }

  get sentryEnvironment() {
    return this.env.SENTRY_ENVIRONMENT ?? this.env.NODE_ENV;
  }

  get sentryTracesSampleRate() {
    return this.env.SENTRY_TRACES_SAMPLE_RATE ?? (this.isProd ? 0.1 : 1);
  }

  get isStorageConfigured() {
    return Boolean(
      this.env.R2_ENDPOINT &&
        this.env.R2_ACCESS_KEY_ID &&
        this.env.R2_SECRET_ACCESS_KEY &&
        this.env.R2_BUCKET_NAME,
    );
  }

  get isResendConfigured() {
    return Boolean(this.env.RESEND_API_KEY);
  }

  get isEmailWebhookConfigured() {
    return Boolean(this.env.EMAIL_WEBHOOK_URL);
  }

  get isWhatsAppCloudConfigured() {
    return Boolean(this.env.WHATSAPP_CLOUD_TOKEN && this.env.WHATSAPP_PHONE_NUMBER_ID);
  }

  get isTelegramConfigured() {
    return Boolean(this.env.TELEGRAM_BOT_TOKEN);
  }

  get isGooglePlatformOAuthConfigured() {
    if (!this.env.GOOGLE_CLIENT_ID || !this.env.GOOGLE_CLIENT_SECRET) {
      return false;
    }
    if (this.isProd) {
      return Boolean(
        this.env.GOOGLE_OAUTH_ENCRYPTION_KEY && this.env.GOOGLE_OAUTH_ENCRYPTION_KEY.length >= 32,
      );
    }
    return true;
  }

  get googleOAuthRedirectUri(): string {
    if (this.env.GOOGLE_OAUTH_REDIRECT_URI) {
      return this.env.GOOGLE_OAUTH_REDIRECT_URI;
    }
    const base = this.env.BETTER_AUTH_URL.replace(/\/api\/auth\/?$/, '').replace(/\/$/, '');
    return `${base}/api/admin/integrations/google/callback`;
  }

  get telegramBotUsername(): string | null {
    const raw = this.env.TELEGRAM_BOT_USERNAME?.trim();
    if (!raw) return null;
    const cleaned = raw
      .replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, '')
      .replace(/^@+/, '')
      .split(/[/?#]/)[0]
      ?.trim();
    return cleaned || null;
  }

  get telegramWebhookUrl(): string {
    if (this.env.TELEGRAM_WEBHOOK_URL) {
      return this.env.TELEGRAM_WEBHOOK_URL.replace(/\/$/, '');
    }
    const base = this.env.BETTER_AUTH_URL.replace(/\/api\/auth\/?$/, '').replace(/\/$/, '');
    return `${base}/api/public/telegram/webhook`;
  }
}

export const config = new AppConfig();
