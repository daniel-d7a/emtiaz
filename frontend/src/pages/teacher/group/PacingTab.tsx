import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Eye, EyeOff, Link2, Lock, NotebookPen, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { pacingQuery } from '../../../lib/queries';
import { useLang } from '../../../lib/i18n';
import { Button, Card, ErrorBox, InfoHint, Loading } from '../../../components/ui';
import { HomeworkPacingSection, HomeworkSubmissionsDialog } from '../HomeworkGrading';
import { copyToClipboard } from './shared';

export function PacingTab({ groupId }: { groupId: string }) {
  const { t } = useLang();
  const qc = useQueryClient();
  const [selectedHomework, setSelectedHomework] = useState<{ id: string; title: string; maxScore: number } | null>(null);
  const { data, isLoading, error } = useQuery(pacingQuery(groupId));
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['pacing', groupId] });
  const setAccess = useMutation({
    mutationFn: ({ lessonId, ...body }: { lessonId: string; isUnlocked?: boolean; isHidden?: boolean }) =>
      api(`/api/teacher/groups/${groupId}/lessons/${lessonId}/access`, { body }),
    onSuccess: () => {
      toast.success(t('saved'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });
  const setQuizHidden = useMutation({
    mutationFn: ({ quizId, isHidden }: { quizId: string; isHidden: boolean }) =>
      api(`/api/teacher/groups/${groupId}/quizzes/${quizId}/visibility`, { body: { isHidden } }),
    onSuccess: () => {
      toast.success(t('saved'));
      invalidate();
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
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;

  const copy = (value: string) => copyToClipboard(value, t('copied'), t('errorOccurred'));
  const joinUrl = `${window.location.origin}/join/${data.group.joinCode}`;
  const scopeLabel = (scope: 'course' | 'module' | 'lesson') =>
    scope === 'course' ? t('finalQuiz') : scope === 'module' ? t('modules') : t('lessons');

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
        ) : (
          <ul className="mt-3 flex flex-col divide-y divide-line">
            {data.lessons.map((lesson) => (
              <li key={lesson.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className={`min-w-0 font-semibold ${lesson.hidden ? 'text-ink-soft line-through' : ''}`}>
                  {lesson.title}
                  {lesson.hidden && <span className="ms-2 rounded bg-line px-1.5 text-xs no-underline">{t('hidden')}</span>}
                  {lesson.overridden && lesson.unlocked && !lesson.hidden && <span className="ms-2 rounded bg-secondary-light px-1.5 text-xs text-secondary">{t('released')}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-2">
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
            ))}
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
    </div>
  );
}
