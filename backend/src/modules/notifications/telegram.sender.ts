import { Injectable } from '@nestjs/common';
import { db } from '../../db';
import { notifications } from '../../db/schema';
import { config } from '../../config/env';
import { logger } from '../../lib/logger';

export interface TelegramSendResult {
  ok: boolean;
  status: 'SENT' | 'SENT_MOCK' | 'FAILED';
  error?: string;
}

const TELEGRAM_SEND_TIMEOUT_MS = 10_000;
const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;

function withTimeoutSignal(): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(TELEGRAM_SEND_TIMEOUT_MS);
  }
  return undefined;
}

@Injectable()
export class TelegramSender {
  async sendMessage(
    chatId: string,
    text: string,
    eventType: string = 'SYSTEM',
  ): Promise<TelegramSendResult> {
    if (!chatId || !text.trim()) {
      return { ok: false, status: 'FAILED', error: 'Missing chatId or text' };
    }

    const safeText =
      text.length > TELEGRAM_MAX_MESSAGE_LENGTH
        ? `${text.slice(0, TELEGRAM_MAX_MESSAGE_LENGTH - 1)}…`
        : text;

    const token = config.env.TELEGRAM_BOT_TOKEN;
    if (!token) {
      await db.insert(notifications).values({
        channel: 'telegram',
        type: eventType,
        recipient: chatId,
        message: safeText,
        status: 'SENT_MOCK',
      });
      return { ok: true, status: 'SENT_MOCK' };
    }

    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: safeText,
          disable_web_page_preview: true,
        }),
        signal: withTimeoutSignal(),
      });
      const rawBody = await res.text().catch(() => '');
      let parsed: { ok?: boolean; description?: string } | null = null;
      try {
        parsed = rawBody ? (JSON.parse(rawBody) as { ok?: boolean; description?: string }) : null;
      } catch {
        parsed = null;
      }

      if (!res.ok || parsed?.ok === false) {
        const errorDetail = parsed?.description
          ? `Telegram HTTP ${res.status}: ${parsed.description}`
          : `Telegram HTTP ${res.status}`;
        logger.warn(
          { status: res.status, description: parsed?.description ?? rawBody.slice(0, 300), chatId },
          'Telegram sendMessage failed',
        );
        await db.insert(notifications).values({
          channel: 'telegram',
          type: eventType,
          recipient: chatId,
          message: safeText,
          status: 'FAILED',
        });
        return { ok: false, status: 'FAILED', error: errorDetail };
      }

      await db.insert(notifications).values({
        channel: 'telegram',
        type: eventType,
        recipient: chatId,
        message: safeText,
        status: 'SENT',
      });
      return { ok: true, status: 'SENT' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Telegram send failed';
      logger.error({ err: message, chatId }, 'Telegram sendMessage threw');
      await db
        .insert(notifications)
        .values({
          channel: 'telegram',
          type: eventType,
          recipient: chatId,
          message: safeText,
          status: 'FAILED',
        })
        .catch(() => {});
      return {
        ok: false,
        status: 'FAILED',
        error: message,
      };
    }
  }
}
