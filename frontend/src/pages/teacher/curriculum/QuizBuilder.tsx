import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BookMarked, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Button, ConfirmDialog, Dialog, ErrorBox, IconButton, Input } from '../../../components/ui';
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
  const [maxAttempts, setMaxAttempts] = useState('1');
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleOptions, setShuffleOptions] = useState(false);
  const [saveToBank, setSaveToBank] = useState(true);
  const [questions, setQuestions] = useState<QuestionForm[]>([]);
  const [questionErrors, setQuestionErrors] = useState<Record<number, string>>({});
  const questionRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const [err, setErr] = useState<Error | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['teacher-curriculum', courseId] });

  const show = () => {
    setTitle(existing?.title ?? t('quiz'));
    setTimeLimitMinutes(existing?.timeLimitMinutes != null ? String(existing.timeLimitMinutes) : '');
    setMaxAttempts(
      existing
        ? existing.maxAttempts != null
          ? String(existing.maxAttempts)
          : ''
        : '1',
    );
    setShuffleQuestions(Boolean(existing?.shuffleQuestions));
    setShuffleOptions(Boolean(existing?.shuffleOptions));
    setSaveToBank(true);
    setQuestions(existing?.questions.length ? existing.questions.map(formQuestion) : [blankQuestion()]);
    setQuestionErrors({});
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
        saveToBank,
        questions: questions.map((q) => {
          const nonEmptyOptions =
            q.questionType === 'MCQ'
              ? q.options.map((option) => option.trim()).filter(Boolean)
              : undefined;
          return {
            questionType: q.questionType,
            prompt: q.prompt,
            imageKey: q.imageKey,
            options: nonEmptyOptions,
            correctAnswer:
              q.questionType === 'MCQ'
                ? (q.options[q.correctIndex ?? -1] ?? '').trim()
                : q.questionType === 'WRITTEN'
                  ? q.modelAnswer.trim()
                  : q.correctBool,
            ...(q.explanation !== undefined ? { explanation: q.explanation } : {}),
            ...(q.bankItemId ? { bankItemId: q.bankItemId } : {}),
            points: q.points ?? (q.questionType === 'WRITTEN' ? 10 : 1),
          };
        }),
      };
      return existing
        ? api(`/api/teacher/quizzes/${existing.id}`, { method: 'PUT', body })
        : api(`/api/teacher/courses/${courseId}/quizzes`, {
            body: { ...body, targetType, targetId },
          });
    },
    onSuccess: () => {
      setErr(null);
      setQuestionErrors({});
      setOpen(false);
      toast.success(t('saved'));
      invalidate();
      if (saveToBank) {
        void qc.invalidateQueries({ queryKey: ['question-bank'] });
      }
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
    if (!title.trim() || questions.length === 0) {
      setErr(new Error(t('quizValidationError')));
      toast.error(t('quizValidationError'));
      return;
    }
    const nextErrors: Record<number, string> = {};
    questions.forEach((q, qi) => {
      if (!q.prompt.trim() && !q.imageKey) {
        nextErrors[qi] = t('questionMissingPrompt');
        return;
      }
      if (q.questionType === 'MCQ') {
        const nonEmpty = q.options.map((option) => option.trim()).filter(Boolean);
        if (nonEmpty.length < 2) {
          nextErrors[qi] = t('questionMissingOptions');
          return;
        }
        const selected = q.correctIndex !== null ? (q.options[q.correctIndex] ?? '').trim() : '';
        if (!selected || !nonEmpty.includes(selected)) {
          nextErrors[qi] = t('questionMissingCorrectAnswer');
        }
        return;
      }
      if (q.questionType === 'WRITTEN') {
        if (!q.modelAnswer.trim()) {
          nextErrors[qi] = t('questionMissingCorrectAnswer');
        }
        return;
      }
      if (q.correctBool !== 'true' && q.correctBool !== 'false') {
        nextErrors[qi] = t('questionMissingCorrectAnswer');
      }
    });
    const invalidIndices = Object.keys(nextErrors)
      .map(Number)
      .sort((a, b) => a - b);
    if (invalidIndices.length > 0) {
      setQuestionErrors(nextErrors);
      setErr(new Error(t('quizValidationError')));
      toast.error(t('quizValidationError'));
      questionRefs.current[invalidIndices[0]]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
      return;
    }
    setQuestionErrors({});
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
    setQuestionErrors((current) => {
      if (!(qi in current)) return current;
      const next = { ...current };
      delete next[qi];
      return next;
    });
  };

  const removeQuestion = (qi: number) => {
    setQuestions((current) => current.filter((_, i) => i !== qi));
    setQuestionErrors((current) => {
      const next: Record<number, string> = {};
      for (const [key, value] of Object.entries(current)) {
        const idx = Number(key);
        if (idx < qi) next[idx] = value;
        else if (idx > qi) next[idx - 1] = value;
      }
      return next;
    });
  };

  return (
    <>
      <span className="flex items-center gap-1">
        {existing ? (
          <>
            <IconButton
              label={`${t('edit')} ${existing.title}`}
              onClick={show}
              className="!min-h-9 !min-w-9"
            >
              <Pencil size={16} />
            </IconButton>
            <IconButton
              label={t('delete')}
              tone="danger"
              onClick={() => setConfirming(true)}
              className="!min-h-9 !min-w-9"
            >
              <Trash2 size={16} />
            </IconButton>
          </>
        ) : (
          <Button variant="ghost" className="!min-h-9 !px-3 whitespace-nowrap" onClick={show}>
            <Plus className="inline" size={14} /> {t('add')} {t('quiz')}
          </Button>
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
              error={questionErrors[qi]}
              cardRef={(el) => {
                questionRefs.current[qi] = el;
              }}
              onUpdate={(patch) => update(qi, patch)}
              onRemove={() => removeQuestion(qi)}
              onUploadImage={(file) => void uploadImage(qi, file)}
            />
          ))}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-background p-3">
            <input
              type="checkbox"
              checked={saveToBank}
              onChange={(e) => setSaveToBank(e.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 accent-primary"
            />
            <span className="flex flex-col">
              <span className="text-sm font-semibold text-ink">{t('saveToQuestionBank')}</span>
              <span className="text-xs text-ink-soft">{t('saveToQuestionBankHint')}</span>
            </span>
          </label>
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
