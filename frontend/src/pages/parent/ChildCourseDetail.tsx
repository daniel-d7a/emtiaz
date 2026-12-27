import { useMemo } from 'react';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ClipboardCheck, FileText } from 'lucide-react';
import { api, parentApi } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { Card, EmptyState, ErrorBox, Loading, Page } from '../../components/ui';
import { ChildAvatar } from './Children';
import type { ParentChild, StudentGrades } from '../../../../shared/api';

type FocusedHomeworkRow = {
  id: string;
  title: string;
  maxScore: number;
  score: number | null;
  status: string;
  isLate: boolean;
  teacherFeedback: string | null;
};

type FocusedExamRow = {
  id: string;
  title: string;
  maxScore: number;
  score: number | null;
  pending: boolean;
  note: string | null;
};

export default function ParentChildCourseDetail() {
  const { studentId, groupId } = useParams({
    from: '/parent/children/$studentId/groups/$groupId',
  });
  const { tab: searchTab } = useSearch({
    from: '/parent/children/$studentId/groups/$groupId',
  });
  const tab = searchTab ?? 'homework';
  const navigate = useNavigate();
  const { t } = useLang();

  const children = useQuery({
    queryKey: ['parent-students'],
    queryFn: () => api<ParentChild[]>('/api/parent/students'),
  });

  const grades = useQuery({
    queryKey: ['parent-grades', studentId, groupId],
    queryFn: () =>
      api<StudentGrades>(`/api/parent/students/${studentId}/groups/${groupId}/grades`),
  });

  const homework = useQuery({
    queryKey: ['parent-homework', studentId],
    queryFn: () => parentApi.getChildHomework(studentId),
  });

  const child = useMemo(
    () => children.data?.find((c) => c.id === studentId),
    [children.data, studentId],
  );

  const groupInfo = useMemo(
    () => child?.groups.find((g) => g.group.id === groupId),
    [child, groupId],
  );

  const homeworkRows = useMemo<FocusedHomeworkRow[]>(() => {
    if (grades.data?.homework && grades.data.homework.length > 0) {
      return grades.data.homework.map((hw) => ({
        id: hw.homeworkId,
        title: hw.title,
        maxScore: hw.maxScore,
        score: hw.score,
        status: hw.status,
        isLate: hw.isLate,
        teacherFeedback: hw.teacherFeedback,
      }));
    }
    if (homework.data && homework.data.length > 0) {
      const targetName = groupInfo?.group.name;
      const filtered = targetName
        ? homework.data.filter((hw) => hw.groupName === targetName)
        : homework.data;
      return filtered.map((hw) => ({
        id: hw.id,
        title: hw.title,
        maxScore: hw.maxScore,
        score: hw.submission?.score ?? null,
        status: hw.submission?.status ?? 'NOT_SUBMITTED',
        isLate: hw.submission?.isLate ?? false,
        teacherFeedback: hw.submission?.teacherFeedback ?? null,
      }));
    }
    return [];
  }, [grades.data?.homework, homework.data, groupInfo?.group.name]);

  const examRows = useMemo<FocusedExamRow[]>(() => {
    if (!grades.data) return [];
    const quizRows: FocusedExamRow[] = grades.data.quizzes.map((q) => ({
      id: `quiz:${q.quizId}`,
      title: q.title,
      maxScore: q.maxScore,
      score: q.score,
      pending: q.pending,
      note: null,
    }));
    const manualRows: FocusedExamRow[] = grades.data.manual.map((m) => ({
      id: `manual:${m.columnId}`,
      title: m.title,
      maxScore: m.maxScore,
      score: m.score,
      pending: false,
      note: m.note,
    }));
    return [...quizRows, ...manualRows];
  }, [grades.data]);

  const setTab = (next: 'homework' | 'exams') => {
    void navigate({
      to: '/parent/children/$studentId/groups/$groupId',
      params: { studentId, groupId },
      search: { tab: next },
    });
  };

  const formatHomeworkGrade = (row: FocusedHomeworkRow): string => {
    if (row.status === 'GRADED' && row.score !== null) {
      return `${row.score}/${row.maxScore}`;
    }
    if (row.status === 'REVISION_REQUESTED') return t('revisionRequested');
    if (row.status === 'SUBMITTED') {
      return row.isLate ? t('submittedLate') : t('submitted');
    }
    return t('notSubmitted');
  };

  const pageTitle = groupInfo?.course.title ?? t('childCourses');

  return (
    <Page title={pageTitle} wide>
      <div className="mb-4">
        <Link
          to="/parent/children/$studentId"
          params={{ studentId }}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft transition hover:text-primary"
        >
          <ArrowLeft size={16} className="rtl:rotate-180" />
          <span>{child?.name ?? t('myChildren')}</span>
        </Link>
      </div>

      {(child || groupInfo) && (
        <Card className="mb-5">
          <div className="flex flex-wrap items-center gap-3">
            {child && (
              <ChildAvatar name={child.name} avatarUrl={child.avatarUrl} size="md" />
            )}
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-ink">
                {groupInfo?.course.title ?? child?.name}
              </h2>
              <p className="text-sm text-ink-soft">
                {[child?.name, groupInfo?.group.name, groupInfo?.teacher.name]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
        </Card>
      )}

      <div
        role="tablist"
        aria-label={pageTitle}
        className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1"
      >
        {(['homework', 'exams'] as const).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`course-tab-${key}`}
            aria-selected={tab === key}
            aria-controls={`course-panel-${key}`}
            onClick={() => setTab(key)}
            className={`min-h-10 shrink-0 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition ${
              tab === key
                ? 'bg-primary text-white'
                : 'text-ink-soft hover:bg-primary-light hover:text-primary-dark'
            }`}
          >
            {key === 'homework' ? t('childHomework') : t('exams')}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={`course-panel-${tab}`}
        aria-labelledby={`course-tab-${tab}`}
      >
        {tab === 'homework' ? (
          grades.isLoading && homework.isLoading ? (
            <Loading />
          ) : grades.error && homework.error ? (
            <ErrorBox error={grades.error} />
          ) : homeworkRows.length === 0 ? (
            <EmptyState icon={FileText} title={t('noChildHomework')} />
          ) : (
            <Card className="!p-0 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-start text-sm">
                  <thead className="border-b border-line bg-background text-xs font-semibold text-ink-soft">
                    <tr>
                      <th className="px-4 py-3 text-start">{t('childHomework')}</th>
                      <th className="px-4 py-3 text-start whitespace-nowrap">{t('points')}</th>
                      <th className="px-4 py-3 text-start">{t('teacherNotes')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {homeworkRows.map((row) => (
                      <tr key={row.id} data-testid={`course-homework-row-${row.id}`}>
                        <td className="px-4 py-3 font-semibold text-ink">{row.title}</td>
                        <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                          <span
                            className={
                              row.status === 'GRADED' && row.score !== null
                                ? 'font-bold text-ink'
                                : 'text-ink-soft'
                            }
                          >
                            {formatHomeworkGrade(row)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-ink-soft">
                          {row.teacherFeedback ? (
                            <span className="whitespace-pre-wrap">{row.teacherFeedback}</span>
                          ) : (
                            <span aria-label={t('noNotes')}>—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )
        ) : grades.isLoading ? (
          <Loading />
        ) : grades.error ? (
          <ErrorBox error={grades.error} />
        ) : examRows.length === 0 ? (
          <EmptyState icon={ClipboardCheck} title={t('noQuizzesYet')} />
        ) : (
          <Card className="!p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-sm">
                <thead className="border-b border-line bg-background text-xs font-semibold text-ink-soft">
                  <tr>
                    <th className="px-4 py-3 text-start">{t('exams')}</th>
                    <th className="px-4 py-3 text-start whitespace-nowrap">{t('points')}</th>
                    <th className="px-4 py-3 text-start">{t('teacherNotes')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {examRows.map((row) => (
                    <tr key={row.id} data-testid={`course-exam-row-${row.id}`}>
                      <td className="px-4 py-3 font-semibold text-ink">{row.title}</td>
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                        {row.pending ? (
                          <span className="text-secondary font-semibold">{t('pending')}</span>
                        ) : (
                          <span className="font-bold text-ink">
                            {row.score ?? '—'}/{row.maxScore}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-ink-soft">
                        {row.note ? (
                          <span className="whitespace-pre-wrap">{row.note}</span>
                        ) : (
                          <span aria-label={t('noNotes')}>—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
    </Page>
  );
}
