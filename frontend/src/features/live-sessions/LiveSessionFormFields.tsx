import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, ExternalLink, Link2, Lock, Sparkles, Video } from 'lucide-react';
import {
  liveSessionsApi,
  teacherApi,
  type TeacherEntitlementsResponse,
} from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { Button, Input } from '../../components/ui';
import { getTimezoneOffsetLabel } from './time';

export type LiveSessionMode = 'auto' | 'manual';

export type LiveSessionEligibility = {
  entitlements: TeacherEntitlementsResponse | undefined;
  isLoading: boolean;
  googleMeetEnabled: boolean;
  maxMonthlyLiveSessions: number | null;
  monthlyUsed: number;
  quotaReached: boolean;
  canUseGoogleMeet: boolean;
};

export function useLiveSessionEligibility(enabled = true): LiveSessionEligibility {
  const query = useQuery({
    queryKey: ['teacher-entitlements'],
    queryFn: () => teacherApi.getEntitlements(),
    enabled,
  });

  const activePlan = query.data?.activePlan;
  const googleMeetEnabled = Boolean(activePlan?.googleMeetEnabled);
  const maxMonthlyLiveSessions = activePlan?.maxMonthlyLiveSessions ?? null;
  const monthlyUsed = query.data?.usage?.monthlyGoogleMeetSessionsCount ?? 0;
  const quotaReached =
    googleMeetEnabled &&
    maxMonthlyLiveSessions !== null &&
    monthlyUsed >= maxMonthlyLiveSessions;
  const canUseGoogleMeet = googleMeetEnabled && !quotaReached;

  return {
    entitlements: query.data,
    isLoading: query.isLoading,
    googleMeetEnabled,
    maxMonthlyLiveSessions,
    monthlyUsed,
    quotaReached,
    canUseGoogleMeet,
  };
}

export function useSuggestedLiveSlot(
  groupId: string,
  enabled: boolean,
  browserTz: string,
) {
  return useQuery({
    queryKey: ['live-session-next-slot', groupId, browserTz],
    queryFn: () => liveSessionsApi.getNextSlot(groupId, browserTz),
    enabled,
    staleTime: 0,
    gcTime: 0,
  });
}

type LiveSessionFormFieldsProps = {
  mode: LiveSessionMode;
  onModeChange: (mode: LiveSessionMode) => void;
  showModeToggle?: boolean;
  meetingUrl: string;
  onMeetingUrlChange: (val: string) => void;
  meetingUrlError?: string;
  startsAt: string;
  onStartsAtChange: (val: string) => void;
  startsAtError?: string;
  endsAt: string;
  onEndsAtChange: (val: string) => void;
  endsAtError?: string;
  autoMarkAttendance: boolean;
  onAutoMarkAttendanceChange: (checked: boolean) => void;
  browserTz: string;
  hasLinkedLesson: boolean;
  autoCreateLessonWhenBlank?: boolean;
  matchedSchedule?: boolean | null;
  slotLoading?: boolean;
  eligibility?: LiveSessionEligibility;
  onOpenUpgrade?: () => void;
};

export function LiveSessionFormFields({
  mode,
  onModeChange,
  showModeToggle = true,
  meetingUrl,
  onMeetingUrlChange,
  meetingUrlError,
  startsAt,
  onStartsAtChange,
  startsAtError,
  endsAt,
  onEndsAtChange,
  endsAtError,
  autoMarkAttendance,
  onAutoMarkAttendanceChange,
  browserTz,
  hasLinkedLesson,
  autoCreateLessonWhenBlank = false,
  matchedSchedule = null,
  slotLoading = false,
  eligibility,
  onOpenUpgrade,
}: LiveSessionFormFieldsProps) {
  const { t, lang } = useLang();
  const urlInputId = useId();

  const canUseAuto = eligibility ? eligibility.canUseGoogleMeet : false;
  const googleMeetEnabled = eligibility ? eligibility.googleMeetEnabled : false;
  const quotaReached = eligibility ? eligibility.quotaReached : false;
  const showQuota =
    googleMeetEnabled && eligibility?.maxMonthlyLiveSessions != null;
  const showLockedNotice =
    showModeToggle && mode === 'auto' && eligibility && !eligibility.isLoading && !canUseAuto;

  return (
    <div className="flex flex-col gap-3">
      {showModeToggle && (
        <div className="flex flex-col gap-2">
          <div
            role="radiogroup"
            aria-label={t('liveSessions')}
            className="grid gap-2 sm:grid-cols-2"
          >
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'auto'}
              data-testid="mode-auto-google-meet"
              onClick={() => onModeChange('auto')}
              className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-start text-sm font-semibold transition ${
                mode === 'auto'
                  ? canUseAuto
                    ? 'border-primary bg-primary-light text-primary-dark'
                    : 'border-secondary/40 bg-secondary-light text-secondary'
                  : 'border-line bg-surface text-ink-soft hover:border-primary/50 hover:text-ink'
              }`}
            >
              {canUseAuto ? (
                <Video size={16} className="shrink-0" />
              ) : (
                <Lock size={16} className="shrink-0" />
              )}
              <span className="min-w-0 leading-tight">{t('liveSessionModeAutoMeet')}</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={mode === 'manual'}
              data-testid="mode-manual-link"
              onClick={() => onModeChange('manual')}
              className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-start text-sm font-semibold transition ${
                mode === 'manual'
                  ? 'border-primary bg-primary-light text-primary-dark'
                  : 'border-line bg-surface text-ink-soft hover:border-primary/50 hover:text-ink'
              }`}
            >
              <Link2 size={16} className="shrink-0" />
              <span className="min-w-0 leading-tight">{t('liveSessionModeManual')}</span>
            </button>
          </div>

          {showQuota && eligibility && (
            <div className="flex items-center justify-between rounded-lg border border-line bg-background px-3 py-1.5 text-xs text-ink-soft">
              <span>{t('liveSessionQuotaLabel')}</span>
              <span
                data-testid="google-meet-quota-indicator"
                className="font-bold text-ink tabular-nums"
              >
                {eligibility.monthlyUsed} / {eligibility.maxMonthlyLiveSessions}
              </span>
            </div>
          )}

          {showLockedNotice && (
            <div
              data-testid="google-meet-plan-lock"
              className="flex flex-col gap-2.5 rounded-xl border border-secondary/30 bg-secondary-light/60 p-3 text-sm"
            >
              <div className="flex items-start gap-2 text-ink">
                <Lock size={16} className="mt-0.5 shrink-0 text-secondary" />
                <p className="text-xs leading-relaxed sm:text-sm">
                  {quotaReached
                    ? t('liveSessionGoogleMeetQuotaReached')
                    : t('liveSessionGoogleMeetLockedPlan')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onOpenUpgrade ? (
                  <Button
                    type="button"
                    variant="primary"
                    className="!min-h-9 !px-3 text-xs"
                    onClick={onOpenUpgrade}
                    data-testid="google-meet-upgrade-btn"
                  >
                    <Sparkles size={14} className="me-1 inline" />
                    {t('liveSessionUpgradePlan')}
                  </Button>
                ) : (
                  <a
                    href="/profile"
                    data-testid="google-meet-upgrade-link"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-bold text-white transition hover:bg-primary-dark"
                  >
                    <Sparkles size={14} />
                    {t('liveSessionUpgradePlan')}
                  </a>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  className="!min-h-9 !px-3 text-xs"
                  onClick={() => onModeChange('manual')}
                >
                  {t('liveSessionModeManual')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {mode === 'manual' && (
        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <label htmlFor={urlInputId} className="text-sm font-semibold text-ink-soft">
              {t('liveSessionUrlLabel')}
            </label>
            <a
              href="https://meet.google.com/new"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
            >
              <ExternalLink size={12} />
              {t('createGoogleMeetLink')}
            </a>
          </div>
          <Input
            id={urlInputId}
            dir="ltr"
            value={meetingUrl}
            onChange={(e) => onMeetingUrlChange(e.target.value)}
            placeholder="https://meet.google.com/abc-defg-hij"
            hint={t('liveSessionUrlHint')}
            error={meetingUrlError}
          />
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          dir="ltr"
          label={t('liveSessionStartsAt')}
          value={startsAt}
          onChange={(e) => onStartsAtChange(e.target.value)}
          error={startsAtError}
        />
        <Input
          type="datetime-local"
          dir="ltr"
          label={t('liveSessionEndsAt')}
          value={endsAt}
          onChange={(e) => onEndsAtChange(e.target.value)}
          error={endsAtError}
        />
      </div>

      <div className="flex flex-col gap-1 rounded-xl border border-line bg-background px-3 py-2 text-xs text-ink-soft">
        <div className="flex items-center gap-2">
          <Clock size={14} className="shrink-0 text-primary" />
          <span>
            {t('liveSessionTimezoneCaptured')}:{' '}
            <strong dir="ltr" className="text-ink">
              {browserTz} ({getTimezoneOffsetLabel(browserTz, lang)})
            </strong>
          </span>
        </div>
        {!slotLoading && matchedSchedule !== null && (
          <p className="ps-5 text-[11px] text-ink-soft">
            {matchedSchedule
              ? t('liveSessionAutoSlotHint')
              : t('liveSessionDefaultSlotHint')}
          </p>
        )}
      </div>

      <div className="rounded-xl border border-line bg-background p-3">
        <label className="flex cursor-pointer items-start gap-2.5">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 accent-primary"
            checked={autoMarkAttendance}
            onChange={(e) => onAutoMarkAttendanceChange(e.target.checked)}
          />
          <span className="text-sm">
            <span className="block font-semibold text-ink">
              {t('liveSessionAutoAttendance')}
            </span>
            <span className="mt-0.5 block text-xs text-ink-soft">
              {autoMarkAttendance && !hasLinkedLesson && !autoCreateLessonWhenBlank
                ? t('liveSessionAutoAttendanceNeedsLesson')
                : t('liveSessionAutoAttendanceHint')}
            </span>
          </span>
        </label>
      </div>
    </div>
  );
}
