import { Injectable, Optional } from '@nestjs/common';
import { db } from '../../db';
import { NotificationSettingsService } from '../notifications/notification-settings.service';
import { EntitlementsCache } from '../../auth/entitlements-cache';
import { RedisService } from '../redis/redis.service';
import type {
  ActivateGiftResponse,
  Currency,
  DeleteGiftResponse,
  PlanLimitType,
  RedeemCodeResponse,
  TeacherEntitlementsResponse,
  TeacherUpgradeOption,
} from '../../../shared/api';
import { TeacherUsageService } from './teacher-usage.service';
import { TeacherPlansService } from './teacher-plans.service';
import { TeacherRewardsService } from './teacher-rewards.service';

@Injectable()
export class TeacherEntitlementsService {
  private readonly cache: EntitlementsCache;
  private readonly usageService: TeacherUsageService;
  private readonly plansService: TeacherPlansService;
  private readonly rewardsService: TeacherRewardsService;

  constructor(
    private readonly notificationSettings: NotificationSettingsService,
    @Optional() cache?: EntitlementsCache,
    @Optional() redisService?: RedisService,
    @Optional() usageService?: TeacherUsageService,
    @Optional() plansService?: TeacherPlansService,
    @Optional() rewardsService?: TeacherRewardsService,
  ) {
    this.cache =
      cache ?? new EntitlementsCache({ redis: redisService ? redisService.getClient() : undefined });
    this.usageService = usageService ?? new TeacherUsageService();
    this.plansService = plansService ?? new TeacherPlansService(this.usageService);
    this.rewardsService =
      rewardsService ?? new TeacherRewardsService(notificationSettings, this.usageService);
  }

  async invalidateCache(teacherId: string): Promise<void> {
    await this.cache.invalidate(teacherId);
  }

  async invalidateAllCache(): Promise<void> {
    await this.cache.invalidateAll();
  }

  generateUniqueReferralCode(txOrDb: any = db): Promise<string> {
    return this.rewardsService.generateUniqueReferralCode(txOrDb);
  }

  ensureTeacherReferralCode(teacherId: string, txOrDb: any = db): Promise<string | null> {
    return this.rewardsService.ensureTeacherReferralCode(teacherId, txOrDb);
  }

  calculateActiveStudentCount(teacherId: string): Promise<number> {
    return this.usageService.calculateActiveStudentCount(teacherId);
  }

  calculateUsedStorageBytes(teacherId: string): Promise<number> {
    return this.usageService.calculateUsedStorageBytes(teacherId);
  }

  calculateActiveGroupCount(teacherId: string): Promise<number> {
    return this.usageService.calculateActiveGroupCount(teacherId);
  }

  calculateMonthlyGoogleMeetSessionsCount(teacherId: string): Promise<number> {
    return this.usageService.calculateMonthlyGoogleMeetSessionsCount(teacherId);
  }

  /** Resolves active entitlements and limits for a teacher. */
  async getEntitlements(teacherId: string): Promise<TeacherEntitlementsResponse> {
    const cached = await this.cache.get(teacherId);
    if (cached) {
      return cached;
    }

    const [
      { country, currency },
      hasPaid,
      activeStudentCount,
      usedStorageBytes,
      activeGroupCount,
      monthlyGoogleMeetSessionsCount,
      settings,
    ] = await Promise.all([
      this.usageService.getTeacherCountryCurrency(teacherId),
      this.usageService.hasPaidSubscription(teacherId),
      this.usageService.calculateActiveStudentCount(teacherId),
      this.usageService.calculateUsedStorageBytes(teacherId),
      this.usageService.calculateActiveGroupCount(teacherId),
      this.usageService.calculateMonthlyGoogleMeetSessionsCount(teacherId),
      this.notificationSettings.get(),
    ]);

    const referralCode = hasPaid
      ? await this.rewardsService.ensureTeacherReferralCode(teacherId)
      : null;

    const usage = {
      activeStudentCount,
      usedStorageBytes,
      activeGroupCount,
      monthlyGoogleMeetSessionsCount,
    };
    const { activePlan, isLockedOut } = await this.plansService.resolveActivePlan(teacherId, usage);

    const [savedGifts, { upgradeOptions, customPlanPrompt }, referral] = await Promise.all([
      this.rewardsService.getSavedGifts(teacherId),
      this.plansService.getUpgradeOptions(teacherId, activePlan.tierRank, currency),
      this.rewardsService.getReferralSummary(teacherId, referralCode),
    ]);

    const result: TeacherEntitlementsResponse = {
      activePlan,
      usage,
      country,
      currency,
      isLockedOut,
      supportWhatsapp: settings.supportWhatsapp ?? null,
      upgradeOptions,
      customPlanPrompt,
      savedGifts,
      referral,
    };

    await this.cache.set(teacherId, result);
    return result;
  }

  occasionForLimitCross(slug: string): string {
    return this.plansService.occasionForLimitCross(slug);
  }

  getUpgradeOptions(
    teacherId: string,
    currentTierRank: number,
    currency: Currency,
  ): Promise<{ upgradeOptions: TeacherUpgradeOption[]; customPlanPrompt: string | null }> {
    return this.plansService.getUpgradeOptions(teacherId, currentTierRank, currency);
  }

  throwPlanLimitReached(
    teacherId: string,
    limitType: PlanLimitType,
    currentUsage: number,
    limit: number,
    currentTierRank: number,
    currency: Currency,
  ): Promise<never> {
    return this.plansService.throwPlanLimitReached(
      teacherId,
      limitType,
      currentUsage,
      limit,
      currentTierRank,
      currency,
    );
  }

  async assertCanAddStudents(teacherId: string, candidatePhoneNumbers: string[]): Promise<void> {
    const entitlements = await this.getEntitlements(teacherId);
    return this.plansService.assertCanAddStudents(teacherId, candidatePhoneNumbers, entitlements);
  }

  async assertCanCreateEntryCode(teacherId: string, maxUses: number): Promise<void> {
    const entitlements = await this.getEntitlements(teacherId);
    return this.plansService.assertCanCreateEntryCode(teacherId, maxUses, entitlements);
  }

  async assertCanReactivateGroup(teacherId: string, groupId: string): Promise<void> {
    const entitlements = await this.getEntitlements(teacherId);
    return this.plansService.assertCanReactivateGroup(teacherId, groupId, entitlements);
  }

  async assertCanUploadStorage(teacherId: string, fileSizeBytes: number): Promise<void> {
    const entitlements = await this.getEntitlements(teacherId);
    return this.plansService.assertCanUploadStorage(teacherId, fileSizeBytes, entitlements);
  }

  async assertCanCreateGoogleMeetSession(teacherId: string): Promise<void> {
    const entitlements = await this.getEntitlements(teacherId);
    return this.plansService.assertCanCreateGoogleMeetSession(teacherId, entitlements);
  }

  async assertCanCreateGoogleMeetSessionWithCount(
    teacherId: string,
    currentCount: number,
  ): Promise<void> {
    const entitlements = await this.getEntitlements(teacherId);
    return this.plansService.assertCanCreateGoogleMeetSession(teacherId, {
      ...entitlements,
      usage: {
        ...entitlements.usage,
        monthlyGoogleMeetSessionsCount: currentCount,
      },
    });
  }

  async redeemCode(teacherId: string, rawCode: string): Promise<RedeemCodeResponse> {
    const result = await this.rewardsService.redeemCode(teacherId, rawCode);
    await this.invalidateCache(teacherId);
    return result;
  }

  async activateSavedGift(teacherId: string, giftId: string): Promise<ActivateGiftResponse> {
    const result = await this.rewardsService.activateSavedGift(teacherId, giftId);
    await this.invalidateCache(teacherId);
    return result;
  }

  async deleteSavedGift(teacherId: string, giftId: string): Promise<DeleteGiftResponse> {
    const result = await this.rewardsService.deleteSavedGift(teacherId, giftId);
    await this.invalidateCache(teacherId);
    return result;
  }

  async checkAndUnlockReferralReward(
    takerTeacherId: string,
    txOrDb: any = db,
  ): Promise<void> {
    const giverId = await this.rewardsService.unlockReferralRewardIfEligible(
      takerTeacherId,
      txOrDb,
    );
    if (giverId) {
      await this.invalidateCache(giverId);
    }
  }
}

export async function checkAndUnlockReferralReward(
  takerTeacherId: string,
  txOrDb: any = db,
): Promise<void> {
  const service = new TeacherEntitlementsService(new NotificationSettingsService());
  return service.checkAndUnlockReferralReward(takerTeacherId, txOrDb);
}
