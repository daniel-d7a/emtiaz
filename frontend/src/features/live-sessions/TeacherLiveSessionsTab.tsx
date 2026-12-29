import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Film,
  Link2,
  Pencil,
  Plus,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { liveSessionsApi, type LiveSessionDto } from '../../lib/api';
import { pacingQuery } from '../../lib/queries';
import { formatDateTime, useLang } from '../../lib/i18n';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorBox,
  Sheet,
  Skeleton,
} from '../../components/ui';
import { LiveSessionFormDialog } from './LiveSessionFormDialog';
import { useLiveSessionEligibility } from './LiveSessionFormFields';
import {
  areTimezonesDifferent,
  formatDateTimeInZone,
  formatSessionCountdown,
  formatTimeInZone,
  getBrowserTimezone,
  getLiveSessionStatus,
  getTimezoneOffsetLabel,
  isGoogleMeetUrl,
  isValidHttpsUrl,
} from './time';

export function TeacherLiveSessionsTab({ groupId }: { groupId: string }) {
  const { t, lang } = useLang();
  const qc = useQueryClient();

  const pacing = useQuery(pacingQuery(groupId));
  const sessionsQuery = useQuery({
    queryKey: ['teacher-live-sessions', groupId],
    queryFn: () => liveSessionsApi.listGroupSessions(groupId),
  });
  const eligibility = useLiveSessionEligibility(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<LiveSessionDto | null>(null);
  const [deletingSession, setDeletingSession] = useState<LiveSessionDto | null>(null);
  const [joinsSession, setJoinsSession] = useState<LiveSessionDto | null>(null);

  const browserTz = useMemo(() => getBrowserTimezone(), []);

  const deleteMutation = useMutation({
    mutationFn: (sessionId: string) => liveSessionsApi.deleteSession(sessionId),
    onSuccess: () => {
      toast.success(t('liveSessionDeleted'));
      void qc.invalidateQueries({ queryKey: ['teacher-live-sessions', groupId] });
      void qc.invalidateQueries({ queryKey: ['student-live-sessions'] });
      void qc.invalidateQueries({ queryKey: ['teacher-entitlements'] });
    },
    onError: (err) => toast.error((err as Error).message || t('errorOccurred')),
  });

  const sortedSessions = useMemo(() => {
    const list = sessionsQuery.data ?? [];
    const now = new Date();
    const rank = { live: 0, upcoming: 1, ended: 2 } as const;
    return [...list].sort((a, b) => {
      const sa = getLiveSessionStatus(a.startsAt, a.endsAt, now);
      const sb = getLiveSessionStatus(b.startsAt, b.endsAt, now);
      if (rank[sa] !== rank[sb]) return rank[sa] - rank[sb];
      if (sa === 'ended') {
        return new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime();
      }
      return new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
    });
  }, [sessionsQuery.data]);

  const copyLink = (url: string) => {
    navigator.clipboard.writeText(url).then(
      () => toast.success(t('copied')),
      () => toast.error(t('copyFailed')),
    );
  };

  const openCreate = () => {
    setEditingSession(null);
    setFormOpen(true);
  };

  const openEdit = (session: LiveSessionDto) => {
    setEditingSession(session);
    setFormOpen(true);
  };

  if (sessionsQuery.isLoading) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (sessionsQuery.error) {
    return <ErrorBox error={sessionsQuery.error} />;
  }

  const showHeaderQuota =
    eligibility.googleMeetEnabled && eligibility.maxMonthlyLiveSessions !== null;

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-light text-primary-dark">
            <Video size={20} />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold">{t('liveSessions')}</h2>
              <Badge tone="primary" className="tabular-nums">
                {sortedSessions.length}
              </Badge>
              {showHeaderQuota && (
                <Badge
                  tone={eligibility.quotaReached ? 'secondary' : 'neutral'}
                  className="tabular-nums"
                >
                  <span data-testid="live-sessions-quota-badge">
                    {eligibility.monthlyUsed} / {eligibility.maxMonthlyLiveSessions}
                  </span>
                </Badge>
              )}
            </div>
            <p className="text-xs text-ink-soft">
              {t('liveSessionTimezoneCaptured')}:{' '}
              <span dir="ltr" className="font-semibold text-ink">
                {browserTz} ({getTimezoneOffsetLabel(browserTz, lang)})
              </span>
            </p>
          </div>
        </div>
        <Button onClick={openCreate} data-testid="schedule-live-session-btn">
          <Plus className="inline me-1" size={18} />
          {t('scheduleLiveSession')}
        </Button>
      </Card>

      {sortedSessions.length === 0 ? (
        <EmptyState
          icon={Video}
          title={t('noLiveSessionsTitle')}
          description={t('noLiveSessionsHint')}
          action={
            <Button onClick={openCreate}>
              <Plus className="inline me-1" size={18} />
              {t('scheduleLiveSession')}
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          {sortedSessions.map((session) => {
            const status = getLiveSessionStatus(session.startsAt, session.endsAt);
            const countdown = formatSessionCountdown(session.startsAt, session.endsAt, lang);
            const isAutoMeet = session.source === 'google_calendar';
            const isMeet = isAutoMeet || isGoogleMeetUrl(session.meetingUrl);
            const safeUrl = isValidHttpsUrl(session.meetingUrl);
            const tzDiffers = areTimezonesDifferent(browserTz, session.teacherTimezone);

            return (
              <Card key={session.id} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {/* Pill restraint: max 2 full-radius badges per card header (lifecycle + source) */}
                    <div className="mb-1.5 flex flex-wrap items-center gap-2">
                      <Badge
                        tone={
                          status === 'live'
                            ? 'secondary'
                            : status === 'upcoming'
                              ? 'primary'
                              : 'neutral'
                        }
                      >
                        {status === 'live'
                          ? t('liveSessionStatusLive')
                          : status === 'upcoming'
                            ? t('liveSessionStatusUpcoming')
                            : t('liveSessionStatusEnded')}
                      </Badge>
                      <Badge tone={isAutoMeet ? 'primary' : 'neutral'}>
                        {isAutoMeet ? (
                          <span data-testid={`session-source-${session.id}`}>
                            {t('liveSessionSourceAuto')}
                          </span>
                        ) : (
                          <span
                            data-testid={`session-source-${session.id}`}
                            className="inline-flex items-center gap-1"
                          >
                            {isMeet ? t('googleMeetBadge') : (
                              <>
                                <Link2 size={11} />
                                {t('liveSessionSourceManual')}
                              </>
                            )}
                          </span>
                        )}
                      </Badge>
                      {status !== 'ended' && (
                        <span className="text-xs font-semibold text-ink-soft tabular-nums">
                          {countdown}
                        </span>
                      )}
                    </div>

                    <h3 className="text-lg font-bold text-ink">{session.title}</h3>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-soft">
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarClock size={15} className="shrink-0 text-primary" />
                        <span>
                          {formatDateTimeInZone(session.startsAt, lang, browserTz)} –{' '}
                          {formatTimeInZone(session.endsAt, lang, browserTz)}
                        </span>
                      </span>
                      {session.lessonTitle && (
                        <span className="inline-flex items-center gap-1.5">
                          <BookOpen size={15} className="shrink-0 text-primary" />
                          <span>{session.lessonTitle}</span>
                        </span>
                      )}
                      {session.autoMarkAttendance && session.lessonId && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink-soft">
                          <CheckCircle2 size={13} className="shrink-0 text-primary" />
                          <span>{t('autoAttendanceBadge')}</span>
                        </span>
                      )}
                    </div>

                    <SessionSyncMetadata session={session} browserTz={browserTz} />

                    {tzDiffers && (
                      <p className="mt-1 text-xs text-ink-soft">
                        {t('teacherTimezoneNote')} (
                        <span dir="ltr">
                          {session.teacherTimezone} ·{' '}
                          {getTimezoneOffsetLabel(
                            session.teacherTimezone,
                            lang,
                            new Date(session.startsAt),
                          )}
                        </span>
                        ): {formatDateTimeInZone(session.startsAt, lang, session.teacherTimezone)}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="ghost"
                      className="!min-h-10 !px-3 text-sm"
                      onClick={() => setJoinsSession(session)}
                    >
                      <Users size={15} className="inline me-1.5" />
                      <span className="tabular-nums">{session.joinCount}</span>{' '}
                      {t('joinedCountLabel')}
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="ghost"
                      className="!min-h-10 !px-3 text-sm"
                      onClick={() => copyLink(session.meetingUrl)}
                    >
                      <Copy size={15} className="inline me-1.5" />
                      {t('copyMeetingLink')}
                    </Button>
                    {safeUrl && (
                      <a
                        href={session.meetingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-primary-dark"
                      >
                        <ExternalLink size={15} />
                        {t('openMeetingLink')}
                      </a>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="ghost"
                      className="!min-h-10 !px-3 text-sm"
                      onClick={() => openEdit(session)}
                    >
                      <Pencil size={15} className="inline me-1.5" />
                      {t('edit')}
                    </Button>
                    <Button
                      variant="ghost"
                      className="!min-h-10 !px-3 text-sm text-danger hover:border-danger"
                      onClick={() => setDeletingSession(session)}
                      disabled={deleteMutation.isPending}
                    >
                      <Trash2 size={15} className="inline me-1.5" />
                      {t('delete')}
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <LiveSessionFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditingSession(null);
        }}
        groupId={groupId}
        session={editingSession}
        lessons={pacing.data?.lessons ?? []}
        browserTz={browserTz}
      />

      <ConfirmDialog
        open={Boolean(deletingSession)}
        onOpenChange={(open) => {
          if (!open) setDeletingSession(null);
        }}
        title={t('deleteLiveSession')}
        description={t('deleteLiveSessionConfirm')}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        destructive
        onConfirm={() => {
          if (deletingSession) deleteMutation.mutate(deletingSession.id);
        }}
      />

      <JoinLogSheet
        session={joinsSession}
        onClose={() => setJoinsSession(null)}
      />
    </div>
  );
}

function SessionSyncMetadata({
  session,
  browserTz,
}: {
  session: LiveSessionDto;
  browserTz: string;
}) {
  const { t, lang } = useLang();
  const hasCohost = session.cohostStatus !== 'NOT_APPLICABLE';
  const hasRecording = session.recordingSyncStatus !== 'NOT_APPLICABLE';

  if (!hasCohost && !hasRecording) return null;

  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
      {hasCohost && (
        <span
          data-testid={`cohost-status-${session.id}`}
          title={
            session.cohostStatus === 'MANUAL_REQUIRED'
              ? t('liveSessionCohostManualRequiredHint')
              : undefined
          }
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 font-semibold ${
            session.cohostStatus === 'ASSIGNED'
              ? 'border-primary/20 bg-primary-light/60 text-primary-dark'
              : session.cohostStatus === 'MANUAL_REQUIRED'
                ? 'border-secondary/30 bg-secondary-light/70 text-secondary'
                : 'border-danger/30 bg-danger-light text-danger'
          }`}
        >
          {session.cohostStatus === 'ASSIGNED' ? (
            <CheckCircle2 size={13} className="shrink-0" />
          ) : (
            <AlertCircle size={13} className="shrink-0" />
          )}
          <span>
            {session.cohostStatus === 'ASSIGNED'
              ? t('liveSessionCohostAssigned')
              : session.cohostStatus === 'MANUAL_REQUIRED'
                ? t('liveSessionCohostManualRequired')
                : t('liveSessionCohostFailed')}
          </span>
        </span>
      )}

      {hasRecording && (
        <span
          data-testid={`recording-status-${session.id}`}
          className={`inline-flex flex-wrap items-center gap-1.5 rounded-lg border px-2 py-1 font-semibold ${
            session.recordingSyncStatus === 'SYNCED'
              ? 'border-primary/20 bg-primary-light/60 text-primary-dark'
              : session.recordingSyncStatus === 'PENDING'
                ? 'border-line bg-background text-ink-soft'
                : session.recordingSyncStatus === 'NOT_FOUND'
                  ? 'border-secondary/30 bg-secondary-light/70 text-secondary'
                  : 'border-danger/30 bg-danger-light text-danger'
          }`}
        >
          {session.recordingSyncStatus === 'SYNCED' ? (
            <Film size={13} className="shrink-0" />
          ) : session.recordingSyncStatus === 'PENDING' ? (
            <Clock size={13} className="shrink-0" />
          ) : (
            <AlertCircle size={13} className="shrink-0" />
          )}
          <span>
            {session.recordingSyncStatus === 'PENDING'
              ? t('recordingStatusPending')
              : session.recordingSyncStatus === 'SYNCED'
                ? t('recordingStatusSynced')
                : session.recordingSyncStatus === 'NOT_FOUND'
                  ? t('recordingStatusNotFound')
                  : t('recordingStatusFailed')}
          </span>
          {session.recordingSyncStatus === 'PENDING' && session.recordingSyncNextAt && (
            <span className="font-normal opacity-80">
              · {t('recordingStatusNextCheck')}:{' '}
              {formatDateTimeInZone(session.recordingSyncNextAt, lang, browserTz)}
            </span>
          )}
        </span>
      )}

      {session.cohostStatus === 'MANUAL_REQUIRED' && (
        <p className="w-full text-[11px] leading-relaxed text-ink-soft">
          {t('liveSessionCohostManualRequiredHint')}
        </p>
      )}
    </div>
  );
}

function JoinLogSheet({
  session,
  onClose,
}: {
  session: LiveSessionDto | null;
  onClose: () => void;
}) {
  const { t, lang } = useLang();

  const joinsQuery = useQuery({
    queryKey: ['teacher-live-session-joins', session?.id],
    queryFn: () => liveSessionsApi.getSessionJoins(session!.id),
    enabled: Boolean(session),
  });

  return (
    <Sheet
      open={Boolean(session)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={session ? `${t('joinLogTitle')} — ${session.title}` : t('joinLogTitle')}
      closeLabel={t('close')}
      className="w-full sm:w-[440px]"
    >
      {joinsQuery.isLoading ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : joinsQuery.error ? (
        <ErrorBox error={joinsQuery.error} />
      ) : !joinsQuery.data || joinsQuery.data.joins.length === 0 ? (
        <EmptyState icon={Users} title={t('noJoinsYet')} />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs text-ink-soft">
            <span>{t('studentColumn')}</span>
            <span className="tabular-nums font-bold text-primary">
              {joinsQuery.data.joins.length} {t('joinedCountLabel')}
            </span>
          </div>
          <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-surface">
            {joinsQuery.data.joins.map((j) => (
              <li
                key={j.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{j.studentName}</p>
                  {j.studentPhone && (
                    <p dir="ltr" className="text-xs text-ink-soft tabular-nums">
                      {j.studentPhone}
                    </p>
                  )}
                </div>
                <span className="text-xs text-ink-soft">
                  {formatDateTime(j.joinedAt, lang)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  );
}
