import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { liveSessionsApi, type StudentLiveSessionDto } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { Badge, Button, Card, ErrorBox, Skeleton } from '../../components/ui';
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

export function StudentLiveSessionsCard({
  groupId,
  studentTimezone,
}: {
  groupId?: string;
  studentTimezone?: string;
}) {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const [now, setNow] = useState(() => new Date());
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [attendanceMarkedMap, setAttendanceMarkedMap] = useState<Record<string, boolean>>({});
  const [fallbackLinks, setFallbackLinks] = useState<Record<string, string>>({});

  const localTz = useMemo(
    () => studentTimezone?.trim() || getBrowserTimezone(),
    [studentTimezone],
  );

  const sessionsQuery = useQuery({
    queryKey: ['student-live-sessions', groupId ?? 'all'],
    queryFn: () => liveSessionsApi.listStudentSessions(groupId),
  });

  const activeSessions = useMemo(() => {
    const items = sessionsQuery.data ?? [];
    return items.filter(
      (s) => getLiveSessionStatus(s.startsAt, s.endsAt, now) !== 'ended',
    );
  }, [sessionsQuery.data, now]);

  useEffect(() => {
    if (activeSessions.length === 0) return;
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeSessions.length]);

  const joinMutation = useMutation({
    mutationFn: (sessionId: string) => liveSessionsApi.joinSession(sessionId),
    onMutate: (sessionId) => {
      setJoiningId(sessionId);
    },
    onSuccess: (res, sessionId) => {
      if (res.attendanceMarked) {
        setAttendanceMarkedMap((prev) => ({ ...prev, [sessionId]: true }));
        toast.success(t('liveSessionJoinedAttendanceMarked'));
      } else {
        toast.success(t('liveSessionJoined'));
      }
      void qc.invalidateQueries({ queryKey: ['student-live-sessions'] });

      if (isValidHttpsUrl(res.meetingUrl)) {
        const opened = window.open(res.meetingUrl, '_blank', 'noopener,noreferrer');
        if (!opened) {
          setFallbackLinks((prev) => ({ ...prev, [sessionId]: res.meetingUrl }));
        }
      }
    },
    onSettled: () => {
      setJoiningId(null);
    },
  });

  if (sessionsQuery.isLoading) {
    return (
      <section className="mb-6" aria-busy="true">
        <Skeleton className="mb-3 h-6 w-48" />
        <Skeleton className="h-32 w-full" />
      </section>
    );
  }

  if (sessionsQuery.error) {
    return (
      <section className="mb-6">
        <ErrorBox error={sessionsQuery.error} />
      </section>
    );
  }

  if (activeSessions.length === 0) {
    return null;
  }

  return (
    <section className="mb-6" data-testid="student-live-sessions-section">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
          <Video size={18} className="text-primary" />
          {t('upcomingLiveSessions')}
        </h2>
        <Badge tone="primary" className="tabular-nums">
          {activeSessions.length}
        </Badge>
      </div>

      {joinMutation.error && (
        <div className="mb-3">
          <ErrorBox error={joinMutation.error} />
        </div>
      )}

      <div className="flex flex-col gap-3">
        {activeSessions.map((session) => (
          <StudentLiveSessionRow
            key={session.id}
            session={session}
            now={now}
            localTz={localTz}
            showGroupContext={!groupId}
            isJoining={joiningId === session.id && joinMutation.isPending}
            attendanceMarked={Boolean(attendanceMarkedMap[session.id])}
            fallbackUrl={fallbackLinks[session.id]}
            onJoin={() => joinMutation.mutate(session.id)}
          />
        ))}
      </div>
    </section>
  );
}

function StudentLiveSessionRow({
  session,
  now,
  localTz,
  showGroupContext,
  isJoining,
  attendanceMarked,
  fallbackUrl,
  onJoin,
}: {
  session: StudentLiveSessionDto;
  now: Date;
  localTz: string;
  showGroupContext: boolean;
  isJoining: boolean;
  attendanceMarked: boolean;
  fallbackUrl?: string;
  onJoin: () => void;
}) {
  const { t, lang } = useLang();
  const status = getLiveSessionStatus(session.startsAt, session.endsAt, now);
  const countdown = formatSessionCountdown(session.startsAt, session.endsAt, lang, now);
  const startDate = new Date(session.startsAt);
  const tzDiffers = areTimezonesDifferent(localTz, session.teacherTimezone);
  const isMeet = isGoogleMeetUrl(session.meetingUrl);
  const isLive = status === 'live';

  return (
    <Card
      className={isLive ? 'border-primary bg-primary-light/15' : ''}
      data-testid={`student-live-session-${session.id}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <Badge tone={isLive ? 'secondary' : 'primary'}>
              {isLive && (
                <span
                  aria-hidden="true"
                  className="me-1.5 inline-block h-2 w-2 rounded-full bg-secondary motion-safe:animate-pulse"
                />
              )}
              {isLive ? t('liveSessionStatusLive') : t('liveSessionStatusUpcoming')}
            </Badge>
            <Badge tone="neutral" className="tabular-nums" data-testid="live-session-countdown">
              <Clock size={12} className="me-1" />
              {countdown}
            </Badge>
            {isMeet && <Badge tone="primary">{t('googleMeetBadge')}</Badge>}
            {(session.joinedAt || attendanceMarked) && (
              <Badge tone="primary">
                <CheckCircle2 size={12} className="me-1" />
                {t('liveSessionJoinedBadge')}
              </Badge>
            )}
          </div>

          <h3 className="text-lg font-bold text-ink">{session.title}</h3>

          {showGroupContext && (
            <p className="mt-0.5 text-sm text-ink-soft">
              {session.courseTitle} · {session.groupName} · {session.teacherName}
            </p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <CalendarClock size={15} className="shrink-0 text-primary" />
              <span>
                {formatDateTimeInZone(session.startsAt, lang, localTz)} –{' '}
                {formatTimeInZone(session.endsAt, lang, localTz)}
              </span>
              <span className="text-xs font-normal text-ink-soft">
                ({t('yourLocalTime')}:{' '}
                <span dir="ltr">
                  {localTz} · {getTimezoneOffsetLabel(localTz, lang, startDate)}
                </span>
                )
              </span>
            </span>

            {session.lessonTitle && (
              <span className="inline-flex items-center gap-1.5 text-ink-soft">
                <BookOpen size={15} className="shrink-0 text-primary" />
                <span>{session.lessonTitle}</span>
              </span>
            )}
          </div>

          {tzDiffers && (
            <div
              data-testid="dual-timezone-hint"
              className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-background px-3 py-1.5 text-xs text-ink-soft"
            >
              <Globe size={13} className="shrink-0 text-primary" />
              <span>
                {t('teacherTimezoneNote')} (
                <span dir="ltr" className="font-semibold text-ink">
                  {session.teacherTimezone} ·{' '}
                  {getTimezoneOffsetLabel(session.teacherTimezone, lang, startDate)}
                </span>
                ):{' '}
                <strong className="text-ink">
                  {formatDateTimeInZone(session.startsAt, lang, session.teacherTimezone)}
                </strong>
              </span>
            </div>
          )}

          {attendanceMarked && (
            <p
              data-testid="attendance-marked-feedback"
              className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-primary-dark"
            >
              <CheckCircle2 size={14} className="shrink-0" />
              {t('liveSessionJoinedAttendanceMarked')}
            </p>
          )}

          {fallbackUrl && isValidHttpsUrl(fallbackUrl) && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
              <span>{t('liveSessionPopupBlocked')}</span>
              <a
                href={fallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-primary underline"
              >
                {t('openLinkManually')}
              </a>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center">
          <Button
            onClick={onJoin}
            disabled={isJoining}
            data-testid={`join-live-session-${session.id}`}
          >
            <ExternalLink size={16} className="inline me-1.5" />
            {session.joinedAt ? t('rejoinLiveSession') : t('joinLiveSession')}
          </Button>
        </div>
      </div>
    </Card>
  );
}
