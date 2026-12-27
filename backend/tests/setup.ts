import 'dotenv/config';

// Tests must point DATABASE_URL at the ephemeral test database.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

// Never send real outbound emails, WhatsApp/Telegram messages, or Sentry events during tests.
delete process.env.RESEND_API_KEY;
delete process.env.EMAIL_WEBHOOK_URL;
delete process.env.WHATSAPP_CLOUD_TOKEN;
delete process.env.WHATSAPP_PHONE_NUMBER_ID;
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.TELEGRAM_WEBHOOK_SECRET;
delete process.env.SENTRY_DSN;
