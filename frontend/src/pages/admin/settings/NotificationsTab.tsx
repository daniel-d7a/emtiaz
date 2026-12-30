import { Link } from '@tanstack/react-router';
import { useMutation } from '@tanstack/react-query';
import { UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Button, Card, ErrorBox } from '../../../components/ui';
import { useSettingsMutation, type NotificationSettings } from './shared';

const ADMIN_CHANNELS = [
  ['adminWhatsappEnabled', 'whatsapp'],
  ['adminTelegramEnabled', 'telegram'],
  ['adminEmailEnabled', 'email'],
  ['adminInAppEnabled', 'inApp'],
] as const;

const USER_CHANNELS = [
  ['whatsappEnabled', 'whatsapp'],
  ['telegramEnabled', 'telegram'],
  ['emailEnabled', 'email'],
  ['inAppEnabled', 'inApp'],
] as const;

export function NotificationsTab({ settings }: { settings: NotificationSettings }) {
  const { t } = useLang();
  const updateSettings = useSettingsMutation();
  const monthlySummary = useMutation({
    mutationFn: () => api<{ parents: number }>('/api/admin/notifications/monthly-summary', { method: 'POST' }),
    onSuccess: () => toast.success(t('sent')),
  });

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-ink">{t('adminNotifications')}</h2>
            <p className="mt-0.5 text-sm text-ink-soft">{t('adminNotificationsHint')}</p>
          </div>
          <Link
            to="/profile"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm font-semibold text-ink hover:bg-line/40"
          >
            <UserRound size={15} />
            {t('connectAdminTelegramLink')}
          </Link>
        </div>

        <label className="mb-3 flex items-center gap-3 border-b border-line pb-3 text-sm font-semibold">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={Boolean(settings.adminEnabled)}
            onChange={(e) => updateSettings.mutate({ adminEnabled: e.target.checked })}
          />
          {t('enableAdminNotifications')}
        </label>

        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-soft">{t('channels')}</p>
        <div className={settings.adminEnabled ? '' : 'opacity-50'}>
          {ADMIN_CHANNELS.map(([key, label]) => (
            <label key={key} className="flex items-center gap-3 py-1 text-sm font-semibold">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                disabled={!settings.adminEnabled}
                checked={Boolean(settings[key] ?? true)}
                onChange={(e) => updateSettings.mutate({ [key]: e.target.checked })}
              />
              {t(label)}
            </label>
          ))}
        </div>
      </Card>

      <Card>
        <div className="mb-3">
          <h2 className="text-base font-bold text-ink">{t('userNotifications')}</h2>
          <p className="mt-0.5 text-sm text-ink-soft">{t('userNotificationsHint')}</p>
        </div>

        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-soft">{t('channels')}</p>
        {USER_CHANNELS.map(([key, label]) => (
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

        <p className="mb-2 mt-5 text-xs font-bold uppercase tracking-wide text-ink-soft">{t('types')}</p>
        {([
          ['teacherEnabled', 'teacher'],
          ['parentEnabled', 'parent'],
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

        <div className="mt-5 flex items-center gap-3">
          <Button variant="ghost" onClick={() => monthlySummary.mutate()} disabled={monthlySummary.isPending}>
            {t('sendMonthlySummary')}
          </Button>
          {monthlySummary.data && <span className="text-sm text-ink-soft">{monthlySummary.data.parents}</span>}
        </div>
        {monthlySummary.error && <ErrorBox error={monthlySummary.error} />}
      </Card>

      {updateSettings.error && <ErrorBox error={updateSettings.error} />}
    </div>
  );
}
