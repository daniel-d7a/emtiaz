import { useEffect, useId, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Pencil,
  Plus,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  liveSessionsApi,
  type CreateLiveSessionDto,
  type LiveSessionDto,
  type UpdateLiveSessionDto,
} from '../../lib/api';
import { pacingQuery } from '../../lib/queries';
import { formatDateTime, useLang } from '../../lib/i18n';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorBox,
  Input,
  Select,
  Sheet,
  Skeleton,
} from '../../components/ui';
import {
  areTimezonesDifferent,
  defaultSessionWindowLocal,
  formatDateTimeInZone,
  formatSessionCountdown,
  formatTimeInZone,
  getBrowserTimezone,
  getLiveSessionStatus,
  getTimezoneOffsetLabel,
  isGoogleMeetUrl,
  isValidHttpsUrl,
  localInputToUtcIso,
  toDateTimeLocalInput,
} from './time';

type FormValues = {
  title: string;
  meetingUrl: string;
  startsAt: string;
  endsAt: string;
  lessonId: string;
  autoMarkAttendance: boolean;
};

export function TeacherLiveSessionsTab({ groupId }: { groupId: string }) {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const urlInputId = useId();

  const pacing = useQuery(pacingQuery(groupId));
  const sessionsQuery = useQuery({
    queryKey: ['teacher-live-sessions', groupId],
    queryFn: () => liveSessionsApi.listGroupSessions(groupId),
  });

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

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-light text-primary-dark">
            <Video size={20} />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold">{t('liveSessions')}</h2>
              <Badge tone="primary" className="tabular-nums">
                {sortedSessions.length}
              </Badge>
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
            const isMeet = isGoogleMeetUrl(session.meetingUrl);
            const safeUrl = isValidHttpsUrl(session.meetingUrl);
            const tzDiffers = areTimezonesDifferent(browserTz, session.teacherTimezone);

            return (
              <Card key={session.id} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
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
                      {isMeet && <Badge tone="primary">{t('googleMeetBadge')}</Badge>}
                      {session.autoMarkAttendance && session.lessonId && (
                        <Badge tone="neutral">
                          <CheckCircle2 size={12} className="me-1" />
                          {t('autoAttendanceBadge')}
                        </Badge>
                      )}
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
                    </div>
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

function LiveSessionFormDialog({
  open,
  onOpenChange,
  groupId,
  session,
  lessons,
  browserTz,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  session: LiveSessionDto | null;
  lessons: Array<{ id: string; title: string }>;
  browserTz: string;
}) {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const urlInputId = useId();

  const schema = useMemo(
    () =>
      z
        .object({
          title: z
            .string()
            .trim()
            .min(1, t('liveSessionTitleRequired'))
            .max(200),
          meetingUrl: z
            .string()
            .trim()
            .refine((val) => isValidHttpsUrl(val), {
              message: t('liveSessionUrlInvalid'),
            }),
          startsAt: z.string().min(1, t('liveSessionStartRequired')),
          endsAt: z.string().min(1, t('liveSessionEndRequired')),
          lessonId: z.string(),
          autoMarkAttendance: z.boolean(),
        })
        .refine(
          (data) => {
            const s = localInputToUtcIso(data.startsAt);
            const e = localInputToUtcIso(data.endsAt);
            if (!s || !e) return false;
            return new Date(e).getTime() > new Date(s).getTime();
          },
          {
            message: t('liveSessionEndAfterStart'),
            path: ['endsAt'],
          },
        ),
    [t],
  );

  const defaults = useMemo<FormValues>(() => {
    if (session) {
      return {
        title: session.title,
        meetingUrl: session.meetingUrl,
        startsAt: toDateTimeLocalInput(session.startsAt),
        endsAt: toDateTimeLocalInput(session.endsAt),
        lessonId: session.lessonId ?? '',
        autoMarkAttendance: session.autoMarkAttendance,
      };
    }
    const win = defaultSessionWindowLocal();
    return {
      title: '',
      meetingUrl: '',
      startsAt: win.startsAt,
      endsAt: win.endsAt,
      lessonId: '',
      autoMarkAttendance: true,
    };
  }, [session, open]);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaults,
  });

  useEffect(() => {
    if (open) {
      reset(defaults);
    }
  }, [open, defaults, reset]);

  const saveMutation = useMutation({
    mutationFn: async (values: FormValues) => {
      const startsAtIso = localInputToUtcIso(values.startsAt);
      const endsAtIso = localInputToUtcIso(values.endsAt);
      if (!startsAtIso || !endsAtIso) {
        throw new Error(t('liveSessionEndAfterStart'));
      }
      if (session) {
        const dto: UpdateLiveSessionDto = {
          title: values.title.trim(),
          meetingUrl: values.meetingUrl.trim(),
          startsAt: startsAtIso,
          endsAt: endsAtIso,
          lessonId: values.lessonId || null,
          teacherTimezone: browserTz,
          autoMarkAttendance: values.autoMarkAttendance,
        };
        return liveSessionsApi.updateSession(session.id, dto);
      }
      const dto: CreateLiveSessionDto = {
        title: values.title.trim(),
        meetingUrl: values.meetingUrl.trim(),
        startsAt: startsAtIso,
        endsAt: endsAtIso,
        lessonId: values.lessonId || null,
        teacherTimezone: browserTz,
        autoMarkAttendance: values.autoMarkAttendance,
      };
      return liveSessionsApi.createSession(groupId, dto);
    },
    onSuccess: () => {
      toast.success(session ? t('liveSessionUpdated') : t('liveSessionCreated'));
      void qc.invalidateQueries({ queryKey: ['teacher-live-sessions', groupId] });
      void qc.invalidateQueries({ queryKey: ['student-live-sessions'] });
      onOpenChange(false);
    },
  });

  const watchedLessonId = watch('lessonId');
  const watchedAutoMark = watch('autoMarkAttendance');

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={session ? t('editLiveSession') : t('scheduleLiveSession')}
    >
      <form
        onSubmit={handleSubmit((values) => saveMutation.mutate(values))}
        className="flex flex-col gap-4"
        noValidate
      >
        <Input
          label={t('liveSessionTitleLabel')}
          placeholder={t('liveSessionTitlePlaceholder')}
          error={errors.title?.message}
          {...register('title')}
        />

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
            placeholder="https://meet.google.com/abc-defg-hij"
            hint={t('liveSessionUrlHint')}
            error={errors.meetingUrl?.message}
            {...register('meetingUrl')}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            type="datetime-local"
            dir="ltr"
            label={t('liveSessionStartsAt')}
            error={errors.startsAt?.message}
            {...register('startsAt')}
          />
          <Input
            type="datetime-local"
            dir="ltr"
            label={t('liveSessionEndsAt')}
            error={errors.endsAt?.message}
            {...register('endsAt')}
          />
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-line bg-background px-3 py-2 text-xs text-ink-soft">
          <Clock size={14} className="shrink-0 text-primary" />
          <span>
            {t('liveSessionTimezoneCaptured')}:{' '}
            <strong dir="ltr" className="text-ink">
              {browserTz} ({getTimezoneOffsetLabel(browserTz, lang)})
            </strong>
          </span>
        </div>

        <Select label={t('liveSessionLinkedLesson')} {...register('lessonId')}>
          <option value="">{t('liveSessionNoLinkedLesson')}</option>
          {lessons.map((lesson) => (
            <option key={lesson.id} value={lesson.id}>
              {lesson.title}
            </option>
          ))}
        </Select>

        <div className="rounded-xl border border-line bg-background p-3">
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-primary"
              {...register('autoMarkAttendance')}
            />
            <span className="text-sm">
              <span className="block font-semibold text-ink">
                {t('liveSessionAutoAttendance')}
              </span>
              <span className="mt-0.5 block text-xs text-ink-soft">
                {watchedAutoMark && !watchedLessonId
                  ? t('liveSessionAutoAttendanceNeedsLesson')
                  : t('liveSessionAutoAttendanceHint')}
              </span>
            </span>
          </label>
        </div>

        {saveMutation.error && <ErrorBox error={saveMutation.error} />}

        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
          >
            {t('cancel')}
          </Button>
          <Button type="submit" disabled={saveMutation.isPending}>
            {t('save')}
          </Button>
        </div>
      </form>
    </Dialog>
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
