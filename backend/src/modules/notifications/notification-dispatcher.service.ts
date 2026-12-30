import { Injectable, Optional, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { db } from '../../db';
import {
  teacherNotificationRules,
  telegramTargets,
  users,
} from '../../db/schema';
import { config } from '../../config/env';
import { logger } from '../../lib/logger';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsService } from './notifications.service';
import { NotificationSettingsService } from './notification-settings.service';
import { TelegramSender } from './telegram.sender';
import { TelegramService } from './telegram.service';
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENT_TYPES,
} from '../../lib/schemas';
import type {
  NotificationChannel,
  NotificationEventType,
  TeacherNotificationRuleDto,
  TeacherNotificationRulesResponse,
} from '../../../shared/api';

const JOB_DISPATCH_NOTIFICATION = 'notification.dispatch';

const GROUP_BROADCAST_EVENTS = new Set<NotificationEventType>([
  'NEW_LECTURE',
  'NEW_HOMEWORK',
  'LIVE_SESSION_SCHEDULED',
  'LIVE_RECORDING_READY',
]);

export interface DispatchNotificationPayload {
  teacherId: string;
  groupId?: string | null;
  eventType: NotificationEventType;
  message: string;
  recipientUserIds?: string[];
  inAppType?: 'TEACHER' | 'PARENT' | 'SYSTEM';
}

export function defaultEnabledForRule(
  eventType: NotificationEventType,
  channel: NotificationChannel,
): boolean {
  if (channel === 'IN_APP') return true;
  if (channel === 'TELEGRAM_DM') return true;
  if (channel === 'TELEGRAM_CHANNEL') return GROUP_BROADCAST_EVENTS.has(eventType);
  return false; // WHATSAPP off by default until enabled later
}

@Injectable()
export class NotificationDispatcherService implements OnModuleInit {
  constructor(
    private readonly jobs: JobsService,
    private readonly notifications: NotificationsService,
    private readonly globalSettings: NotificationSettingsService,
    private readonly telegram: TelegramSender,
    @Optional() private readonly telegramService?: TelegramService,
  ) {}

  onModuleInit(): void {
    this.jobs.registerHandler<DispatchNotificationPayload, void>(
      JOB_DISPATCH_NOTIFICATION,
      (payload) => this.executeDispatch(payload),
    );
  }

  async getTeacherRules(teacherId: string): Promise<TeacherNotificationRulesResponse> {
    const saved = await db
      .select()
      .from(teacherNotificationRules)
      .where(eq(teacherNotificationRules.teacherId, teacherId));

    const savedMap = new Map<string, boolean>(
      saved.map((r) => [`${r.eventType}::${r.channel}`, r.enabled]),
    );

    const rules: TeacherNotificationRuleDto[] = [];
    for (const eventType of NOTIFICATION_EVENT_TYPES) {
      for (const channel of NOTIFICATION_CHANNELS) {
        const key = `${eventType}::${channel}`;
        rules.push({
          eventType,
          channel,
          enabled: savedMap.has(key)
            ? savedMap.get(key)!
            : defaultEnabledForRule(eventType, channel),
        });
      }
    }

    const telegramBotUsername = this.telegramService
      ? await this.telegramService.ensureBotUsername()
      : config.telegramBotUsername;

    return {
      rules,
      telegramBotConfigured: config.isTelegramConfigured,
      telegramBotUsername,
      whatsappConfigured: config.isWhatsAppCloudConfigured,
    };
  }

  async updateTeacherRules(
    teacherId: string,
    rules: TeacherNotificationRuleDto[],
  ): Promise<TeacherNotificationRulesResponse> {
    const now = new Date();
    for (const rule of rules) {
      await db
        .insert(teacherNotificationRules)
        .values({
          teacherId,
          eventType: rule.eventType,
          channel: rule.channel,
          enabled: rule.enabled,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            teacherNotificationRules.teacherId,
            teacherNotificationRules.eventType,
            teacherNotificationRules.channel,
          ],
          set: {
            enabled: rule.enabled,
            updatedAt: now,
          },
        });
    }
    return this.getTeacherRules(teacherId);
  }

  async dispatch(payload: DispatchNotificationPayload): Promise<void> {
    try {
      await this.jobs.enqueue(JOB_DISPATCH_NOTIFICATION, payload);
    } catch (err) {
      logger.error({ err, eventType: payload.eventType }, 'Failed to enqueue notification dispatch');
    }
  }

  private async resolveChannelFlags(
    teacherId: string,
    eventType: NotificationEventType,
  ): Promise<Record<NotificationChannel, boolean>> {
    const rows = await db
      .select({
        channel: teacherNotificationRules.channel,
        enabled: teacherNotificationRules.enabled,
      })
      .from(teacherNotificationRules)
      .where(
        and(
          eq(teacherNotificationRules.teacherId, teacherId),
          eq(teacherNotificationRules.eventType, eventType),
        ),
      );

    const overrides = new Map(rows.map((r) => [r.channel, r.enabled]));
    const flags = {} as Record<NotificationChannel, boolean>;
    for (const channel of NOTIFICATION_CHANNELS) {
      flags[channel] = overrides.has(channel)
        ? overrides.get(channel)!
        : defaultEnabledForRule(eventType, channel);
    }
    return flags;
  }

  async executeDispatch(payload: DispatchNotificationPayload): Promise<void> {
    const {
      teacherId,
      groupId = null,
      eventType,
      message,
      recipientUserIds = [],
      inAppType = 'TEACHER',
    } = payload;
    if (!message.trim()) return;

    const [flags, global] = await Promise.all([
      this.resolveChannelFlags(teacherId, eventType),
      this.globalSettings.get().catch(() => null),
    ]);

    const uniqueUserIds = [...new Set(recipientUserIds.filter(Boolean))];

    const inAppGloballyAllowed = global ? global.inAppEnabled : true;
    const telegramGloballyAllowed = global ? global.telegramEnabled : true;
    const whatsappGloballyAllowed = global ? global.whatsappEnabled : true;

    // 1. In-App Inbox notifications
    if (flags.IN_APP && inAppGloballyAllowed && uniqueUserIds.length > 0) {
      await Promise.all(
        uniqueUserIds.map((uid) => this.notifications.sendInApp(uid, message, inAppType)),
      );
    }

    // 2. Telegram Personal DM to connected recipients
    if (flags.TELEGRAM_DM && telegramGloballyAllowed && uniqueUserIds.length > 0) {
      const linkedUsers = await db
        .select({ id: users.id, telegramChatId: users.telegramChatId })
        .from(users)
        .where(and(inArray(users.id, uniqueUserIds), isNull(users.deletedAt)));

      await Promise.all(
        linkedUsers
          .filter((u): u is { id: string; telegramChatId: string } => Boolean(u.telegramChatId))
          .map((u) => this.telegram.sendMessage(u.telegramChatId, message, eventType)),
      );
    }

    // 3. Telegram Channel / Group broadcast (for teacher's linked channel/group)
    if (flags.TELEGRAM_CHANNEL && telegramGloballyAllowed) {
      const targetCondition = groupId
        ? or(eq(telegramTargets.groupId, groupId), isNull(telegramTargets.groupId))
        : isNull(telegramTargets.groupId);

      const targets = await db
        .select({ chatId: telegramTargets.chatId })
        .from(telegramTargets)
        .where(
          and(
            eq(telegramTargets.teacherId, teacherId),
            eq(telegramTargets.isActive, true),
            targetCondition,
          ),
        );

      const uniqueChats = [...new Set(targets.map((t) => t.chatId))];
      await Promise.all(
        uniqueChats.map((chatId) => this.telegram.sendMessage(chatId, message, eventType)),
      );
    }

    // 4. WhatsApp adapter hook (left inactive by default until WhatsApp Cloud API templates are enabled)
    if (
      flags.WHATSAPP &&
      whatsappGloballyAllowed &&
      config.isWhatsAppCloudConfigured &&
      uniqueUserIds.length > 0
    ) {
      const phoneUsers = await db
        .select({ phoneNumber: users.phoneNumber })
        .from(users)
        .where(and(inArray(users.id, uniqueUserIds), isNull(users.deletedAt)));
      await Promise.all(
        phoneUsers
          .filter((u): u is { phoneNumber: string } => Boolean(u.phoneNumber))
          .map((u) => this.notifications.sendWhatsApp(u.phoneNumber, message, inAppType)),
      );
    }
  }
}
