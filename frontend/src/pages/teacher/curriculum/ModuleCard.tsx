import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, NotebookPen, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Button, Card, ConfirmDialog, ErrorBox, Input } from '../../../components/ui';
import type { TeacherCurriculum as Curriculum } from '../../../../../shared/api';
import { Collapse, swap } from './shared';
import { LessonEditor } from './LessonEditor';
import { QuizBuilder } from './QuizBuilder';

export function ModuleCard({ mod, courseId, focusLessonId, canUp, canDown, moving, onMoveModule }: {
  mod: Curriculum['modules'][0];
  courseId: string;
  focusLessonId?: string;
  canUp: boolean;
  canDown: boolean;
  moving: boolean;
  onMoveModule?: (dir: -1 | 1) => void;
}) {
  const { t } = useLang();
  const qc = useQueryClient();
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState(false);
  const [moduleTitle, setModuleTitle] = useState(mod.title);
  const [lessonTitle, setLessonTitle] = useState('');
  const [confirming, setConfirming] = useState(false);
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['teacher-curriculum', courseId] });

  const rename = useMutation({
    mutationFn: () => api(`/api/teacher/modules/${mod.id}`, { method: 'PATCH', body: { title: moduleTitle } }),
    onSuccess: () => {
      setEditing(false);
      toast.success(t('saved'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });
  const reorderItems = useMutation({
    mutationFn: (items: Array<{ id: string; type: 'lesson' | 'quiz' }>) =>
      api(`/api/teacher/modules/${mod.id}/items/reorder`, { method: 'PUT', body: { items } }),
    onSuccess: () => {
      toast.success(t('saved'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });
  const addLesson = useMutation({
    mutationFn: () => api(`/api/teacher/modules/${mod.id}/lessons`, { body: { title: lessonTitle } }),
    onSuccess: () => {
      setLessonTitle('');
      toast.success(t('saved'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });
  const delModule = useMutation({
    mutationFn: () => api(`/api/teacher/modules/${mod.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success(t('deleted'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });
  const unitQuizCount =
    mod.quizzes.length + mod.lessons.reduce((total, lesson) => total + lesson.quizzes.length, 0);
  const unitItems = [
    ...mod.lessons.map((lesson) => ({ id: lesson.id, type: 'lesson' as const, order: lesson.displayOrder, lesson })),
    ...mod.quizzes.map((quiz) => ({ id: quiz.id, type: 'quiz' as const, order: quiz.displayOrder, quiz })),
  ].sort((a, b) => a.order - b.order);

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 grow items-center gap-2">
          {(canUp || canDown) && (
            <span className="flex shrink-0 flex-col gap-0">
              <button aria-label={t('moveUp')} title={t('moveUp')} disabled={!canUp || moving} onClick={() => onMoveModule?.(-1)} className="text-ink-soft hover:text-primary disabled:opacity-30"><ChevronUp size={14} /></button>
              <button aria-label={t('moveDown')} title={t('moveDown')} disabled={!canDown || moving} onClick={() => onMoveModule?.(1)} className="text-ink-soft hover:text-primary disabled:opacity-30"><ChevronDown size={14} /></button>
            </span>
          )}
          {editing ? (
            <div className="flex min-w-0 grow flex-wrap items-center gap-2">
              <div className="min-w-40 grow">
                <Input aria-label={t('name')} value={moduleTitle} autoFocus onChange={(e) => setModuleTitle(e.target.value)} onKeyDown={(e) => {
                  if (e.key === 'Enter' && moduleTitle.trim()) rename.mutate();
                  if (e.key === 'Escape') setEditing(false);
                }} />
              </div>
              <Button onClick={() => rename.mutate()} disabled={!moduleTitle.trim() || rename.isPending}>{t('save')}</Button>
              <Button variant="ghost" onClick={() => { setEditing(false); setModuleTitle(mod.title); }}>{t('cancel')}</Button>
            </div>
          ) : (
            <>
              <button aria-expanded={open} aria-label={`${open ? t('collapse') : t('expand')}: ${mod.title}`} title={open ? t('collapse') : t('expand')} className="flex min-w-0 grow items-center gap-2 text-start text-lg font-bold" onClick={() => setOpen(!open)}>
                <ChevronDown className={`shrink-0 transition-transform duration-200 motion-reduce:transition-none ${open ? '' : 'ltr:-rotate-90 rtl:rotate-90'}`} size={18} />
                <span className="min-w-0">{mod.title}</span>
                <span className="shrink-0 text-xs font-semibold tabular-nums text-ink-soft">
                  {mod.lessons.length} {t('lessons')} · {unitQuizCount} {t('quizzes')}
                </span>
              </button>
              <button aria-label={t('edit')} title={t('edit')} onClick={() => setEditing(true)} className="shrink-0 text-ink-soft hover:text-primary"><Pencil size={15} /></button>
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <QuizBuilder
            courseId={courseId}
            targetType="module"
            targetId={mod.id}
            existing={undefined}
          />
          <button aria-label={t('delete')} onClick={() => setConfirming(true)} className="shrink-0 text-ink-soft hover:text-danger" title={t('delete')}>
            <Trash2 size={16} />
          </button>
        </div>
      </div>
      <Collapse open={open}>
        <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
          {unitItems.map((item, ii) => {
            const onMove = (dir: -1 | 1) =>
              reorderItems.mutate(
                swap(unitItems, ii, dir).map(({ id, type }) => ({ id, type })),
              );
            if (item.type === 'quiz') {
              return (
                <div key={item.id} className="flex min-h-11 items-center gap-2 rounded-xl border border-primary/30 bg-primary-light/20 px-3">
                  <span className="flex shrink-0 flex-col gap-0">
                    <button aria-label={t('moveUp')} title={t('moveUp')} disabled={ii === 0 || reorderItems.isPending} onClick={() => onMove(-1)} className="text-ink-soft hover:text-primary disabled:opacity-30"><ChevronUp size={14} /></button>
                    <button aria-label={t('moveDown')} title={t('moveDown')} disabled={ii === unitItems.length - 1 || reorderItems.isPending} onClick={() => onMove(1)} className="text-ink-soft hover:text-primary disabled:opacity-30"><ChevronDown size={14} /></button>
                  </span>
                  <NotebookPen size={16} className="shrink-0 text-primary" />
                  <span className="min-w-0 grow truncate text-sm font-semibold">{item.quiz.title}</span>
                  <QuizBuilder
                    courseId={courseId}
                    targetType="module"
                    targetId={mod.id}
                    existing={item.quiz}
                  />
                </div>
              );
            }
            return (
              <LessonEditor
                key={item.id}
                lesson={item.lesson}
                courseId={courseId}
                autoFocus={item.id === focusLessonId}
                canUp={ii > 0}
                canDown={ii < unitItems.length - 1}
                moving={reorderItems.isPending}
                onMove={onMove}
              />
            );
          })}
          <div className="flex gap-2">
            <Input value={lessonTitle} onChange={(e) => setLessonTitle(e.target.value)} placeholder={t('newLesson')} label={t('newLesson')} />
            <Button onClick={() => addLesson.mutate()} disabled={!lessonTitle || addLesson.isPending} className="self-end">
              <Plus className="inline" size={18} /> {t('add')}
            </Button>
          </div>
          {addLesson.error && <ErrorBox error={addLesson.error} />}
        </div>
      </Collapse>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`${t('delete')} ${mod.title}?`}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        destructive
        onConfirm={() => delModule.mutate()}
      />
    </Card>
  );
}
