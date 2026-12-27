import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookMarked, ImagePlus, Pencil, Plus, Search, Tag, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  onboardingApi,
  questionBankApi,
  type CreateQuestionBankItemDto,
  type GradeItem,
  type QuestionBankFilters,
  type QuestionBankItemDto,
  type QuestionDifficulty,
  type QuestionType,
} from '../../lib/api';
import { localizeName, useLang } from '../../lib/i18n';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorBox,
  FilterLayout,
  Input,
  Page,
  Select,
  Skeleton,
} from '../../components/ui';

const DIFFICULTY_TONE: Record<QuestionDifficulty, 'primary' | 'neutral' | 'secondary'> = {
  easy: 'primary',
  medium: 'neutral',
  hard: 'secondary',
};

function parseTags(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[,،]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, 20);
}

export default function QuestionBankPage() {
  const { t, lang } = useLang();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState('');
  const [gradeId, setGradeId] = useState('');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty | ''>('');
  const [tag, setTag] = useState('');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<QuestionBankItemDto | null>(null);
  const [deleting, setDeleting] = useState<QuestionBankItemDto | null>(null);

  const filters: QuestionBankFilters = useMemo(
    () => ({
      search: search.trim() || undefined,
      subject: subject.trim() || undefined,
      gradeId: gradeId || undefined,
      difficulty: difficulty || undefined,
      tag: tag.trim() || undefined,
    }),
    [search, subject, gradeId, difficulty, tag],
  );

  const { data: items = [], isLoading, error } = useQuery({
    queryKey: ['question-bank', filters],
    queryFn: () => questionBankApi.list(filters),
    placeholderData: keepPreviousData,
  });

  const { data: grades = [] } = useQuery({
    queryKey: ['onboarding-grades'],
    queryFn: () => onboardingApi.listGrades(),
  });

  const remove = useMutation({
    mutationFn: (id: string) => questionBankApi.remove(id),
    onSuccess: () => {
      toast.success(t('deleted'));
      setDeleting(null);
      void qc.invalidateQueries({ queryKey: ['question-bank'] });
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  const hasFilters = Boolean(search || subject || gradeId || difficulty || tag);

  const clearFilters = () => {
    setSearch('');
    setSubject('');
    setGradeId('');
    setDifficulty('');
    setTag('');
  };

  const difficultyLabel = (d: QuestionDifficulty) => {
    if (d === 'easy') return t('difficultyEasy');
    if (d === 'hard') return t('difficultyHard');
    return t('difficultyMedium');
  };

  const typeLabel = (qt: QuestionType) => {
    if (qt === 'TRUE_FALSE') return t('trueFalse');
    if (qt === 'WRITTEN') return t('writtenQuestion');
    return t('mcq');
  };

  return (
    <Page title={t('questionBank')} wide>
      <p className="mb-5 text-sm text-ink-soft">{t('questionBankSubtitle')}</p>

      <FilterLayout
        search={
          <div className="min-w-56 flex-1">
            <Input
              label={t('search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('searchQuestionsPlaceholder')}
            />
          </div>
        }
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
            data-testid="add-question-bank-btn"
          >
            <Plus className="inline" size={18} /> {t('addQuestionToBank')}
          </Button>
        }
        filters={
          <>
            <Input
              label={t('subject')}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={t('subjectPlaceholderShort')}
            />
            <Select
              label={t('grade')}
              value={gradeId}
              onChange={(e) => setGradeId(e.target.value)}
            >
              <option value="">{t('allGrades')}</option>
              {grades.map((g) => (
                <option key={g.id} value={g.id}>
                  {localizeName(g, lang)}
                </option>
              ))}
            </Select>
            <Select
              label={t('difficulty')}
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty | '')}
              data-testid="filter-difficulty"
            >
              <option value="">{t('allDifficulties')}</option>
              <option value="easy">{t('difficultyEasy')}</option>
              <option value="medium">{t('difficultyMedium')}</option>
              <option value="hard">{t('difficultyHard')}</option>
            </Select>
            <Input
              label={t('filterByTag')}
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              placeholder={t('tagsPlaceholder')}
            />
          </>
        }
      >
        {hasFilters && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold tabular-nums text-ink-soft">
              {items.length} {t('question')}
            </span>
            <Button variant="ghost" className="!min-h-9 !px-3 text-sm" onClick={clearFilters}>
              <X className="inline" size={14} /> {t('clearFilters')}
            </Button>
          </div>
        )}

        {isLoading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : error ? (
          <ErrorBox error={error} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={hasFilters ? Search : BookMarked}
            title={hasFilters ? t('noMatchingQuestions') : t('noQuestionBankItems')}
            action={
              hasFilters ? (
                <Button variant="ghost" onClick={clearFilters}>
                  {t('clearFilters')}
                </Button>
              ) : (
                <Button
                  onClick={() => {
                    setEditing(null);
                    setDialogOpen(true);
                  }}
                >
                  <Plus className="inline" size={16} /> {t('addQuestionToBank')}
                </Button>
              )
            }
          />
        ) : (
          <div className="flex flex-col gap-3">
            {items.map((item) => (
              <div key={item.id} data-testid={`bank-item-${item.id}`}>
                <Card className="flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <Badge tone={DIFFICULTY_TONE[item.difficulty]}>
                      {difficultyLabel(item.difficulty)}
                    </Badge>
                    <Badge>{typeLabel(item.questionType)}</Badge>
                    <Badge tone="neutral" className="tabular-nums">
                      {item.points} {t('points')}
                    </Badge>
                    {item.subject && <Badge tone="primary">{item.subject}</Badge>}
                    {item.gradeName && <Badge>{localizeName(item.gradeName, lang)}</Badge>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={t('edit')}
                      title={t('edit')}
                      onClick={() => {
                        setEditing(item);
                        setDialogOpen(true);
                      }}
                      className="rounded-lg p-2 text-ink-soft hover:bg-line/40 hover:text-primary"
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      type="button"
                      aria-label={t('delete')}
                      title={t('delete')}
                      onClick={() => setDeleting(item)}
                      className="rounded-lg p-2 text-ink-soft hover:bg-line/40 hover:text-danger"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>

                <p className="text-base font-semibold text-ink">{item.prompt}</p>

                {item.imageUrl && (
                  <img
                    src={item.imageUrl}
                    alt=""
                    className="max-h-48 w-fit max-w-full rounded-xl border border-line bg-background object-contain"
                  />
                )}

                {item.questionType === 'MCQ' && item.options && (
                  <ul className="grid gap-1.5 sm:grid-cols-2">
                    {item.options.map((opt, idx) => {
                      const isCorrect = opt === item.correctAnswer;
                      return (
                        <li
                          key={`${idx}-${opt}`}
                          className={`rounded-xl border px-3 py-2 text-sm ${
                            isCorrect
                              ? 'border-primary bg-primary-light/60 font-semibold text-primary-dark'
                              : 'border-line bg-background text-ink-soft'
                          }`}
                        >
                          {opt}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {item.questionType === 'TRUE_FALSE' && (
                  <p className="text-sm text-ink-soft">
                    {t('correctAnswer')}:{' '}
                    <span className="font-semibold text-primary-dark">
                      {item.correctAnswer.toLowerCase() === 'true' ? t('trueLabel') : t('falseLabel')}
                    </span>
                  </p>
                )}

                {item.questionType === 'WRITTEN' && (
                  <p className="text-sm text-ink-soft">
                    {t('modelAnswer')}: <span className="font-semibold text-ink">{item.correctAnswer}</span>
                  </p>
                )}

                {item.explanation && (
                  <p className="rounded-xl border border-line bg-background px-3 py-2 text-xs text-ink-soft">
                    {item.explanation}
                  </p>
                )}

                {item.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Tag size={13} className="shrink-0 text-ink-soft" />
                    {item.tags.map((tg) => (
                      <button
                        key={tg}
                        type="button"
                        onClick={() => setTag(tg)}
                        className="rounded-full border border-line bg-background px-2.5 py-0.5 text-xs font-semibold text-ink-soft hover:border-primary hover:text-primary"
                      >
                        #{tg}
                      </button>
                    ))}
                  </div>
                )}
              </Card>
              </div>
            ))}
          </div>
        )}
      </FilterLayout>

      <QuestionBankItemDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditing(null);
        }}
        editing={editing}
        grades={grades}
      />

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(next) => !next && setDeleting(null)}
        title={t('delete')}
        description={t('deleteQuestionBankConfirm')}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        destructive
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </Page>
  );
}

function QuestionBankItemDialog({
  open,
  onOpenChange,
  editing,
  grades,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: QuestionBankItemDto | null;
  grades: GradeItem[];
}) {
  const { t, lang } = useLang();
  const qc = useQueryClient();

  const [questionType, setQuestionType] = useState<QuestionType>('MCQ');
  const [prompt, setPrompt] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [correctIndex, setCorrectIndex] = useState<number | null>(0);
  const [correctBool, setCorrectBool] = useState<'true' | 'false'>('true');
  const [modelAnswer, setModelAnswer] = useState('');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>('medium');
  const [subject, setSubject] = useState('');
  const [gradeId, setGradeId] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [points, setPoints] = useState(1);
  const [explanation, setExplanation] = useState('');
  const [imageKey, setImageKey] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageUploading, setImageUploading] = useState(false);
  const [validationError, setValidationError] = useState<Error | null>(null);

  const revokeIfBlob = (url: string | null) => {
    if (url && url.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  };

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setQuestionType(editing.questionType);
      setPrompt(editing.prompt);
      setOptions(editing.options?.length ? editing.options : ['', '']);
      setCorrectIndex(
        editing.questionType === 'MCQ' && editing.options
          ? Math.max(
              0,
              editing.options.findIndex((o) => o === editing.correctAnswer),
            )
          : 0,
      );
      setCorrectBool(editing.correctAnswer.toLowerCase() === 'false' ? 'false' : 'true');
      setModelAnswer(editing.questionType === 'WRITTEN' ? editing.correctAnswer : '');
      setDifficulty(editing.difficulty);
      setSubject(editing.subject ?? '');
      setGradeId(editing.gradeId ?? '');
      setTagsText(editing.tags.join(', '));
      setPoints(editing.points);
      setExplanation(editing.explanation ?? '');
      setImageKey(editing.imageKey ?? null);
      setImageUrl(editing.imageUrl ?? null);
    } else {
      setQuestionType('MCQ');
      setPrompt('');
      setOptions(['', '']);
      setCorrectIndex(0);
      setCorrectBool('true');
      setModelAnswer('');
      setDifficulty('medium');
      setSubject('');
      setGradeId('');
      setTagsText('');
      setPoints(1);
      setExplanation('');
      setImageKey(null);
      setImageUrl(null);
    }
    setImageUploading(false);
    setValidationError(null);
  }, [open, editing]);

  const handleUploadImage = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setValidationError(new Error(t('requiredField')));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setValidationError(new Error(t('imageTooLarge')));
      return;
    }
    setImageUploading(true);
    setValidationError(null);
    try {
      const up = await questionBankApi.presignImage({
        fileName: file.name,
        mimeType: file.type,
        fileSizeBytes: file.size,
      });
      const put = await fetch(up.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!put.ok) throw new Error(`Upload failed: ${put.status}`);
      revokeIfBlob(imageUrl);
      const preview =
        typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null;
      setImageKey(up.objectKey);
      setImageUrl(preview);
    } catch (err) {
      setValidationError(err as Error);
      toast.error((err as Error).message || t('errorOccurred'));
    } finally {
      setImageUploading(false);
    }
  };

  const handleRemoveImage = () => {
    revokeIfBlob(imageUrl);
    setImageKey(null);
    setImageUrl(null);
  };

  const mutation = useMutation({
    mutationFn: (dto: CreateQuestionBankItemDto) =>
      editing ? questionBankApi.update(editing.id, dto) : questionBankApi.create(dto),
    onSuccess: () => {
      toast.success(t('saved'));
      void qc.invalidateQueries({ queryKey: ['question-bank'] });
      onOpenChange(false);
    },
    onError: (e) => {
      setValidationError(e as Error);
      toast.error((e as Error).message || t('errorOccurred'));
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() && !imageKey) {
      setValidationError(new Error(t('questionMissingPrompt')));
      return;
    }

    let cleanedOptions: string[] | null = null;
    let correctAnswer = '';

    if (questionType === 'MCQ') {
      cleanedOptions = options.map((o) => o.trim());
      if (
        cleanedOptions.length < 2 ||
        cleanedOptions.length > 4 ||
        cleanedOptions.some((o) => !o) ||
        correctIndex === null ||
        !cleanedOptions[correctIndex]
      ) {
        setValidationError(new Error(t('quizValidation')));
        return;
      }
      correctAnswer = cleanedOptions[correctIndex];
    } else if (questionType === 'TRUE_FALSE') {
      correctAnswer = correctBool;
    } else {
      if (!modelAnswer.trim()) {
        setValidationError(new Error(t('quizValidation')));
        return;
      }
      correctAnswer = modelAnswer.trim();
    }

    setValidationError(null);
    mutation.mutate({
      questionType,
      prompt: prompt.trim(),
      imageKey,
      options: cleanedOptions,
      correctAnswer,
      difficulty,
      subject: subject.trim() || null,
      gradeId: gradeId || null,
      tags: parseTags(tagsText),
      points: Math.max(1, points || 1),
      explanation: explanation.trim() || null,
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? t('editQuestionBankItem') : t('addQuestionToBank')}
      className="max-w-2xl"
    >
      {open && (
        <form onSubmit={handleSubmit} className="flex max-h-[75vh] flex-col gap-4 overflow-y-auto pe-1">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label={t('questionTypeLabel')}
            value={questionType}
            onChange={(e) => {
              const next = e.target.value as QuestionType;
              setQuestionType(next);
              if (next === 'WRITTEN' && points === 1) setPoints(10);
              if (next !== 'WRITTEN' && points === 10 && !editing) setPoints(1);
            }}
          >
            <option value="MCQ">{t('mcq')}</option>
            <option value="TRUE_FALSE">{t('trueFalse')}</option>
            <option value="WRITTEN">{t('writtenQuestion')}</option>
          </Select>

          <Select
            label={t('difficulty')}
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}
          >
            <option value="easy">{t('difficultyEasy')}</option>
            <option value="medium">{t('difficultyMedium')}</option>
            <option value="hard">{t('difficultyHard')}</option>
          </Select>
        </div>

        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-soft">{t('questionPrompt')}</span>
          <textarea
            className="w-full rounded-xl border border-line bg-white px-4 py-3 text-sm outline-none focus:border-primary"
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={t('questionPrompt')}
          />
        </label>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold text-ink-soft">{t('questionImage')}</span>
          {(imageUrl || imageKey) && (
            <div className="flex flex-wrap items-start gap-3">
              {imageUrl && (
                <img
                  src={imageUrl}
                  alt=""
                  className="max-h-40 min-w-0 max-w-full rounded-xl border border-line bg-background object-contain"
                />
              )}
              <Button
                type="button"
                variant="ghost"
                className="!min-h-9 !px-3 text-sm text-danger"
                onClick={handleRemoveImage}
              >
                <X className="inline" size={14} /> {t('removeImage')}
              </Button>
            </div>
          )}
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line bg-background px-3 py-2 text-sm font-semibold text-ink-soft hover:border-primary">
            <ImagePlus size={16} className="shrink-0" />
            <span className="min-w-0 truncate">
              {imageUploading ? '…' : t('uploadImage')}
            </span>
            <input
              type="file"
              accept="image/*"
              data-testid="question-bank-image-input"
              className="hidden"
              disabled={imageUploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadImage(file);
                e.target.value = '';
              }}
            />
          </label>
          <p className="text-xs text-ink-soft">{t('imageHint')}</p>
        </div>

        {questionType === 'MCQ' && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-ink-soft">{t('correctAnswer')}</span>
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="bank-mcq-correct"
                  aria-label={`${t('correctAnswer')} ${idx + 1}`}
                  checked={correctIndex === idx}
                  onChange={() => setCorrectIndex(idx)}
                  className="h-4 w-4 shrink-0 accent-primary"
                />
                <input
                  className="min-h-10 w-full min-w-0 rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-primary"
                  value={opt}
                  placeholder={`${t('addOption')} ${idx + 1}`}
                  aria-label={`${t('addOption')} ${idx + 1}`}
                  onChange={(e) => {
                    const next = [...options];
                    next[idx] = e.target.value;
                    setOptions(next);
                  }}
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    aria-label={t('delete')}
                    title={t('delete')}
                    onClick={() => {
                      const next = options.filter((_, i) => i !== idx);
                      setOptions(next);
                      if (correctIndex === idx) setCorrectIndex(0);
                      else if (correctIndex !== null && correctIndex > idx) setCorrectIndex(correctIndex - 1);
                    }}
                    className="shrink-0 text-ink-soft hover:text-danger"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
            {options.length < 4 && (
              <Button
                variant="ghost"
                className="!min-h-9 self-start !px-3"
                onClick={() => setOptions([...options, ''])}
              >
                <Plus className="inline" size={14} /> {t('addOption')}
              </Button>
            )}
          </div>
        )}

        {questionType === 'TRUE_FALSE' && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-ink-soft">{t('correctAnswer')}</span>
            <div className="grid grid-cols-2 gap-2">
              {(['true', 'false'] as const).map((val) => (
                <label
                  key={val}
                  className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm ${
                    correctBool === val ? 'border-primary bg-primary-light font-semibold' : 'border-line bg-white'
                  }`}
                >
                  <input
                    type="radio"
                    name="bank-tf-correct"
                    checked={correctBool === val}
                    onChange={() => setCorrectBool(val)}
                    className="h-4 w-4 accent-primary"
                  />
                  {val === 'true' ? t('trueLabel') : t('falseLabel')}
                </label>
              ))}
            </div>
          </div>
        )}

        {questionType === 'WRITTEN' && (
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-soft">{t('modelAnswer')}</span>
            <textarea
              className="w-full rounded-xl border border-line bg-white px-4 py-3 text-sm outline-none focus:border-primary"
              rows={2}
              value={modelAnswer}
              onChange={(e) => setModelAnswer(e.target.value)}
            />
          </label>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <Input
            label={t('subject')}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={t('subjectPlaceholderShort')}
          />
          <Select
            label={t('gradeOptional')}
            value={gradeId}
            onChange={(e) => setGradeId(e.target.value)}
          >
            <option value="">{t('allGrades')}</option>
            {grades.map((g) => (
              <option key={g.id} value={g.id}>
                {localizeName(g, lang)}
              </option>
            ))}
          </Select>
          <Input
            label={t('points')}
            type="number"
            min={1}
            max={1000}
            value={points}
            onChange={(e) => setPoints(Math.max(1, parseInt(e.target.value, 10) || 1))}
          />
        </div>

        <Input
          label={t('tagsLabel')}
          value={tagsText}
          onChange={(e) => setTagsText(e.target.value)}
          placeholder={t('tagsPlaceholder')}
        />

        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-soft">
            {t('questionExplanation')}
          </span>
          <textarea
            className="w-full rounded-xl border border-line bg-white px-4 py-3 text-sm outline-none focus:border-primary"
            rows={2}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder={t('questionExplanationPlaceholder')}
          />
        </label>

        {validationError && <ErrorBox error={validationError} />}

        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button type="submit" disabled={mutation.isPending || imageUploading}>
            {mutation.isPending ? '…' : t('save')}
          </Button>
        </div>
      </form>
      )}
    </Dialog>
  );
}
