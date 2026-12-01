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

export async function sendResendEmail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<void> {
  if (isSyntheticEmail(params.to)) {
    return;
  }
  const apiKey = config.env.RESEND_API_KEY;
  if (!apiKey) {
    logger.info({ to: params.to, subject: params.subject }, '[Resend fallback] RESEND_API_KEY not set');
    return;
  }
  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from: getResendFrom(),
    replyTo: getResendReplyTo(),
    to: params.to,
    subject: params.subject,
    text: params.text,
    ...(params.html ? { html: params.html } : {}),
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
