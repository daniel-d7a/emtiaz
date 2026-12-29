import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { and, eq, gt, inArray } from 'drizzle-orm';
import { db } from '../../db';
import { groupStudents, plans, teacherDiscounts, teacherSubscriptions, users } from '../../db/schema';
import type {
  Currency,
  PlanLimitType,
  TeacherActivePlan,
  TeacherEntitlementStatus,
  TeacherEntitlementsResponse,
  TeacherUpgradeOption,
  TeacherUsage,
} from '../../../shared/api';
import { TeacherUsageService } from './teacher-usage.service';

/** Resolves teacher plan tiers, upgrade options, and enforces student/group/storage limits. */
@Injectable()
export class TeacherPlansService {
  constructor(private readonly usageService: TeacherUsageService) {}

  occasionForLimitCross(slug: string): string {
    return `LIMIT_CROSS_${slug.toUpperCase().replace(/-/g, '_')}`;
  }

  async resolveActivePlan(
    teacherId: string,
    usage: TeacherUsage,
  ): Promise<{ activePlan: TeacherActivePlan; isLockedOut: boolean }> {
    const [activeSub, freePlanRows] = await Promise.all([
      this.usageService.getActiveSubscription(teacherId),
      db.select().from(plans).where(eq(plans.slug, 'free')).limit(1),
    ]);
    const freePlan = freePlanRows[0];

    if (activeSub) {
      const isTrial =
        activeSub.billingCycle === 'TRIAL' ||
        activeSub.source.toUpperCase().includes('TRIAL');
      const status: TeacherEntitlementStatus = isTrial ? 'TRIAL' : 'ACTIVE';

      return {
        activePlan: {
          slug: activeSub.planSlug,
          nameAr: activeSub.planNameAr,
          nameEn: activeSub.planNameEn,
          tierRank: activeSub.tierRank,
          maxStudents: activeSub.maxStudents,
          maxStorageBytes:
            activeSub.maxStorageBytes != null ? Number(activeSub.maxStorageBytes) : null,
          maxGroups: activeSub.maxGroups,
          googleMeetEnabled: activeSub.googleMeetEnabled,
          maxMonthlyLiveSessions: activeSub.maxMonthlyLiveSessions ?? null,
          startsAt: activeSub.startsAt.toISOString(),
          endsAt: activeSub.endsAt ? activeSub.endsAt.toISOString() : null,
          source: activeSub.source,
          status,
          billingCycle: activeSub.billingCycle,
          pricePaid: activeSub.pricePaid,
          currency: activeSub.currency,
        },
        isLockedOut: false,
      };
    }

    const [pastSub] = await db
      .select({ id: teacherSubscriptions.id })
      .from(teacherSubscriptions)
      .where(eq(teacherSubscriptions.teacherId, teacherId))
      .limit(1);

    const status: TeacherEntitlementStatus = pastSub ? 'EXPIRED' : 'FREE';
    const freeMaxStudents = freePlan?.maxStudents ?? 10;
    const freeMaxStorageBytes =
      freePlan?.maxStorageBytes != null ? Number(freePlan.maxStorageBytes) : 1073741824;
    const freeMaxGroups = freePlan?.maxGroups ?? null;

    const overStudents =
      freeMaxStudents != null && usage.activeStudentCount > freeMaxStudents;
    const overStorage =
      freeMaxStorageBytes != null && usage.usedStorageBytes > freeMaxStorageBytes;
    const overGroups = freeMaxGroups != null && usage.activeGroupCount > freeMaxGroups;

    return {
      activePlan: {
        slug: freePlan?.slug ?? 'free',
        nameAr: freePlan?.nameAr ?? 'الخطة المجانية',
        nameEn: freePlan?.nameEn ?? 'Free Plan',
        tierRank: freePlan?.tierRank ?? 0,
        maxStudents: freeMaxStudents,
        maxStorageBytes: freeMaxStorageBytes,
        maxGroups: freeMaxGroups,
        googleMeetEnabled: freePlan?.googleMeetEnabled ?? false,
        maxMonthlyLiveSessions: freePlan?.maxMonthlyLiveSessions ?? null,
        startsAt: null,
        endsAt: null,
        source: 'FREE',
        status,
      },
      isLockedOut: overStudents || overStorage || overGroups,
    };
  }

  /**
   * Calculates available upgrade options for higher-tier public plans,
   * factoring in one-time First-Month Limit-Crossing Discount eligibility.
   */
  async getUpgradeOptions(
    teacherId: string,
    currentTierRank: number,
    currency: Currency,
  ): Promise<{ upgradeOptions: TeacherUpgradeOption[]; customPlanPrompt: string | null }> {
    const [higherPlans, discounts] = await Promise.all([
      db
        .select()
        .from(plans)
        .where(and(eq(plans.isPublic, true), gt(plans.tierRank, currentTierRank)))
        .orderBy(plans.displayOrder, plans.tierRank),
      db
        .select({ occasion: teacherDiscounts.occasion })
        .from(teacherDiscounts)
        .where(eq(teacherDiscounts.teacherId, teacherId)),
    ]);

    const claimedOccasions = new Set(discounts.map((d) => d.occasion));

    const upgradeOptions: TeacherUpgradeOption[] = higherPlans.map((p) => {
      const occasion = this.occasionForLimitCross(p.slug);
      const eligible = !claimedOccasions.has(occasion);
      const monthlyPrice =
        currency === 'EGP'
          ? p.monthlyPriceEgp
          : currency === 'OMR'
            ? p.monthlyPriceOmr
            : p.monthlyPriceUsd;
      const yearlyMonthlyPrice =
        currency === 'EGP'
          ? p.yearlyMonthlyPriceEgp
          : currency === 'OMR'
            ? p.yearlyMonthlyPriceOmr
            : p.yearlyMonthlyPriceUsd;
      const firstMonthDiscountPrice = eligible ? yearlyMonthlyPrice : null;

      return {
        id: p.id,
        slug: p.slug,
        nameAr: p.nameAr,
        nameEn: p.nameEn,
        tierRank: p.tierRank,
        monthlyPrice,
        yearlyMonthlyPrice,
        currency,
        maxStudents: p.maxStudents,
        maxStorageBytes: p.maxStorageBytes != null ? Number(p.maxStorageBytes) : null,
        firstMonthDiscountPrice,
        firstMonthDiscountEligible: eligible,
      };
    });

    const customPlanPrompt =
      upgradeOptions.length === 0 ? 'Contact administration for a custom plan' : null;

    return { upgradeOptions, customPlanPrompt };
  }

  async throwFeatureLocked(
    teacherId: string,
    feature: 'GOOGLE_MEET',
    currentTierRank: number,
    currency: Currency,
  ): Promise<never> {
    const { upgradeOptions, customPlanPrompt } = await this.getUpgradeOptions(
      teacherId,
      currentTierRank,
      currency,
    );
    throw new HttpException(
      {
        error: 'FEATURE_LOCKED',
        feature,
        upgradeOptions,
        customPlanPrompt,
      },
      HttpStatus.FORBIDDEN,
    );
  }

  async throwPlanLimitReached(
    teacherId: string,
    limitType: PlanLimitType,
    currentUsage: number,
    limit: number,
    currentTierRank: number,
    currency: Currency,
    status: HttpStatus = HttpStatus.PAYMENT_REQUIRED,
  ): Promise<never> {
    const { upgradeOptions, customPlanPrompt } = await this.getUpgradeOptions(
      teacherId,
      currentTierRank,
      currency,
    );
    throw new HttpException(
      {
        error: 'PLAN_LIMIT_REACHED',
        limitType,
        currentUsage,
        limit,
        upgradeOptions,
        customPlanPrompt,
      },
      status,
    );
  }

  async assertCanAddStudents(
    teacherId: string,
    candidatePhoneNumbers: string[],
    entitlements: TeacherEntitlementsResponse,
  ): Promise<void> {
    const maxStudents = entitlements.activePlan.maxStudents;
    if (maxStudents === null) return;

    const currentUsage = entitlements.usage.activeStudentCount;
    const uniquePhones = Array.from(
      new Set(candidatePhoneNumbers.map((p) => p.trim()).filter(Boolean)),
    );
    if (uniquePhones.length === 0) return;

    const [existingUsers, activeStudentIds] = await Promise.all([
      db
        .select({ id: users.id, phoneNumber: users.phoneNumber })
        .from(users)
        .where(inArray(users.phoneNumber, uniquePhones)),
      this.usageService.getActiveStudentIds(teacherId),
    ]);

    let newUniqueCount = 0;
    for (const phone of uniquePhones) {
      const user = existingUsers.find((u) => u.phoneNumber === phone);
      if (!user || !activeStudentIds.has(user.id)) {
        newUniqueCount++;
      }
    }

    if (currentUsage + newUniqueCount > maxStudents) {
      await this.throwPlanLimitReached(
        teacherId,
        'STUDENTS',
        currentUsage,
        maxStudents,
        entitlements.activePlan.tierRank,
        entitlements.currency,
      );
    }
  }

  async assertCanCreateEntryCode(
    teacherId: string,
    maxUses: number,
    entitlements: TeacherEntitlementsResponse,
  ): Promise<void> {
    const maxStudents = entitlements.activePlan.maxStudents;
    if (maxStudents === null) return;

    const currentUsage = entitlements.usage.activeStudentCount;
    if (currentUsage >= maxStudents || currentUsage + maxUses > maxStudents) {
      await this.throwPlanLimitReached(
        teacherId,
        'STUDENTS',
        currentUsage,
        maxStudents,
        entitlements.activePlan.tierRank,
        entitlements.currency,
      );
    }
  }

  async assertCanReactivateGroup(
    teacherId: string,
    groupId: string,
    entitlements: TeacherEntitlementsResponse,
  ): Promise<void> {
    const maxStudents = entitlements.activePlan.maxStudents;
    if (maxStudents === null) return;

    const currentUsage = entitlements.usage.activeStudentCount;
    const groupStudentsRows = await db
      .select({ studentId: groupStudents.studentId })
      .from(groupStudents)
      .where(eq(groupStudents.groupId, groupId));

    const candidateStudentIds = Array.from(new Set(groupStudentsRows.map((r) => r.studentId)));
    if (candidateStudentIds.length === 0) return;

    const activeStudentIds = await this.usageService.getActiveStudentIds(teacherId);
    let reactivatedNewCount = 0;
    for (const sId of candidateStudentIds) {
      if (!activeStudentIds.has(sId)) {
        reactivatedNewCount++;
      }
    }

    if (currentUsage + reactivatedNewCount > maxStudents) {
      await this.throwPlanLimitReached(
        teacherId,
        'STUDENTS',
        currentUsage,
        maxStudents,
        entitlements.activePlan.tierRank,
        entitlements.currency,
      );
    }
  }

  async assertCanUploadStorage(
    teacherId: string,
    fileSizeBytes: number,
    entitlements: TeacherEntitlementsResponse,
  ): Promise<void> {
    const maxStorageBytes = entitlements.activePlan.maxStorageBytes;
    if (maxStorageBytes === null) return;

    const currentUsage = entitlements.usage.usedStorageBytes;
    if (currentUsage + fileSizeBytes > maxStorageBytes) {
      await this.throwPlanLimitReached(
        teacherId,
        'STORAGE',
        currentUsage,
        maxStorageBytes,
        entitlements.activePlan.tierRank,
        entitlements.currency,
      );
    }
  }

  async assertCanCreateGoogleMeetSession(
    teacherId: string,
    entitlements: TeacherEntitlementsResponse,
  ): Promise<void> {
    if (!entitlements.activePlan.googleMeetEnabled) {
      await this.throwFeatureLocked(
        teacherId,
        'GOOGLE_MEET',
        entitlements.activePlan.tierRank,
        entitlements.currency,
      );
    }

    const maxSessions = entitlements.activePlan.maxMonthlyLiveSessions;
    if (maxSessions === null || maxSessions === undefined) return;

    const currentUsage = entitlements.usage.monthlyGoogleMeetSessionsCount ?? 0;
    if (currentUsage >= maxSessions) {
      await this.throwPlanLimitReached(
        teacherId,
        'GOOGLE_MEET_SESSIONS',
        currentUsage,
        maxSessions,
        entitlements.activePlan.tierRank,
        entitlements.currency,
        HttpStatus.FORBIDDEN,
      );
    }
  }
}
