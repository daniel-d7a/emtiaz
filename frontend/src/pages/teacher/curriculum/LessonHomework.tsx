import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { teacherApi } from '../../../lib/api';
import { attachmentIcon, homeworkFileUrl } from '../../../lib/attachment';
import { useLang } from '../../../lib/i18n';
import { Button, ConfirmDialog } from '../../../components/ui';
import type { HomeworkDto } from '../../../../../shared/api';
import { HomeworkDialog } from './HomeworkDialog';

export function LessonHomework({ lessonId, courseId }: { lessonId: string; courseId: string }) {
  const { t } = useLang();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<HomeworkDto | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<HomeworkDto | null>(null);

  const { data: homeworkList = [], isLoading } = useQuery({
    queryKey: ['lesson-homework', lessonId],
    queryFn: () => teacherApi.getLessonHomework(lessonId),
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['lesson-homework', lessonId] });
    void qc.invalidateQueries({ queryKey: ['teacher-curriculum', courseId] });
  };

  const openAdd = () => {
    setEditing(null);
    setOpen(true);
  };

  const openEdit = (hw: HomeworkDto) => {
    setEditing(hw);
    setOpen(true);
  };

  const remove = useMutation({
    mutationFn: (id: string) => teacherApi.deleteHomework(id),
    onSuccess: () => {
      toast.success(t('deleted'));
      invalidate();
      setConfirmDelete(null);
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold">{t('homework')}</span>
        <Button variant="ghost" className="!min-h-9 !px-3" onClick={openAdd}>
          <Plus className="inline" size={15} /> {t('addHomework')}
        </Button>
      </div>

      {isLoading ? (
        <p className="mt-2 text-xs text-ink-soft">{t('loading')}</p>
      ) : homeworkList.length === 0 ? (
        <p className="mt-2 text-sm text-ink-soft">{t('noHomework')}</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-1.5">
          {homeworkList.map((hw) => {
            const Icon = attachmentIcon(hw.attachmentType);
            return (
              <li
                key={hw.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Icon size={17} className="shrink-0 text-primary" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-ink">{hw.title}</span>
                      <span className="rounded bg-primary-light px-1.5 py-0.5 text-xs font-bold text-primary-dark">
                        {hw.maxScore} {t('points')}
                      </span>
                    </div>
                    {hw.instructions && (
                      <p className="line-clamp-1 text-xs text-ink-soft">{hw.instructions}</p>
                    )}
                    {(hw.url || hw.r2ObjectKey) && (
                      <a
                        href={homeworkFileUrl(hw)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        {t('referenceAttachment')} ({hw.attachmentType})
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={t('edit')}
                    title={t('edit')}
                    onClick={() => openEdit(hw)}
                    className="p-1 text-ink-soft hover:text-primary"
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label={t('delete')}
                    title={t('delete')}
                    onClick={() => setConfirmDelete(hw)}
                    className="p-1 text-ink-soft hover:text-danger"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <HomeworkDialog
        open={open}
        onOpenChange={setOpen}
        lessonId={lessonId}
        courseId={courseId}
        editing={editing}
        onSaved={invalidate}
      />

      <ConfirmDialog
        open={!!confirmDelete}
        onOpenChange={(next) => !next && setConfirmDelete(null)}
        title={`${t('delete')} ${confirmDelete?.title ?? ''}?`}
        description={t('confirmDeleteHomework')}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        destructive
        onConfirm={() => confirmDelete && remove.mutate(confirmDelete.id)}
      />
    </div>
  );
}
