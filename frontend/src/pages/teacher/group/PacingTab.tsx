import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  Copy,
  Eye,
  EyeOff,
  Link2,
  Lock,
  NotebookPen,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
  Unlock,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import type { Attachment } from '../../../../../shared/api';
import {
  api,
  liveSessionsApi,
  teacherApi,
  type LiveSessionDto,
  type PacingLesson,
  type Session,
} from '../../../lib/api';
import { pacingQuery } from '../../../lib/queries';
import { useLang } from '../../../lib/i18n';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  ErrorBox,
  InfoHint,
  Input,
  Loading,
  Select,
} from '../../../components/ui';
import { TeacherPlansModal } from '../../../components/TeacherPlansModal';
import {
  LiveSessionFormDialog,
  LiveSessionFormFields,
  defaultSessionWindowLocal,
  formatDateTimeInZone,
  getBrowserTimezone,
  getLiveSessionStatus,
  isValidHttpsUrl,
  localInputToUtcIso,
  toDateTimeLocalInput,
  useLiveSessionEligibility,
  useSuggestedLiveSlot,
} from '../../../features/live-sessions';
import type { LiveSessionMode } from '../../../features/live-sessions/LiveSessionFormFields';
import { HomeworkPacingSection, HomeworkSubmissionsDialog } from '../HomeworkGrading';
import { LessonMaterials } from '../curriculum/LessonMaterials';
import { copyToClipboard } from './shared';

type CreateExtraVars = {
  title: string;
  content: string;
  moduleId: string;
  scheduleLive: boolean;
  liveMode: LiveSessionMode;
  liveMeetingUrl: string;
  liveStartsAt: string;
  liveEndsAt: string;
  liveAutoAttendance: boolean;
};

export function PacingTab({ groupId }: { groupId: string }) {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const browserTz = useMemo(() => getBrowserTimezone(), []);

  const [selectedHomework, setSelectedHomework] = useState<{ id: string; title: string; maxScore: number } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newModuleId, setNewModuleId] = useState('');
  const [scheduleLive, setScheduleLive] = useState(false);
  const [liveMode, setLiveMode] = useState<LiveSessionMode>('manual');
  const [liveMeetingUrl, setLiveMeetingUrl] = useState('');
  const [liveStartsAt, setLiveStartsAt] = useState('');
  const [liveEndsAt, setLiveEndsAt] = useState('');
  const [liveAutoAttendance, setLiveAutoAttendance] = useState(true);
  const [liveErrors, setLiveErrors] = useState<{
    meetingUrl?: string;
    startsAt?: string;
    endsAt?: string;
  }>({});
  const [plansModalOpen, setPlansModalOpen] = useState(false);

  const slotAppliedRef = useRef(false);
  const userTouchedModeRef = useRef(false);
  const userEditedDatesRef = useRef(false);

  const [editingLesson, setEditingLesson] = useState<PacingLesson | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editModuleId, setEditModuleId] = useState('');
  const [deletingLesson, setDeletingLesson] = useState<PacingLesson | null>(null);
  const [materialsLessonId, setMaterialsLessonId] = useState<string | null>(null);

  const [sessionDialogOpen, setSessionDialogOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<LiveSessionDto | null>(null);
  const [initialLessonId, setInitialLessonId] = useState('');
  const [initialSessionTitle, setInitialSessionTitle] = useState('');

  const { data, isLoading, error } = useQuery(pacingQuery(groupId));
  const sessionsQuery = useQuery({
    queryKey: ['teacher-live-sessions', groupId],
    queryFn: () => liveSessionsApi.listGroupSessions(groupId),
  });
  const eligibility = useLiveSessionEligibility(createOpen && scheduleLive);
  const nextSlotQuery = useSuggestedLiveSlot(groupId, createOpen && scheduleLive, browserTz);
  const sessionQuery = useQuery<Session>({
    queryKey: ['session'],
    queryFn: () => api<Session>('/api/auth/get-session'),
    enabled: createOpen && scheduleLive,
  });

  useEffect(() => {
    if (!createOpen || !scheduleLive || userTouchedModeRef.current || eligibility.isLoading) {
      return;
    }
    setLiveMode(eligibility.canUseGoogleMeet ? 'auto' : 'manual');
  }, [createOpen, scheduleLive, eligibility.isLoading, eligibility.canUseGoogleMeet]);

  useEffect(() => {
    if (
      !createOpen ||
      !scheduleLive ||
      slotAppliedRef.current ||
      userEditedDatesRef.current ||
      !nextSlotQuery.data
    ) {
      return;
    }
    slotAppliedRef.current = true;
    setLiveStartsAt(toDateTimeLocalInput(nextSlotQuery.data.startsAt));
    setLiveEndsAt(toDateTimeLocalInput(nextSlotQuery.data.endsAt));
  }, [createOpen, scheduleLive, nextSlotQuery.data]);

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['pacing', groupId] });
    void qc.invalidateQueries({ queryKey: ['teacher-live-sessions', groupId] });
    void qc.invalidateQueries({ queryKey: ['teacher-entitlements'] });
    void qc.invalidateQueries({ queryKey: ['student-live-sessions'] });
  };

  const setAccess = useMutation({
    mutationFn: ({ lessonId, ...body }: { lessonId: string; isUnlocked?: boolean; isHidden?: boolean }) =>
      api(`/api/teacher/groups/${groupId}/lessons/${lessonId}/access`, { body }),
    onSuccess: () => {
      toast.success(t('saved'));
      void qc.invalidateQueries({ queryKey: ['pacing', groupId] });
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });
  const setQuizHidden = useMutation({
    mutationFn: ({ quizId, isHidden }: { quizId: string; isHidden: boolean }) =>
      api(`/api/teacher/groups/${groupId}/quizzes/${quizId}/visibility`, { body: { isHidden } }),
    onSuccess: () => {
      toast.success(t('saved'));
      void qc.invalidateQueries({ queryKey: ['pacing', groupId] });
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });
  const flipAll = useMutation({
    mutationFn: (isUnlocked: boolean) =>
      Promise.all(
        (data?.lessons ?? [])
          .filter((lesson) => lesson.unlocked !== isUnlocked)
          .map((lesson) =>
            api(`/api/teacher/groups/${groupId}/lessons/${lesson.id}/access`, {
              body: { isUnlocked },
            }),
          ),
      ),
    onSuccess: () => {
      toast.success(t('saved'));
      void qc.invalidateQueries({ queryKey: ['pacing', groupId] });
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  const createExtra = useMutation({
    mutationFn: async (vars: CreateExtraVars): Promise<{ notesSaveFailed: boolean }> => {
      if (!vars.scheduleLive) {
        await teacherApi.createGroupLesson(groupId, {
          title: vars.title,
          content: vars.content || undefined,
          moduleId: vars.moduleId || undefined,
        });
        return { notesSaveFailed: false };
      }

      const startsAtIso = localInputToUtcIso(vars.liveStartsAt);
      const endsAtIso = localInputToUtcIso(vars.liveEndsAt);
      if (!startsAtIso || !endsAtIso) {
        throw new Error(t('liveSessionEndAfterStart'));
      }

      // Create the extra lesson + live session atomically so there's zero orphan lesson if Google Meet fails.
      const created = await liveSessionsApi.createSession(groupId, {
        title: vars.title,
        createLessonTitle: vars.title,
        moduleId: vars.moduleId || null,
        ...(vars.liveMode === 'auto'
          ? { createGoogleMeet: true }
          : { meetingUrl: vars.liveMeetingUrl }),
        startsAt: startsAtIso,
        endsAt: endsAtIso,
        teacherTimezone: browserTz,
        autoMarkAttendance: vars.liveAutoAttendance,
      });

      let notesSaveFailed = false;
      if (vars.content && created.lessonId) {
        try {
          await teacherApi.updateGroupLesson(groupId, created.lessonId, {
            content: vars.content,
          });
        } catch {
          notesSaveFailed = true;
        }
      }
      return { notesSaveFailed };
    },
    onSuccess: (result, vars) => {
      if (result.notesSaveFailed) {
        toast.warning(t('extraLessonNotesSaveFailed'));
      } else {
        toast.success(vars.scheduleLive ? t('liveSessionCreated') : t('extraLessonAdded'));
      }
      setCreateOpen(false);
      setNewTitle('');
      setNewContent('');
      setNewModuleId('');
      setScheduleLive(false);
      setLiveErrors({});
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  const updateExtra = useMutation({
    mutationFn: () => {
      if (!editingLesson) throw new Error('No lesson selected');
      return teacherApi.updateGroupLesson(groupId, editingLesson.id, {
        title: editTitle.trim(),
        content: editContent.trim() || null,
        moduleId: editModuleId || editingLesson.moduleId,
      });
    },
    onSuccess: () => {
      toast.success(t('extraLessonUpdated'));
      setEditingLesson(null);
      void qc.invalidateQueries({ queryKey: ['pacing', groupId] });
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  const deleteExtra = useMutation({
    mutationFn: (lessonId: string) => teacherApi.deleteGroupLesson(groupId, lessonId),
    onSuccess: () => {
      toast.success(t('extraLessonDeleted'));
      setDeletingLesson(null);
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  const activeSessionByLesson = useMemo(() => {
    const map = new Map<string, LiveSessionDto>();
    const now = new Date();
    const list = sessionsQuery.data ?? [];
    for (const s of list) {
      if (!s.lessonId) continue;
      const status = getLiveSessionStatus(s.startsAt, s.endsAt, now);
      if (status === 'ended') continue;
      const prev = map.get(s.lessonId);
      if (!prev) {
        map.set(s.lessonId, s);
        continue;
      }
      const prevStatus = getLiveSessionStatus(prev.startsAt, prev.endsAt, now);
      if (status === 'live' && prevStatus !== 'live') {
        map.set(s.lessonId, s);
      } else if (
        status === prevStatus &&
        new Date(s.startsAt).getTime() < new Date(prev.startsAt).getTime()
      ) {
        map.set(s.lessonId, s);
      }
    }
    return map;
  }, [sessionsQuery.data]);

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;

  const copy = (value: string) => copyToClipboard(value, t('copied'), t('errorOccurred'));
  const joinUrl = `${window.location.origin}/join/${data.group.joinCode}`;
  const scopeLabel = (scope: 'course' | 'module' | 'lesson') =>
    scope === 'course' ? t('finalQuiz') : scope === 'module' ? t('modules') : t('lessons');

  const modulesList = data.modules ?? [];
  const defaultModuleId = modulesList.length > 0 ? modulesList[modulesList.length - 1].id : '';
  const openCreateDialog = () => {
    createExtra.reset();
    const win = defaultSessionWindowLocal();
    setNewTitle('');
    setNewContent('');
    setNewModuleId(defaultModuleId);
    setScheduleLive(false);
    setLiveMode('manual');
    setLiveMeetingUrl('');
    setLiveStartsAt(win.startsAt);
    setLiveEndsAt(win.endsAt);
    setLiveAutoAttendance(true);
    setLiveErrors({});
    slotAppliedRef.current = false;
    userTouchedModeRef.current = false;
    userEditedDatesRef.current = false;
    setCreateOpen(true);
  };

  const openEditDialog = (lesson: PacingLesson) => {
    updateExtra.reset();
    setEditingLesson(lesson);
    setEditTitle(lesson.title);
    setEditContent(lesson.content ?? '');
    setEditModuleId(lesson.moduleId);
  };

  const openScheduleForLesson = (lesson: PacingLesson) => {
    setEditingSession(null);
    setInitialLessonId(lesson.id);
    setInitialSessionTitle(lesson.title);
    setSessionDialogOpen(true);
  };

  const openEditSession = (session: LiveSessionDto) => {
    setEditingSession(session);
    setInitialLessonId(session.lessonId ?? '');
    setInitialSessionTitle(session.title);
    setSessionDialogOpen(true);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = newTitle.trim();
    if (!trimmedTitle || createExtra.isPending) return;
    if (scheduleLive) {
      const nextErrors: typeof liveErrors = {};
      if (liveMode === 'manual' && !isValidHttpsUrl(liveMeetingUrl.trim())) {
        nextErrors.meetingUrl = t('liveSessionUrlInvalid');
      }
      if (!liveStartsAt) nextErrors.startsAt = t('liveSessionStartRequired');
      if (!liveEndsAt) {
        nextErrors.endsAt = t('liveSessionEndRequired');
      } else {
        const s = localInputToUtcIso(liveStartsAt);
        const endIso = localInputToUtcIso(liveEndsAt);
        if (!s || !endIso || new Date(endIso).getTime() <= new Date(s).getTime()) {
          nextErrors.endsAt = t('liveSessionEndAfterStart');
        }
      }
      setLiveErrors(nextErrors);
      if (Object.keys(nextErrors).length > 0) return;
      if (liveMode === 'auto' && !eligibility.canUseGoogleMeet) return;
    }
    createExtra.mutate({
      title: trimmedTitle,
      content: newContent.trim(),
      moduleId: newModuleId,
      scheduleLive,
      liveMode,
      liveMeetingUrl: liveMeetingUrl.trim(),
      liveStartsAt,
      liveEndsAt,
      liveAutoAttendance,
    });
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTitle.trim() || updateExtra.isPending) return;
    updateExtra.mutate();
  };

  const lessonsByModule = modulesList
    .map((mod) => ({
      module: mod,
      lessons: data.lessons.filter((l) => l.moduleId === mod.id),
    }))
    .filter((entry) => entry.lessons.length > 0);

  const renderLessonRow = (lesson: PacingLesson) => {
    const isExtra = lesson.groupId !== null;
    const linkedSession = activeSessionByLesson.get(lesson.id);
    const linkedStatus = linkedSession
      ? getLiveSessionStatus(linkedSession.startsAt, linkedSession.endsAt)
      : null;

    return (
      <li key={lesson.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
        <div className="min-w-0 flex-1">
          <div className={`flex flex-wrap items-center gap-2 font-semibold ${lesson.hidden ? 'text-ink-soft line-through' : ''}`}>
            <span className="truncate">{lesson.title}</span>
            {isExtra && (
              <Badge tone="primary" className="shrink-0 no-underline">
                {t('groupOnlyBadge')}
              </Badge>
            )}
            {lesson.hidden && <span className="rounded bg-line px-1.5 text-xs no-underline">{t('hidden')}</span>}
            {lesson.overridden && lesson.unlocked && !lesson.hidden && (
              <span className="rounded bg-secondary-light px-1.5 text-xs text-secondary">{t('released')}</span>
            )}
          </div>
        </div>
        <span className="flex shrink-0 flex-wrap items-center gap-1.5">
          {linkedSession ? (
            <button
              type="button"
              data-testid={`lesson-session-status-${lesson.id}`}
              onClick={() => openEditSession(linkedSession)}
              className={`flex min-h-8 items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition ${
                linkedStatus === 'live'
                  ? 'border-secondary/40 bg-secondary-light text-secondary hover:border-secondary'
                  : 'border-primary/30 bg-primary-light/60 text-primary-dark hover:border-primary'
              }`}
            >
              <CalendarClock size={12} />
              <span>
                {linkedStatus === 'live'
                  ? t('liveSessionStatusLive')
                  : formatDateTimeInZone(linkedSession.startsAt, lang, browserTz)}
              </span>
            </button>
          ) : (
            <button
              type="button"
              data-testid={`schedule-lesson-session-${lesson.id}`}
              onClick={() => openScheduleForLesson(lesson)}
              className="flex min-h-8 items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs font-semibold text-primary hover:border-primary hover:bg-primary-light/40"
            >
              <Video size={12} />
              <span className="hidden sm:inline">{t('scheduleLiveSessionInline')}</span>
            </button>
          )}
          {isExtra && (
            <>
              <button
                type="button"
                data-testid={`extra-lesson-materials-${lesson.id}`}
                aria-label={t('extraLessonMaterials')}
                title={t('extraLessonMaterials')}
                onClick={() => setMaterialsLessonId(lesson.id)}
                className="flex min-h-8 items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs font-semibold text-ink-soft hover:border-primary hover:text-primary"
              >
                <Paperclip size={12} />
                <span className="hidden sm:inline">{t('extraLessonMaterials')}</span>
              </button>
              <button
                type="button"
                aria-label={t('editExtraLesson')}
                title={t('editExtraLesson')}
                onClick={() => openEditDialog(lesson)}
                className="flex min-h-8 items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs font-semibold text-ink-soft hover:border-primary hover:text-primary"
              >
                <Pencil size={12} />
                <span className="hidden sm:inline">{t('edit')}</span>
              </button>
              <button
                type="button"
                aria-label={t('deleteExtraLesson')}
                title={t('deleteExtraLesson')}
                onClick={() => setDeletingLesson(lesson)}
                className="flex min-h-8 items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs font-semibold text-danger hover:border-danger hover:bg-danger-light"
              >
                <Trash2 size={12} />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setAccess.mutate({ lessonId: lesson.id, isHidden: !lesson.hidden })}
            disabled={setAccess.isPending}
            className="flex min-h-8 items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs font-bold text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50"
          >
            {lesson.hidden ? <Eye size={12} /> : <EyeOff size={12} />}
            {lesson.hidden ? t('show') : t('hide')}
          </button>
          <button
            type="button"
            onClick={() => setAccess.mutate({ lessonId: lesson.id, isUnlocked: !lesson.unlocked })}
            disabled={setAccess.isPending}
            className={`flex min-h-8 items-center gap-1 rounded-full px-3 py-1 text-xs font-bold disabled:opacity-50 ${lesson.unlocked ? 'bg-primary-light text-primary-dark' : 'bg-line text-ink-soft'}`}
          >
            {lesson.unlocked ? <Unlock size={12} /> : <Lock size={12} />}
            {lesson.unlocked ? t('unlocked') : t('locked')}
          </button>
        </span>
      </li>
    );
  };

  const createSubmitBlockedByPlan =
    scheduleLive && liveMode === 'auto' && !eligibility.canUseGoogleMeet;
  const materialsLesson = materialsLessonId
    ? data.lessons.find((l) => l.id === materialsLessonId) ?? null
    : null;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-bold">{data.group.name}</h3>
            <p className="text-sm text-ink-soft">
              {[data.group.days, data.group.time].filter(Boolean).join(' · ') || '—'}
            </p>
          </div>
          <span className="rounded-full bg-primary-light px-2 py-0.5 text-xs font-bold text-primary-dark">
            {data.group.isActive ? t('active') : t('suspended')}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span dir="ltr" className="rounded bg-background px-3 py-2 font-bold">{data.group.joinCode}</span>
          <Button variant="ghost" className="!min-h-9 !px-3" onClick={() => copy(data.group.joinCode)}>
            <Copy className="inline" size={15} /> {t('copyJoinCode')}
          </Button>
          <Button variant="ghost" className="!min-h-9 !px-3" onClick={() => copy(joinUrl)}>
            <Link2 className="inline" size={15} /> {t('copyJoinLink')}
          </Button>
        </div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-bold">{t('lessons')}</h3>
            <InfoHint title={t('hintPacingTitle')} hint={t('hintPacingBody')} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              className="!min-h-9 !px-3"
              onClick={openCreateDialog}
              data-testid="add-extra-lesson-btn"
            >
              <Plus className="inline" size={15} /> {t('addExtraLesson')}
            </Button>
            <Button variant="ghost" className="!min-h-9 !px-3" onClick={() => flipAll.mutate(true)} disabled={flipAll.isPending}>
              <Unlock className="inline" size={15} /> {t('releaseAll')}
            </Button>
            <Button variant="ghost" className="!min-h-9 !px-3" onClick={() => flipAll.mutate(false)} disabled={flipAll.isPending}>
              <Lock className="inline" size={15} /> {t('lockAll')}
            </Button>
          </div>
        </div>
        {flipAll.error && <div className="mt-2"><ErrorBox error={flipAll.error} /></div>}
        {data.lessons.length === 0 ? (
          <p className="mt-3 text-sm text-ink-soft">—</p>
        ) : lessonsByModule.length > 0 ? (
          <div className="mt-4 flex flex-col gap-4">
            {lessonsByModule.map(({ module: mod, lessons: modLessons }) => (
              <section key={mod.id} className="rounded-xl border border-line/80 bg-background/40 px-3 py-2">
                <h4 className="border-b border-line pb-1.5 text-xs font-bold text-ink-soft">
                  {mod.title}
                </h4>
                <ul className="divide-y divide-line">
                  {modLessons.map(renderLessonRow)}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <ul className="mt-3 flex flex-col divide-y divide-line">
            {data.lessons.map(renderLessonRow)}
          </ul>
        )}
      </Card>

      <Card>
        <h3 className="font-bold">{t('quizzes')}</h3>
        {data.quizzes.length === 0 ? (
          <p className="mt-3 text-sm text-ink-soft">—</p>
        ) : (
          <ul className="mt-3 flex flex-col divide-y divide-line">
            {data.quizzes.map((quiz) => (
              <li key={quiz.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className={`flex min-w-0 items-center gap-2 font-semibold ${quiz.hidden ? 'text-ink-soft line-through' : ''}`}>
                  <NotebookPen size={15} className="shrink-0 text-primary" />
                  <span className="min-w-0 truncate">{quiz.title}</span>
                  <span className="shrink-0 text-xs font-normal text-ink-soft no-underline">
                    {quiz.contextTitle} · {scopeLabel(quiz.scope)}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setQuizHidden.mutate({ quizId: quiz.id, isHidden: !quiz.hidden })}
                  disabled={setQuizHidden.isPending}
                  className="flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs font-bold text-ink-soft hover:border-primary hover:text-primary disabled:opacity-50"
                >
                  {quiz.hidden ? <Eye size={12} /> : <EyeOff size={12} />}
                  {quiz.hidden ? t('show') : t('hide')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <HomeworkPacingSection
        groupId={groupId}
        lessons={data.lessons}
        onOpenSubmissions={setSelectedHomework}
      />

      {selectedHomework && (
        <HomeworkSubmissionsDialog
          groupId={groupId}
          homeworkId={selectedHomework.id}
          title={selectedHomework.title}
          maxScore={selectedHomework.maxScore}
          onClose={() => setSelectedHomework(null)}
        />
      )}

      <Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title={t('addExtraLesson')}
      >
        <form onSubmit={handleCreateSubmit} className="flex flex-col gap-3">
          <Input
            label={t('lessonTitleLabel')}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            maxLength={200}
            required
          />
          {modulesList.length > 0 ? (
            <Select
              label={t('targetModuleLabel')}
              value={newModuleId}
              onChange={(e) => setNewModuleId(e.target.value)}
            >
              {modulesList.map((mod) => (
                <option key={mod.id} value={mod.id}>
                  {mod.title}
                </option>
              ))}
            </Select>
          ) : (
            <p className="rounded-xl border border-line bg-background px-3 py-2 text-xs text-ink-soft">
              {t('autoCreateModuleHint')}
            </p>
          )}
          <div>
            <label className="mb-1 block text-sm font-semibold text-ink-soft">
              {t('lessonContentLabel')}
            </label>
            <textarea
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              rows={3}
              maxLength={5000}
              className="w-full rounded-xl border border-line bg-white px-3 py-2 outline-none focus:border-primary"
            />
          </div>

          <div className="rounded-xl border border-line bg-background p-3">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                data-testid="toggle-schedule-live-for-lesson"
                className="mt-1 h-4 w-4 accent-primary"
                checked={scheduleLive}
                disabled={createExtra.isPending}
                onChange={(e) => {
                  const next = e.target.checked;
                  setScheduleLive(next);
                  setLiveErrors({});
                  if (next) {
                    slotAppliedRef.current = false;
                    userTouchedModeRef.current = false;
                    userEditedDatesRef.current = false;
                  }
                }}
              />
              <span className="text-sm">
                <span className="block font-semibold text-ink">
                  {t('scheduleLiveForExtraLesson')}
                </span>
                <span className="mt-0.5 block text-xs text-ink-soft">
                  {t('extraLessonScheduledHint')}
                </span>
              </span>
            </label>
          </div>

          {scheduleLive && (
            <div className="rounded-xl border border-line bg-surface p-3">
              <LiveSessionFormFields
                mode={liveMode}
                onModeChange={(next) => {
                  userTouchedModeRef.current = true;
                  setLiveMode(next);
                  setLiveErrors((prev) => ({ ...prev, meetingUrl: undefined }));
                }}
                meetingUrl={liveMeetingUrl}
                onMeetingUrlChange={(val) => {
                  setLiveMeetingUrl(val);
                  if (liveErrors.meetingUrl) {
                    setLiveErrors((prev) => ({ ...prev, meetingUrl: undefined }));
                  }
                }}
                meetingUrlError={liveErrors.meetingUrl}
                startsAt={liveStartsAt}
                onStartsAtChange={(val) => {
                  userEditedDatesRef.current = true;
                  setLiveStartsAt(val);
                  if (liveErrors.startsAt) {
                    setLiveErrors((prev) => ({ ...prev, startsAt: undefined }));
                  }
                }}
                startsAtError={liveErrors.startsAt}
                endsAt={liveEndsAt}
                onEndsAtChange={(val) => {
                  userEditedDatesRef.current = true;
                  setLiveEndsAt(val);
                  if (liveErrors.endsAt) {
                    setLiveErrors((prev) => ({ ...prev, endsAt: undefined }));
                  }
                }}
                endsAtError={liveErrors.endsAt}
                autoMarkAttendance={liveAutoAttendance}
                onAutoMarkAttendanceChange={setLiveAutoAttendance}
                browserTz={browserTz}
                hasLinkedLesson
                matchedSchedule={nextSlotQuery.data?.matchedSchedule ?? null}
                slotLoading={nextSlotQuery.isLoading}
                eligibility={eligibility}
                onOpenUpgrade={
                  eligibility.entitlements
                    ? () => setPlansModalOpen(true)
                    : undefined
                }
              />
            </div>
          )}

          {createExtra.error && <ErrorBox error={createExtra.error} />}

          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={!newTitle.trim() || createExtra.isPending || createSubmitBlockedByPlan}
            >
              {t('save')}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={!!editingLesson}
        onOpenChange={(open) => {
          if (!open) setEditingLesson(null);
        }}
        title={t('editExtraLesson')}
      >
        <form onSubmit={handleEditSubmit} className="flex flex-col gap-3">
          <Input
            label={t('lessonTitleLabel')}
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            maxLength={200}
            required
          />
          {modulesList.length > 0 && (
            <Select
              label={t('targetModuleLabel')}
              value={editModuleId}
              onChange={(e) => setEditModuleId(e.target.value)}
            >
              {modulesList.map((mod) => (
                <option key={mod.id} value={mod.id}>
                  {mod.title}
                </option>
              ))}
            </Select>
          )}
          <div>
            <label className="mb-1 block text-sm font-semibold text-ink-soft">
              {t('lessonContentLabel')}
            </label>
            <textarea
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              rows={3}
              maxLength={5000}
              className="w-full rounded-xl border border-line bg-white px-3 py-2 outline-none focus:border-primary"
            />
          </div>
          {updateExtra.error && <ErrorBox error={updateExtra.error} />}

          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditingLesson(null)}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={!editTitle.trim() || updateExtra.isPending}
            >
              {t('save')}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(materialsLesson)}
        onOpenChange={(open) => {
          if (!open) {
            setMaterialsLessonId(null);
            void qc.invalidateQueries({ queryKey: ['pacing', groupId] });
          }
        }}
        title={
          materialsLesson
            ? `${t('extraLessonMaterials')} — ${materialsLesson.title}`
            : t('extraLessonMaterials')
        }
        footer={
          <Button type="button" variant="ghost" onClick={() => setMaterialsLessonId(null)}>
            {t('close')}
          </Button>
        }
      >
        {materialsLesson && (
          <LessonMaterials
            lesson={{
              ...materialsLesson,
              quizzes: [],
              attachments: materialsLesson.attachments ?? [],
            }}
            courseId={data.group.courseId}
            groupId={groupId}
          />
        )}
      </Dialog>

      <LiveSessionFormDialog
        open={sessionDialogOpen}
        onOpenChange={(open) => {
          setSessionDialogOpen(open);
          if (!open) {
            setEditingSession(null);
            setInitialLessonId('');
            setInitialSessionTitle('');
          }
        }}
        groupId={groupId}
        session={editingSession}
        lessons={data.lessons}
        browserTz={browserTz}
        initialLessonId={initialLessonId}
        defaultTitle={initialSessionTitle}
      />

      {eligibility.entitlements && plansModalOpen && (
        <TeacherPlansModal
          open={plansModalOpen}
          onOpenChange={setPlansModalOpen}
          user={sessionQuery.data?.user ?? {}}
          activePlan={eligibility.entitlements.activePlan}
          currency={eligibility.entitlements.currency}
          supportWhatsapp={eligibility.entitlements.supportWhatsapp}
          upgradeOptions={eligibility.entitlements.upgradeOptions}
          customPlanPrompt={eligibility.entitlements.customPlanPrompt}
        />
      )}

      <ConfirmDialog
        open={!!deletingLesson}
        onOpenChange={(open) => {
          if (!open) setDeletingLesson(null);
        }}
        title={t('deleteExtraLesson')}
        description={t('deleteExtraLessonConfirm')}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        destructive
        confirmDisabled={deleteExtra.isPending}
        onConfirm={() => {
          if (deletingLesson) deleteExtra.mutate(deletingLesson.id);
        }}
      />
    </div>
  );
}
