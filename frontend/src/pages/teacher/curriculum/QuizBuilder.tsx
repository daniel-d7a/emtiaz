import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BookMarked, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Button, ConfirmDialog, Dialog, ErrorBox, Input } from '../../../components/ui';
import { ImportFromBankDialog } from '../../../features/question-bank';
import type { TeacherQuiz } from '../../../../../shared/api';
import {
  bankItemToQuestionForm,
  blankQuestion,
  formQuestion,
  isBlankQuestion,
  type QuestionForm,
} from './quizForm';
import { QuizQuestionCard } from './QuizQuestionCard';

export function QuizBuilder({ courseId, targetType, targetId, existing }: {
  courseId: string;
  targetType: 'course' | 'module' | 'lesson';
  targetId: string;
  existing?: TeacherQuiz;
}) {
  const { t } = useLang();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmEdit, setConfirmEdit] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState('');
  const [maxAttempts, setMaxAttempts] = useState('');
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleOptions, setShuffleOptions] = useState(false);
  const [questions, setQuestions] = useState<QuestionForm[]>([]);
  const [err, setErr] = useState<Error | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['teacher-curriculum', courseId] });

  const show = () => {
    setTitle(existing?.title ?? t('quiz'));
    setTimeLimitMinutes(existing?.timeLimitMinutes != null ? String(existing.timeLimitMinutes) : '');
    setMaxAttempts(existing?.maxAttempts != null ? String(existing.maxAttempts) : '');
    setShuffleQuestions(Boolean(existing?.shuffleQuestions));
    setShuffleOptions(Boolean(existing?.shuffleOptions));
    setQuestions(existing?.questions.length ? existing.questions.map(formQuestion) : [blankQuestion()]);
    setErr(null);
    setOpen(true);
  };

  const upsert = useMutation({
    mutationFn: () => {
      const parsedTimeLimit = timeLimitMinutes.trim() ? parseInt(timeLimitMinutes.trim(), 10) : null;
      const parsedMaxAttempts = maxAttempts.trim() ? parseInt(maxAttempts.trim(), 10) : null;
      const body = {
        title,
        timeLimitMinutes: parsedTimeLimit && Number.isFinite(parsedTimeLimit) ? parsedTimeLimit : null,
        shuffleQuestions,
        shuffleOptions,
        maxAttempts: parsedMaxAttempts && Number.isFinite(parsedMaxAttempts) ? parsedMaxAttempts : null,
        questions: questions.map((q) => ({
          questionType: q.questionType,
          prompt: q.prompt,
          imageKey: q.imageKey,
          options:
            q.questionType === 'MCQ'
              ? q.options.map((option) => option.trim())
              : undefined,
          correctAnswer:
            q.questionType === 'MCQ'
              ? (q.options[q.correctIndex ?? -1] ?? '').trim()
              : q.questionType === 'WRITTEN'
                ? q.modelAnswer.trim()
                : q.correctBool,
          ...(q.explanation !== undefined ? { explanation: q.explanation } : {}),
          points: q.points ?? (q.questionType === 'WRITTEN' ? 10 : 1),
        })),
      };
      return existing
        ? api(`/api/teacher/quizzes/${existing.id}`, { method: 'PUT', body })
        : api(`/api/teacher/courses/${courseId}/quizzes`, {
            body: { ...body, targetType, targetId },
          });
    },
    onSuccess: () => {
      setErr(null);
      setOpen(false);
      toast.success(t('saved'));
      invalidate();
    },
    onError: (e) => {
      setErr(e);
      toast.error((e as Error).message || t('errorOccurred'));
    },
  });

  const remove = useMutation({
    mutationFn: () =>
      api(`/api/teacher/quizzes/${existing!.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setConfirming(false);
      toast.success(t('deleted'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  const save = () => {
    const parsedTimeLimit = timeLimitMinutes.trim() ? Number(timeLimitMinutes.trim()) : null;
    if (
      parsedTimeLimit !== null &&
      (!Number.isInteger(parsedTimeLimit) || parsedTimeLimit < 1 || parsedTimeLimit > 600)
    ) {
      setErr(new Error(t('quizValidation')));
      return;
    }
    const parsedMaxAttempts = maxAttempts.trim() ? Number(maxAttempts.trim()) : null;
    if (
      parsedMaxAttempts !== null &&
      (!Number.isInteger(parsedMaxAttempts) || parsedMaxAttempts < 1 || parsedMaxAttempts > 100)
    ) {
      setErr(new Error(t('quizValidation')));
      return;
    }
    const valid = questions.length > 0 && questions.every((q) => {
      if (!q.prompt.trim() && !q.imageKey) return false;
      if (q.questionType === 'MCQ') {
        return (
          q.options.length >= 2 &&
          q.options.every((option) => option.trim()) &&
          q.correctIndex !== null &&
          !!q.options[q.correctIndex]?.trim()
        );
      }
      if (q.questionType === 'WRITTEN') return !!q.modelAnswer.trim();
      return q.correctBool === 'true' || q.correctBool === 'false';
    });
    if (!title.trim() || !valid) {
      setErr(new Error(t('quizValidation')));
      return;
    }
    setErr(null);
    if (existing) {
      setConfirmEdit(true);
    } else {
      upsert.mutate();
    }
  };

  const uploadImage = async (qi: number, file: File) => {
    setUploading(qi);
    setErr(null);
    try {
      if (!file.type.startsWith('image/')) throw new Error(t('requiredField'));
      if (file.size > 5 * 1024 * 1024) throw new Error(t('imageTooLarge'));
      const up = await api<{ objectKey: string; uploadUrl: string }>('/api/storage/quiz-image', {
        body: {
          courseId,
          fileName: file.name,
          mimeType: file.type,
          fileSizeBytes: file.size,
        },
      });
      const put = await fetch(up.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!put.ok) throw new Error(`Upload failed: ${put.status}`);
      const preview = URL.createObjectURL(file);
      setQuestions((current) =>
        current.map((question, i) =>
          i === qi ? { ...question, imageKey: up.objectKey, imageUrl: preview } : question,
        ),
      );
    } catch (e) {
      setErr(e as Error);
      toast.error((e as Error).message || t('errorOccurred'));
    } finally {
      setUploading(null);
    }
  };

  const update = (qi: number, patch: Partial<QuestionForm>) => {
    setQuestions((current) => current.map((question, i) => (i === qi ? { ...question, ...patch } : question)));
  };

  return (
    <>
      <span className="flex items-center gap-1">
        <Button variant="ghost" className="!min-h-9 !px-3" onClick={show}>
          {existing ? <Pencil className="inline" size={14} /> : <Plus className="inline" size={14} />}{' '}
          {existing ? t('edit') : t('add')} {t('quiz')}
        </Button>
        {existing && (
          <button
            type="button"
            aria-label={t('delete')}
            title={t('delete')}
            onClick={() => setConfirming(true)}
            className="text-ink-soft hover:text-danger"
          >
            <Trash2 size={14} />
          </button>
        )}
      </span>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('quiz')}
        className="max-w-3xl"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t('cancel')}</Button>
            <Button onClick={save} disabled={upsert.isPending}>
              <Save className="inline" size={16} /> {t('save')}
            </Button>
          </>
        }
      >
        <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto pe-1">
          <Input
            label={t('quiz')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('quiz')}
          />
          <div className="flex flex-col gap-3 rounded-xl border border-line bg-background p-3">
            <span className="text-sm font-bold text-ink">{t('quizSettings')}</span>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label={t('timeLimitMinutesLabel')}
                type="number"
                min={1}
                max={600}
                value={timeLimitMinutes}
                onChange={(e) => setTimeLimitMinutes(e.target.value)}
                placeholder="15"
              />
              <Input
                label={t('maxAttemptsLabel')}
                type="number"
                min={1}
                max={100}
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(e.target.value)}
                placeholder="3"
              />
            </div>
            <div className="flex flex-wrap gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={shuffleQuestions}
                  onChange={(e) => setShuffleQuestions(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                {t('shuffleQuestionsLabel')}
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={shuffleOptions}
                  onChange={(e) => setShuffleOptions(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                {t('shuffleOptionsLabel')}
              </label>
            </div>
          </div>
          {questions.map((q, qi) => (
            <QuizQuestionCard
              key={qi}
              question={q}
              index={qi}
              isUploading={uploading === qi}
              onUpdate={(patch) => update(qi, patch)}
              onRemove={() => setQuestions(questions.filter((_, i) => i !== qi))}
              onUploadImage={(file) => void uploadImage(qi, file)}
            />
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" className="self-start" onClick={() => setQuestions([...questions, blankQuestion()])}>
              <Plus className="inline" size={16} /> {t('question')}
            </Button>
            <Button variant="ghost" className="self-start" onClick={() => setImportOpen(true)}>
              <BookMarked className="inline" size={16} /> {t('importFromBank')}
            </Button>
          </div>
          {err && <ErrorBox error={err} />}
        </div>
      </Dialog>
      <ImportFromBankDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        quizId={existing?.id}
        onImportedQuiz={(updatedQuiz, importedCount) => {
          if (importedCount > 0) {
            const added = updatedQuiz.questions
              .slice(-importedCount)
              .map(formQuestion);
            setQuestions((current) =>
              current.length === 1 && isBlankQuestion(current[0])
                ? added
                : [...current, ...added],
            );
          }
          invalidate();
        }}
        onImportedItems={(bankItems) => {
          const added = bankItems.map(bankItemToQuestionForm);
          setQuestions((current) =>
            current.length === 1 && isBlankQuestion(current[0])
              ? added
              : [...current, ...added],
          );
        }}
      />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`${t('delete')} ${existing?.title ?? t('quiz')}?`}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        destructive
        onConfirm={() => remove.mutate()}
      />
      <ConfirmDialog
        open={confirmEdit}
        onOpenChange={setConfirmEdit}
        title={t('confirmEditQuizTitle')}
        description={t('confirmEditQuizBody')}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        destructive
        onConfirm={() => {
          setConfirmEdit(false);
          upsert.mutate();
        }}
      />
    </>
  );
}
