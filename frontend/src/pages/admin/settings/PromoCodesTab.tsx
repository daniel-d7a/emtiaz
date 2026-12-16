import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { adminApi, type Plan } from '../../../lib/api';
import { formatDateTime, useLang } from '../../../lib/i18n';
import { Badge, Button, Card, Dialog, ErrorBox, IconButton, Input, Loading, Select } from '../../../components/ui';

export function PromoCodesTab() {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);

  const promoCodesQuery = useQuery({
    queryKey: ['admin-promo-codes'],
    queryFn: () => adminApi.getPromoCodes(),
  });

  const plansQuery = useQuery({
    queryKey: ['admin-plans'],
    queryFn: () => adminApi.getPlans(),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      adminApi.updatePromoCode(id, { isActive }),
    onSuccess: () => {
      toast.success(t('settingsSaved'));
      qc.invalidateQueries({ queryKey: ['admin-promo-codes'] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  return (
    <div className="space-y-6">
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{t('promoCodes')}</h2>
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus size={16} /> {t('createPromoCode')}
          </Button>
        </div>
        {promoCodesQuery.isLoading ? (
          <Loading />
        ) : promoCodesQuery.error ? (
          <ErrorBox error={promoCodesQuery.error} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead className="border-b border-line text-ink-soft">
                <tr>
                  <th className="p-3 text-start">{t('code')}</th>
                  <th className="p-3 text-start">{t('activePlan')}</th>
                  <th className="p-3 text-start">{t('durationDays')}</th>
                  <th className="p-3 text-start">
                    {t('usedCount')} / {t('maxUses')}
                  </th>
                  <th className="p-3 text-start">{t('expiresAt')}</th>
                  <th className="p-3 text-start">{t('status')}</th>
                  <th className="p-3 text-end">{t('settings')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {promoCodesQuery.data?.map((pc) => (
                  <tr key={pc.id} className="hover:bg-surface-tint">
                    <td className="p-3 font-mono font-bold text-primary">
                      {pc.code}
                    </td>
                    <td className="p-3">
                      <div>
                        {lang === 'ar' ? pc.planNameAr : pc.planNameEn}
                      </div>
                      <div className="text-xs text-ink-soft">{pc.planSlug}</div>
                    </td>
                    <td className="p-3 tabular-nums">
                      {pc.durationDays} {lang === 'ar' ? 'يوم' : 'days'}
                    </td>
                    <td className="p-3 tabular-nums">
                      {pc.usedCount} / {pc.maxUses ?? '∞'}
                    </td>
                    <td className="p-3 text-xs text-ink-soft tabular-nums">
                      {pc.expiresAt ? formatDateTime(pc.expiresAt, lang) : '—'}
                    </td>
                    <td className="p-3">
                      <Badge tone={pc.isActive ? 'primary' : 'neutral'}>
                        {pc.isActive
                          ? t('planStatusActive')
                          : t('planStatusExpired')}
                      </Badge>
                    </td>
                    <td className="p-3 text-end">
                      <IconButton
                        label={pc.isActive ? t('suspend') : t('activate')}
                        onClick={() =>
                          toggleMutation.mutate({
                            id: pc.id,
                            isActive: !pc.isActive,
                          })
                        }
                        disabled={toggleMutation.isPending}
                      >
                        {pc.isActive ? <Ban size={16} /> : <CheckCircle2 size={16} />}
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {createOpen && plansQuery.data && (
        <CreatePromoCodeDialog
          open={createOpen}
          plans={plansQuery.data}
          onClose={() => setCreateOpen(false)}
        />
      )}
    </div>
  );
}

function CreatePromoCodeDialog({
  open,
  plans,
  onClose,
}: {
  open: boolean;
  plans: Plan[];
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  const qc = useQueryClient();

  const [code, setCode] = useState('');
  const [planId, setPlanId] = useState(plans[0]?.id ?? '');
  const [durationDays, setDurationDays] = useState(30);
  const [maxUses, setMaxUses] = useState<string>('');
  const [expiresAt, setExpiresAt] = useState<string>('');

  const createMutation = useMutation({
    mutationFn: () =>
      adminApi.createPromoCode({
        code: code.trim().toUpperCase(),
        planId,
        durationDays: Number(durationDays),
        maxUses: maxUses.trim() ? Number(maxUses) : null,
        expiresAt: expiresAt.trim()
          ? new Date(expiresAt).toISOString()
          : null,
      }),
    onSuccess: () => {
      toast.success(t('settingsSaved'));
      qc.invalidateQueries({ queryKey: ['admin-promo-codes'] });
      onClose();
    },
    onError: (err: any) => toast.error(err.message),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && onClose()}
      title={t('createPromoCode')}
    >
      <div className="space-y-4">
        <Input
          label={t('code')}
          placeholder="PROMO2026"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          required
        />
        <Select
          label={t('activePlan')}
          value={planId}
          onChange={(e) => setPlanId(e.target.value)}
        >
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {lang === 'ar' ? p.nameAr : p.nameEn} ({p.slug})
            </option>
          ))}
        </Select>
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
            label={t('maxUses')}
            type="number"
            placeholder={t('unlimited')}
            value={maxUses}
            onChange={(e) => setMaxUses(e.target.value)}
          />
        </div>
        <Input
          label={t('expiresAt')}
          type="date"
          value={expiresAt}
          onChange={(e) => setExpiresAt(e.target.value)}
        />
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            {t('createPromoCode')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
