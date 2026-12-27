import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight, CheckCircle2, Clock, FileCheck2, Lock, NotebookPen, Paperclip, Star, Trophy,
} from 'lucide-react';
import { api, reviewsApi } from '../../lib/api';
import { studentCurriculumQuery } from '../../lib/queries';
import { formatDateTime, useLang } from '../../lib/i18n';
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, Page, StatCard } from '../../components/ui';
import { ThemeHero, ThemeSurface } from '../../components/TeacherTheme';
import { StudentLiveSessionsCard } from '../../features/live-sessions';
import { RateTeacherModal } from './RateTeacherModal';
import type {
  GradeQuiz,
  QuizPayload,
  StudentGrades as Grades,
  StudentHomeworkGrade,
  StudentLesson,
} from '../../../../shared/api';

function percentOf(score: number, maxScore: number): number {
  if (!maxScore || maxScore <= 0) return 0;
  return Math.round((Math.min(score, maxScore) / maxScore) * 100);
}

function quizScopeLabel(
  scope: GradeQuiz['scope'] | undefined,
  t: (k: 'courseQuiz' | 'moduleQuiz' | 'lessonQuiz') => string,
): string | null {
  if (scope === 'course') return t('courseQuiz');
  if (scope === 'module') return t('moduleQuiz');
  if (scope === 'lesson') return t('lessonQuiz');
  return null;
}

function homeworkStatusMeta(
  hw: StudentHomeworkGrade,
  t: (k: 'graded' | 'pendingReview' | 'revisionRequested' | 'notSubmitted' | 'submitted') => string,
): { label: string; tone: 'primary' | 'secondary' | 'neutral' } {
  switch (hw.status) {
    case 'GRADED':
      return { label: t('graded'), tone: 'primary' };
    case 'SUBMITTED':
      return { label: t('pendingReview'), tone: 'secondary' };
    case 'REVISION_REQUESTED':
      return { label: t('revisionRequested'), tone: 'secondary' };
    case 'NOT_SUBMITTED':
    default:
      return { label: t('notSubmitted'), tone: 'neutral' };
  }
}

export default function StudentGroup() {
  const { groupId } = useParams({ from: '/student/groups/$groupId' });
  const { t, lang } = useLang();
  const [tab, setTab] = useState<'lessons' | 'grades'>('lessons');
  const [rateOpen, setRateOpen] = useState(false);

  const { data, isLoading, error } = useQuery(studentCurriculumQuery(groupId));
  const gradesQuery = useQuery({
    queryKey: ['grades', groupId],
    queryFn: () => api<Grades>(`/api/student/groups/${groupId}/grades`),
    enabled: tab === 'grades',
  });

  const teacherId = data?.teacher.id ?? '';
  const reviewableQuery = useQuery({
    queryKey: ['student-reviewable-teachers'],
    queryFn: () => reviewsApi.listReviewableTeachers(),
    enabled: Boolean(teacherId),
  });
  const existingReview = teacherId
    ? (reviewableQuery.data?.find((item) => item.teacherId === teacherId)?.myReview ?? null)
    : null;

  const ordered = data?.modules.flatMap((m) => m.lessons) ?? [];
  const currentLessonId = ordered.find((l) => l.unlocked && !l.completed)?.id ?? null;
  const currentModuleId = data?.modules.find((m) =>
    m.lessons.some((l) => l.id === currentLessonId),
  )?.id;
  const totalLessons = ordered.length;
  const doneLessons = ordered.filter((l) => l.completed).length;

  const grades = gradesQuery.data;
  const homeworkList = grades?.homework ?? [];
  const gradedHomeworkCount = homeworkList.filter((h) => h.status === 'GRADED' && h.score !== null).length;
  const submittedHomeworkCount = homeworkList.filter((h) => h.status !== 'NOT_SUBMITTED').length;

  const overallAverage = (() => {
    if (!grades) return null;
    if (typeof grades.gradePercent === 'number') return grades.gradePercent;
    let earned = 0;
    let max = 0;
    for (const q of grades.quizzes) {
      if (!q.pending) {
        earned += Math.min(q.score, q.maxScore);
        max += q.maxScore;
      }
    }
    for (const m of grades.manual) {
      if (m.score !== null) {
        earned += m.score;
        max += m.maxScore;
      }
    }
    for (const h of homeworkList) {
      if (h.status === 'GRADED' && h.score !== null) {
        earned += h.score;
        max += h.maxScore;
      }
    }
    return max > 0 ? Math.round((earned / max) * 100) : null;
  })();

  return (
    <ThemeSurface theme={data?.teacher.theme}>
      <Page
        wide
        title={data ? data.group.name : '…'}
        right={
          <div className="flex gap-2 text-sm">
            <button
              onClick={() => setTab('lessons')}
              className={`min-h-10 rounded-xl px-4 py-2 font-semibold transition ${tab === 'lessons' ? 'bg-primary text-white' : 'border border-line bg-surface hover:border-primary'}`}
            >
              {t('lessons')}
            </button>
            <button
              onClick={() => setTab('grades')}
              className={`min-h-10 rounded-xl px-4 py-2 font-semibold transition ${tab === 'grades' ? 'bg-primary text-white' : 'border border-line bg-surface hover:border-primary'}`}
            >
              {t('myGrades')}
            </button>
          </div>
        }
      >
        {isLoading ? <Loading /> : error ? <ErrorBox error={error} /> : data ? (
          <div className="flex min-w-0 flex-col gap-6">
            <ThemeHero
              theme={data.teacher.theme}
              bannerUrl={data.teacher.bannerUrl}
              avatarUrl={data.teacher.avatarUrl}
              name={data.teacher.name}
              subject={data.course.title}
              showMarquee={false}
            />

            <Card className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 grow">
                <h2 className="text-lg font-bold">{data.course.title}</h2>
                <p className="text-sm text-ink-soft">
                  {t('teacher')}:{' '}
                  {data.teacher.slug ? (
                    <Link to="/t/$slug" params={{ slug: data.teacher.slug }} className="font-semibold text-primary underline">
                      {data.teacher.name}
                    </Link>
                  ) : data.teacher.name}
                </p>
              </div>
              <Badge tone="primary" className="tabular-nums">{doneLessons}/{totalLessons} {t('lessons')}</Badge>
              <Badge className="tabular-nums">{data.modules.length} {t('modules')}</Badge>
              {teacherId && (
                <Button
                  variant="ghost"
                  className="!min-h-10 !px-3.5 !py-2 !text-sm"
                  onClick={() => setRateOpen(true)}
                >
                  <Star
                    size={16}
                    className={existingReview ? 'fill-amber-400 text-amber-400' : 'text-ink-soft'}
                  />
                  {existingReview ? t('editReview') : t('rateTeacher')}
                </Button>
              )}
            </Card>

            {tab === 'lessons' && (
              <div className="flex min-w-0 flex-col gap-5">
                <StudentLiveSessionsCard groupId={groupId} />
                {data.modules.map((mod) => {
                  const isCurrent = mod.id === currentModuleId;
                  const items = [
                    ...mod.lessons.map((lesson) => ({ type: 'lesson' as const, order: lesson.displayOrder, lesson })),
                    ...mod.quizzes.map((quiz) => ({ type: 'quiz' as const, order: quiz.displayOrder, quiz })),
                  ].sort((a, b) => a.order - b.order);
                  return (
                    <section
                      key={mod.id}
                      className={`min-w-0 rounded-2xl border p-4 ${isCurrent ? 'border-primary bg-primary-light/20' : 'border-line bg-surface'}`}
                    >
                      <div className="mb-3 flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold">{mod.title}</h2>
                        {isCurrent && <Badge tone="primary">{t('currentUnit')}</Badge>}
                        <Badge className="tabular-nums">{mod.lessons.length} {t('lessons')}</Badge>
                      </div>
                      <div className="flex min-w-0 flex-col gap-2">
                        {items.map((item) =>
                          item.type === 'quiz' ? (
                            <StudentQuiz key={item.quiz.id} quizId={item.quiz.id} groupId={groupId} />
                          ) : (
                            <div key={item.lesson.id} className="flex min-w-0 flex-col gap-2">
                              <LessonRow
                                lesson={item.lesson}
                                groupId={groupId}
                                current={item.lesson.id === currentLessonId}
                              />
                              {item.lesson.unlocked && item.lesson.quizzes.map((quiz) => (
                                <StudentQuiz key={quiz.id} quizId={quiz.id} groupId={groupId} />
                              ))}
                            </div>
                          ),
                        )}
                      </div>
                    </section>
                  );
                })}

                {data.quizzes.length > 0 && (
                  <section className="min-w-0">
                    <h2 className="mb-3 text-lg font-bold">{t('finalQuiz')}</h2>
                    <div className="flex flex-col gap-2">
                      {data.quizzes.map((quiz) => (
                        <StudentQuiz key={quiz.id} quizId={quiz.id} groupId={groupId} />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}

            {tab === 'grades' && (
              gradesQuery.isLoading ? (
                <Loading />
              ) : gradesQuery.error ? (
                <ErrorBox error={gradesQuery.error} />
              ) : grades ? (
                <section className="flex flex-col gap-5">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <StatCard
                      label={t('averageGrade')}
                      value={overallAverage !== null ? `${overallAverage}%` : '—'}
                    />
                    <StatCard
                      label={t('quizzes')}
                      value={grades.quizzes.length}
                    />
                    <StatCard
                      label={t('childHomework')}
                      value={
                        homeworkList.length > 0
                          ? `${gradedHomeworkCount}/${homeworkList.length}`
                          : '0'
                      }
                      hint={
                        homeworkList.length > 0
                          ? `${t('submitted')}: ${submittedHomeworkCount}/${homeworkList.length}`
                          : undefined
                      }
                    />
                  </div>

                  {grades.quizzes.length === 0 && homeworkList.length === 0 ? (
                    <EmptyState title={t('myGrades')} description="—" icon={Trophy} />
                  ) : (
                    <>
                      {grades.quizzes.length > 0 && (
                        <Card>
                          <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
                            <Trophy size={18} className="text-primary" /> {t('quizzes')}
                          </h2>
                          <ul className="flex flex-col divide-y divide-line">
                            {grades.quizzes.map((q) => {
                              const scopeText = quizScopeLabel(q.scope, t);
                              const contextParts = [scopeText, q.unitTitle, q.lessonTitle].filter(Boolean);
                              const pct = percentOf(q.score, q.maxScore);
                              return (
                                <li
                                  key={q.quizId}
                                  className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                                >
                                  <div className="min-w-0 grow space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-bold text-ink">{q.title}</span>
                                      {q.pending && <Badge tone="secondary">{t('pending')}</Badge>}
                                    </div>
                                    {contextParts.length > 0 && (
                                      <p className="text-sm text-ink-soft">{contextParts.join(' · ')}</p>
                                    )}
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft">
                                      {q.submittedAt && (
                                        <span>
                                          {t('submittedAt')}:{' '}
                                          <span className="tabular-nums text-ink">{formatDateTime(q.submittedAt, lang)}</span>
                                        </span>
                                      )}
                                      {typeof q.attemptsCount === 'number' && q.attemptsCount > 0 && (
                                        <span>
                                          {t('attemptsCount')}:{' '}
                                          <span className="font-semibold tabular-nums text-ink">{q.attemptsCount}</span>
                                        </span>
                                      )}
                                      {!q.pending && (
                                        <span className="font-semibold text-primary">{t('graded')}</span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex shrink-0 items-baseline gap-2 sm:flex-col sm:items-end sm:gap-0.5">
                                    <span className="text-lg font-bold tabular-nums text-ink">
                                      {q.score}/{q.maxScore}
                                    </span>
                                    {!q.pending && (
                                      <span className="text-xs font-semibold tabular-nums text-primary">
                                        {pct}%
                                      </span>
                                    )}
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        </Card>
                      )}

                      {homeworkList.length > 0 && (
                        <Card>
                          <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
                            <FileCheck2 size={18} className="text-primary" /> {t('childHomework')}
                          </h2>
                          <ul className="flex flex-col divide-y divide-line">
                            {homeworkList.map((h) => {
                              const statusMeta = homeworkStatusMeta(h, t);
                              const isGraded = h.status === 'GRADED' && h.score !== null;
                              const pct = h.score !== null ? percentOf(h.score, h.maxScore) : null;
                              return (
                                <li
                                  key={h.homeworkId}
                                  className="flex flex-col gap-2 py-3.5"
                                >
                                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                                    <div className="min-w-0 grow space-y-1">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-bold text-ink">{h.title}</span>
                                        <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft">
                                        {h.lessonTitle && (
                                          <span>
                                            {t('lesson')}: <span className="text-ink">{h.lessonTitle}</span>
                                          </span>
                                        )}
                                        {h.dueDate && (
                                          <span>
                                            {t('dueDate')}:{' '}
                                            <span className="tabular-nums text-ink">{formatDateTime(h.dueDate, lang)}</span>
                                          </span>
                                        )}
                                        {h.submittedAt && (
                                          <span>
                                            {t('submittedAt')}:{' '}
                                            <span className="tabular-nums text-ink">{formatDateTime(h.submittedAt, lang)}</span>
                                          </span>
                                        )}
                                        {h.gradedAt && (
                                          <span>
                                            {t('gradedAt')}:{' '}
                                            <span className="tabular-nums text-ink">{formatDateTime(h.gradedAt, lang)}</span>
                                          </span>
                                        )}
                                        {h.isLate && (
                                          <span className="font-bold text-danger">{t('late')}</span>
                                        )}
                                      </div>
                                    </div>
                                    <div className="flex shrink-0 items-baseline gap-2 sm:flex-col sm:items-end sm:gap-0.5">
                                      <span className="text-lg font-bold tabular-nums text-ink">
                                        {h.score !== null ? h.score : '—'}/{h.maxScore}
                                      </span>
                                      {isGraded && pct !== null && (
                                        <span className="text-xs font-semibold tabular-nums text-primary">
                                          {pct}%
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  {h.teacherFeedback?.trim() && (
                                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950">
                                      <span className="font-bold">{t('teacherFeedback')}: </span>
                                      <span className="whitespace-pre-wrap">{h.teacherFeedback}</span>
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </Card>
                      )}
                    </>
                  )}
                </section>
              ) : null
            )}

            <p className="text-center">
              <Link to="/student/dashboard" className="text-sm text-primary underline">{t('home')}</Link>
            </p>
          </div>
        ) : <Loading />}

        {data && teacherId && (
          <RateTeacherModal
            open={rateOpen}
            onOpenChange={setRateOpen}
            teacherId={teacherId}
            teacherName={data.teacher.name}
            existingReview={existingReview}
          />
        )}
      </Page>
    </ThemeSurface>
  );
}

function LessonRow({ lesson, groupId, current }: { lesson: StudentLesson; groupId: string; current: boolean }) {
  const { t } = useLang();
  const body = (
    <Card className={`flex min-w-0 flex-wrap items-center gap-3 ${current ? 'border-primary' : ''} ${lesson.unlocked ? 'transition hover:border-primary' : 'opacity-60'}`}>
      <span className="flex min-w-0 grow items-center gap-2 font-semibold">
        {!lesson.unlocked ? (
          <Lock size={16} className="shrink-0 text-ink-soft" />
        ) : lesson.completed ? (
          <CheckCircle2 size={18} className="shrink-0 text-primary" />
        ) : (
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-primary" />
        )}
        <span className="truncate">{lesson.title}</span>
      </span>
      <span className="flex flex-wrap items-center gap-2">
        {lesson.hasQuiz && <NotebookPen size={15} className="text-ink-soft" aria-label={t('quiz')} />}
        {lesson.attachments.length > 0 && (
          <span className="flex items-center gap-1 text-xs text-ink-soft">
            <Paperclip size={14} /> {lesson.attachments.length}
          </span>
        )}
        {!lesson.unlocked ? (
          <Badge>{t('locked')}</Badge>
        ) : lesson.completed ? (
          <Badge tone="primary">{t('completed')}</Badge>
        ) : current ? (
          <Badge tone="primary">{t('current')}</Badge>
        ) : null}
        {lesson.unlocked && <ArrowRight size={16} className="shrink-0 text-ink-soft rtl:rotate-180" />}
      </span>
    </Card>
  );

  if (!lesson.unlocked) return body;
  return (
    <Link
      to="/student/groups/$groupId/lessons/$lessonId"
      params={{ groupId, lessonId: lesson.id }}
      className="block min-w-0"
    >
      {body}
    </Link>
  );
}

export function StudentQuiz({ lessonId, quizId, groupId }: { lessonId?: string; quizId?: string; groupId: string }) {
  const { t } = useLang();
  const { data: quiz } = useQuery({
    queryKey: ['quiz', quizId ?? lessonId],
    queryFn: () =>
      quizId
        ? api<QuizPayload>(`/api/student/groups/${groupId}/quizzes/${quizId}`)
        : api<QuizPayload>(`/api/student/lessons/${lessonId}/quiz?groupId=${groupId}`),
    enabled: !!(quizId || lessonId),
  });

  if (!quiz?.quiz?.id) return null;
  const attempt = quiz.attempt ?? null;

  return (
    <Card className="border-primary/30 bg-primary-light/30">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 grow">
          <h3 className="font-bold">{t('quiz')}: {quiz.quiz.title}</h3>
          {attempt && (
            <p className="text-sm text-ink-soft">
              {t('yourScore')}: <span className="font-bold tabular-nums text-primary">{attempt.score}/{attempt.maxScore}</span>
            </p>
          )}
        </div>
        {attempt?.pending ? (
          <Badge><Clock className="inline" size={14} /> {t('pending')}</Badge>
        ) : attempt ? (
          <Badge tone="primary">{t('completed')}</Badge>
        ) : null}
        <Link
          to="/student/groups/$groupId/quizzes/$quizId"
          params={{ groupId, quizId: quiz.quiz.id }}
          className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white transition hover:bg-primary-dark"
        >
          {attempt ? t('viewAnswers') : t('startQuiz')}
        </Link>
      </div>
    </Card>
  );
}
