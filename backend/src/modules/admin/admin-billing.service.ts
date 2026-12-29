import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { Response } from 'express';
import { and, asc, count, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { db } from '../../db';
import { parsePagination, setPaginationHeaders } from '../../lib/pagination';
import { TeacherEntitlementsService } from '../teacher/teacher-entitlements.service';
import { RedisService } from '../redis/redis.service';
import { CACHE_KEYS, CACHE_TTL_SEC } from '../redis/cache-keys';
import {
  plans,
  promoCodes,
  teacherDiscounts,
  teacherGifts,
  teacherSubscriptions,
  users,
} from '../../db/schema';
import type {
  AdminPromoCode,
  AdminTeacherEntitlementsResponse,
  Country,
  Currency,
  Plan,
} from '../../../shared/api';
import { serializePlan } from '../../lib/serializers';
import { countryCurrency } from '../../lib/phone';
import { AdminAuditService } from './admin-audit.service';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Manages admin billing plans, promo codes, teacher subscriptions, and gift grants. */
@Injectable()
export class AdminBillingService {
  constructor(
    private readonly auditService: AdminAuditService,
    @Inject(forwardRef(() => TeacherEntitlementsService))
    private readonly entitlements: TeacherEntitlementsService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  // ---------- Plans ----------

  async listPlans(): Promise<Plan[]> {
    type CachedPlan = Omit<Plan, 'createdAt' | 'updatedAt'> & {
      createdAt: string | Date;
      updatedAt: string | Date;
    };
    const cached = await this.redis?.getJson<CachedPlan[]>(CACHE_KEYS.plansAll);
    if (cached) {
      return cached.map((p) => ({
        ...p,
        createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : String(p.createdAt),
        updatedAt: p.updatedAt instanceof Date ? p.updatedAt.toISOString() : String(p.updatedAt),
      }));
    }
    const rows = await db
      .select()
      .from(plans)
      .orderBy(asc(plans.tierRank), asc(plans.displayOrder));
    const serialized = rows.map(serializePlan);
    await this.redis?.setJson(CACHE_KEYS.plansAll, serialized, CACHE_TTL_SEC.plans);
    return serialized;
  }

  async createPlan(dto: {
    slug: string;
    tierRank?: number;
    nameAr: string;
    nameEn: string;
    descriptionAr?: string | null;
    descriptionEn?: string | null;
    monthlyPriceOmr?: number;
    yearlyMonthlyPriceOmr?: number;
    monthlyPriceEgp?: number;
    yearlyMonthlyPriceEgp?: number;
    monthlyPriceUsd?: number;
    yearlyMonthlyPriceUsd?: number;
    maxStudents?: number | null;
    maxStorageBytes?: number | null;
    maxGroups?: number | null;
    googleMeetEnabled?: boolean;
    maxMonthlyLiveSessions?: number | null;
    trialDays?: number;
    isPublic?: boolean;
    isDefault?: boolean;
    displayOrder?: number;
  }): Promise<Plan> {
    const [existing] = await db
      .select({ id: plans.id })
      .from(plans)
      .where(eq(plans.slug, dto.slug))
      .limit(1);

    if (existing) {
      throw new ConflictException('Plan with this slug already exists');
    }

    const [row] = await db
      .insert(plans)
      .values({
        slug: dto.slug,
        tierRank: dto.tierRank ?? 0,
        nameAr: dto.nameAr,
        nameEn: dto.nameEn,
        descriptionAr: dto.descriptionAr ?? null,
        descriptionEn: dto.descriptionEn ?? null,
        monthlyPriceOmr: dto.monthlyPriceOmr ?? 0,
        yearlyMonthlyPriceOmr: dto.yearlyMonthlyPriceOmr ?? 0,
        monthlyPriceEgp: dto.monthlyPriceEgp ?? 0,
        yearlyMonthlyPriceEgp: dto.yearlyMonthlyPriceEgp ?? 0,
        monthlyPriceUsd: dto.monthlyPriceUsd ?? 0,
        yearlyMonthlyPriceUsd: dto.yearlyMonthlyPriceUsd ?? 0,
        maxStudents: dto.maxStudents ?? null,
        maxStorageBytes: dto.maxStorageBytes ?? null,
        maxGroups: dto.maxGroups ?? null,
        googleMeetEnabled: dto.googleMeetEnabled ?? false,
        maxMonthlyLiveSessions: dto.maxMonthlyLiveSessions ?? null,
        trialDays: dto.trialDays ?? 0,
        isPublic: dto.isPublic ?? false,
        isDefault: dto.isDefault ?? false,
        displayOrder: dto.displayOrder ?? 0,
      })
      .returning();

    await this.redis?.del(CACHE_KEYS.plansAll, CACHE_KEYS.publicPlans);
    await this.entitlements.invalidateAllCache();
    return serializePlan(row);
  }

  async updatePlan(
    id: string,
    dto: {
      tierRank?: number;
      nameAr?: string;
      nameEn?: string;
      descriptionAr?: string | null;
      descriptionEn?: string | null;
      monthlyPriceOmr?: number;
      yearlyMonthlyPriceOmr?: number;
      monthlyPriceEgp?: number;
      yearlyMonthlyPriceEgp?: number;
      monthlyPriceUsd?: number;
      yearlyMonthlyPriceUsd?: number;
      maxStudents?: number | null;
      maxStorageBytes?: number | null;
      maxGroups?: number | null;
      googleMeetEnabled?: boolean;
      maxMonthlyLiveSessions?: number | null;
      trialDays?: number;
      isPublic?: boolean;
      isDefault?: boolean;
      displayOrder?: number;
    },
  ): Promise<Plan> {
    const [row] = await db
      .update(plans)
      .set({ ...dto, updatedAt: new Date() })
      .where(eq(plans.id, id))
      .returning();

    if (!row) {
      throw new NotFoundException('Plan not found');
    }

    await this.redis?.del(CACHE_KEYS.plansAll, CACHE_KEYS.publicPlans);
    await this.entitlements.invalidateAllCache();
    return serializePlan(row);
  }

  // ---------- Promo Codes ----------

  async listPromoCodes(
    filters: { page?: string; limit?: string } = {},
    res?: Response,
  ): Promise<AdminPromoCode[]> {
    const { page, limit, offset } = parsePagination(filters);
    const [[totalRow], rows] = await Promise.all([
      db.select({ total: count() }).from(promoCodes),
      db
        .select({
          id: promoCodes.id,
          code: promoCodes.code,
          planId: promoCodes.planId,
          planSlug: plans.slug,
          planNameAr: plans.nameAr,
          planNameEn: plans.nameEn,
          durationDays: promoCodes.durationDays,
          maxUses: promoCodes.maxUses,
          usedCount: promoCodes.usedCount,
          expiresAt: promoCodes.expiresAt,
          isActive: promoCodes.isActive,
          createdAt: promoCodes.createdAt,
        })
        .from(promoCodes)
        .innerJoin(plans, eq(promoCodes.planId, plans.id))
        .orderBy(desc(promoCodes.createdAt))
        .limit(limit)
        .offset(offset),
    ]);
    setPaginationHeaders(res, { total: Number(totalRow?.total ?? 0), page, limit });

    return rows.map((r) => ({
      ...r,
      expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async createPromoCode(dto: {
    code: string;
    planId: string;
    durationDays: number;
    maxUses?: number | null;
    expiresAt?: string | null;
  }): Promise<AdminPromoCode> {
    const code = dto.code.trim().toUpperCase();
    const [existing] = await db
      .select({ id: promoCodes.id })
      .from(promoCodes)
      .where(eq(promoCodes.code, code))
      .limit(1);

    if (existing) {
      throw new ConflictException('Promo code already exists');
    }

    const [plan] = await db.select().from(plans).where(eq(plans.id, dto.planId)).limit(1);
    if (!plan) {
      throw new NotFoundException('Target plan not found');
    }

    const [row] = await db
      .insert(promoCodes)
      .values({
        code,
        planId: dto.planId,
        durationDays: dto.durationDays,
        maxUses: dto.maxUses ?? null,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        isActive: true,
      })
      .returning();

    return {
      id: row.id,
      code: row.code,
      planId: row.planId,
      planSlug: plan.slug,
      planNameAr: plan.nameAr,
      planNameEn: plan.nameEn,
      durationDays: row.durationDays,
      maxUses: row.maxUses,
      usedCount: row.usedCount,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async updatePromoCode(
    id: string,
    dto: {
      isActive?: boolean;
      maxUses?: number | null;
      expiresAt?: string | null;
    },
  ): Promise<AdminPromoCode> {
    const patch: Record<string, unknown> = {};
    if (dto.isActive !== undefined) patch.isActive = dto.isActive;
    if (dto.maxUses !== undefined) patch.maxUses = dto.maxUses;
    if (dto.expiresAt !== undefined) {
      patch.expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    }

    const [row] = await db
      .update(promoCodes)
      .set(patch)
      .where(eq(promoCodes.id, id))
      .returning();

    if (!row) {
      throw new NotFoundException('Promo code not found');
    }

    const [plan] = await db.select().from(plans).where(eq(plans.id, row.planId)).limit(1);

    return {
      id: row.id,
      code: row.code,
      planId: row.planId,
      planSlug: plan?.slug ?? '',
      planNameAr: plan?.nameAr ?? '',
      planNameEn: plan?.nameEn ?? '',
      durationDays: row.durationDays,
      maxUses: row.maxUses,
      usedCount: row.usedCount,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
    };
  }

  // ---------- Teacher Entitlements & Drawer ----------

  async getTeacherEntitlements(teacherId: string): Promise<AdminTeacherEntitlementsResponse> {
    const [teacher] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phoneNumber: users.phoneNumber,
        country: users.country,
      })
      .from(users)
      .where(and(eq(users.id, teacherId), eq(users.role, 'TEACHER'), isNull(users.deletedAt)))
      .limit(1);

    if (!teacher) {
      throw new NotFoundException('Teacher not found');
    }

    const [entitlements, discounts] = await Promise.all([
      this.entitlements.getEntitlements(teacherId),
      db
        .select()
        .from(teacherDiscounts)
        .where(eq(teacherDiscounts.teacherId, teacherId))
        .orderBy(desc(teacherDiscounts.createdAt)),
    ]);

    return {
      teacherId: teacher.id,
      teacherName: teacher.name,
      teacherEmail: teacher.email,
      teacherPhone: teacher.phoneNumber,
      country: teacher.country as Country,
      currency: entitlements.currency as Currency,
      activePlan: entitlements.activePlan,
      usage: entitlements.usage,
      isLockedOut: entitlements.isLockedOut,
      savedGifts: entitlements.savedGifts,
      referral: entitlements.referral,
      discounts: discounts.map((d) => ({
        id: d.id,
        occasion: d.occasion,
        planSlug: d.planSlug,
        referenceId: d.referenceId,
        description: d.description,
        createdAt: d.createdAt.toISOString(),
      })),
    };
  }

  async assignTeacherSubscription(
    teacherId: string,
    dto: {
      planId: string;
      currency: Currency;
      billingCycle: 'MONTHLY' | 'YEARLY';
      durationDays?: number | null;
      pricePaid?: number | null;
      recordLimitCrossingDiscount?: boolean;
    },
    actorId: string,
  ) {
    const [teacher] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, teacherId), eq(users.role, 'TEACHER'), isNull(users.deletedAt)))
      .limit(1);
    if (!teacher) throw new NotFoundException('Teacher not found');

    const [plan] = await db.select().from(plans).where(eq(plans.id, dto.planId)).limit(1);
    if (!plan) throw new NotFoundException('Plan not found');

    const durationDays = dto.durationDays ?? (dto.billingCycle === 'YEARLY' ? 365 : 30);
    const pricePaid =
      dto.pricePaid ??
      (dto.currency === 'OMR'
        ? dto.billingCycle === 'YEARLY'
          ? plan.yearlyMonthlyPriceOmr * 12
          : plan.monthlyPriceOmr
        : dto.currency === 'EGP'
          ? dto.billingCycle === 'YEARLY'
            ? plan.yearlyMonthlyPriceEgp * 12
            : plan.monthlyPriceEgp
          : dto.billingCycle === 'YEARLY'
            ? plan.yearlyMonthlyPriceUsd * 12
            : plan.monthlyPriceUsd);

    const sub = await db.transaction(async (tx) => {
      const [activeSub] = await tx
        .select()
        .from(teacherSubscriptions)
        .where(
          and(
            eq(teacherSubscriptions.teacherId, teacherId),
            gt(teacherSubscriptions.endsAt, sql`now()`),
          ),
        )
        .orderBy(desc(teacherSubscriptions.endsAt))
        .limit(1);

      const now = new Date();
      const baseTime =
        activeSub?.endsAt && activeSub.endsAt.getTime() > now.getTime()
          ? activeSub.endsAt.getTime()
          : now.getTime();
      const endsAt = new Date(baseTime + durationDays * DAY_MS);

      const [created] = await tx
        .insert(teacherSubscriptions)
        .values({
          teacherId,
          planId: plan.id,
          planSlug: plan.slug,
          tierRank: plan.tierRank,
          planNameAr: plan.nameAr,
          planNameEn: plan.nameEn,
          pricePaid,
          currency: dto.currency,
          billingCycle: dto.billingCycle,
          maxStudents: plan.maxStudents,
          maxStorageBytes: plan.maxStorageBytes,
          maxGroups: plan.maxGroups,
          googleMeetEnabled: plan.googleMeetEnabled,
          maxMonthlyLiveSessions: plan.maxMonthlyLiveSessions,
          startsAt: now,
          endsAt,
          source: 'ADMIN_PAID',
          giftsAppliedInCycle: 0,
        })
        .returning();

      await this.entitlements.ensureTeacherReferralCode(teacherId, tx);

      if (dto.recordLimitCrossingDiscount) {
        const occasion = `LIMIT_CROSS_${plan.slug.toUpperCase().replace(/-/g, '_')}`;
        await tx.insert(teacherDiscounts).values({
          teacherId,
          occasion,
          planSlug: plan.slug,
          referenceId: created.id,
          description: 'Admin limit-crossing discount assignment',
        });
      }

      return created;
    });

    await this.entitlements.invalidateCache(teacherId);

    await this.auditService.audit(
      actorId,
      'teacher.subscription.assign',
      'teacher_subscription',
      sub.id,
      {
        teacherId,
        planId: plan.id,
        planSlug: plan.slug,
        billingCycle: dto.billingCycle,
        currency: dto.currency,
        pricePaid,
        durationDays,
        recordLimitCrossingDiscount: !!dto.recordLimitCrossingDiscount,
      },
    );

    return sub;
  }

  async grantTeacherGift(
    teacherId: string,
    dto: {
      planId: string;
      durationDays: number;
      adminOverride?: boolean;
      note?: string;
    },
    actorId: string,
  ) {
    const [teacher] = await db
      .select({ id: users.id, country: users.country })
      .from(users)
      .where(and(eq(users.id, teacherId), eq(users.role, 'TEACHER'), isNull(users.deletedAt)))
      .limit(1);
    if (!teacher) throw new NotFoundException('Teacher not found');

    const [plan] = await db.select().from(plans).where(eq(plans.id, dto.planId)).limit(1);
    if (!plan) throw new NotFoundException('Plan not found');

    const currency = countryCurrency(teacher.country);

    const result = await db.transaction(async (tx) => {
      const [activeSub] = await tx
        .select()
        .from(teacherSubscriptions)
        .where(
          and(
            eq(teacherSubscriptions.teacherId, teacherId),
            gt(teacherSubscriptions.endsAt, sql`now()`),
          ),
        )
        .orderBy(desc(teacherSubscriptions.endsAt), desc(teacherSubscriptions.tierRank))
        .limit(1);

      if (!dto.adminOverride && activeSub) {
        if (activeSub.planSlug === plan.slug) {
          if (activeSub.source === 'ADMIN_PAID' && activeSub.giftsAppliedInCycle >= 1) {
            throw new BadRequestException(
              'Teacher has already applied a gift in this billing cycle',
            );
          }
        } else {
          const [savedCountRes] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(teacherGifts)
            .where(eq(teacherGifts.teacherId, teacherId));
          if (Number(savedCountRes?.count ?? 0) >= 3) {
            throw new BadRequestException('Maximum of 3 saved gifts reached');
          }
        }
      }

      let action: 'ACTIVATED' | 'EXTENDED' | 'SAVED';

      if (!activeSub) {
        action = 'ACTIVATED';
        const now = new Date();
        await tx.insert(teacherSubscriptions).values({
          teacherId,
          planId: plan.id,
          planSlug: plan.slug,
          tierRank: plan.tierRank,
          planNameAr: plan.nameAr,
          planNameEn: plan.nameEn,
          pricePaid: 0,
          currency,
          billingCycle: 'TRIAL',
          maxStudents: plan.maxStudents,
          maxStorageBytes: plan.maxStorageBytes,
          maxGroups: plan.maxGroups,
          googleMeetEnabled: plan.googleMeetEnabled,
          maxMonthlyLiveSessions: plan.maxMonthlyLiveSessions,
          startsAt: now,
          endsAt: new Date(now.getTime() + dto.durationDays * DAY_MS),
          source: 'ADMIN_TRIAL',
          giftsAppliedInCycle: 1,
        });
      } else if (activeSub.planSlug === plan.slug) {
        action = 'EXTENDED';
        const baseTime =
          activeSub.endsAt && activeSub.endsAt.getTime() > Date.now()
            ? activeSub.endsAt.getTime()
            : Date.now();
        await tx
          .update(teacherSubscriptions)
          .set({
            endsAt: new Date(baseTime + dto.durationDays * DAY_MS),
            giftsAppliedInCycle: activeSub.giftsAppliedInCycle + 1,
          })
          .where(eq(teacherSubscriptions.id, activeSub.id));
      } else if (dto.adminOverride) {
        action = 'ACTIVATED';
        const now = new Date();
        const baseTime =
          activeSub.endsAt && activeSub.endsAt.getTime() > now.getTime()
            ? activeSub.endsAt.getTime()
            : now.getTime();
        await tx.insert(teacherSubscriptions).values({
          teacherId,
          planId: plan.id,
          planSlug: plan.slug,
          tierRank: plan.tierRank,
          planNameAr: plan.nameAr,
          planNameEn: plan.nameEn,
          pricePaid: 0,
          currency,
          billingCycle: 'TRIAL',
          maxStudents: plan.maxStudents,
          maxStorageBytes: plan.maxStorageBytes,
          maxGroups: plan.maxGroups,
          googleMeetEnabled: plan.googleMeetEnabled,
          maxMonthlyLiveSessions: plan.maxMonthlyLiveSessions,
          startsAt: now,
          endsAt: new Date(baseTime + dto.durationDays * DAY_MS),
          source: 'ADMIN_TRIAL',
          giftsAppliedInCycle: 1,
        });
      } else {
        action = 'SAVED';
        await tx.insert(teacherGifts).values({
          teacherId,
          planId: plan.id,
          planSlug: plan.slug,
          tierRank: plan.tierRank,
          planNameAr: plan.nameAr,
          planNameEn: plan.nameEn,
          durationDays: dto.durationDays,
          source: 'ADMIN_TRIAL',
          sourceRef: dto.note || null,
        });
      }

      await tx.insert(teacherDiscounts).values({
        teacherId,
        occasion: 'ADMIN_TRIAL',
        planSlug: plan.slug,
        description:
          dto.note ||
          `Admin granted ${dto.durationDays} gift days (${dto.adminOverride ? 'Override' : 'Standard'})`,
      });

      return {
        success: true,
        action,
        planNameAr: plan.nameAr,
        planNameEn: plan.nameEn,
        durationDays: dto.durationDays,
      };
    });

    await this.entitlements.invalidateCache(teacherId);

    await this.auditService.audit(actorId, 'teacher.gift.grant', 'user', teacherId, {
      planId: plan.id,
      planSlug: plan.slug,
      durationDays: dto.durationDays,
      adminOverride: !!dto.adminOverride,
      note: dto.note,
    });

    return result;
  }
}
