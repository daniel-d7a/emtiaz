import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { adminApi, type Country, type Currency, type Plan } from '../../../lib/api';
import { countryCurrency } from '../../../lib/phone';
import { useLang } from '../../../lib/i18n';
import { Button, Dialog, Input, Select } from '../../../components/ui';

export function AssignSubscriptionDialog({
  open,
  teacherId,
  country,
  plans,
  onClose,
}: {
  open: boolean;
  teacherId: string;
  country: Country;
  plans: Plan[];
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  const qc = useQueryClient();

  const paidPlans = plans.filter((p) => p.slug !== 'free');
  const [planId, setPlanId] = useState(paidPlans[0]?.id ?? plans[0]?.id ?? '');
  const [currency, setCurrency] = useState<Currency>(countryCurrency(country));
  const [billingCycle, setBillingCycle] = useState<'MONTHLY' | 'YEARLY'>(
    'MONTHLY',
  );
  const [durationDays, setDurationDays] = useState(30);
  const [pricePaid, setPricePaid] = useState<number>(0);
  const [recordLimitCrossingDiscount, setRecordLimitCrossingDiscount] =
    useState(false);

  useEffect(() => {
    const selected = plans.find((p) => p.id === planId);
    if (!selected) return;
    if (currency === 'OMR') {
      setPricePaid(
        billingCycle === 'YEARLY'
          ? selected.yearlyMonthlyPriceOmr * 12
          : selected.monthlyPriceOmr,
      );
    } else if (currency === 'EGP') {
      setPricePaid(
        billingCycle === 'YEARLY'
          ? selected.yearlyMonthlyPriceEgp * 12
          : selected.monthlyPriceEgp,
      );
    } else {
      setPricePaid(
        billingCycle === 'YEARLY'
          ? selected.yearlyMonthlyPriceUsd * 12
          : selected.monthlyPriceUsd,
      );
    }
  }, [planId, currency, billingCycle, plans]);

  const handleCycleChange = (cycle: 'MONTHLY' | 'YEARLY') => {
    setBillingCycle(cycle);
    setDurationDays(cycle === 'YEARLY' ? 365 : 30);
  };

  const assignMutation = useMutation({
    mutationFn: () =>
      adminApi.assignTeacherSubscription(teacherId, {
        planId,
        currency,
        billingCycle,
        durationDays: Number(durationDays),
        pricePaid: Number(pricePaid),
        recordLimitCrossingDiscount,
      }),
    onSuccess: () => {
      toast.success(t('settingsSaved'));
      qc.invalidateQueries({
        queryKey: ['admin-teacher-entitlements', teacherId],
      });
      qc.invalidateQueries({ queryKey: ['admin-teachers'] });
      onClose();
    },
    onError: (err: any) => toast.error(err.message),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && onClose()}
      title={t('assignPaidSubscription')}
    >
      <div className="space-y-4">
        <Select
          label={t('activePlan')}
          value={planId}
          onChange={(e) => setPlanId(e.target.value)}
        >
          {paidPlans.map((p) => (
            <option key={p.id} value={p.id}>
              {lang === 'ar' ? p.nameAr : p.nameEn} ({p.slug})
            </option>
          ))}
        </Select>

        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label={t('currency')}
            value={currency}
            onChange={(e) => setCurrency(e.target.value as Currency)}
          >
            <option value="OMR">OMR (عُمان)</option>
            <option value="EGP">EGP (مصر)</option>
            <option value="USD">USD (دول أخرى / Other)</option>
          </Select>

          <Select
            label={t('billingCycle')}
            value={billingCycle}
            onChange={(e) =>
              handleCycleChange(e.target.value as 'MONTHLY' | 'YEARLY')
            }
          >
            <option value="MONTHLY">{t('monthlyCycle')}</option>
            <option value="YEARLY">{t('yearlyCycle')}</option>
          </Select>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label={t('durationDays')}
            type="number"
            min={1}
            value={durationDays}
            onChange={(e) => setDurationDays(Number(e.target.value))}
            required
          />
          <Input
            label={`${t('pricePaid')} (${currency})`}
            type="number"
            min={0}
            value={pricePaid}
            onChange={(e) => setPricePaid(Number(e.target.value))}
            required
          />
        </div>

        <label className="flex items-center gap-2 pt-2">
          <input
            type="checkbox"
            checked={recordLimitCrossingDiscount}
            onChange={(e) => setRecordLimitCrossingDiscount(e.target.checked)}
            className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
          />
          <span className="text-sm font-semibold text-ink">
            {t('recordLimitCrossingDiscount')}
          </span>
        </label>

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={assignMutation.isPending}
            onClick={() => assignMutation.mutate()}
          >
            {t('assignPaidSubscription')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
