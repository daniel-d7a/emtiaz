import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { adminApi, type Plan } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Badge, Button, Card, ErrorBox, IconButton, Input, Loading, Select } from '../../../components/ui';
import { PlanFormDialog } from './PlanFormDialog';
import { useSettingsMutation, type NotificationSettings } from './shared';

export function PlansAndBillingTab({ settings }: { settings: NotificationSettings }) {
  const { t, lang } = useLang();
  const mutateSettings = useSettingsMutation();

  const [yearlyDiscount, setYearlyDiscount] = useState(
    settings.yearlyPlanDiscountEnabled ?? false,
  );
  const [referralPlan, setReferralPlan] = useState(
    settings.referralPlanSlug ?? 'early-bird',
  );
  const [referralDays, setReferralDays] = useState(
    settings.referralGiftDays ?? 7,
  );

  const plansQuery = useQuery({
    queryKey: ['admin-plans'],
    queryFn: () => adminApi.getPlans(),
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);

  const handleSaveBillingSettings = () => {
    mutateSettings.mutate({
      yearlyPlanDiscountEnabled: yearlyDiscount,
      referralPlanSlug: referralPlan,
      referralGiftDays: Number(referralDays),
    });
  };

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="mb-4 text-lg font-bold">{t('billingSettings')}</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex items-center gap-3 pt-6">
            <input
              type="checkbox"
              checked={yearlyDiscount}
              onChange={(e) => setYearlyDiscount(e.target.checked)}
              className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
            />
            <span className="text-sm font-semibold text-ink">
              {t('yearlyPlanDiscountEnabled')}
            </span>
          </label>
          <Select
            label={t('referralPlanSlug')}
            value={referralPlan}
            onChange={(e) => setReferralPlan(e.target.value)}
          >
            {plansQuery.data?.map((p) => (
              <option key={p.slug} value={p.slug}>
                {lang === 'ar' ? p.nameAr : p.nameEn} ({p.slug})
              </option>
            ))}
          </Select>
          <Input
            label={t('referralGiftDays')}
            type="number"
            min={1}
            max={365}
            value={referralDays}
            onChange={(e) => setReferralDays(Number(e.target.value))}
          />
        </div>
        <div className="mt-4 flex justify-end">
          <Button
            onClick={handleSaveBillingSettings}
            disabled={mutateSettings.isPending}
            variant="primary"
          >
            {t('saveSettings')}
          </Button>
        </div>
      </Card>

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{t('teacherPlans')}</h2>
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus size={16} /> {t('createPlan')}
          </Button>
        </div>
        {plansQuery.isLoading ? (
          <Loading />
        ) : plansQuery.error ? (
          <ErrorBox error={plansQuery.error} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead className="border-b border-line text-ink-soft">
                <tr>
                  <th className="p-3 text-start">{t('activePlan')}</th>
                  <th className="p-3 text-start">{t('planSlug')}</th>
                  <th className="p-3 text-start">{t('tierRank')}</th>
                  <th className="p-3 text-start">
                    OMR / EGP / USD
                  </th>
                  <th className="p-3 text-start">{t('maxStudents')}</th>
                  <th className="p-3 text-start">{t('maxStorageBytes')}</th>
                  <th className="p-3 text-start">{t('googleMeetBadge')}</th>
                  <th className="p-3 text-start">{t('trialDays')}</th>
                  <th className="p-3 text-start">{t('isPublic')}</th>
                  <th className="p-3 text-end">{t('settings')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {plansQuery.data?.map((p) => (
                  <tr key={p.id} className="hover:bg-surface-tint">
                    <td className="p-3 font-semibold">
                      <div>{lang === 'ar' ? p.nameAr : p.nameEn}</div>
                      <div className="text-xs text-ink-soft">
                        {lang === 'ar' ? p.nameEn : p.nameAr}
                      </div>
                    </td>
                    <td className="p-3">
                      <Badge tone="neutral">{p.slug}</Badge>
                    </td>
                    <td className="p-3 tabular-nums">{p.tierRank}</td>
                    <td className="p-3 tabular-nums">
                      <div>
                        {p.monthlyPriceOmr} OMR ({p.yearlyMonthlyPriceOmr} /yr)
                      </div>
                      <div className="text-xs text-ink-soft">
                        {p.monthlyPriceEgp} EGP ({p.yearlyMonthlyPriceEgp} /yr)
                      </div>
                      <div className="text-xs text-ink-soft">
                        ${p.monthlyPriceUsd} USD (${p.yearlyMonthlyPriceUsd} /yr)
                      </div>
                    </td>
                    <td className="p-3 tabular-nums">
                      {p.maxStudents ?? t('unlimited')}
                    </td>
                    <td className="p-3 tabular-nums">
                      {p.maxStorageBytes
                        ? `${(p.maxStorageBytes / 1073741824).toFixed(0)} GB`
                        : t('unlimited')}
                    </td>
                    <td className="p-3">
                      {p.googleMeetEnabled ? (
                        <Badge tone="primary">
                          {p.maxMonthlyLiveSessions != null
                            ? `${p.maxMonthlyLiveSessions}${t('perMonthSuffix')}`
                            : t('unlimited')}
                        </Badge>
                      ) : (
                        <Badge tone="neutral">{t('googleMeetDisabled')}</Badge>
                      )}
                    </td>
                    <td className="p-3 tabular-nums">
                      {p.trialDays > 0 ? `${p.trialDays}d` : '—'}
                    </td>
                    <td className="p-3">
                      <Badge tone={p.isPublic ? 'primary' : 'neutral'}>
                        {p.isPublic
                          ? lang === 'ar'
                            ? 'مرئية'
                            : 'Public'
                          : lang === 'ar'
                            ? 'مخفية'
                            : 'Hidden'}
                      </Badge>
                    </td>
                    <td className="p-3 text-end">
                      <IconButton label={t('edit')} onClick={() => setEditingPlan(p)}>
                        <Pencil size={16} />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {createOpen && (
        <PlanFormDialog
          open={createOpen}
          onClose={() => setCreateOpen(false)}
        />
      )}

      {editingPlan && (
        <PlanFormDialog
          open={!!editingPlan}
          plan={editingPlan}
          onClose={() => setEditingPlan(null)}
        />
      )}
    </div>
  );
}
