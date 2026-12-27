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

    const token = config.env.TELEGRAM_BOT_TOKEN;
    if (!token) {
      await db.insert(notifications).values({
        channel: 'telegram',
        type: eventType,
        recipient: chatId,
        message: text,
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
          text,
          disable_web_page_preview: true,
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        logger.warn({ status: res.status, body, chatId }, 'Telegram sendMessage failed');
        await db.insert(notifications).values({
          channel: 'telegram',
          type: eventType,
          recipient: chatId,
          message: text,
          status: 'FAILED',
        });
        return { ok: false, status: 'FAILED', error: `Telegram HTTP ${res.status}` };
      }

      await db.insert(notifications).values({
        channel: 'telegram',
        type: eventType,
        recipient: chatId,
        message: text,
        status: 'SENT',
      });
      return { ok: true, status: 'SENT' };
    } catch (err) {
      logger.error({ err, chatId }, 'Telegram sendMessage threw');
      await db
        .insert(notifications)
        .values({
          channel: 'telegram',
          type: eventType,
          recipient: chatId,
          message: text,
          status: 'FAILED',
        })
        .catch(() => {});
      return {
        ok: false,
        status: 'FAILED',
        error: err instanceof Error ? err.message : 'Telegram send failed',
      };
    }
  }
}
