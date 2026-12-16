import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, NotebookPen, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Button, ConfirmDialog, ErrorBox, Input } from '../../../components/ui';
import type { TeacherCurriculum as Curriculum } from '../../../../../shared/api';
import { Collapse, QuizOrderButtons } from './shared';
import { LessonMaterials } from './LessonMaterials';
import { LessonHomework } from './LessonHomework';
import { QuizBuilder } from './QuizBuilder';

export function LessonEditor({ lesson, courseId, autoFocus, canUp, canDown, moving, onMove }: {
  lesson: Curriculum['modules'][0]['lessons'][0];
  courseId: string;
  autoFocus?: boolean;
  canUp: boolean;
  canDown: boolean;
  moving: boolean;
  onMove: (dir: -1 | 1) => void;
}) {
  const { t } = useLang();
  const qc = useQueryClient();
  const [open, setOpen] = useState(!!autoFocus);
  const [title, setTitle] = useState(lesson.title);
  const [content, setContent] = useState(lesson.content ?? '');
  const [confirming, setConfirming] = useState(false);

  const invalidate = () => void qc.invalidateQueries({ queryKey: ['teacher-curriculum', courseId] });
  const save = useMutation({
    mutationFn: () => api(`/api/teacher/lessons/${lesson.id}`, { method: 'PATCH', body: { title, content } }),
    onSuccess: () => {
      toast.success(t('saved'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });
  const del = useMutation({
    mutationFn: () => api(`/api/teacher/lessons/${lesson.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success(t('deleted'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  return (
    <div className="rounded-xl border border-line bg-background/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex grow items-center gap-1">
          {(canUp || canDown) && (
            <span className="flex shrink-0 flex-col gap-0">
              <button aria-label={t('moveUp')} title={t('moveUp')} disabled={!canUp || moving} onClick={() => onMove(-1)} className="text-ink-soft hover:text-primary disabled:opacity-30"><ChevronUp size={14} /></button>
              <button aria-label={t('moveDown')} title={t('moveDown')} disabled={!canDown || moving} onClick={() => onMove(1)} className="text-ink-soft hover:text-primary disabled:opacity-30"><ChevronDown size={14} /></button>
            </span>
          )}
          <button aria-expanded={open} className="flex grow items-center gap-2 text-start font-semibold" onClick={() => setOpen(!open)}>
            <ChevronDown className={`shrink-0 transition-transform duration-200 motion-reduce:transition-none ${open ? '' : 'ltr:-rotate-90 rtl:rotate-90'}`} size={15} />
            <span className="min-w-0 truncate">{title}</span>
            {lesson.quizzes.length > 0 && <NotebookPen size={14} className="shrink-0 text-ink-soft" aria-label={t('quiz')} />}
          </button>
        </div>
        <button aria-label={t('delete')} onClick={() => setConfirming(true)} className="text-ink-soft hover:text-danger" title={t('delete')}>
          <Trash2 size={14} />
        </button>
      </div>
      <Collapse open={open}>
        <div className="mt-3 flex flex-col gap-3">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} label={t('name')} />
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-soft">{t('lessons')} / {t('notes')}</span>
            <textarea
              className="w-full rounded-xl border border-line bg-white px-4 py-3 outline-none focus:border-primary"
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => save.mutate()} disabled={save.isPending}>
              <Save className="inline" size={16} /> {t('save')}
            </Button>
          </div>
          {save.error && <ErrorBox error={save.error} />}
          <LessonMaterials lesson={lesson} courseId={courseId} />
          <LessonHomework lessonId={lesson.id} courseId={courseId} />
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-white px-3 py-2">
            <p className="text-sm font-bold">{t('quiz')}</p>
            {lesson.quizzes.length === 0 && (
              <p className="text-xs text-ink-soft">{t('noQuiz')}</p>
            )}
            {lesson.quizzes.map((quiz, index) => (
              <div key={quiz.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 truncate text-sm font-semibold">{quiz.title}</span>
                <span className="flex items-center gap-1">
                  <QuizOrderButtons
                    courseId={courseId}
                    quizId={quiz.id}
                    canUp={index > 0}
                    canDown={index < lesson.quizzes.length - 1}
                  />
                  <QuizBuilder
                    courseId={courseId}
                    targetType="lesson"
                    targetId={lesson.id}
                    existing={quiz}
                  />
                </span>
              </div>
            ))}
            <div>
              <QuizBuilder courseId={courseId} targetType="lesson" targetId={lesson.id} />
            </div>
          </div>
        </div>
      </Collapse>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`${t('delete')} ${lesson.title}?`}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        destructive
        onConfirm={() => del.mutate()}
      />
    </div>
  );
}
