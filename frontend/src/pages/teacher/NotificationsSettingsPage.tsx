import { useEffect, useState } from 'react';
import { Navigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, Megaphone, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { isDemoMode } from '../../demo/store';
import {
  api,
  notificationsDispatcherApi,
  type NotificationChannel,
  type NotificationEventType,
  type TeacherNotificationRuleDto,
  type TelegramChannelLinkResponse,
} from '../../lib/api';
import type { TeacherCourse } from '../../../../shared/api';
import { useLang, type Key } from '../../lib/i18n';
import { Badge, Button, Card, ErrorBox, Loading, Page, Select } from '../../components/ui';
import { TelegramConnectCard } from '../profile/TelegramConnectCard';

const EVENT_ROWS: Array<{ type: NotificationEventType; labelKey: Key }> = [
  { type: 'NEW_LECTURE', labelKey: 'eventNewLecture' },
  { type: 'NEW_HOMEWORK', labelKey: 'eventNewHomework' },
  { type: 'LIVE_SESSION_SCHEDULED', labelKey: 'eventLiveSession' },
  { type: 'LIVE_RECORDING_READY', labelKey: 'eventLiveRecordingReady' },
  { type: 'ABSENT_ALERT', labelKey: 'eventAbsentAlert' },
  { type: 'HOMEWORK_GRADED', labelKey: 'eventHomeworkGraded' },
  { type: 'CERTIFICATE_ISSUED', labelKey: 'eventCertificateIssued' },
  { type: 'PARENT_WEEKLY_REPORT', labelKey: 'eventParentWeeklyReport' },
];

const CHANNELS: Array<{ channel: NotificationChannel; labelKey: Key; comingSoon?: boolean }> = [
  { channel: 'IN_APP', labelKey: 'channelInApp' },
  { channel: 'TELEGRAM_DM', labelKey: 'channelTelegramDm' },
  { channel: 'TELEGRAM_CHANNEL', labelKey: 'channelTelegramChannel' },
  { channel: 'WHATSAPP', labelKey: 'channelWhatsappSoon', comingSoon: true },
];

export default function NotificationsSettingsPage() {
  if (isDemoMode()) {
    return <Navigate to="/teacher/dashboard" replace />;
  }
  return <NotificationsSettingsPageContent />;
}

function NotificationsSettingsPageContent() {
  const { t } = useLang();
  const qc = useQueryClient();
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [channelLink, setChannelLink] = useState<TelegramChannelLinkResponse | null>(null);
  const [channelLinkRequestedAt, setChannelLinkRequestedAt] = useState<number | null>(null);

  const rulesQ = useQuery({
    queryKey: ['teacher-notification-rules'],
    queryFn: () => notificationsDispatcherApi.getTeacherRules(),
  });

  const telegramConfigured = Boolean(rulesQ.data?.telegramBotConfigured);
  const visibleChannels = CHANNELS.filter(
    (c) =>
      telegramConfigured ||
      (c.channel !== 'TELEGRAM_DM' && c.channel !== 'TELEGRAM_CHANNEL'),
  );

  const targetsQ = useQuery({
    queryKey: ['teacher-telegram-targets'],
    queryFn: () => notificationsDispatcherApi.listTeacherTelegramTargets(),
    enabled: telegramConfigured,
    refetchInterval: () => {
      if (!channelLink) return false;
      const expiresMs = Date.parse(channelLink.expiresAt);
      return Number.isFinite(expiresMs) && Date.now() < expiresMs ? 3000 : false;
    },
  });

  useEffect(() => {
    if (!channelLink || channelLinkRequestedAt === null || !targetsQ.data) return;
    const hasNewTarget = targetsQ.data.some((target) => {
      const linkedMs = Date.parse(target.linkedAt);
      return Number.isFinite(linkedMs) && linkedMs >= channelLinkRequestedAt - 2000;
    });
    if (hasNewTarget) {
      setChannelLink(null);
      setChannelLinkRequestedAt(null);
      toast.success(t('telegramConnected'));
    }
  }, [channelLink, channelLinkRequestedAt, targetsQ.data, t]);

  const coursesQ = useQuery({
    queryKey: ['teacher-courses'],
    queryFn: () => api<TeacherCourse[]>('/api/teacher/courses'),
  });

  const updateRulesMut = useMutation({
    mutationFn: (rules: TeacherNotificationRuleDto[]) =>
      notificationsDispatcherApi.updateTeacherRules({ rules }),
    onSuccess: (updated) => {
      qc.setQueryData(['teacher-notification-rules'], updated);
      toast.success(t('saved'));
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const createChannelLinkMut = useMutation({
    mutationFn: () =>
      notificationsDispatcherApi.createTelegramChannelLink({
        groupId: selectedGroupId || null,
      }),
    onSuccess: (res) => {
      setChannelLink(res);
      setChannelLinkRequestedAt(Date.now());
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const testTargetMut = useMutation({
    mutationFn: (id: string) => notificationsDispatcherApi.testTelegramTarget(id),
    onSuccess: () => toast.success(t('telegramTestSent')),
    onError: (err: Error) => toast.error(err.message),
  });

  const removeTargetMut = useMutation({
    mutationFn: (id: string) => notificationsDispatcherApi.disconnectTelegramTarget(id),
    onSuccess: () => {
      toast.success(t('deleted'));
      void qc.invalidateQueries({ queryKey: ['teacher-telegram-targets'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const allGroups = (coursesQ.data ?? []).flatMap((c) =>
    c.groups.map((g) => ({ id: g.id, label: `${c.title} — ${g.name}` })),
  );

  const ruleMap = new Map<string, boolean>(
    (rulesQ.data?.rules ?? []).map((r) => [`${r.eventType}::${r.channel}`, r.enabled]),
  );

  const toggleRule = (eventType: NotificationEventType, channel: NotificationChannel) => {
    const current = ruleMap.get(`${eventType}::${channel}`) ?? false;
    updateRulesMut.mutate([{ eventType, channel, enabled: !current }]);
  };

  const copyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      toast.success(t('copied'));
    } catch {
      toast.error('Copy failed');
    }
  };

  return (
    <Page title={t('notificationsSettings')}>
      <div className="flex flex-col gap-6">
        {/* 1. Notification Routing Rules Matrix */}
        <Card>
          <h2 className="text-lg font-bold">{t('notificationRulesTitle')}</h2>
          <p className="mt-1 text-sm text-ink-soft">{t('notificationRulesSubtitle')}</p>

          {rulesQ.isLoading ? (
            <div className="mt-4">
              <Loading />
            </div>
          ) : rulesQ.error ? (
            <div className="mt-4">
              <ErrorBox error={rulesQ.error} />
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-start text-sm">
                <thead className="border-b border-line text-ink-soft">
                  <tr>
                    <th className="p-3 text-start">{t('notificationEventHeader')}</th>
                    {visibleChannels.map((c) => (
                      <th key={c.channel} className="p-3 text-center">
                        {t(c.labelKey)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {EVENT_ROWS.map((row) => (
                    <tr key={row.type} className="hover:bg-surface-tint">
                      <td className="p-3 font-semibold text-ink">{t(row.labelKey)}</td>
                      {visibleChannels.map((c) => {
                        const checked = ruleMap.get(`${row.type}::${c.channel}`) ?? false;
                        const disabled = Boolean(c.comingSoon) || updateRulesMut.isPending;
                        return (
                          <td key={c.channel} className="p-3 text-center">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={disabled}
                              onChange={() => toggleRule(row.type, c.channel)}
                              className="size-4 accent-primary disabled:opacity-40"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* 2. Teacher Telegram Channel / Group Linking (only when Telegram bot is configured) */}
        {telegramConfigured && (
        <Card>
          <div className="flex items-center gap-2">
            <Megaphone size={18} className="text-primary" />
            <h2 className="text-lg font-bold">{t('telegramChannelConnect')}</h2>
          </div>
          <p className="mt-1 text-sm text-ink-soft">{t('telegramChannelSteps')}</p>

          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div className="min-w-64 flex-1">
              <Select
                label={t('specificGroup')}
                value={selectedGroupId}
                onChange={(e) => setSelectedGroupId(e.target.value)}
              >
                <option value="">{t('allTeacherGroups')}</option>
                {allGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              type="button"
              onClick={() => createChannelLinkMut.mutate()}
              disabled={createChannelLinkMut.isPending}
            >
              <Send size={15} /> {t('connectChannelOrGroup')}
            </Button>
          </div>

          {channelLink && (
            <div className="mt-4 rounded-xl border border-line bg-surface-tint p-4">
              <div className="flex flex-wrap items-center gap-3">
                {channelLink.groupDeepLink && (
                  <a
                    href={channelLink.groupDeepLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-95"
                  >
                    <ExternalLink size={15} /> {t('openGroupPicker')}
                  </a>
                )}
                {channelLink.botUsername && (
                  <a
                    href={`tg://resolve?domain=${encodeURIComponent(channelLink.botUsername)}&startgroup=${encodeURIComponent(channelLink.code)}`}
                    className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-ink hover:bg-line/40"
                  >
                    <Send size={14} /> {t('openInTelegramApp')}
                  </a>
                )}
                <div
                  className="flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 font-mono text-sm"
                  dir="ltr"
                >
                  <span>{channelLink.linkCommand}</span>
                  <button
                    type="button"
                    onClick={() => void copyCommand(channelLink.linkCommand)}
                    className="text-primary hover:opacity-80"
                    aria-label={t('copyLinkCommand')}
                  >
                    <Copy size={15} />
                  </button>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() =>
                    void qc.invalidateQueries({ queryKey: ['teacher-telegram-targets'] })
                  }
                >
                  {t('refreshAction')}
                </Button>
              </div>
            </div>
          )}

          <div className="mt-6 border-t border-line pt-4">
            <h3 className="mb-3 text-sm font-bold text-ink">{t('linkedTelegramTargets')}</h3>
            {(targetsQ.data ?? []).length === 0 ? (
              <p className="text-sm text-ink-soft">{t('noTelegramTargets')}</p>
            ) : (
              <div className="flex flex-col gap-2">
                {(targetsQ.data ?? []).map((target) => (
                  <div
                    key={target.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white p-3"
                  >
                    <div>
                      <div className="flex items-center gap-2 font-bold text-ink">
                        <span>{target.title}</span>
                        <Badge tone="neutral">{target.chatType}</Badge>
                        <Badge tone="primary">
                          {target.groupName ?? t('allTeacherGroups')}
                        </Badge>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        className="!min-h-8 !px-3 !text-xs"
                        disabled={testTargetMut.isPending}
                        onClick={() => testTargetMut.mutate(target.id)}
                      >
                        <Send size={13} /> {t('sendTestMessage')}
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        className="!min-h-8 !px-3 !text-xs"
                        disabled={removeTargetMut.isPending}
                        onClick={() => removeTargetMut.mutate(target.id)}
                      >
                        <Trash2 size={13} /> {t('disconnectTelegram')}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
        )}

        {/* 3. Personal Telegram DM Connection */}
        <TelegramConnectCard />
      </div>
    </Page>
  );
}
