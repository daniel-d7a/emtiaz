import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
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
}

export interface TelegramWebhookUpdate {
  message?: TelegramWebhookMessage;
  channel_post?: TelegramWebhookMessage;
}

function generateShortCode(prefix: 'DM' | 'CH'): string {
  const raw = randomBytes(5).toString('hex').toUpperCase();
  return `${prefix}-${raw}`;
}

@Injectable()
export class TelegramService {
  constructor(private readonly sender: TelegramSender) {}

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

    return {
      botConfigured: config.isTelegramConfigured,
      botUsername: config.telegramBotUsername,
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

    const botUsername = config.telegramBotUsername;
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

    const botUsername = config.telegramBotUsername;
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
    if (!msg?.chat?.id || !msg.text) return { handled: false };

    const text = msg.text.trim();
    const match = text.match(/^\/(?:start|link)(?:@[A-Za-z0-9_]+)?\s+([A-Z]{2}-[A-F0-9]{6,20})/i);
    if (!match) return { handled: false };

    const code = match[1].toUpperCase();
    const chatId = String(msg.chat.id);
    const chatType = msg.chat.type;

    const [consumed] = await db
      .update(telegramLinkTokens)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(telegramLinkTokens.code, code),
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
      if (chatType !== 'private') {
        await this.sender.sendMessage(
          chatId,
          '⚠️ هذا الرمز مخصص لربط الحساب الشخصي في المحادثة الخاصة مع البوت فقط.',
          'SYSTEM',
        );
        return { handled: true };
      }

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

      await this.sender.sendMessage(
        chatId,
        '✅ تم ربط حسابك في منصة امتياز بتيليجرام بنجاح! ستصلك التنبيهات والتقارير هنا تلقائياً.',
        'SYSTEM',
      );
      return { handled: true, linked: 'USER_DM' };
    }

    if (consumed.purpose === 'TEACHER_CHANNEL') {
      if (chatType === 'private') {
        await this.sender.sendMessage(
          chatId,
          '⚠️ أضف البوت أولاً إلى قناتك أو مجموعتك في تيليجرام ثم أرسل أمر الربط هناك.',
          'SYSTEM',
        );
        return { handled: true };
      }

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
