import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { adminApi, type Plan } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Button, Dialog, Input } from '../../../components/ui';

export function PlanFormDialog({
  open,
  plan,
  onClose,
}: {
  open: boolean;
  plan?: Plan;
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const isEdit = Boolean(plan);

  const [slug, setSlug] = useState('');
  const [tierRank, setTierRank] = useState(plan?.tierRank ?? 15);
  const [nameAr, setNameAr] = useState(plan?.nameAr ?? '');
  const [nameEn, setNameEn] = useState(plan?.nameEn ?? '');
  const [descriptionAr, setDescriptionAr] = useState(plan?.descriptionAr ?? '');
  const [descriptionEn, setDescriptionEn] = useState(plan?.descriptionEn ?? '');
  const [monthlyPriceOmr, setMonthlyPriceOmr] = useState(plan?.monthlyPriceOmr ?? 15);
  const [yearlyMonthlyPriceOmr, setYearlyMonthlyPriceOmr] = useState(plan?.yearlyMonthlyPriceOmr ?? 12);
  const [monthlyPriceEgp, setMonthlyPriceEgp] = useState(plan?.monthlyPriceEgp ?? 800);
  const [yearlyMonthlyPriceEgp, setYearlyMonthlyPriceEgp] = useState(plan?.yearlyMonthlyPriceEgp ?? 600);
  const [monthlyPriceUsd, setMonthlyPriceUsd] = useState(plan?.monthlyPriceUsd ?? 25);
  const [yearlyMonthlyPriceUsd, setYearlyMonthlyPriceUsd] = useState(plan?.yearlyMonthlyPriceUsd ?? 19);
  const [maxStudents, setMaxStudents] = useState<string>(
    plan ? (plan.maxStudents != null ? String(plan.maxStudents) : '') : '100',
  );
  const [storageGb, setStorageGb] = useState<string>(
    plan ? (plan.maxStorageBytes != null ? String(Math.round(plan.maxStorageBytes / 1073741824)) : '') : '25',
  );
  const [maxGroups, setMaxGroups] = useState<string>(
    plan?.maxGroups != null ? String(plan.maxGroups) : '',
  );
  const [googleMeetEnabled, setGoogleMeetEnabled] = useState(plan?.googleMeetEnabled ?? false);
  const [maxMonthlyLiveSessions, setMaxMonthlyLiveSessions] = useState<string>(
    plan?.maxMonthlyLiveSessions != null ? String(plan.maxMonthlyLiveSessions) : '',
  );
  const [maxSessionsError, setMaxSessionsError] = useState<string | undefined>(undefined);
  const [trialDays, setTrialDays] = useState(plan?.trialDays ?? 0);
  const [isPublic, setIsPublic] = useState(plan?.isPublic ?? false);
  const [displayOrder, setDisplayOrder] = useState(plan?.displayOrder ?? 0);

  const mutation = useMutation({
    mutationFn: () => {
      const payload = {
        tierRank: Number(tierRank),
        nameAr: nameAr.trim(),
        nameEn: nameEn.trim(),
        descriptionAr: descriptionAr.trim() || null,
        descriptionEn: descriptionEn.trim() || null,
        monthlyPriceOmr: Number(monthlyPriceOmr),
        yearlyMonthlyPriceOmr: Number(yearlyMonthlyPriceOmr),
        monthlyPriceEgp: Number(monthlyPriceEgp),
        yearlyMonthlyPriceEgp: Number(yearlyMonthlyPriceEgp),
        monthlyPriceUsd: Number(monthlyPriceUsd),
        yearlyMonthlyPriceUsd: Number(yearlyMonthlyPriceUsd),
        maxStudents: maxStudents.trim() ? Number(maxStudents) : null,
        maxStorageBytes: storageGb.trim() ? Math.round(Number(storageGb) * 1073741824) : null,
        maxGroups: maxGroups.trim() ? Number(maxGroups) : null,
        googleMeetEnabled,
        maxMonthlyLiveSessions:
          googleMeetEnabled && maxMonthlyLiveSessions.trim()
            ? Number(maxMonthlyLiveSessions.trim())
            : null,
        trialDays: Number(trialDays),
        isPublic,
        displayOrder: Number(displayOrder),
      };
      return plan
        ? adminApi.updatePlan(plan.id, payload)
        : adminApi.createPlan({ slug: slug.trim().toLowerCase(), ...payload });
    },
    onSuccess: () => {
      toast.success(t('settingsSaved'));
      qc.invalidateQueries({ queryKey: ['admin-plans'] });
      onClose();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (googleMeetEnabled && maxMonthlyLiveSessions.trim()) {
      const parsed = Number(maxMonthlyLiveSessions.trim());
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 2_147_483_647) {
        setMaxSessionsError(
          lang === 'ar'
            ? 'أدخل عدداً صحيحاً موجباً بين 1 و 2,147,483,647'
            : 'Enter a positive integer between 1 and 2,147,483,647',
        );
        return;
      }
    }
    setMaxSessionsError(undefined);
    mutation.mutate();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && onClose()}
      title={plan ? `${t('editPlan')}: ${plan.slug}` : t('createPlan')}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {isEdit ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Input label={t('planNameAr')} value={nameAr} onChange={(e) => setNameAr(e.target.value)} required />
            <Input label={t('planNameEn')} value={nameEn} onChange={(e) => setNameEn(e.target.value)} required />
            <Input label={t('tierRank')} type="number" value={tierRank} onChange={(e) => setTierRank(Number(e.target.value))} />
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label={t('planSlug')} placeholder="custom-vip" value={slug} onChange={(e) => setSlug(e.target.value)} required />
              <Input label={t('tierRank')} type="number" value={tierRank} onChange={(e) => setTierRank(Number(e.target.value))} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label={t('planNameAr')} placeholder="خطة مخصصة" value={nameAr} onChange={(e) => setNameAr(e.target.value)} required />
              <Input label={t('planNameEn')} placeholder="Custom Plan" value={nameEn} onChange={(e) => setNameEn(e.target.value)} required />
            </div>
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label={t('planDescriptionAr')} value={descriptionAr} onChange={(e) => setDescriptionAr(e.target.value)} />
          <Input label={t('planDescriptionEn')} value={descriptionEn} onChange={(e) => setDescriptionEn(e.target.value)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Input label={t('monthlyPriceOmr')} type="number" value={monthlyPriceOmr} onChange={(e) => setMonthlyPriceOmr(Number(e.target.value))} />
          <Input label={t('yearlyMonthlyPriceOmr')} type="number" value={yearlyMonthlyPriceOmr} onChange={(e) => setYearlyMonthlyPriceOmr(Number(e.target.value))} />
          <Input label={t('monthlyPriceEgp')} type="number" value={monthlyPriceEgp} onChange={(e) => setMonthlyPriceEgp(Number(e.target.value))} />
          <Input label={t('yearlyMonthlyPriceEgp')} type="number" value={yearlyMonthlyPriceEgp} onChange={(e) => setYearlyMonthlyPriceEgp(Number(e.target.value))} />
          <Input label={t('monthlyPriceUsd')} type="number" value={monthlyPriceUsd} onChange={(e) => setMonthlyPriceUsd(Number(e.target.value))} />
          <Input label={t('yearlyMonthlyPriceUsd')} type="number" value={yearlyMonthlyPriceUsd} onChange={(e) => setYearlyMonthlyPriceUsd(Number(e.target.value))} />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Input label={t('maxStudents')} type="number" placeholder={t('unlimited')} value={maxStudents} onChange={(e) => setMaxStudents(e.target.value)} />
          <Input label={t('maxStorageBytes')} type="number" placeholder={t('unlimited')} value={storageGb} onChange={(e) => setStorageGb(e.target.value)} />
          <Input label={t('maxGroups')} type="number" placeholder={t('unlimited')} value={maxGroups} onChange={(e) => setMaxGroups(e.target.value)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 pt-6">
            <input
              type="checkbox"
              checked={googleMeetEnabled}
              onChange={(e) => {
                const checked = e.target.checked;
                setGoogleMeetEnabled(checked);
                if (!checked) setMaxSessionsError(undefined);
              }}
              className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
            />
            <span className="text-sm font-semibold text-ink">{t('googleMeetEnabled')}</span>
          </label>
          <Input
            label={t('maxMonthlyLiveSessions')}
            type="number"
            min={1}
            max={2_147_483_647}
            step={1}
            placeholder={t('unlimited')}
            disabled={!googleMeetEnabled}
            value={maxMonthlyLiveSessions}
            error={maxSessionsError}
            onChange={(e) => {
              setMaxMonthlyLiveSessions(e.target.value);
              if (maxSessionsError) setMaxSessionsError(undefined);
            }}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Input label={t('trialDays')} type="number" value={trialDays} onChange={(e) => setTrialDays(Number(e.target.value))} />
          <Input label={t('displayOrder')} type="number" value={displayOrder} onChange={(e) => setDisplayOrder(Number(e.target.value))} />
          <label className="flex items-center gap-2 pt-6">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
            />
            <span className="text-sm font-semibold text-ink">{t('isPublic')}</span>
          </label>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button type="submit" variant="primary" disabled={mutation.isPending}>
            {isEdit ? t('saveSettings') : t('createPlan')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
