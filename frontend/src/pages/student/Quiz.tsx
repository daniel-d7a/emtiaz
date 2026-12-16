import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Play,
  RotateCcw,
  Shuffle,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, studentApi } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { studentCurriculumQuery } from '../../lib/queries';
import { Badge, Button, Card, ConfirmDialog, ErrorBox, Loading, Page } from '../../components/ui';
import { ThemeSurface } from '../../components/TeacherTheme';
import { formatCountdown, getRemainingMs, isExpiringSoon } from '../../features/question-bank/timer';
import type { QuizPayload, QuizSubmission } from '../../../../shared/api';

type LocalResult = QuizSubmission & { answers: Record<string, string> };

function cleanAnswersMap(answers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(answers).filter(([, value]) => value.trim().length > 0),
  );
}

export default function StudentQuizPage() {
  const { groupId, quizId } = useParams({ from: '/student/groups/$groupId/quizzes/$quizId' });
  const { t } = useLang();
  const curriculum = useQuery(studentCurriculumQuery(groupId));

  return (
    <ThemeSurface theme={curriculum.data?.teacher.theme}>
      <StudentQuizRunner
        groupId={groupId}
        quizId={quizId}
        backSlot={
          <Link
            to="/student/groups/$groupId"
            params={{ groupId }}
            className="inline-flex items-center gap-2 text-sm font-semibold text-primary"
          >
            <ArrowLeft size={16} className="rtl:rotate-180" /> {t('backToGroup')}
          </Link>
        }
      />
    </ThemeSurface>
  );
}

export function StudentQuizRunner({
  groupId,
  quizId,
  backSlot,
}: {
  groupId: string;
  quizId: string;
  backSlot?: ReactNode;
}) {
  const { t } = useLang();
  const qc = useQueryClient();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<LocalResult | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const autoSubmittedSessionRef = useRef<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['group-quiz', groupId, quizId],
    queryFn: () => api<QuizPayload>(`/api/student/groups/${groupId}/quizzes/${quizId}`),
  });

  const activeSession = data?.activeSession ?? null;
  const quiz = data?.quiz ?? null;
  const attemptsUsed = data?.attemptsUsed ?? 0;
  const maxAttempts = data?.maxAttempts ?? quiz?.maxAttempts ?? null;
  const remainingAttempts = maxAttempts !== null ? Math.max(0, maxAttempts - attemptsUsed) : null;

  // If there is an active in-progress session, resume it instead of showing a prior best attempt
  const shown = result ?? (activeSession ? null : data?.attempt) ?? null;

  const startMutation = useMutation({
    mutationFn: () => studentApi.startQuiz(quizId, { groupId }),
    onSuccess: (res) => {
      setResult(null);
      setAnswers({});
      setNowMs(Date.now());
      autoSubmittedSessionRef.current = null;
      qc.setQueryData<QuizPayload>(['group-quiz', groupId, quizId], (prev) => ({
        quiz: res.quiz,
        questions: res.questions,
        attempt: prev?.attempt ?? null,
        activeSession: res.session,
        attemptsUsed: res.attemptsUsed,
        maxAttempts: res.maxAttempts,
      }));
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  const submit = useMutation({
    mutationFn: (payload: { sessionId?: string; answers: Record<string, string> }) =>
      api<QuizSubmission>(`/api/student/quizzes/${quizId}/submit`, {
        body: {
          groupId,
          ...(payload.sessionId ? { sessionId: payload.sessionId } : {}),
          answers: payload.answers,
        },
      }),
    onSuccess: (res, variables) => {
      setResult({ ...res, answers: variables.answers });
      toast.success(t('sent'));
      void qc.invalidateQueries({ queryKey: ['group-quiz', groupId, quizId] });
      void qc.invalidateQueries({ queryKey: ['quiz', quizId] });
      void qc.invalidateQueries({ queryKey: ['curriculum', groupId] });
      void qc.invalidateQueries({ queryKey: ['grades', groupId] });
      void qc.invalidateQueries({ queryKey: ['student-home'] });
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  const expiresAt = activeSession?.expiresAt ?? null;

  useEffect(() => {
    if (!expiresAt || shown) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [expiresAt, shown]);

  const remainingMs = expiresAt ? getRemainingMs(expiresAt, nowMs) : null;
  const expiringSoon = remainingMs !== null && isExpiringSoon(remainingMs);
  const timerExpired = remainingMs !== null && remainingMs <= 0;

  useEffect(() => {
    if (
      shown ||
      !activeSession ||
      !expiresAt ||
      remainingMs === null ||
      remainingMs > 0 ||
      submit.isPending ||
      autoSubmittedSessionRef.current === activeSession.id
    ) {
      return;
    }
    autoSubmittedSessionRef.current = activeSession.id;
    setConfirming(false);
    submit.mutate({
      sessionId: activeSession.id,
      answers: cleanAnswersMap(answersRef.current),
    });
  }, [shown, activeSession, expiresAt, remainingMs, submit]);

  const needsStart = Boolean(
    quiz &&
      !shown &&
      !activeSession &&
      (quiz.timeLimitMinutes != null ||
        quiz.shuffleQuestions ||
        quiz.shuffleOptions ||
        maxAttempts !== null),
  );

  const canStartAnotherAttempt = Boolean(
    quiz &&
      shown &&
      !activeSession &&
      (maxAttempts !== null
        ? attemptsUsed < maxAttempts
        : quiz.timeLimitMinutes != null ||
          quiz.shuffleQuestions ||
          quiz.shuffleOptions),
  );

  const triggerManualSubmit = () => {
    submit.mutate({
      sessionId: activeSession?.id,
      answers: cleanAnswersMap(answers),
    });
  };

  return (
    <Page title={quiz?.title ?? t('quiz')}>
      {backSlot && <div className="mb-5">{backSlot}</div>}

      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : data && quiz ? (
        shown ? (
          <div className="flex flex-col gap-4">
            <Card>
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 grow">
                  <h1 className="text-xl font-bold">{quiz.title}</h1>
                  <p className="text-sm text-ink-soft">{t('quizResult')}</p>
                </div>
                {maxAttempts !== null && (
                  <Badge tone={remainingAttempts === 0 ? 'secondary' : 'neutral'} className="tabular-nums">
                    {t('attemptsRemainingLabel')
                      .replace('{remaining}', String(remainingAttempts ?? 0))
                      .replace('{max}', String(maxAttempts))}
                  </Badge>
                )}
                {shown.pending ? (
                  <Badge>
                    <Clock className="inline" size={14} /> {t('pending')}
                  </Badge>
                ) : (
                  <Badge tone="primary" className="tabular-nums">
                    {shown.score}/{shown.maxScore}
                  </Badge>
                )}
              </div>
              {canStartAnotherAttempt && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
                  <span className="text-xs text-ink-soft">
                    {maxAttempts !== null
                      ? t('attemptsRemainingLabel')
                          .replace('{remaining}', String(remainingAttempts ?? 0))
                          .replace('{max}', String(maxAttempts))
                      : t('unlimitedAttemptsLabel')}
                  </span>
                  <Button
                    variant="ghost"
                    disabled={startMutation.isPending}
                    onClick={() => startMutation.mutate()}
                    data-testid="start-new-attempt-btn"
                  >
                    <RotateCcw className="inline" size={16} />{' '}
                    {startMutation.isPending ? '…' : t('startNewAttempt')}
                  </Button>
                </div>
              )}
              {startMutation.error && (
                <div className="mt-3">
                  <ErrorBox error={startMutation.error} />
                </div>
              )}
            </Card>

            {data.questions.map((q, i) => {
              const r = shown.result.find((x) => x.questionId === q.id);
              const given = shown.answers[q.id];
              const awaitingGrade = shown.pending && q.questionType === 'WRITTEN';
              return (
                <Card key={q.id} className={r?.correct ? 'border-primary/40' : 'border-line'}>
                  <div className="mb-2 flex items-start gap-2">
                    {awaitingGrade ? (
                      <Clock size={18} className="mt-0.5 shrink-0 text-ink-soft" />
                    ) : r?.correct ? (
                      <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-primary" />
                    ) : (
                      <XCircle size={18} className="mt-0.5 shrink-0 text-secondary" />
                    )}
                    <p className="font-semibold">
                      {i + 1}. {q.prompt}
                    </p>
                  </div>
                  {q.imageUrl && (
                    <img
                      src={q.imageUrl}
                      alt=""
                      className="mb-3 max-h-64 rounded-xl border border-line object-contain"
                    />
                  )}
                  <dl className="grid gap-1 text-sm">
                    <div className="flex flex-wrap gap-1">
                      <dt className="text-ink-soft">{t('yourAnswer')}:</dt>
                      <dd>{given ? formatAnswer(given, t) : t('notAnswered')}</dd>
                    </div>
                    {!awaitingGrade && (
                      <div className="flex flex-wrap gap-1">
                        <dt className="text-ink-soft">
                          {q.questionType === 'WRITTEN' ? t('modelAnswer') : t('correctAnswer')}:
                        </dt>
                        <dd className="font-semibold text-primary">
                          {formatAnswer(r?.expected ?? '', t)}
                        </dd>
                      </div>
                    )}
                    {r?.explanation && <p className="text-ink-soft">{r.explanation}</p>}
                  </dl>
                </Card>
              );
            })}
          </div>
        ) : needsStart ? (
          <div data-testid="quiz-prestart-card">
          <Card className="flex flex-col gap-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h1 className="text-xl font-bold text-ink">{quiz.title}</h1>
                <p className="mt-1 text-sm text-ink-soft">{t('timedQuizReadyTitle')}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {quiz.timeLimitMinutes != null && (
                  <Badge tone="primary" className="gap-1 tabular-nums">
                    <Clock size={13} />{' '}
                    {t('timeLimitMinutesShort').replace('{minutes}', String(quiz.timeLimitMinutes))}
                  </Badge>
                )}
                {(quiz.shuffleQuestions || quiz.shuffleOptions) && (
                  <Badge className="gap-1">
                    <Shuffle size={13} /> {t('shuffledBadge')}
                  </Badge>
                )}
              </div>
            </div>

            <dl className="grid gap-3 rounded-xl border border-line bg-background p-4 sm:grid-cols-3">
              <div>
                <dt className="text-xs font-semibold text-ink-soft">{t('quizDurationLabel')}</dt>
                <dd className="mt-1 text-base font-bold tabular-nums text-ink">
                  {quiz.timeLimitMinutes != null
                    ? t('timeLimitMinutesShort').replace('{minutes}', String(quiz.timeLimitMinutes))
                    : t('quizUntimedLabel')}
                </dd>
              </div>
              {data.questions.length > 0 && (
                <div>
                  <dt className="text-xs font-semibold text-ink-soft">
                    {t('quizQuestionCountLabel')}
                  </dt>
                  <dd className="mt-1 text-base font-bold tabular-nums text-ink">
                    {data.questions.length}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-xs font-semibold text-ink-soft">{t('quizAttempts')}</dt>
                <dd className="mt-1 text-base font-bold tabular-nums text-ink">
                  {maxAttempts !== null
                    ? t('attemptsRemainingLabel')
                        .replace('{remaining}', String(remainingAttempts ?? 0))
                        .replace('{max}', String(maxAttempts))
                    : t('unlimitedAttemptsLabel')}
                </dd>
              </div>
            </dl>

            {quiz.timeLimitMinutes != null && (
              <p className="rounded-xl border border-line bg-primary-light/30 px-4 py-3 text-sm text-primary-dark">
                {t('timedQuizReadyNotice')}
              </p>
            )}

            {remainingAttempts === 0 ? (
              <div
                className="rounded-xl border border-secondary/30 bg-secondary-light px-4 py-3 text-sm font-semibold text-ink"
                role="alert"
              >
                {t('maxAttemptsReached')}
              </div>
            ) : (
              <div>
                <Button
                  disabled={startMutation.isPending}
                  onClick={() => startMutation.mutate()}
                  data-testid="start-quiz-btn"
                >
                  <Play className="inline" size={16} />{' '}
                  {startMutation.isPending ? '…' : t('startQuiz')}
                </Button>
              </div>
            )}

            {startMutation.error && <ErrorBox error={startMutation.error} />}
          </Card>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setConfirming(true);
            }}
          >
            {(expiresAt !== null || maxAttempts !== null) && (
              <div className="sticky top-18 z-20" data-testid="quiz-session-bar">
              <Card
                className={`flex flex-wrap items-center justify-between gap-3 ${
                  expiringSoon || timerExpired
                    ? 'border-secondary bg-secondary-light text-ink'
                    : 'border-primary/40 bg-surface'
                }`}
              >
                {remainingMs !== null ? (
                  <div className="flex items-center gap-2">
                    {expiringSoon || timerExpired ? (
                      <AlertTriangle size={18} className="shrink-0 text-secondary" />
                    ) : (
                      <Clock size={18} className="shrink-0 text-primary" />
                    )}
                    <div className="flex flex-col">
                      <span className="text-xs font-semibold text-ink-soft">
                        {t('timeRemainingLabel')}
                      </span>
                      <span
                        dir="ltr"
                        className={`text-lg font-bold tabular-nums ${
                          expiringSoon || timerExpired ? 'text-secondary' : 'text-primary-dark'
                        }`}
                        data-testid="quiz-countdown"
                      >
                        {formatCountdown(remainingMs)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <span className="text-sm font-semibold text-ink">{quiz.title}</span>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {expiringSoon && (
                    <span className="text-xs font-semibold text-secondary">
                      {t('timeExpiringSoon')}
                    </span>
                  )}
                  {timerExpired && submit.isPending && (
                    <span className="text-xs font-semibold text-secondary">
                      {t('autoSubmittingQuiz')}
                    </span>
                  )}
                  {maxAttempts !== null && (
                    <Badge tone="neutral" className="tabular-nums">
                      {t('attemptsRemainingLabel')
                        .replace('{remaining}', String(remainingAttempts ?? 0))
                        .replace('{max}', String(maxAttempts))}
                    </Badge>
                  )}
                </div>
              </Card>
              </div>
            )}

            {data.questions.map((q, i) => (
              <Card key={q.id}>
                <p className="mb-3 font-semibold">
                  {i + 1}. {q.prompt}{' '}
                  <span className="text-sm font-normal text-ink-soft">({q.points})</span>
                </p>
                {q.imageUrl && (
                  <img
                    src={q.imageUrl}
                    alt=""
                    className="mb-3 max-h-64 rounded-xl border border-line object-contain"
                  />
                )}
                {q.options ? (
                  <div className="flex flex-col gap-2">
                    {q.options.map((opt, oi) => (
                      <button
                        key={`${q.id}-${oi}-${opt}`}
                        type="button"
                        aria-pressed={answers[q.id] === opt}
                        onClick={() => setAnswers({ ...answers, [q.id]: opt })}
                        className={`min-h-12 w-full rounded-xl border px-4 py-3 text-start text-sm ${
                          answers[q.id] === opt
                            ? 'border-primary bg-primary-light font-semibold'
                            : 'border-line bg-white hover:border-primary'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                ) : q.questionType === 'TRUE_FALSE' ? (
                  <div className="grid grid-cols-2 gap-2">
                    {(['true', 'false'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        aria-pressed={answers[q.id] === opt}
                        onClick={() => setAnswers({ ...answers, [q.id]: opt })}
                        className={`min-h-12 rounded-xl border px-4 py-3 text-sm ${
                          answers[q.id] === opt
                            ? 'border-primary bg-primary-light font-semibold'
                            : 'border-line bg-white hover:border-primary'
                        }`}
                      >
                        {opt === 'true' ? `✓ ${t('trueLabel')}` : `✗ ${t('falseLabel')}`}
                      </button>
                    ))}
                  </div>
                ) : q.questionType === 'WRITTEN' ? (
                  <textarea
                    className="min-h-24 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-primary"
                    maxLength={5000}
                    value={answers[q.id] ?? ''}
                    onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                  />
                ) : (
                  <input
                    className="min-h-12 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-primary"
                    value={answers[q.id] ?? ''}
                    onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                  />
                )}
              </Card>
            ))}

            {submit.error && <ErrorBox error={submit.error} />}
            <Button type="submit" disabled={submit.isPending}>
              {submit.isPending ? '…' : t('submit')}
            </Button>
          </form>
        )
      ) : (
        <Loading />
      )}

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('confirmSubmit')}
        description={t('confirmSubmitHint')}
        confirmLabel={t('submit')}
        cancelLabel={t('cancel')}
        onConfirm={triggerManualSubmit}
      />
    </Page>
  );
}

function formatAnswer(value: string, t: (key: 'trueLabel' | 'falseLabel') => string) {
  if (value === 'true') return t('trueLabel');
  if (value === 'false') return t('falseLabel');
  return value;
}
