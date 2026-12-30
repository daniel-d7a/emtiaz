import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { db } from '../../db';
import {
  courses,
  groups,
  telegramLinkTokens,
  telegramTargets,
  users,
} from '../../db/schema';
import { config } from '../../config/env';
import { logger } from '../../lib/logger';
import { TelegramSender } from './telegram.sender';
import type {
  TelegramChannelLinkResponse,
  TelegramConnectionStatus,
  TelegramConnectLinkResponse,
  TelegramTargetDto,
} from '../../../shared/api';

const USER_DM_TOKEN_TTL_MS = 15 * 60 * 1000;
const CHANNEL_TOKEN_TTL_MS = 30 * 60 * 1000;

export interface TelegramWebhookChat {
  id: number | string;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  title?: string;
  username?: string;
}

export interface TelegramWebhookMessage {
  chat?: TelegramWebhookChat;
  from?: { username?: string; first_name?: string };
  text?: string;
  migrate_to_chat_id?: number | string;
}

export interface TelegramWebhookUpdate {
  message?: TelegramWebhookMessage;
  channel_post?: TelegramWebhookMessage;
}

const BIDI_AND_ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const TELEGRAM_WEBHOOK_SECRET_RE = /^[A-Za-z0-9_-]{1,256}$/;
const TELEGRAM_API_TIMEOUT_MS = 10_000;
const BOT_USERNAME_RETRY_COOLDOWN_MS = 60_000;

function withTimeoutSignal(): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(TELEGRAM_API_TIMEOUT_MS);
  }
  return undefined;
}

function generateShortCode(prefix: 'DM' | 'CH'): string {
  const raw = randomBytes(5).toString('hex').toUpperCase();
  return `${prefix}-${raw}`;
}

@Injectable()
export class TelegramService implements OnModuleInit {
  private resolvedBotUsername: string | null = null;
  private botUsernamePromise: Promise<void> | null = null;
  private lastBotUsernameFailureAt = 0;

  constructor(private readonly sender: TelegramSender) {}

  onModuleInit(): void {
    if (config.isTest || !config.isTelegramConfigured) return;
    void this.syncBotAndWebhook();
  }

  getEffectiveBotUsername(): string | null {
    return this.resolvedBotUsername ?? config.telegramBotUsername;
  }

  private async fetchBotUsername(): Promise<void> {
    const token = config.env.TELEGRAM_BOT_TOKEN;
    if (!token) return;

    try {
      const meRes = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
        signal: withTimeoutSignal(),
      });
      const meJson = (await meRes.json().catch(() => null)) as {
        ok?: boolean;
        result?: { username?: string };
        description?: string;
      } | null;
      if (meRes.ok && meJson?.ok && meJson.result?.username) {
        this.resolvedBotUsername = meJson.result.username.replace(/^@+/, '');
        this.lastBotUsernameFailureAt = 0;
        const envName = config.telegramBotUsername;
        if (envName && envName.toLowerCase() !== this.resolvedBotUsername.toLowerCase()) {
          logger.warn(
            { envUsername: envName, resolvedUsername: this.resolvedBotUsername },
            'TELEGRAM_BOT_USERNAME does not match bot token username; using username from getMe',
          );
        }
      } else {
        this.lastBotUsernameFailureAt = Date.now();
        logger.warn(
          { status: meRes.status, description: meJson?.description },
          'Telegram getMe failed',
        );
      }
    } catch (err) {
      this.lastBotUsernameFailureAt = Date.now();
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'Telegram getMe request failed',
      );
    }
  }

  async ensureBotUsername(): Promise<string | null> {
    if (this.resolvedBotUsername) return this.resolvedBotUsername;
    if (config.isTest || !config.isTelegramConfigured) {
      return config.telegramBotUsername;
    }
    if (!this.botUsernamePromise) {
      if (Date.now() - this.lastBotUsernameFailureAt < BOT_USERNAME_RETRY_COOLDOWN_MS) {
        return config.telegramBotUsername;
      }
      this.botUsernamePromise = this.fetchBotUsername().finally(() => {
        this.botUsernamePromise = null;
      });
    }
    await this.botUsernamePromise;
    return this.getEffectiveBotUsername();
  }

  async syncBotAndWebhook(): Promise<void> {
    const token = config.env.TELEGRAM_BOT_TOKEN;
    if (!token) return;

    await this.ensureBotUsername();

    const secret = config.env.TELEGRAM_WEBHOOK_SECRET;
    if (!secret) {
      logger.error(
        'TELEGRAM_BOT_TOKEN is set without TELEGRAM_WEBHOOK_SECRET; POST /api/public/telegram/webhook will reject all updates with 401.',
      );
      return;
    }

    if (!TELEGRAM_WEBHOOK_SECRET_RE.test(secret)) {
      logger.error(
        'TELEGRAM_WEBHOOK_SECRET has invalid characters or length for Telegram Bot API (allowed: A-Z, a-z, 0-9, _, -, 1-256 chars); skipping setWebhook.',
      );
      return;
    }

    if (!config.isProd && !config.env.TELEGRAM_WEBHOOK_URL) return;

    const webhookUrl = config.telegramWebhookUrl;
    if (
      !webhookUrl.startsWith('https://') ||
      /localhost|127\.0\.0\.1/i.test(webhookUrl)
    ) {
      logger.warn(
        { webhookUrl },
        'Skipping Telegram webhook auto-registration for non-public URL',
      );
      return;
    }

    try {
      const infoRes = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`, {
        signal: withTimeoutSignal(),
      });
      const infoJson = (await infoRes.json().catch(() => null)) as {
        ok?: boolean;
        result?: {
          url?: string;
          pending_update_count?: number;
          last_error_message?: string;
        };
      } | null;
      if (infoJson?.ok && infoJson.result?.last_error_message) {
        logger.warn(
          {
            currentUrl: infoJson.result.url ?? '',
            pendingUpdateCount: infoJson.result.pending_update_count ?? 0,
            lastError: infoJson.result.last_error_message,
          },
          'Telegram getWebhookInfo reported a previous delivery error',
        );
      }

      // Always call setWebhook on boot because getWebhookInfo does not expose secret_token;
      // this guarantees url, secret_token, and allowed_updates stay in sync without dropping pending updates.
      const setRes = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: webhookUrl,
          secret_token: secret,
          allowed_updates: ['message', 'channel_post'],
        }),
        signal: withTimeoutSignal(),
      });
      const setJson = (await setRes.json().catch(() => null)) as {
        ok?: boolean;
        description?: string;
      } | null;
      if (setRes.ok && setJson?.ok) {
        logger.info({ webhookUrl }, 'Telegram webhook synced');
      } else {
        logger.warn(
          { webhookUrl, status: setRes.status, description: setJson?.description },
          'Telegram setWebhook failed',
        );
      }
    } catch (err) {
      logger.warn(
        { webhookUrl, err: err instanceof Error ? err.message : String(err) },
        'Telegram webhook sync failed',
      );
    }
  }

  async getUserStatus(userId: string): Promise<TelegramConnectionStatus> {
    const [user] = await db
      .select({
        telegramChatId: users.telegramChatId,
        telegramUsername: users.telegramUsername,
        telegramLinkedAt: users.telegramLinkedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const botUsername = await this.ensureBotUsername();
    return {
      botConfigured: config.isTelegramConfigured,
      botUsername,
      linked: Boolean(user?.telegramChatId),
      username: user?.telegramUsername ?? null,
      linkedAt: user?.telegramLinkedAt ? user.telegramLinkedAt.toISOString() : null,
    };
  }

  async createUserConnectLink(userId: string): Promise<TelegramConnectLinkResponse> {
    const code = generateShortCode('DM');
    const expiresAt = new Date(Date.now() + USER_DM_TOKEN_TTL_MS);

    await db.insert(telegramLinkTokens).values({
      userId,
      purpose: 'USER_DM',
      groupId: null,
      code,
      expiresAt,
    });

    const botUsername = await this.ensureBotUsername();
    return {
      botConfigured: config.isTelegramConfigured,
      botUsername,
      deepLink: botUsername ? `https://t.me/${botUsername}?start=${code}` : null,
      code,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async disconnectUser(userId: string): Promise<{ ok: true }> {
    await db
      .update(users)
      .set({
        telegramChatId: null,
        telegramUsername: null,
        telegramLinkedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
    return { ok: true };
  }

  async sendUserTestMessage(userId: string): Promise<{ ok: boolean; status: string }> {
    const [user] = await db
      .select({ telegramChatId: users.telegramChatId, name: users.name })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user?.telegramChatId) {
      throw new BadRequestException('Telegram is not connected for this account');
    }

    const res = await this.sender.sendMessage(
      user.telegramChatId,
      `مرحباً ${user.name} 👋\nهذه رسالة تجريبية من منصة امتياز لتأكيد تفعيل إشعارات تيليجرام.`,
      'SYSTEM',
    );
    if (!res.ok) {
      throw new BadGatewayException(res.error ?? 'Failed to send Telegram test message');
    }
    return { ok: res.ok, status: res.status };
  }

  async listTeacherTargets(teacherId: string): Promise<TelegramTargetDto[]> {
    const rows = await db
      .select({
        id: telegramTargets.id,
        teacherId: telegramTargets.teacherId,
        groupId: telegramTargets.groupId,
        groupName: groups.name,
        chatId: telegramTargets.chatId,
        chatType: telegramTargets.chatType,
        title: telegramTargets.title,
        isActive: telegramTargets.isActive,
        linkedAt: telegramTargets.linkedAt,
      })
      .from(telegramTargets)
      .leftJoin(groups, eq(telegramTargets.groupId, groups.id))
      .where(eq(telegramTargets.teacherId, teacherId))
      .orderBy(desc(telegramTargets.linkedAt));

    return rows.map((r) => ({
      id: r.id,
      teacherId: r.teacherId,
      groupId: r.groupId,
      groupName: r.groupName ?? null,
      chatId: r.chatId,
      chatType: r.chatType,
      title: r.title,
      isActive: r.isActive,
      linkedAt: r.linkedAt.toISOString(),
    }));
  }

  async createChannelLink(
    teacherId: string,
    groupId?: string | null,
  ): Promise<TelegramChannelLinkResponse> {
    if (groupId) {
      const [groupRow] = await db
        .select({ id: groups.id, teacherId: courses.teacherId })
        .from(groups)
        .innerJoin(courses, eq(groups.courseId, courses.id))
        .where(and(eq(groups.id, groupId), isNull(groups.deletedAt), isNull(courses.deletedAt)))
        .limit(1);
      if (!groupRow) throw new NotFoundException('Group not found');
      if (groupRow.teacherId !== teacherId) throw new ForbiddenException('Not your group');
    }

    const code = generateShortCode('CH');
    const expiresAt = new Date(Date.now() + CHANNEL_TOKEN_TTL_MS);

    await db.insert(telegramLinkTokens).values({
      userId: teacherId,
      purpose: 'TEACHER_CHANNEL',
      groupId: groupId ?? null,
      code,
      expiresAt,
    });

    const botUsername = await this.ensureBotUsername();
    return {
      botConfigured: config.isTelegramConfigured,
      botUsername,
      groupDeepLink: botUsername ? `https://t.me/${botUsername}?startgroup=${code}` : null,
      linkCommand: `/link ${code}`,
      code,
      groupId: groupId ?? null,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async disconnectTarget(teacherId: string, targetId: string): Promise<{ ok: true }> {
    const [deleted] = await db
      .delete(telegramTargets)
      .where(and(eq(telegramTargets.id, targetId), eq(telegramTargets.teacherId, teacherId)))
      .returning({ id: telegramTargets.id });
    if (!deleted) throw new NotFoundException('Telegram channel/group target not found');
    return { ok: true };
  }

  async sendTargetTestMessage(
    teacherId: string,
    targetId: string,
  ): Promise<{ ok: boolean; status: string }> {
    const [target] = await db
      .select()
      .from(telegramTargets)
      .where(and(eq(telegramTargets.id, targetId), eq(telegramTargets.teacherId, teacherId)))
      .limit(1);
    if (!target) throw new NotFoundException('Telegram channel/group target not found');

    const res = await this.sender.sendMessage(
      target.chatId,
      `📢 رسالة تجريبية من منصة امتياز لتأكيد ربط «${target.title}» بنجاح.`,
      'SYSTEM',
    );
    if (!res.ok) {
      throw new BadGatewayException(res.error ?? 'Failed to send Telegram test message');
    }
    return { ok: res.ok, status: res.status };
  }

  /**
   * Processes incoming Telegram webhook updates from a single platform bot:
   * - Private chat `/start DM-XXXX` or `/link DM-XXXX` links a user's personal DM chat_id.
   * - Group/supergroup/channel `/start@Bot CH-XXXX` or `/link CH-XXXX` links the channel/group to the teacher.
   */
  async handleWebhookUpdate(
    update: TelegramWebhookUpdate,
  ): Promise<{ handled: boolean; linked?: 'USER_DM' | 'TEACHER_CHANNEL' }> {
    const msg = update.message ?? update.channel_post;
    if (!msg?.chat?.id) return { handled: false };

    const chatId = String(msg.chat.id);
    if (msg.migrate_to_chat_id) {
      const newChatId = String(msg.migrate_to_chat_id);
      await db
        .update(telegramTargets)
        .set({ chatId: newChatId, chatType: 'supergroup' })
        .where(eq(telegramTargets.chatId, chatId));
      logger.info({ oldChatId: chatId, newChatId }, 'Migrated Telegram target chatId to supergroup');
      return { handled: true };
    }

    if (!msg.text) return { handled: false };

    const chatType = msg.chat.type;
    const text = msg.text.replace(BIDI_AND_ZERO_WIDTH_RE, '').trim();

    const codeMatch = text.match(
      /^(?:\/(?:start|link)(?:@[A-Za-z0-9_]+)?\s+)?((?:DM|CH)-[A-F0-9]{6,20})$/i,
    );
    if (!codeMatch) {
      if (
        chatType === 'private' &&
        /^\/(?:start|link)(?:@[A-Za-z0-9_]+)?$/i.test(text)
      ) {
        logger.info({ chatId }, 'Telegram bare /start received from private chat');
        await this.sender.sendMessage(
          chatId,
          'مرحباً 👋\nلم يصل رمز الربط مع رسالة البدء.\nيرجى فتح صفحة الملف الشخصي في منصة امتياز، نسخ الأمر (مثل /start DM-XXXXXX) أو الرمز نفسه وإرساله هنا.',
          'SYSTEM',
        );
        return { handled: true };
      }
      return { handled: false };
    }

    const code = codeMatch[1].toUpperCase();
    const [existing] = await db
      .select()
      .from(telegramLinkTokens)
      .where(
        and(
          eq(telegramLinkTokens.code, code),
          isNull(telegramLinkTokens.usedAt),
          gt(telegramLinkTokens.expiresAt, sql`now()`),
        ),
      )
      .limit(1);

    if (!existing) {
      logger.warn({ code, chatId }, 'Telegram invalid or expired link token');
      await this.sender.sendMessage(
        chatId,
        '⚠️ رمز الربط غير صالح أو منتهي الصلاحية. يرجى إنشاء رمز جديد من إعدادات امتياز.',
        'SYSTEM',
      );
      return { handled: true };
    }

    if (existing.purpose === 'USER_DM' && chatType !== 'private') {
      await this.sender.sendMessage(
        chatId,
        '⚠️ هذا الرمز مخصص لربط الحساب الشخصي في المحادثة الخاصة مع البوت فقط.',
        'SYSTEM',
      );
      return { handled: true };
    }

    if (existing.purpose === 'TEACHER_CHANNEL' && chatType === 'private') {
      await this.sender.sendMessage(
        chatId,
        '⚠️ أضف البوت أولاً إلى قناتك أو مجموعتك في تيليجرام ثم أرسل أمر الربط هناك.',
        'SYSTEM',
      );
      return { handled: true };
    }

    const [consumed] = await db
      .update(telegramLinkTokens)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(telegramLinkTokens.id, existing.id),
          isNull(telegramLinkTokens.usedAt),
          gt(telegramLinkTokens.expiresAt, sql`now()`),
        ),
      )
      .returning();

    if (!consumed) {
      await this.sender.sendMessage(
        chatId,
        '⚠️ رمز الربط غير صالح أو منتهي الصلاحية. يرجى إنشاء رمز جديد من إعدادات امتياز.',
        'SYSTEM',
      );
      return { handled: true };
    }

    if (consumed.purpose === 'USER_DM') {
      const username = msg.from?.username ?? msg.chat.username ?? null;
      await db
        .update(users)
        .set({
          telegramChatId: chatId,
          telegramUsername: username,
          telegramLinkedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, consumed.userId));

      logger.info({ userId: consumed.userId, chatId }, 'Telegram DM linked');
      await this.sender.sendMessage(
        chatId,
        '✅ تم ربط حسابك في منصة امتياز بتيليجرام بنجاح! ستصلك التنبيهات والتقارير هنا تلقائياً.',
        'SYSTEM',
      );
      return { handled: true, linked: 'USER_DM' };
    }

    if (consumed.purpose === 'TEACHER_CHANNEL') {
      if (chatType === 'private') return { handled: false };
      const title = msg.chat.title?.trim() || `Telegram ${chatType}`;
      await db
        .insert(telegramTargets)
        .values({
          teacherId: consumed.userId,
          groupId: consumed.groupId,
          chatId,
          chatType,
          title,
          isActive: true,
          linkedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [telegramTargets.teacherId, telegramTargets.chatId],
          set: {
            groupId: consumed.groupId,
            chatType,
            title,
            isActive: true,
            linkedAt: new Date(),
          },
        });

      logger.info({ teacherId: consumed.userId, chatId, chatType }, 'Telegram channel/group linked');
      await this.sender.sendMessage(
        chatId,
        `✅ تم ربط «${title}» بمنصة امتياز بنجاح! ستُنشر إشعارات المجموعات هنا حسب إعدادات المعلم.`,
        'SYSTEM',
      );
      return { handled: true, linked: 'TEACHER_CHANNEL' };
    }

    return { handled: false };
  }
}
