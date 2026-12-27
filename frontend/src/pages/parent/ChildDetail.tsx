import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Mail,
  MessageSquare,
  Phone,
  UserCheck,
} from 'lucide-react';
import { api, parentApi } from '../../lib/api';
import { formatDateTime, useLang } from '../../lib/i18n';
import { isSyntheticEmail } from '../../lib/session';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Loading,
  Page,
  Progress,
  StatCard,
} from '../../components/ui';
import { ChildAvatar, formatDate } from './Children';
import type {
  ParentChild,
  ParentChildPeriodReport,
  ParentReportPeriod,
} from '../../../../shared/api';

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function shiftPeriodDate(dateStr: string, period: ParentReportPeriod, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (period === 'week') {
    const dt = new Date(Date.UTC(y, m - 1, d + delta * 7));
    return dt.toISOString().slice(0, 10);
  }
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return dt.toISOString().slice(0, 10);
}

export default function ParentChildDetail() {
  const { studentId } = useParams({ from: '/parent/children/$studentId' });
  const { tab: searchTab } = useSearch({ from: '/parent/children/$studentId' });
  const tab = searchTab ?? 'courses';
  const navigate = useNavigate();
  const { t, lang } = useLang();

  const children = useQuery({
    queryKey: ['parent-students'],
    queryFn: () => api<ParentChild[]>('/api/parent/students'),
  });

  const child = useMemo(
    () => children.data?.find((c) => c.id === studentId),
    [children.data, studentId],
  );

  const sortedGroups = useMemo(() => {
    if (!child) return [];
    return [...child.groups].sort(
      (a, b) =>
        new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime() ||
        a.group.id.localeCompare(b.group.id),
    );
  }, [child]);

  const setTab = (next: 'courses' | 'reports') => {
    void navigate({
      to: '/parent/children/$studentId',
      params: { studentId },
      search: { tab: next },
    });
  };

  if (children.isLoading) {
    return (
      <Page title={t('myChildren')} wide>
        <Loading />
      </Page>
    );
  }

  if (children.error) {
    return (
      <Page title={t('myChildren')} wide>
        <ErrorBox error={children.error} />
      </Page>
    );
  }

  if (!child) {
    return (
      <Page title={t('myChildren')} wide>
        <EmptyState
          icon={GraduationCap}
          title={t('noChildrenTitle')}
          action={
            <Link
              to="/parent/children"
              className="inline-flex min-h-12 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-5 py-3 text-base font-semibold text-white transition hover:bg-primary-dark"
            >
              <ArrowLeft size={18} className="rtl:rotate-180" /> {t('myChildren')}
            </Link>
          }
        />
      </Page>
    );
  }

  const showEmail = Boolean(child.email && !isSyntheticEmail(child.email));

  return (
    <Page title={child.name} wide>
      <div className="mb-4">
        <Link
          to="/parent/children"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft transition hover:text-primary"
        >
          <ArrowLeft size={16} className="rtl:rotate-180" />
          <span>{t('myChildren')}</span>
        </Link>
      </div>

      <Card className="mb-5">
        <div className="flex flex-wrap items-center gap-4">
          <ChildAvatar name={child.name} avatarUrl={child.avatarUrl} size="lg" />
          <div className="min-w-0 grow">
            <h2 className="text-xl font-bold text-ink">{child.name}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-soft">
              {showEmail && (
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Mail size={14} className="shrink-0" />
                  <span dir="ltr" className="truncate">{child.email}</span>
                </span>
              )}
              {child.phoneNumber && (
                <span className="inline-flex items-center gap-1.5">
                  <Phone size={14} className="shrink-0" />
                  <span dir="ltr" className="tabular-nums">{child.phoneNumber}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <BookOpen size={14} className="shrink-0 text-primary" />
                <span className="tabular-nums">
                  {child.groups.length} {t('childCourses')}
                </span>
              </span>
            </div>
          </div>
        </div>
      </Card>

      <div
        role="tablist"
        aria-label={child.name}
        className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1"
      >
        {(['courses', 'reports'] as const).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`child-tab-${key}`}
            aria-selected={tab === key}
            aria-controls={`child-panel-${key}`}
            onClick={() => setTab(key)}
            className={`min-h-10 shrink-0 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition ${
              tab === key
                ? 'bg-primary text-white'
                : 'text-ink-soft hover:bg-primary-light hover:text-primary-dark'
            }`}
          >
            {key === 'courses' ? t('childCourses') : t('childReports')}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={`child-panel-${tab}`}
        aria-labelledby={`child-tab-${tab}`}
      >
        {tab === 'courses' ? (
          sortedGroups.length === 0 ? (
            <EmptyState icon={BookOpen} title={t('notEnrolledYet')} />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {sortedGroups.map((g) => (
                <Link
                  key={g.group.id}
                  to="/parent/children/$studentId/groups/$groupId"
                  params={{ studentId, groupId: g.group.id }}
                  data-testid={`child-course-card-${g.group.id}`}
                  className="flex h-full flex-col gap-3 rounded-2xl border border-line bg-surface p-5 transition hover:border-primary"
                >
                  <div>
                    <h3 className="text-lg font-bold text-ink">{g.course.title}</h3>
                    <p className="mt-0.5 text-sm text-ink-soft">
                      {g.teacher.name} · {g.group.name}
                    </p>
                  </div>

                  <p className="flex items-center gap-1.5 text-xs text-ink-soft">
                    <Calendar size={13} className="shrink-0" />
                    <span>{t('enrolledOn')}:</span>
                    <span className="tabular-nums">{formatDate(g.joinedAt, lang)}</span>
                  </p>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-ink-soft">
                        {t('progress')}:{' '}
                        <span className="tabular-nums text-ink">
                          {g.completedLessons}/{g.totalLessons}
                        </span>
                      </span>
                      <span className="font-bold tabular-nums text-primary">{g.progress}%</span>
                    </div>
                    <Progress value={g.progress} />
                  </div>

                  <div className="mt-auto grid grid-cols-2 gap-3 border-t border-line pt-3 text-sm">
                    <div>
                      <p className="text-xs text-ink-soft">{t('attendance')}</p>
                      <p className="font-bold tabular-nums text-ink">{g.attendance.percent}%</p>
                    </div>
                    <div>
                      <p className="text-xs text-ink-soft">{t('averageGrade')}</p>
                      <p className="font-bold tabular-nums text-ink">{g.averageGrade}%</p>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )
        ) : (
          <ChildReportsTab studentId={studentId} legacyReports={child.reports} />
        )}
      </div>
    </Page>
  );
}

function ChildReportsTab({
  studentId,
  legacyReports,
}: {
  studentId: string;
  legacyReports: ParentChild['reports'];
}) {
  const { t, lang } = useLang();
  const [period, setPeriod] = useState<ParentReportPeriod>('week');
  const [anchorDate, setAnchorDate] = useState<string>(() => todayIsoDate());

  const reportQuery = useQuery({
    queryKey: ['parent-report', studentId, period, anchorDate],
    queryFn: () => parentApi.getChildReport(studentId, { period, date: anchorDate }),
  });

  const handlePeriodChange = (next: ParentReportPeriod) => {
    setPeriod(next);
  };

  const handleShift = (delta: number) => {
    setAnchorDate((curr) => shiftPeriodDate(curr, period, delta));
  };

  const report = reportQuery.data;
  const isEmpty =
    report &&
    report.attendance.items.length === 0 &&
    report.grades.items.length === 0 &&
    report.homework.items.length === 0;

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label={t('reportPeriod')}
            className="inline-flex gap-1 rounded-xl border border-line bg-background p-1"
          >
            <button
              type="button"
              onClick={() => handlePeriodChange('week')}
              aria-pressed={period === 'week'}
              className={`min-h-10 whitespace-nowrap rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
                period === 'week'
                  ? 'bg-primary text-white'
                  : 'text-ink-soft hover:bg-primary-light hover:text-primary-dark'
              }`}
            >
              {t('weekly')}
            </button>
            <button
              type="button"
              onClick={() => handlePeriodChange('month')}
              aria-pressed={period === 'month'}
              className={`min-h-10 whitespace-nowrap rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
                period === 'month'
                  ? 'bg-primary text-white'
                  : 'text-ink-soft hover:bg-primary-light hover:text-primary-dark'
              }`}
            >
              {t('monthlyCycle')}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              className="!min-h-10 !px-3 text-sm"
              aria-label={t('previousPeriod')}
              onClick={() => handleShift(-1)}
            >
              <ChevronLeft size={16} className="rtl:rotate-180" />
              <span className="hidden sm:inline">{t('previousPeriod')}</span>
            </Button>

            <span
              data-testid="report-date-range"
              className="min-w-[140px] text-center text-sm font-semibold tabular-nums text-ink"
            >
              {report
                ? `${formatDate(report.startDate, lang)} — ${formatDate(report.endDate, lang)}`
                : formatDate(anchorDate, lang)}
            </span>

            <Button
              type="button"
              variant="ghost"
              className="!min-h-10 !px-3 text-sm"
              aria-label={t('nextPeriod')}
              onClick={() => handleShift(1)}
            >
              <span className="hidden sm:inline">{t('nextPeriod')}</span>
              <ChevronRight size={16} className="rtl:rotate-180" />
            </Button>
          </div>
        </div>
      </Card>

      {reportQuery.isLoading ? (
        <Loading />
      ) : reportQuery.error ? (
        <ErrorBox error={reportQuery.error} />
      ) : report ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              icon={UserCheck}
              label={t('attendanceSummary')}
              value={`${report.attendance.percent}%`}
              hint={`${report.attendance.present}/${report.attendance.total} ${t('present')} · ${report.attendance.absent} ${t('absent')}`}
            />
            <StatCard
              icon={ClipboardCheck}
              label={t('gradesSummary')}
              value={report.grades.averagePercent !== null ? `${report.grades.averagePercent}%` : '—'}
              hint={`${report.grades.quizCount} ${t('exams')}`}
            />
            <StatCard
              icon={FileText}
              label={t('homeworkSummary')}
              value={report.homework.submitted}
              hint={`${report.homework.graded} ${t('graded')} · ${report.homework.late} ${t('late')} · ${report.homework.pending} ${t('pending')}`}
            />
          </div>

          {isEmpty ? (
            <EmptyState icon={Calendar} title={t('noDataForPeriod')} />
          ) : (
            <div className="flex flex-col gap-4">
              <ReportAttendanceSection items={report.attendance.items} />
              <ReportGradesSection items={report.grades.items} />
              <ReportHomeworkSection items={report.homework.items} />
            </div>
          )}
        </>
      ) : null}

      {legacyReports.length > 0 && (
        <Card>
          <h3 className="mb-3 text-base font-bold text-ink">{t('deliveredReports')}</h3>
          <ul className="flex flex-col gap-2 text-sm">
            {legacyReports.map((item) => (
              <li
                key={item.id}
                className="rounded-xl border border-line bg-background p-3"
              >
                <p className="whitespace-pre-wrap text-ink">{item.message}</p>
                <p className="mt-1 text-xs text-ink-soft">
                  {formatDateTime(item.createdAt, lang)}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function ReportAttendanceSection({
  items,
}: {
  items: ParentChildPeriodReport['attendance']['items'];
}) {
  const { t, lang } = useLang();
  if (items.length === 0) return null;

  return (
    <Card>
      <div className="mb-3 flex items-center gap-2">
        <UserCheck size={18} className="text-primary" />
        <h3 className="text-base font-bold text-ink">{t('attendanceSummary')}</h3>
      </div>
      <ul className="divide-y divide-line text-sm">
        {items.map((item, idx) => (
          <li
            key={`${item.lessonId}-${item.markedAt}-${idx}`}
            className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
          >
            <div className="min-w-0">
              <p className="font-semibold text-ink">{item.lessonTitle}</p>
              <p className="text-xs text-ink-soft">
                {item.courseTitle} · {item.groupName} · {formatDate(item.markedAt, lang)}
              </p>
            </div>
            <Badge tone={item.isPresent ? 'primary' : 'danger'}>
              {item.isPresent ? t('present') : t('absent')}
            </Badge>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ReportGradesSection({
  items,
}: {
  items: ParentChildPeriodReport['grades']['items'];
}) {
  const { t, lang } = useLang();
  if (items.length === 0) return null;

  return (
    <Card>
      <div className="mb-3 flex items-center gap-2">
        <ClipboardCheck size={18} className="text-primary" />
        <h3 className="text-base font-bold text-ink">{t('gradesSummary')}</h3>
      </div>
      <ul className="divide-y divide-line text-sm">
        {items.map((item, idx) => (
          <li
            key={`${item.quizId}-${item.submittedAt}-${idx}`}
            className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
          >
            <div className="min-w-0">
              <p className="font-semibold text-ink">{item.title}</p>
              <p className="text-xs text-ink-soft">
                {item.courseTitle} · {item.groupName} · {formatDate(item.submittedAt, lang)}
              </p>
            </div>
            {item.pending ? (
              <Badge tone="secondary">{t('pending')}</Badge>
            ) : (
              <span className="font-bold tabular-nums text-ink">
                {item.score}/{item.maxScore}
              </span>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ReportHomeworkSection({
  items,
}: {
  items: ParentChildPeriodReport['homework']['items'];
}) {
  const { t, lang } = useLang();
  if (items.length === 0) return null;

  return (
    <Card>
      <div className="mb-3 flex items-center gap-2">
        <FileText size={18} className="text-primary" />
        <h3 className="text-base font-bold text-ink">{t('homeworkSummary')}</h3>
      </div>
      <ul className="divide-y divide-line text-sm">
        {items.map((item, idx) => {
          const isGraded = item.status === 'GRADED';
          const isRevision = item.status === 'REVISION_REQUESTED';
          return (
            <li
              key={`${item.homeworkId}-${item.submittedAt}-${idx}`}
              className="py-3 first:pt-0 last:pb-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{item.title}</p>
                  <p className="text-xs text-ink-soft">
                    {item.courseTitle} · {item.groupName} · {formatDate(item.submittedAt, lang)}
                    {item.isLate ? ` · ${t('late')}` : ''}
                  </p>
                </div>
                {isGraded ? (
                  <span className="font-bold tabular-nums text-ink">
                    {item.score ?? 0}/{item.maxScore}
                  </span>
                ) : (
                  <Badge tone={isRevision ? 'danger' : 'primary'}>
                    {isRevision ? t('revisionRequested') : t('submitted')}
                  </Badge>
                )}
              </div>
              {item.teacherFeedback && (
                <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-line bg-background px-3 py-2 text-xs text-ink-soft">
                  <MessageSquare size={13} className="mt-0.5 shrink-0 text-primary" />
                  <span className="whitespace-pre-wrap leading-relaxed">{item.teacherFeedback}</span>
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
