import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { adminApi, type Plan } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Button, Dialog, Input, Select } from '../../../components/ui';

export function GrantGiftDialog({
  open,
  teacherId,
  plans,
  onClose,
}: {
  open: boolean;
  teacherId: string;
  plans: Plan[];
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  const qc = useQueryClient();

  const [planId, setPlanId] = useState(plans[0]?.id ?? '');
  const [durationDays, setDurationDays] = useState(7);
  const [adminOverride, setAdminOverride] = useState(false);
  const [note, setNote] = useState('');

  const grantMutation = useMutation({
    mutationFn: () =>
      adminApi.grantTeacherGift(teacherId, {
        planId,
        durationDays: Number(durationDays),
        adminOverride,
        note: note.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success(t('settingsSaved'));
      qc.invalidateQueries({
        queryKey: ['admin-teacher-entitlements', teacherId],
      });
      onClose();
    },
    onError: (err: any) => toast.error(err.message),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && onClose()}
      title={t('grantGiftDays')}
    >
      <div className="space-y-4">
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

        <Input
          label={t('durationDays')}
          type="number"
          min={1}
          value={durationDays}
          onChange={(e) => setDurationDays(Number(e.target.value))}
          required
        />

        <Input
          label={t('note')}
          placeholder="Operational trial grant / VIP exception"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        <label className="flex items-center gap-2 pt-2">
          <input
            type="checkbox"
            checked={adminOverride}
            onChange={(e) => setAdminOverride(e.target.checked)}
            className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
          />
          <span className="text-sm font-semibold text-ink">
            {t('adminOverride')}
          </span>
        </label>

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={grantMutation.isPending}
            onClick={() => grantMutation.mutate()}
          >
            {t('grantGiftDays')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
