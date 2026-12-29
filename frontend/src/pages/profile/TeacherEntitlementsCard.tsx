import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { teacherApi, type SessionUser } from '../../lib/api';
import { formatDateTime, useLang } from '../../lib/i18n';
import { localizeError } from '../../lib/errors';
import { Badge, Button, Card, InfoHint, Loading, Progress } from '../../components/ui';
import { TeacherPlansModal } from '../../components/TeacherPlansModal';
import { TeacherReferralSection } from './TeacherReferralSection';
import { TeacherSavedGiftsSection } from './TeacherSavedGiftsSection';

export function TeacherEntitlementsCard({
  user,
}: {
  user: SessionUser;
}) {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const [promoInput, setPromoInput] = useState('');
  const [plansModalOpen, setPlansModalOpen] = useState(false);
  const { data: entitlements, isLoading } = useQuery({
    queryKey: ['teacher-entitlements'],
    queryFn: () => teacherApi.getEntitlements(),
  });

  const redeemMutation = useMutation({
    mutationFn: (code: string) => teacherApi.redeemCode(code),
    onSuccess: (res) => {
      toast.success(res.message || t('saved'));
      setPromoInput('');
      qc.invalidateQueries({ queryKey: ['teacher-entitlements'] });
    },
    onError: (err: any) => {
      toast.error(localizeError(err));
    },
  });

  const activateMutation = useMutation({
    mutationFn: (giftId: string) => teacherApi.activateSavedGift(giftId),
    onSuccess: (res) => {
      toast.success(res.message || t('saved'));
      qc.invalidateQueries({ queryKey: ['teacher-entitlements'] });
    },
    onError: (err: any) => {
      toast.error(localizeError(err));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (giftId: string) => teacherApi.deleteSavedGift(giftId),
    onSuccess: () => {
      toast.success(t('savedGiftDeleted'));
      qc.invalidateQueries({ queryKey: ['teacher-entitlements'] });
    },
    onError: (err: any) => {
      toast.error(localizeError(err));
    },
  });

  if (isLoading) {
    return (
      <Card>
        <Loading />
      </Card>
    );
  }

  if (!entitlements) return null;

  const { activePlan, usage, currency, supportWhatsapp, savedGifts = [], referral } = entitlements;
  const planName = lang === 'ar' ? activePlan.nameAr : activePlan.nameEn;

  const toneMap: Record<string, 'neutral' | 'primary' | 'secondary' | 'danger'> = {
    ACTIVE: 'primary',
    TRIAL: 'secondary',
    FREE: 'neutral',
    EXPIRED: 'danger',
  };
  const statusLabelMap: Record<string, string> = {
    ACTIVE: t('planStatusActive'),
    TRIAL: t('planStatusTrial'),
    FREE: t('planStatusFree'),
    EXPIRED: t('planStatusExpired'),
  };

  const studentPct = activePlan.maxStudents
    ? Math.min(100, Math.round((usage.activeStudentCount / activePlan.maxStudents) * 100))
    : 0;

  const formatStorage = (bytes: number | null) => {
    if (bytes == null) return t('unlimited');
    const mb = bytes / (1024 * 1024);
    if (mb < 1024) return `${mb.toFixed(1)} MB`;
    return `${(mb / 1024).toFixed(1)} GB`;
  };

  const storagePct = activePlan.maxStorageBytes
    ? Math.min(100, Math.round((usage.usedStorageBytes / activePlan.maxStorageBytes) * 100))
    : 0;

  const meetUsed = usage.monthlyGoogleMeetSessionsCount ?? 0;
  const meetLimit = activePlan.maxMonthlyLiveSessions;
  const meetPct = meetLimit
    ? Math.min(100, Math.round((meetUsed / meetLimit) * 100))
    : 0;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold">{t('entitlementsAndPlans')}</h2>
            <InfoHint
              title={t('hintEntitlementsTitle')}
              steps={[
                { title: t('hintEntitlementsStep1Title'), body: t('hintEntitlementsStep1Body') },
                { title: t('hintEntitlementsStep2Title'), body: t('hintEntitlementsStep2Body') },
                { title: t('hintEntitlementsStep3Title'), body: t('hintEntitlementsStep3Body') },
              ]}
            />
          </div>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-sm font-semibold text-ink-soft">{t('activePlan')}:</span>
            <span className="font-bold text-ink">{planName}</span>
            <Badge tone={toneMap[activePlan.status] ?? 'neutral'}>
              {statusLabelMap[activePlan.status] ?? activePlan.status}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-ink-soft">
            {activePlan.endsAt
              ? `${t('expiresOn')}: ${formatDateTime(activePlan.endsAt, lang)}`
              : t('noExpiration')}
          </p>
        </div>
        <Button
          onClick={() => setPlansModalOpen(true)}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-bold text-white transition hover:bg-primary-dark"
        >
          <Sparkles size={16} />
          <span>{t('upgradeOrViewPlans')}</span>
        </Button>
      </div>

      <div
        className={`mt-4 grid gap-4 ${
          activePlan.googleMeetEnabled ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
        }`}
      >
        <div className="rounded-xl border border-line bg-background p-4">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-semibold text-ink-soft">{t('activeStudentsUsage')}</span>
            <span className="font-bold">
              {usage.activeStudentCount} / {activePlan.maxStudents ?? t('unlimited')}
            </span>
          </div>
          <Progress value={studentPct} />
        </div>

        <div className="rounded-xl border border-line bg-background p-4">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-semibold text-ink-soft">{t('storageUsage')}</span>
            <span className="font-bold">
              {formatStorage(usage.usedStorageBytes)} / {formatStorage(activePlan.maxStorageBytes)}
            </span>
          </div>
          <Progress value={storagePct} />
        </div>

        {activePlan.googleMeetEnabled && (
          <div className="rounded-xl border border-line bg-background p-4">
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="font-semibold text-ink-soft">{t('entitlementsGoogleMeetUsage')}</span>
              <span className="font-bold">
                {meetUsed} / {meetLimit ?? t('unlimited')}
              </span>
            </div>
            <Progress value={meetPct} />
          </div>
        )}
      </div>

      <div className="mt-6 border-t border-line pt-4">
        <h3 className="text-sm font-bold text-ink mb-2">{t('redeemPromoCode')}</h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!promoInput.trim()) return;
            redeemMutation.mutate(promoInput.trim());
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={promoInput}
            onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
            placeholder={t('enterPromoCodePlaceholder')}
            className="flex-1 rounded-xl border border-line bg-white px-3 h-11 text-sm uppercase outline-none focus:border-primary font-mono"
            disabled={redeemMutation.isPending}
          />
          <Button
            type="submit"
            variant="primary"
            className="!min-h-11 !py-2 !px-4 text-sm"
            disabled={!promoInput.trim() || redeemMutation.isPending}
          >
            {redeemMutation.isPending ? '...' : t('redeemButton')}
          </Button>
        </form>
      </div>

      <TeacherSavedGiftsSection
        savedGifts={savedGifts}
        activeTierRank={activePlan.tierRank}
        isActivating={activateMutation.isPending}
        isDeleting={deleteMutation.isPending}
        onActivate={(giftId) => activateMutation.mutate(giftId)}
        onDelete={(giftId) => deleteMutation.mutate(giftId)}
      />

      <TeacherReferralSection
        referral={referral}
        onOpenPlansModal={() => setPlansModalOpen(true)}
      />

      <TeacherPlansModal
        open={plansModalOpen}
        onOpenChange={setPlansModalOpen}
        user={user}
        activePlan={activePlan}
        currency={currency}
        supportWhatsapp={supportWhatsapp}
        upgradeOptions={entitlements.upgradeOptions}
        customPlanPrompt={entitlements.customPlanPrompt}
      />
    </Card>
  );
}
