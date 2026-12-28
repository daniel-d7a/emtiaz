import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { api, teacherApi } from '../../../lib/api';
import { formatDateTime, useLang, type Key, type Lang } from '../../../lib/i18n';
import { Badge, Button, Dialog, ErrorBox, Input, Loading } from '../../../components/ui';
import type {
  QuestionType,
  TeacherQuizQuestion,
  TeacherQuizSubmission,
  TeacherQuizSubmissions,
} from '../../../../../shared/api';

function pickDefaultAttemptId(submissions: TeacherQuizSubmission[]): string | null {
  if (submissions.length === 0) return null;
  const pending = submissions
    .filter((s) => s.pending)
    .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
  if (pending.length > 0) return pending[0].id;
  const graded = [...submissions].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime();
  });
  return graded[0].id;
}

function getWrittenGradeError(
  raw: string | undefined,
  maxPoints: number,
  t: (k: Key) => string,
): string | null {
  if (raw === undefined || raw.trim() === '') return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return t('invalidWrittenGrade').replace('{max}', String(maxPoints));
  }
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < 0 || num > maxPoints) {
    return t('invalidWrittenGrade').replace('{max}', String(maxPoints));
  }
  return null;
}

function formatAnswerValue(
  raw: string | undefined,
  questionType: QuestionType,
  t: (k: Key) => string,
): string {
  const trimmed = raw?.trim();
  if (!trimmed) return t('notAnswered');
  if (questionType === 'TRUE_FALSE') {
    const lower = trimmed.toLowerCase();
    if (lower === 'true') return t('trueLabel');
    if (lower === 'false') return t('falseLabel');
  }
  return trimmed;
}

function getQuestionTypeLabel(questionType: QuestionType, t: (k: Key) => string): string {
  if (questionType === 'TRUE_FALSE') return t('trueFalse');
  if (questionType === 'WRITTEN') return t('writtenQuestion');
  return t('mcq');
}

function SubmissionReviewContent({
  submission,
  questions,
  values,
  onGradeChange,
  lang,
  t,
}: {
  submission: TeacherQuizSubmission;
  questions: TeacherQuizQuestion[];
  values: Record<string, string>;
  onGradeChange: (questionId: string, value: string) => void;
  lang: Lang;
  t: (k: Key) => string;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-background p-3.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-base font-bold text-ink">{submission.student.name}</span>
          <span className="text-xs text-ink-soft">
            {t('submittedAt')}: {formatDateTime(submission.submittedAt, lang)}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-base font-bold tabular-nums text-ink">
            {submission.score} <span className="text-sm font-normal text-ink-soft">/ {submission.maxScore}</span>
          </span>
          <Badge
            className={
              submission.pending
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }
          >
            {submission.pending ? t('pending') : t('graded')}
          </Badge>
        </div>
      </div>

      {questions.map((question, index) => {
        const maxPoints = question.points ?? (question.questionType === 'WRITTEN' ? 10 : 1);
        const rawAnswer = submission.answers[question.id] ?? '';
        const hasAnswer = rawAnswer.trim() !== '';

        if (question.questionType === 'WRITTEN') {
          const gradeValue = values[question.id] ?? '';
          const gradeError = getWrittenGradeError(gradeValue, maxPoints, t);
          return (
            <div key={question.id} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
                <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-lg bg-background px-1.5 font-bold tabular-nums text-ink">
                  {index + 1}
                </span>
                <span className="font-semibold">{getQuestionTypeLabel(question.questionType, t)}</span>
                <span className="ms-auto font-semibold tabular-nums">
                  {maxPoints} {t('points')}
                </span>
              </div>

              <p className="text-sm font-semibold leading-relaxed text-ink">{question.prompt}</p>

              {question.imageUrl && (
                <img
                  src={question.imageUrl}
                  alt={question.prompt}
                  className="max-h-72 self-start rounded-xl border border-line bg-background object-contain"
                />
              )}

              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-ink-soft">{t('studentAnswer')}</span>
                <p
                  className={`whitespace-pre-wrap rounded-xl border border-line bg-background p-3 text-sm leading-relaxed ${
                    hasAnswer ? 'text-ink' : 'text-ink-soft'
                  }`}
                >
                  {hasAnswer ? rawAnswer : t('notAnswered')}
                </p>
              </div>

              {question.correctAnswer?.trim() && (
                <div className="flex flex-col gap-1 rounded-xl border border-line bg-background/60 p-3 text-sm">
                  <span className="text-xs font-semibold text-ink-soft">{t('modelAnswer')}</span>
                  <p className="whitespace-pre-wrap leading-relaxed text-ink">{question.correctAnswer}</p>
                </div>
              )}

              <div className="max-w-[220px]">
                <Input
                  label={`${t('points')} (0 - ${maxPoints})`}
                  type="number"
                  min={0}
                  max={maxPoints}
                  step={1}
                  inputMode="numeric"
                  className="tabular-nums"
                  value={gradeValue}
                  error={gradeError ?? undefined}
                  onChange={(e) => onGradeChange(question.id, e.target.value)}
                />
              </div>
            </div>
          );
        }

        const isCorrect =
          hasAnswer &&
          rawAnswer.trim().toLowerCase() === (question.correctAnswer ?? '').trim().toLowerCase();
        const formattedAnswer = formatAnswerValue(rawAnswer, question.questionType, t);
        const formattedCorrect = formatAnswerValue(question.correctAnswer, question.questionType, t);

        return (
          <div key={question.id} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
              <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-lg bg-background px-1.5 font-bold tabular-nums text-ink">
                {index + 1}
              </span>
              <span className="font-semibold">{getQuestionTypeLabel(question.questionType, t)}</span>
              <span className="ms-auto font-semibold tabular-nums">
                {maxPoints} {t('points')}
              </span>
            </div>

            <p className="text-sm font-semibold leading-relaxed text-ink">{question.prompt}</p>

            {question.imageUrl && (
              <img
                src={question.imageUrl}
                alt={question.prompt}
                className="max-h-72 self-start rounded-xl border border-line bg-background object-contain"
              />
            )}

            <div
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-sm ${
                isCorrect
                  ? 'border-emerald-200 bg-emerald-50/60 text-ink'
                  : 'border-danger/30 bg-danger-light/40 text-ink'
              }`}
            >
              {isCorrect ? (
                <CheckCircle2 size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-emerald-600" />
              ) : (
                <XCircle size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-danger" />
              )}
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className={`text-xs font-semibold ${isCorrect ? 'text-emerald-700' : 'text-danger'}`}>
                  {isCorrect ? t('correctLabel') : hasAnswer ? t('incorrectLabel') : t('notAnswered')}
                </span>
                {hasAnswer && <span className="leading-relaxed text-ink">{formattedAnswer}</span>}
              </div>
            </div>

            {!isCorrect && question.correctAnswer?.trim() && (
              <div className="flex flex-col gap-0.5 rounded-xl border border-emerald-200/80 bg-background p-3 text-sm">
                <span className="text-xs font-semibold text-emerald-700">{t('correctAnswer')}</span>
                <span className="leading-relaxed text-ink">{formattedCorrect}</span>
              </div>
            )}

            {question.explanation?.trim() && (
              <div className="flex flex-col gap-0.5 rounded-xl border border-line bg-background p-3 text-sm">
                <span className="text-xs font-semibold text-ink-soft">{t('explanationLabel')}</span>
                <p className="whitespace-pre-wrap leading-relaxed text-ink-soft">{question.explanation}</p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function QuizSubmissionsDialog({
  groupId,
  quizId,
  title,
  studentId,
  studentName,
  onClose,
}: {
  groupId: string;
  quizId: string;
  title: string;
  studentId?: string;
  studentName?: string;
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const singleStudentMode = Boolean(studentId);
  const { data, isLoading, error } = useQuery<TeacherQuizSubmissions>({
    queryKey: ['quiz-submissions', groupId, quizId, studentId ?? 'all'],
    queryFn: () => teacherApi.getQuizSubmissions(groupId, quizId, studentId),
    refetchOnWindowFocus: false,
  });

  const [grades, setGrades] = useState<Record<string, Record<string, string>>>({});
  const [selectedAttemptId, setSelectedAttemptId] = useState<string | null>(null);

  const orderedAttempts = useMemo(() => {
    if (!data) return [];
    if (!singleStudentMode) return data.submissions;
    return [...data.submissions].sort(
      (a, b) => new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime(),
    );
  }, [data, singleStudentMode]);

  useEffect(() => {
    if (!data) return;
    setGrades(
      Object.fromEntries(
        data.submissions.map((submission) => [
          submission.id,
          Object.fromEntries(
            Object.entries(submission.writtenGrades ?? {}).map(([questionId, value]) => [
              questionId,
              String(value),
            ]),
          ),
        ]),
      ),
    );
    if (singleStudentMode) {
      setSelectedAttemptId((current) =>
        current && data.submissions.some((s) => s.id === current)
          ? current
          : pickDefaultAttemptId(data.submissions),
      );
    }
  }, [data, singleStudentMode]);

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['quiz-submissions', groupId, quizId] });
    void qc.invalidateQueries({ queryKey: ['gradebook', groupId] });
  };

  const grade = useMutation({
    mutationFn: ({ attemptId, values }: { attemptId: string; values: Record<string, number> }) =>
      api(`/api/teacher/quiz-attempts/${attemptId}/grade`, { method: 'PUT', body: { grades: values } }),
    onSuccess: () => {
      toast.success(t('saved'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  const writtenQuestions = useMemo(
    () => (data ? data.questions.filter((q) => q.questionType === 'WRITTEN') : []),
    [data],
  );

  const activeSubmission = singleStudentMode
    ? orderedAttempts.find((s) => s.id === selectedAttemptId) ?? orderedAttempts[0] ?? null
    : null;

  const isAttemptSaveInvalid = (submission: TeacherQuizSubmission) => {
    const values = grades[submission.id] ?? {};
    return writtenQuestions.some((q) => {
      const raw = values[q.id];
      const maxPoints = q.points ?? 10;
      if (raw === undefined || raw.trim() === '') return true;
      return getWrittenGradeError(raw, maxPoints, t) !== null;
    });
  };

  const saveSubmissionGrades = (submission: TeacherQuizSubmission) => {
    const values = grades[submission.id] ?? {};
    grade.mutate({
      attemptId: submission.id,
      values: Object.fromEntries(writtenQuestions.map((q) => [q.id, Number(values[q.id].trim())])),
    });
  };

  const dialogTitle = studentName ? `${studentName} — ${title}` : `${t('submissions')}: ${title}`;

  const footer = (
    <>
      <Button variant="ghost" onClick={onClose}>
        {t('close')}
      </Button>
      {singleStudentMode && activeSubmission && writtenQuestions.length > 0 && (
        <Button
          disabled={grade.isPending || isAttemptSaveInvalid(activeSubmission)}
          onClick={() => saveSubmissionGrades(activeSubmission)}
        >
          {t('saveGrades')}
        </Button>
      )}
    </>
  );

  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={dialogTitle}
      className="!max-w-3xl"
      footer={footer}
    >
      <div className="flex max-h-[68vh] flex-col gap-4 overflow-y-auto pe-1">
        {isLoading ? (
          <Loading />
        ) : error ? (
          <ErrorBox error={error} />
        ) : !data ? null : data.submissions.length === 0 ? (
          <p className="rounded-xl border border-line bg-background p-4 text-sm text-ink-soft">
            {singleStudentMode ? t('noQuizAttempt') : t('noSubmissions')}
          </p>
        ) : singleStudentMode && activeSubmission ? (
          <>
            {orderedAttempts.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {orderedAttempts.map((attempt, idx) => {
                  const isSelected = attempt.id === activeSubmission.id;
                  return (
                    <button
                      key={attempt.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelectedAttemptId(attempt.id)}
                      className={`flex flex-col gap-0.5 rounded-xl border px-3 py-2 text-start text-xs transition-colors ${
                        isSelected
                          ? 'border-primary bg-primary-light/50 text-primary-dark'
                          : 'border-line bg-surface text-ink-soft hover:bg-background hover:text-ink'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 font-bold">
                        <span>{t('attemptNumber').replace('{n}', String(idx + 1))}</span>
                        {attempt.pending ? (
                          <AlertCircle size={13} aria-hidden="true" className="shrink-0 text-amber-600" />
                        ) : (
                          <CheckCircle2 size={13} aria-hidden="true" className="shrink-0 text-emerald-600" />
                        )}
                      </span>
                      <span className="tabular-nums">
                        {attempt.score}/{attempt.maxScore} · {formatDateTime(attempt.submittedAt, lang)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <SubmissionReviewContent
              submission={activeSubmission}
              questions={data.questions}
              values={grades[activeSubmission.id] ?? {}}
              onGradeChange={(questionId, value) =>
                setGrades((current) => ({
                  ...current,
                  [activeSubmission.id]: {
                    ...current[activeSubmission.id],
                    [questionId]: value,
                  },
                }))
              }
              lang={lang}
              t={t}
            />
          </>
        ) : (
          orderedAttempts.map((submission) => (
            <div key={submission.id} className="flex flex-col gap-3 rounded-xl border border-line bg-background/40 p-3">
              <SubmissionReviewContent
                submission={submission}
                questions={data.questions}
                values={grades[submission.id] ?? {}}
                onGradeChange={(questionId, value) =>
                  setGrades((current) => ({
                    ...current,
                    [submission.id]: {
                      ...current[submission.id],
                      [questionId]: value,
                    },
                  }))
                }
                lang={lang}
                t={t}
              />
              {writtenQuestions.length > 0 && (
                <div className="flex justify-end">
                  <Button
                    disabled={grade.isPending || isAttemptSaveInvalid(submission)}
                    onClick={() => saveSubmissionGrades(submission)}
                  >
                    {t('saveGrades')}
                  </Button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </Dialog>
  );
}
