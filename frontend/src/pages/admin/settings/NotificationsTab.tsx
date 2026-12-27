import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Button, Card, ErrorBox } from '../../../components/ui';
import { useSettingsMutation, type NotificationSettings } from './shared';

export function NotificationsTab({ settings }: { settings: NotificationSettings }) {
  const { t } = useLang();
  const updateSettings = useSettingsMutation();
  const monthlySummary = useMutation({
    mutationFn: () => api<{ parents: number }>('/api/admin/notifications/monthly-summary', { method: 'POST' }),
    onSuccess: () => toast.success(t('sent')),
  });

  return (
    <Card>
      <p className="mb-3 text-xs font-bold uppercase tracking-wide text-ink-soft">{t('channels')}</p>
      {([
        ['whatsappEnabled', 'whatsapp'],
        ['telegramEnabled', 'telegramIntegration'],
        ['emailEnabled', 'email'],
        ['inAppEnabled', 'inApp'],
      ] as const).map(([key, label]) => (
        <label key={key} className="flex items-center gap-3 py-1 text-sm font-semibold">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={Boolean(settings[key] ?? true)}
            onChange={(e) => updateSettings.mutate({ [key]: e.target.checked })}
          />
          {t(label)}
        </label>
      ))}
      <p className="mb-3 mt-5 text-xs font-bold uppercase tracking-wide text-ink-soft">{t('types')}</p>
      {([
        ['adminEnabled', 'admin'],
        ['parentEnabled', 'parent'],
        ['teacherEnabled', 'teacher'],
      ] as const).map(([key, label]) => (
        <label key={key} className="flex items-center gap-3 py-1 text-sm font-semibold">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={settings[key]}
            onChange={(e) => updateSettings.mutate({ [key]: e.target.checked })}
          />
          {t(label)}
        </label>
      ))}
      {updateSettings.error && <ErrorBox error={updateSettings.error} />}
      <div className="mt-5 flex items-center gap-3">
        <Button variant="ghost" onClick={() => monthlySummary.mutate()} disabled={monthlySummary.isPending}>
          {t('sendMonthlySummary')}
        </Button>
        {monthlySummary.data && <span className="text-sm text-ink-soft">{monthlySummary.data.parents}</span>}
      </div>
      {monthlySummary.error && <ErrorBox error={monthlySummary.error} />}
    </Card>
  );
}
