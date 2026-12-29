import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  api,
  liveSessionsApi,
  type CreateLiveSessionDto,
  type LiveSessionDto,
  type Session,
  type UpdateLiveSessionDto,
} from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { Button, Dialog, ErrorBox, Input, Select } from '../../components/ui';
import { TeacherPlansModal } from '../../components/TeacherPlansModal';
import {
  LiveSessionFormFields,
  useLiveSessionEligibility,
  useSuggestedLiveSlot,
  type LiveSessionMode,
} from './LiveSessionFormFields';
import {
  defaultSessionWindowLocal,
  getBrowserTimezone,
  isValidHttpsUrl,
  localInputToUtcIso,
  toDateTimeLocalInput,
} from './time';

export type LiveSessionLessonOption = {
  id: string;
  title: string;
  groupId?: string | null;
};

export function LiveSessionFormDialog({
  open,
  onOpenChange,
  groupId,
  session,
  lessons,
  browserTz: browserTzProp,
  initialLessonId = '',
  defaultTitle = '',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  session: LiveSessionDto | null;
  lessons: LiveSessionLessonOption[];
  browserTz?: string;
  initialLessonId?: string;
  defaultTitle?: string;
}) {
  const { t } = useLang();
  const qc = useQueryClient();
  const browserTz = useMemo(() => browserTzProp ?? getBrowserTimezone(), [browserTzProp]);
  const isEditing = Boolean(session);
  const isEditingAuto = Boolean(session && session.source === 'google_calendar');

  const eligibility = useLiveSessionEligibility(open && !isEditing);
  const nextSlotQuery = useSuggestedLiveSlot(groupId, open && !isEditing, browserTz);

  const sessionQuery = useQuery<Session>({
    queryKey: ['session'],
    queryFn: () => api<Session>('/api/auth/get-session'),
    enabled: open && !isEditing,
  });

  const [plansModalOpen, setPlansModalOpen] = useState(false);
  const [mode, setMode] = useState<LiveSessionMode>('manual');
  const [title, setTitle] = useState('');
  const [meetingUrl, setMeetingUrl] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [lessonId, setLessonId] = useState('');
  const [autoMarkAttendance, setAutoMarkAttendance] = useState(true);
  const [errors, setErrors] = useState<{
    title?: string;
    meetingUrl?: string;
    startsAt?: string;
    endsAt?: string;
    lessonId?: string;
  }>({});

  const slotAppliedRef = useRef(false);
  const userTouchedModeRef = useRef(false);
  const userEditedDatesRef = useRef(false);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const startsAtIso = localInputToUtcIso(startsAt);
      const endsAtIso = localInputToUtcIso(endsAt);
      if (!startsAtIso || !endsAtIso) {
        throw new Error(t('liveSessionEndAfterStart'));
      }
      if (session) {
        const dto: UpdateLiveSessionDto = {
          title: title.trim(),
          ...(isEditingAuto ? {} : { meetingUrl: meetingUrl.trim() }),
          startsAt: startsAtIso,
          endsAt: endsAtIso,
          lessonId: lessonId || null,
          teacherTimezone: browserTz,
          autoMarkAttendance,
        };
        return liveSessionsApi.updateSession(session.id, dto);
      }

      const useGoogleMeet = mode === 'auto';
      const dto: CreateLiveSessionDto = {
        title: title.trim(),
        ...(useGoogleMeet
          ? { createGoogleMeet: true }
          : { meetingUrl: meetingUrl.trim() }),
        startsAt: startsAtIso,
        endsAt: endsAtIso,
        lessonId: lessonId || null,
        teacherTimezone: browserTz,
        autoMarkAttendance,
      };
      return liveSessionsApi.createSession(groupId, dto);
    },
    onSuccess: () => {
      toast.success(session ? t('liveSessionUpdated') : t('liveSessionCreated'));
      void qc.invalidateQueries({ queryKey: ['teacher-live-sessions', groupId] });
      void qc.invalidateQueries({ queryKey: ['pacing', groupId] });
      void qc.invalidateQueries({ queryKey: ['teacher-entitlements'] });
      void qc.invalidateQueries({ queryKey: ['student-live-sessions'] });
      onOpenChange(false);
    },
  });
  const resetSaveMutation = saveMutation.reset;

  // Reset form when dialog opens or session changes
  useEffect(() => {
    resetSaveMutation();
    if (!open) return;
    slotAppliedRef.current = false;
    userTouchedModeRef.current = false;
    userEditedDatesRef.current = false;
    setErrors({});
    setPlansModalOpen(false);

    if (session) {
      setTitle(session.title);
      setMeetingUrl(session.meetingUrl);
      setStartsAt(toDateTimeLocalInput(session.startsAt));
      setEndsAt(toDateTimeLocalInput(session.endsAt));
      setLessonId(session.lessonId ?? '');
      setAutoMarkAttendance(session.autoMarkAttendance);
      setMode(session.source === 'google_calendar' ? 'auto' : 'manual');
    } else {
      const win = defaultSessionWindowLocal();
      setTitle(defaultTitle);
      setMeetingUrl('');
      setStartsAt(win.startsAt);
      setEndsAt(win.endsAt);
      setLessonId(initialLessonId);
      setAutoMarkAttendance(true);
      setMode(eligibility.canUseGoogleMeet ? 'auto' : 'manual');
    }
  }, [open, session, initialLessonId, defaultTitle, resetSaveMutation]);

  // Default to Google Meet auto mode once entitlements load (if user hasn't picked)
  useEffect(() => {
    if (!open || isEditing || userTouchedModeRef.current || eligibility.isLoading) return;
    setMode(eligibility.canUseGoogleMeet ? 'auto' : 'manual');
  }, [open, isEditing, eligibility.isLoading, eligibility.canUseGoogleMeet]);

  // Apply smart next-slot suggestion once fetched (if user hasn't edited dates)
  useEffect(() => {
    if (
      !open ||
      isEditing ||
      slotAppliedRef.current ||
      userEditedDatesRef.current ||
      !nextSlotQuery.data
    ) {
      return;
    }
    slotAppliedRef.current = true;
    setStartsAt(toDateTimeLocalInput(nextSlotQuery.data.startsAt));
    setEndsAt(toDateTimeLocalInput(nextSlotQuery.data.endsAt));
  }, [open, isEditing, nextSlotQuery.data]);

  const handleModeChange = (next: LiveSessionMode) => {
    userTouchedModeRef.current = true;
    setMode(next);
    setErrors((prev) => ({ ...prev, meetingUrl: undefined }));
  };

  const validate = () => {
    const next: typeof errors = {};
    if (!title.trim()) next.title = t('liveSessionTitleRequired');
    if (mode === 'manual' && !isEditingAuto) {
      if (!isValidHttpsUrl(meetingUrl.trim())) {
        next.meetingUrl = t('liveSessionUrlInvalid');
      }
    }
    if (!startsAt) next.startsAt = t('liveSessionStartRequired');
    if (!endsAt) {
      next.endsAt = t('liveSessionEndRequired');
    } else {
      const s = localInputToUtcIso(startsAt);
      const e = localInputToUtcIso(endsAt);
      if (!s || !e || new Date(e).getTime() <= new Date(s).getTime()) {
        next.endsAt = t('liveSessionEndAfterStart');
      }
    }
    if (isEditingAuto && session?.lessonId && !lessonId) {
      next.lessonId = t('requiredField');
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    if (!isEditing && mode === 'auto' && !eligibility.canUseGoogleMeet) {
      return;
    }
    saveMutation.mutate();
  };

  const submitBlockedByPlan = !isEditing && mode === 'auto' && !eligibility.canUseGoogleMeet;
  const entitlements = eligibility.entitlements;

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={onOpenChange}
        title={session ? t('editLiveSession') : t('scheduleLiveSession')}
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <Input
            label={t('liveSessionTitleLabel')}
            placeholder={t('liveSessionTitlePlaceholder')}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (errors.title) setErrors((prev) => ({ ...prev, title: undefined }));
            }}
            maxLength={200}
            error={errors.title}
          />

          <LiveSessionFormFields
            mode={mode}
            onModeChange={handleModeChange}
            showModeToggle={!isEditing}
            meetingUrl={meetingUrl}
            onMeetingUrlChange={(val) => {
              setMeetingUrl(val);
              if (errors.meetingUrl) setErrors((prev) => ({ ...prev, meetingUrl: undefined }));
            }}
            meetingUrlError={errors.meetingUrl}
            startsAt={startsAt}
            onStartsAtChange={(val) => {
              userEditedDatesRef.current = true;
              setStartsAt(val);
              if (errors.startsAt) setErrors((prev) => ({ ...prev, startsAt: undefined }));
            }}
            startsAtError={errors.startsAt}
            endsAt={endsAt}
            onEndsAtChange={(val) => {
              userEditedDatesRef.current = true;
              setEndsAt(val);
              if (errors.endsAt) setErrors((prev) => ({ ...prev, endsAt: undefined }));
            }}
            endsAtError={errors.endsAt}
            autoMarkAttendance={autoMarkAttendance}
            onAutoMarkAttendanceChange={setAutoMarkAttendance}
            browserTz={browserTz}
            hasLinkedLesson={Boolean(lessonId)}
            autoCreateLessonWhenBlank={!isEditing}
            matchedSchedule={isEditing ? null : nextSlotQuery.data?.matchedSchedule ?? null}
            slotLoading={!isEditing && nextSlotQuery.isLoading}
            eligibility={isEditing ? undefined : eligibility}
            onOpenUpgrade={
              entitlements
                ? () => setPlansModalOpen(true)
                : undefined
            }
          />

          <Select
            label={t('liveSessionLinkedLesson')}
            value={lessonId}
            onChange={(e) => {
              setLessonId(e.target.value);
              if (errors.lessonId) setErrors((prev) => ({ ...prev, lessonId: undefined }));
            }}
            error={errors.lessonId}
            hint={!isEditing && !lessonId ? t('liveSessionAutoCreateLessonHint') : undefined}
          >
            {!(isEditingAuto && lessonId) && (
              <option value="">
                {isEditing
                  ? t('liveSessionNoLinkedLesson')
                  : t('liveSessionAutoCreateLessonOption')}
              </option>
            )}
            {lessons.map((lesson) => (
              <option key={lesson.id} value={lesson.id}>
                {lesson.groupId
                  ? `${lesson.title} (${t('groupOnlyBadge')})`
                  : lesson.title}
              </option>
            ))}
          </Select>

          {saveMutation.error && <ErrorBox error={saveMutation.error} />}

          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              disabled={saveMutation.isPending || submitBlockedByPlan}
            >
              {t('save')}
            </Button>
          </div>
        </form>
      </Dialog>

      {entitlements && plansModalOpen && (
        <TeacherPlansModal
          open={plansModalOpen}
          onOpenChange={setPlansModalOpen}
          user={sessionQuery.data?.user ?? {}}
          activePlan={entitlements.activePlan}
          currency={entitlements.currency}
          supportWhatsapp={entitlements.supportWhatsapp}
          upgradeOptions={entitlements.upgradeOptions}
          customPlanPrompt={entitlements.customPlanPrompt}
        />
      )}
    </>
  );
}
