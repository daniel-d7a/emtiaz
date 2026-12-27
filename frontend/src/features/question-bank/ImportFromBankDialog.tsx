import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Shuffle, CheckSquare } from 'lucide-react';
import { toast } from 'sonner';
import {
  onboardingApi,
  questionBankApi,
  type ImportFromQuestionBankDto,
  type QuestionBankFilters,
  type QuestionBankItemDto,
  type QuestionDifficulty,
  type TeacherQuiz,
} from '../../lib/api';
import { localizeName, useLang } from '../../lib/i18n';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ErrorBox,
  Input,
  Select,
  Skeleton,
} from '../../components/ui';

export type ImportFromBankDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  quizId?: string;
  onImportedQuiz?: (quiz: TeacherQuiz, importedCount: number) => void;
  onImportedItems?: (items: QuestionBankItemDto[]) => void;
};

function shuffleSlice<T>(items: readonly T[], count: number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

export function ImportFromBankDialog({
  open,
  onOpenChange,
  quizId,
  onImportedQuiz,
  onImportedItems,
}: ImportFromBankDialogProps) {
  const { t, lang } = useLang();
  const [mode, setMode] = useState<'specific' | 'random'>('specific');

  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState('');
  const [gradeId, setGradeId] = useState('');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty | ''>('');
  const [tag, setTag] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [randomCount, setRandomCount] = useState(5);
  const [err, setErr] = useState<Error | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedIds([]);
    setErr(null);
  }, [open]);

  const filters: QuestionBankFilters = useMemo(
    () => ({
      search: mode === 'specific' ? search.trim() || undefined : undefined,
      subject: subject.trim() || undefined,
      gradeId: gradeId || undefined,
      difficulty: difficulty || undefined,
      tag: tag.trim() || undefined,
    }),
    [mode, search, subject, gradeId, difficulty, tag],
  );

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['question-bank', 'import-picker', filters],
    queryFn: () => questionBankApi.list(filters),
    enabled: open,
  });

  const { data: grades = [] } = useQuery({
    queryKey: ['onboarding-grades'],
    queryFn: () => onboardingApi.listGrades(),
    enabled: open,
  });

  const importMutation = useMutation({
    mutationFn: async () => {
      if (mode === 'specific') {
        if (selectedIds.length === 0) {
          throw new Error(t('selectAtLeastOneQuestion'));
        }
        if (quizId) {
          const res = await questionBankApi.importIntoQuiz(quizId, {
            itemIds: selectedIds,
          });
          return { kind: 'quiz' as const, res };
        }
        const byId = new Map(items.map((it) => [it.id, it]));
        const picked = selectedIds
          .map((id) => byId.get(id))
          .filter((it): it is QuestionBankItemDto => Boolean(it));
        return { kind: 'items' as const, picked };
      }

      const count = Math.max(1, Math.min(60, randomCount || 1));
      if (quizId) {
        const dto: ImportFromQuestionBankDto = {
          randomCount: count,
          ...(subject.trim() ? { subject: subject.trim() } : {}),
          ...(gradeId ? { gradeId } : {}),
          ...(difficulty ? { difficulty } : {}),
          ...(tag.trim() ? { tag: tag.trim() } : {}),
        };
        const res = await questionBankApi.importIntoQuiz(quizId, dto);
        return { kind: 'quiz' as const, res };
      }

      const pool = await questionBankApi.list({
        subject: subject.trim() || undefined,
        gradeId: gradeId || undefined,
        difficulty: difficulty || undefined,
        tag: tag.trim() || undefined,
      });
      if (!pool.length) {
        throw new Error(t('noMatchingQuestions'));
      }
      return { kind: 'items' as const, picked: shuffleSlice(pool, count) };
    },
    onSuccess: (outcome) => {
      if (outcome.kind === 'quiz') {
        toast.success(
          t('importedQuestionsCount').replace('{count}', String(outcome.res.importedCount)),
        );
        onImportedQuiz?.(outcome.res.quiz, outcome.res.importedCount);
      } else {
        toast.success(
          t('importedQuestionsCount').replace('{count}', String(outcome.picked.length)),
        );
        onImportedItems?.(outcome.picked);
      }
      onOpenChange(false);
    },
    onError: (e) => {
      setErr(e as Error);
      toast.error((e as Error).message || t('errorOccurred'));
    },
  });

  const toggleItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const difficultyLabel = (d: QuestionDifficulty) => {
    if (d === 'easy') return t('difficultyEasy');
    if (d === 'hard') return t('difficultyHard');
    return t('difficultyMedium');
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('importFromBank')}
      className="max-w-3xl"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button
            onClick={() => {
              setErr(null);
              importMutation.mutate();
            }}
            disabled={
              importMutation.isPending ||
              (mode === 'specific' && selectedIds.length === 0)
            }
          >
            {importMutation.isPending
              ? '…'
              : mode === 'specific'
                ? t('importSelectedCount').replace('{count}', String(selectedIds.length))
                : t('importRandomAction')}
          </Button>
        </>
      }
    >
      <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto pe-1">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('specific');
              setErr(null);
            }}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${
              mode === 'specific'
                ? 'border-primary bg-primary-light text-primary-dark'
                : 'border-line bg-white text-ink-soft hover:border-primary'
            }`}
          >
            <CheckSquare size={16} /> {t('importSpecificQuestions')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('random');
              setErr(null);
            }}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${
              mode === 'random'
                ? 'border-primary bg-primary-light text-primary-dark'
                : 'border-line bg-white text-ink-soft hover:border-primary'
            }`}
          >
            <Shuffle size={16} /> {t('pickNRandom')}
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {mode === 'specific' && (
            <Input
              label={t('search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('searchQuestionsPlaceholder')}
            />
          )}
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
        </div>

        {mode === 'random' ? (
          <div className="rounded-xl border border-line bg-background p-4">
            <Input
              label={t('randomQuestionCount')}
              type="number"
              min={1}
              max={60}
              value={randomCount}
              onChange={(e) =>
                setRandomCount(Math.max(1, Math.min(60, parseInt(e.target.value, 10) || 1)))
              }
            />
            <p className="mt-2 text-xs text-ink-soft">
              {items.length} {t('question')}
            </p>
          </div>
        ) : isLoading ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState title={t('noMatchingQuestions')} />
        ) : (
          <div className="flex flex-col gap-2">
            {items.map((item) => {
              const checked = selectedIds.includes(item.id);
              return (
                <label
                  key={item.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                    checked
                      ? 'border-primary bg-primary-light/30'
                      : 'border-line bg-white hover:border-primary/60'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleItem(item.id)}
                    className="mt-1 h-4 w-4 shrink-0 accent-primary"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink">{item.prompt}</p>
                    {item.imageUrl && (
                      <img
                        src={item.imageUrl}
                        alt=""
                        className="mt-2 max-h-24 w-fit max-w-full rounded-lg border border-line bg-background object-contain"
                      />
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge>{difficultyLabel(item.difficulty)}</Badge>
                      <Badge tone="neutral" className="tabular-nums">
                        {item.points} {t('points')}
                      </Badge>
                      {item.subject && <Badge tone="primary">{item.subject}</Badge>}
                      {item.tags.map((tg) => (
                        <span key={tg} className="text-xs text-ink-soft">
                          #{tg}
                        </span>
                      ))}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}

        {err && <ErrorBox error={err} />}
      </div>
    </Dialog>
  );
}
