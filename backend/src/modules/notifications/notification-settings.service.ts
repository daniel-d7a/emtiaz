import { Injectable, Optional } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { db } from '../../db';
import { notificationSettings } from '../../db/schema';
import { RedisService } from '../redis/redis.service';
import { CACHE_KEYS, CACHE_PREFIXES, CACHE_TTL_SEC } from '../redis/cache-keys';

export type NotificationChannel = 'whatsapp' | 'telegram' | 'email' | 'inApp';
export type NotificationType = 'ADMIN' | 'PARENT' | 'TEACHER' | 'SYSTEM';

const column = {
  whatsapp: 'whatsappEnabled',
  telegram: 'telegramEnabled',
  email: 'emailEnabled',
  inApp: 'inAppEnabled',
} as const;

const adminColumn = {
  whatsapp: 'adminWhatsappEnabled',
  telegram: 'adminTelegramEnabled',
  email: 'adminEmailEnabled',
  inApp: 'adminInAppEnabled',
} as const;

const typeColumn = {
  PARENT: 'parentEnabled',
  TEACHER: 'teacherEnabled',
} as const;

type SettingsRow = typeof notificationSettings.$inferSelect;

@Injectable()
export class NotificationSettingsService {
  constructor(@Optional() private readonly redis?: RedisService) {}

  async get(): Promise<SettingsRow> {
    const cached = await this.redis?.getJson<SettingsRow & { updatedAt: string | Date }>(
      CACHE_KEYS.notificationSettings,
    );
    if (cached) {
      return { ...cached, updatedAt: new Date(cached.updatedAt) };
    }

    const [row] = await db
      .select()
      .from(notificationSettings)
      .where(eq(notificationSettings.id, 'global'));
    let resolved = row;
    if (!resolved) {
      const [created] = await db
        .insert(notificationSettings)
        .values({ id: 'global' })
        .onConflictDoNothing()
        .returning();
      resolved =
        created ??
        (
          await db
            .select()
            .from(notificationSettings)
            .where(eq(notificationSettings.id, 'global'))
        )[0];
    }
    if (resolved) {
      await this.redis?.setJson(
        CACHE_KEYS.notificationSettings,
        resolved,
        CACHE_TTL_SEC.notificationSettings,
      );
    }
    return resolved;
  }

  async update(
    patch: Partial<
      Pick<
        typeof notificationSettings.$inferInsert,
        | 'whatsappEnabled'
        | 'telegramEnabled'
        | 'emailEnabled'
        | 'inAppEnabled'
        | 'adminEnabled'
        | 'adminWhatsappEnabled'
        | 'adminTelegramEnabled'
        | 'adminEmailEnabled'
        | 'adminInAppEnabled'
        | 'parentEnabled'
        | 'teacherEnabled'
        | 'supportEmail'
        | 'supportPhone'
        | 'supportWhatsapp'
        | 'primaryColor'
        | 'secondaryColor'
        | 'logoUrl'
        | 'yearlyPlanDiscountEnabled'
        | 'referralPlanSlug'
        | 'referralGiftDays'
      >
    >,
  ) {
    await this.get();
    const [row] = await db
      .update(notificationSettings)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(notificationSettings.id, 'global'))
      .returning();
    await Promise.all([
      this.redis?.del(CACHE_KEYS.notificationSettings, CACHE_KEYS.publicPlans),
      this.redis?.delByPrefix(CACHE_PREFIXES.publicTeacher),
    ]);
    return row;
  }

  async isEnabled(channel: NotificationChannel, type: NotificationType = 'SYSTEM'): Promise<boolean> {
    const row = await this.get();
    if (type === 'ADMIN') {
      return row.adminEnabled && row[adminColumn[channel]];
    }
    if (!row[column[channel]]) return false;
    return type === 'SYSTEM' ? true : row[typeColumn[type]];
  }
}
