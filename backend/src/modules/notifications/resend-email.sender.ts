import { Injectable } from '@nestjs/common';
import { Resend } from 'resend';
import { logger } from '../../lib/logger';
import type { EmailSender } from './email-sender';
import { config } from '../../config/env';
import { SYNTHETIC_EMAIL_SUFFIX, isSyntheticEmail } from '../../lib/synthetic-email';

export { SYNTHETIC_EMAIL_SUFFIX, isSyntheticEmail };

export function resendConfigured(): boolean {
  return config.isResendConfigured;
}

export function getResendFrom(): string {
  return config.env.RESEND_FROM;
}

export function getResendReplyTo(): string {
  return config.env.RESEND_REPLY_TO;
}

const EMAIL_COOLDOWN_MS = 60_000;
const recentEmailSends = new Map<string, number>();

export function resetEmailCooldowns(): void {
  recentEmailSends.clear();
}

export async function sendResendEmail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: Array<{ filename: string; content: Buffer | string; contentId?: string }>;
}): Promise<void> {
  if (isSyntheticEmail(params.to)) {
    return;
  }
  const apiKey = config.env.RESEND_API_KEY;
  if (!apiKey) {
    logger.info({ to: params.to, subject: params.subject }, '[Resend fallback] RESEND_API_KEY not set');
    return;
  }

  if (!config.isTest) {
    const now = Date.now();
    const cooldownKey = `${params.to.trim().toLowerCase()}:${params.subject}`;
    const lastSentAt = recentEmailSends.get(cooldownKey);
    if (lastSentAt && now - lastSentAt < EMAIL_COOLDOWN_MS) {
      logger.warn({ to: params.to, subject: params.subject }, '[Resend] Skipped duplicate email within 60s cooldown');
      return;
    }
    recentEmailSends.set(cooldownKey, now);
    if (recentEmailSends.size > 1000) {
      for (const [k, ts] of recentEmailSends) {
        if (now - ts >= EMAIL_COOLDOWN_MS) recentEmailSends.delete(k);
      }
    }
  }
  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from: getResendFrom(),
    replyTo: getResendReplyTo(),
    to: params.to,
    subject: params.subject,
    text: params.text,
    ...(params.html ? { html: params.html } : {}),
    ...(params.attachments?.length ? { attachments: params.attachments } : {}),
  });
  if (error) {
    throw new Error(`Resend error: ${error.message}`);
  }
}

@Injectable()
export class ResendEmailSender implements EmailSender {
  async send(to: string, subject: string, body: string, _type?: string): Promise<void> {
    await sendResendEmail({ to, subject, text: body });
  }
}
