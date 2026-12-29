import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { db } from '../../db';
import {
  plans,
  promoCodes,
  teacherDiscounts,
  teacherGifts,
  teacherReferrals,
  teacherSubscriptions,
  users,
} from '../../db/schema';
import { NotificationSettingsService } from '../notifications/notification-settings.service';
import type {
  ActivateGiftResponse,
  Currency,
  DeleteGiftResponse,
  RedeemCodeResponse,
  ReferralSummary,
  SavedGift,
} from '../../../shared/api';
import { TeacherUsageService } from './teacher-usage.service';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Handles teacher promo codes, saved gift inventory, and referral codes/rewards. */
@Injectable()
export class TeacherRewardsService {
  constructor(
    private readonly notificationSettings: NotificationSettingsService,
    private readonly usageService: TeacherUsageService,
  ) {}

  /** Generates a unique 8-character uppercase referral code (e.g. REF-XXXX). */
  async generateUniqueReferralCode(txOrDb: any = db): Promise<string> {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 30; attempt++) {
      let code = 'REF-';
      for (let i = 0; i < 4; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      const [existing] = await txOrDb
        .select({ id: users.id })
        .from(users)
        .where(eq(users.referralCode, code))
        .limit(1);
      if (!existing) {
        return code;
      }
    }
    return `REF-${Date.now().toString(36).toUpperCase().slice(-4)}`;
  }

  /** Ensures that a teacher with at least one ADMIN_PAID subscription has a unique referral code. */
  async ensureTeacherReferralCode(teacherId: string, txOrDb: any = db): Promise<string | null> {
    const [user] = await txOrDb
      .select({ referralCode: users.referralCode })
      .from(users)
      .where(eq(users.id, teacherId))
      .limit(1);

    if (user?.referralCode) {
      return user.referralCode;
    }

    const paid = await this.usageService.hasPaidSubscription(teacherId, txOrDb);
    if (!paid) {
      return null;
    }

    const newCode = await this.generateUniqueReferralCode(txOrDb);
    await txOrDb
      .update(users)
      .set({ referralCode: newCode })
      .where(eq(users.id, teacherId));

    return newCode;
  }

  async getSavedGifts(teacherId: string): Promise<SavedGift[]> {
    const rows = await db
      .select()
      .from(teacherGifts)
      .where(eq(teacherGifts.teacherId, teacherId))
      .orderBy(desc(teacherGifts.createdAt));

    return rows.map((g) => ({
      id: g.id,
      planSlug: g.planSlug,
      planNameAr: g.planNameAr,
      planNameEn: g.planNameEn,
      tierRank: g.tierRank,
      durationDays: g.durationDays,
      source: g.source,
      createdAt: g.createdAt.toISOString(),
    }));
  }

  async getReferralSummary(
    teacherId: string,
    referralCode: string | null,
  ): Promise<ReferralSummary> {
    const referralRows = await db
      .select({
        status: teacherReferrals.status,
        createdAt: teacherReferrals.createdAt,
        takerName: users.name,
      })
      .from(teacherReferrals)
      .innerJoin(users, eq(users.id, teacherReferrals.takerTeacherId))
      .where(eq(teacherReferrals.giverTeacherId, teacherId))
      .orderBy(desc(teacherReferrals.createdAt));

    return {
      referralCode,
      usedCount: referralRows.length,
      maxReferrals: 10,
      referrals: referralRows.map((r) => ({
        takerName: r.takerName,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  private async assertUnpaidStackingLimit(teacherId: string, tx: any): Promise<void> {
    const paid = await this.usageService.hasPaidSubscription(teacherId, tx);
    if (paid) return;

    const [unpaidCountRes] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(teacherDiscounts)
      .where(
        and(
          eq(teacherDiscounts.teacherId, teacherId),
          inArray(teacherDiscounts.occasion, ['PROMO_CODE', 'REFERRAL_TAKER']),
        ),
      );
    if (Number(unpaidCountRes?.count ?? 0) >= 1) {
      throw new BadRequestException(
        'Unpaid accounts are limited to redeeming 1 promo or referral code total',
      );
    }
  }

  private async applyOrSaveReward(
    tx: any,
    params: {
      teacherId: string;
      targetPlan: typeof plans.$inferSelect;
      durationDays: number;
      currency: Currency;
      subscriptionSource: string;
      giftSource: string;
      giftSourceRef?: string;
    },
  ): Promise<'ACTIVATED' | 'EXTENDED' | 'SAVED'> {
    const activeSub = await this.usageService.getActiveSubscription(params.teacherId, tx);

    if (!activeSub) {
      const now = new Date();
      await tx.insert(teacherSubscriptions).values({
        teacherId: params.teacherId,
        planId: params.targetPlan.id,
        planSlug: params.targetPlan.slug,
        tierRank: params.targetPlan.tierRank,
        planNameAr: params.targetPlan.nameAr,
        planNameEn: params.targetPlan.nameEn,
        pricePaid: 0,
        currency: params.currency,
        billingCycle: 'GIFT',
        maxStudents: params.targetPlan.maxStudents,
        maxStorageBytes: params.targetPlan.maxStorageBytes,
        maxGroups: params.targetPlan.maxGroups,
        googleMeetEnabled: params.targetPlan.googleMeetEnabled,
        maxMonthlyLiveSessions: params.targetPlan.maxMonthlyLiveSessions,
        startsAt: now,
        endsAt: new Date(now.getTime() + params.durationDays * DAY_MS),
        source: params.subscriptionSource,
        giftsAppliedInCycle: 1,
      });
      return 'ACTIVATED';
    }

    if (activeSub.planSlug === params.targetPlan.slug) {
      if (activeSub.source === 'ADMIN_PAID' && activeSub.giftsAppliedInCycle >= 1) {
        throw new BadRequestException('You can only apply 1 gift per paid billing cycle');
      }
      const baseEndsAt = activeSub.endsAt ? new Date(activeSub.endsAt).getTime() : Date.now();
      await tx
        .update(teacherSubscriptions)
        .set({
          endsAt: new Date(baseEndsAt + params.durationDays * DAY_MS),
          giftsAppliedInCycle: activeSub.giftsAppliedInCycle + 1,
        })
        .where(eq(teacherSubscriptions.id, activeSub.id));
      return 'EXTENDED';
    }

    const [savedCountRes] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(teacherGifts)
      .where(eq(teacherGifts.teacherId, params.teacherId));
    if (Number(savedCountRes?.count ?? 0) >= 3) {
      throw new BadRequestException('Maximum of 3 saved gifts reached');
    }

    await tx.insert(teacherGifts).values({
      teacherId: params.teacherId,
      planId: params.targetPlan.id,
      planSlug: params.targetPlan.slug,
      tierRank: params.targetPlan.tierRank,
      planNameAr: params.targetPlan.nameAr,
      planNameEn: params.targetPlan.nameEn,
      durationDays: params.durationDays,
      source: params.giftSource,
      ...(params.giftSourceRef ? { sourceRef: params.giftSourceRef } : {}),
    });
    return 'SAVED';
  }

  /**
   * Redeems a promo code or referral code according to anti-stacking and 3-slot saved gifts inventory rules.
   */
  async redeemCode(teacherId: string, rawCode: string): Promise<RedeemCodeResponse> {
    const code = rawCode?.trim().toUpperCase();
    if (!code) {
      throw new BadRequestException('Code is required');
    }

    return db.transaction(async (tx) => {
      const [promo] = await tx
        .select()
        .from(promoCodes)
        .where(eq(promoCodes.code, code))
        .limit(1);

      if (promo) {
        if (!promo.isActive) {
          throw new BadRequestException('Invalid or inactive promo code');
        }
        if (promo.expiresAt && new Date(promo.expiresAt).getTime() < Date.now()) {
          throw new BadRequestException('Promo code has expired');
        }
        if (promo.maxUses != null && promo.usedCount >= promo.maxUses) {
          throw new BadRequestException('Promo code has reached maximum uses');
        }

        const [alreadyRedeemed] = await tx
          .select({ id: teacherDiscounts.id })
          .from(teacherDiscounts)
          .where(
            and(
              eq(teacherDiscounts.teacherId, teacherId),
              eq(teacherDiscounts.occasion, 'PROMO_CODE'),
              eq(teacherDiscounts.referenceId, promo.id),
            ),
          )
          .limit(1);
        if (alreadyRedeemed) {
          throw new BadRequestException('You have already redeemed this promo code');
        }

        await this.assertUnpaidStackingLimit(teacherId, tx);

        const [targetPlan] = await tx
          .select()
          .from(plans)
          .where(eq(plans.id, promo.planId))
          .limit(1);
        if (!targetPlan) {
          throw new BadRequestException('Target plan for promo code not found');
        }

        const { currency } = await this.usageService.getTeacherCountryCurrency(teacherId, tx);
        const action = await this.applyOrSaveReward(tx, {
          teacherId,
          targetPlan,
          durationDays: promo.durationDays,
          currency,
          subscriptionSource: 'PROMO',
          giftSource: 'PROMO',
          giftSourceRef: promo.id,
        });

        const [updatedPromo] = await tx
          .update(promoCodes)
          .set({ usedCount: sql`${promoCodes.usedCount} + 1` })
          .where(
            and(
              eq(promoCodes.id, promo.id),
              eq(promoCodes.isActive, true),
              or(isNull(promoCodes.expiresAt), gt(promoCodes.expiresAt, sql`now()`)),
              or(isNull(promoCodes.maxUses), lt(promoCodes.usedCount, promoCodes.maxUses)),
            ),
          )
          .returning();
        if (!updatedPromo) {
          throw new BadRequestException('Promo code has reached maximum uses');
        }

        await tx.insert(teacherDiscounts).values({
          teacherId,
          occasion: 'PROMO_CODE',
          planSlug: targetPlan.slug,
          referenceId: promo.id,
          description: `Redeemed promo code ${promo.code}`,
        });

        return {
          success: true,
          action,
          message:
            action === 'ACTIVATED'
              ? 'Promo code activated successfully'
              : action === 'EXTENDED'
                ? 'Current plan extended successfully'
                : 'Gift saved to your inventory',
          planNameAr: targetPlan.nameAr,
          planNameEn: targetPlan.nameEn,
          durationDays: promo.durationDays,
        };
      }

      const [giverUser] = await tx
        .select()
        .from(users)
        .where(eq(users.referralCode, code))
        .limit(1);
      if (!giverUser) {
        throw new BadRequestException('Invalid or inactive promo or referral code');
      }

      if (!(await this.usageService.hasPaidSubscription(giverUser.id, tx))) {
        throw new BadRequestException('The referring teacher must have a paid subscription');
      }
      if (giverUser.id === teacherId) {
        throw new BadRequestException('You cannot redeem your own referral code');
      }

      const [alreadyReferred] = await tx
        .select({ id: teacherReferrals.id })
        .from(teacherReferrals)
        .where(eq(teacherReferrals.takerTeacherId, teacherId))
        .limit(1);
      if (alreadyReferred) {
        throw new BadRequestException('You can only redeem one referral code in your lifetime');
      }

      const [reciprocal] = await tx
        .select({ id: teacherReferrals.id })
        .from(teacherReferrals)
        .where(
          and(
            eq(teacherReferrals.giverTeacherId, teacherId),
            eq(teacherReferrals.takerTeacherId, giverUser.id),
          ),
        )
        .limit(1);
      if (reciprocal) {
        throw new BadRequestException('Reciprocal referrals are not allowed');
      }

      const [giverCountRes] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(teacherReferrals)
        .where(eq(teacherReferrals.giverTeacherId, giverUser.id));
      if (Number(giverCountRes?.count ?? 0) >= 10) {
        throw new BadRequestException(
          'This referral code has reached its maximum limit of 10 referrals',
        );
      }

      await this.assertUnpaidStackingLimit(teacherId, tx);

      const settings = await this.notificationSettings.get();
      const planSlug = settings.referralPlanSlug || 'early-bird';
      const durationDays = settings.referralGiftDays || 7;

      const [targetPlan] = await tx
        .select()
        .from(plans)
        .where(eq(plans.slug, planSlug))
        .limit(1);
      if (!targetPlan) {
        throw new BadRequestException('Referral gift plan not found');
      }

      const { currency } = await this.usageService.getTeacherCountryCurrency(teacherId, tx);
      const action = await this.applyOrSaveReward(tx, {
        teacherId,
        targetPlan,
        durationDays,
        currency,
        subscriptionSource: 'REFERRAL',
        giftSource: 'REFERRAL_TAKER',
      });

      const [newReferral] = await tx
        .insert(teacherReferrals)
        .values({
          giverTeacherId: giverUser.id,
          takerTeacherId: teacherId,
          referralCode: code,
          status: 'PENDING_GROUP',
        })
        .returning();

      await tx.insert(teacherDiscounts).values({
        teacherId,
        occasion: 'REFERRAL_TAKER',
        planSlug: targetPlan.slug,
        referenceId: newReferral.id,
        description: `Redeemed referral code ${code} from ${giverUser.name}`,
      });

      return {
        success: true,
        action,
        message:
          action === 'ACTIVATED'
            ? 'Referral code redeemed successfully'
            : action === 'EXTENDED'
              ? 'Current plan extended successfully'
              : 'Gift saved to your inventory',
        planNameAr: targetPlan.nameAr,
        planNameEn: targetPlan.nameEn,
        durationDays,
      };
    });
  }

  /** Activates a saved gift from teacher_gifts inventory. */
  async activateSavedGift(teacherId: string, giftId: string): Promise<ActivateGiftResponse> {
    return db.transaction(async (tx) => {
      const [gift] = await tx
        .select()
        .from(teacherGifts)
        .where(and(eq(teacherGifts.id, giftId), eq(teacherGifts.teacherId, teacherId)))
        .limit(1);
      if (!gift) {
        throw new NotFoundException('Saved gift not found');
      }

      const activeSub = await this.usageService.getActiveSubscription(teacherId, tx);

      if (activeSub) {
        if (activeSub.tierRank > gift.tierRank) {
          throw new BadRequestException('You are already on a higher plan');
        }
        if (activeSub.source === 'ADMIN_PAID' && activeSub.giftsAppliedInCycle >= 1) {
          throw new BadRequestException('You can only apply 1 gift per paid billing cycle');
        }

        if (activeSub.planSlug === gift.planSlug) {
          const baseEndsAt = activeSub.endsAt ? new Date(activeSub.endsAt).getTime() : Date.now();
          await tx
            .update(teacherSubscriptions)
            .set({
              endsAt: new Date(baseEndsAt + gift.durationDays * DAY_MS),
              giftsAppliedInCycle: activeSub.giftsAppliedInCycle + 1,
            })
            .where(eq(teacherSubscriptions.id, activeSub.id));
        } else {
          await this.insertGiftSubscription(tx, teacherId, gift);
        }
      } else {
        await this.insertGiftSubscription(tx, teacherId, gift);
      }

      await tx.delete(teacherGifts).where(eq(teacherGifts.id, gift.id));

      return {
        success: true,
        message: 'Gift activated successfully',
        planNameAr: gift.planNameAr,
        planNameEn: gift.planNameEn,
      };
    });
  }

  private async insertGiftSubscription(
    tx: any,
    teacherId: string,
    gift: typeof teacherGifts.$inferSelect,
  ): Promise<void> {
    const [targetPlan] = await tx
      .select()
      .from(plans)
      .where(eq(plans.id, gift.planId))
      .limit(1);
    if (!targetPlan) {
      throw new BadRequestException('Target plan not found');
    }

    const { currency } = await this.usageService.getTeacherCountryCurrency(teacherId, tx);
    const now = new Date();
    await tx.insert(teacherSubscriptions).values({
      teacherId,
      planId: targetPlan.id,
      planSlug: targetPlan.slug,
      tierRank: targetPlan.tierRank,
      planNameAr: targetPlan.nameAr,
      planNameEn: targetPlan.nameEn,
      pricePaid: 0,
      currency,
      billingCycle: 'GIFT',
      maxStudents: targetPlan.maxStudents,
      maxStorageBytes: targetPlan.maxStorageBytes,
      maxGroups: targetPlan.maxGroups,
      googleMeetEnabled: targetPlan.googleMeetEnabled,
      maxMonthlyLiveSessions: targetPlan.maxMonthlyLiveSessions,
      startsAt: now,
      endsAt: new Date(now.getTime() + gift.durationDays * DAY_MS),
      source: gift.source,
      giftsAppliedInCycle: 1,
    });
  }

  /** Deletes a saved gift from inventory to free a slot. */
  async deleteSavedGift(teacherId: string, giftId: string): Promise<DeleteGiftResponse> {
    const [gift] = await db
      .select({ id: teacherGifts.id })
      .from(teacherGifts)
      .where(and(eq(teacherGifts.id, giftId), eq(teacherGifts.teacherId, teacherId)))
      .limit(1);
    if (!gift) {
      throw new NotFoundException('Saved gift not found');
    }

    await db.delete(teacherGifts).where(eq(teacherGifts.id, gift.id));
    return { success: true };
  }

  /**
   * 4-Student Group Unlock Hook: returns the giverTeacherId if processed so callers can invalidate cache.
   */
  async unlockReferralRewardIfEligible(
    takerTeacherId: string,
    txOrDb: any = db,
  ): Promise<string | null> {
    const [pendingReferral] = await txOrDb
      .select()
      .from(teacherReferrals)
      .where(
        and(
          eq(teacherReferrals.takerTeacherId, takerTeacherId),
          eq(teacherReferrals.status, 'PENDING_GROUP'),
        ),
      )
      .limit(1);
    if (!pendingReferral) return null;

    const groupWith4Result = await (txOrDb as typeof db).execute<{ group_id: string }>(sql`
      SELECT g.id AS group_id
      FROM groups g
      JOIN courses c ON c.id = g.course_id
      JOIN group_students gs ON gs.group_id = g.id
      JOIN "user" u ON u.id = gs.student_id
      WHERE c.teacher_id = ${takerTeacherId}
        AND c.deleted_at IS NULL
        AND g.deleted_at IS NULL
        AND g.is_active = true
        AND u.deleted_at IS NULL
      GROUP BY g.id
      HAVING count(DISTINCT gs.student_id)::int >= 4
      LIMIT 1
    `);
    if (groupWith4Result.rows.length === 0) return null;

    const giverId = pendingReferral.giverTeacherId;
    const settings = await this.notificationSettings.get();
    const planSlug = settings.referralPlanSlug || 'early-bird';
    const durationDays = settings.referralGiftDays || 7;

    const [targetPlan] = await txOrDb
      .select()
      .from(plans)
      .where(eq(plans.slug, planSlug))
      .limit(1);
    if (!targetPlan) return null;

    const { currency } = await this.usageService.getTeacherCountryCurrency(giverId, txOrDb);
    const activeSub = await this.usageService.getActiveSubscription(giverId, txOrDb);
    const now = new Date();

    if (!activeSub) {
      await txOrDb.insert(teacherSubscriptions).values({
        teacherId: giverId,
        planId: targetPlan.id,
        planSlug: targetPlan.slug,
        tierRank: targetPlan.tierRank,
        planNameAr: targetPlan.nameAr,
        planNameEn: targetPlan.nameEn,
        pricePaid: 0,
        currency,
        billingCycle: 'GIFT',
        maxStudents: targetPlan.maxStudents,
        maxStorageBytes: targetPlan.maxStorageBytes,
        maxGroups: targetPlan.maxGroups,
        googleMeetEnabled: targetPlan.googleMeetEnabled,
        maxMonthlyLiveSessions: targetPlan.maxMonthlyLiveSessions,
        startsAt: now,
        endsAt: new Date(now.getTime() + durationDays * DAY_MS),
        source: 'REFERRAL',
        giftsAppliedInCycle: 1,
      });
      await this.recordGiverReward(
        txOrDb,
        giverId,
        targetPlan.slug,
        pendingReferral.id,
        'Referral reward for referred teacher reaching 4 students in a group',
        now,
      );
    } else if (
      activeSub.planSlug === targetPlan.slug &&
      (activeSub.source !== 'ADMIN_PAID' || activeSub.giftsAppliedInCycle < 1)
    ) {
      const baseEndsAt = activeSub.endsAt ? new Date(activeSub.endsAt).getTime() : now.getTime();
      await txOrDb
        .update(teacherSubscriptions)
        .set({
          endsAt: new Date(baseEndsAt + durationDays * DAY_MS),
          giftsAppliedInCycle: activeSub.giftsAppliedInCycle + 1,
        })
        .where(eq(teacherSubscriptions.id, activeSub.id));
      await this.recordGiverReward(
        txOrDb,
        giverId,
        targetPlan.slug,
        pendingReferral.id,
        'Referral reward extension for referred teacher reaching 4 students',
        now,
      );
    } else {
      const [savedCountRes] = await txOrDb
        .select({ count: sql<number>`count(*)::int` })
        .from(teacherGifts)
        .where(eq(teacherGifts.teacherId, giverId));
      const savedCount = Number(savedCountRes?.count ?? 0);

      if (savedCount < 3) {
        await txOrDb.insert(teacherGifts).values({
          teacherId: giverId,
          planId: targetPlan.id,
          planSlug: targetPlan.slug,
          tierRank: targetPlan.tierRank,
          planNameAr: targetPlan.nameAr,
          planNameEn: targetPlan.nameEn,
          durationDays,
          source: 'REFERRAL_GIVER',
          sourceRef: pendingReferral.id,
        });
        await this.recordGiverReward(
          txOrDb,
          giverId,
          targetPlan.slug,
          pendingReferral.id,
          'Referral reward saved gift for referred teacher reaching 4 students',
          now,
        );
      } else {
        await txOrDb
          .update(teacherReferrals)
          .set({ status: 'DROPPED_FULL_INVENTORY', rewardedAt: now })
          .where(eq(teacherReferrals.id, pendingReferral.id));
      }
    }

    return giverId;
  }

  private async recordGiverReward(
    txOrDb: any,
    giverId: string,
    planSlug: string,
    referralId: string,
    description: string,
    now: Date,
  ): Promise<void> {
    await txOrDb.insert(teacherDiscounts).values({
      teacherId: giverId,
      occasion: 'REFERRAL_GIVER',
      planSlug,
      referenceId: referralId,
      description,
    });
    await txOrDb
      .update(teacherReferrals)
      .set({ status: 'REWARDED', rewardedAt: now })
      .where(eq(teacherReferrals.id, referralId));
  }
}
