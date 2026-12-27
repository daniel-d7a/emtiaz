import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Bell, BookOpen, Plus, Sparkles } from 'lucide-react';
import { api } from '../../lib/api';
import { studentHomeQuery } from '../../lib/queries';
import { formatDateTime, localizeName, useLang } from '../../lib/i18n';
import { useSession } from '../../lib/session';
import { Button, Card, EmptyState, ErrorBox, Loading, Page, Progress, StatCard } from '../../components/ui';
import { OnboardingGuide } from '../../components/OnboardingGuide';
import { StudentLiveSessionsCard } from '../../features/live-sessions';
import { JoinGroupModal } from './JoinGroupModal';
import type { InboxItem } from '../../../../shared/api';

export default function StudentDashboard() {
  const { t, lang } = useLang();
  const { data: session } = useSession();
  const home = useQuery(studentHomeQuery);
  const announcements = useQuery({
    queryKey: ['student-announcements'],
    queryFn: () => api<InboxItem[]>('/api/notifications?limit=5'),
  });
  const [joinOpen, setJoinOpen] = useState(false);

  const stats = home.data?.stats;

  return (
    <Page
      wide
      title={`${t('welcome')} ${session?.user.name ?? ''}`}
      right={
        <Button onClick={() => setJoinOpen(true)}>
          <Plus size={18} />
          {t('joinClass')}
        </Button>
      }
    >
      <OnboardingGuide
        role="STUDENT"
        completedSteps={[
          (stats?.activeGroups ?? 0) > 0,
          (stats?.activeGroups ?? 0) > 0,
          (stats?.lessonsDone ?? 0) > 0,
        ]}
      />
      {home.isLoading ? <Loading /> : home.error ? <ErrorBox error={home.error} /> : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-3">
            <StatCard label={t('activeGroups')} value={stats?.activeGroups ?? 0} />
            <StatCard label={t('lessonsDone')} value={stats?.lessonsDone ?? 0} />
            <StatCard label={t('averageGrade')} value={`${stats?.averageGrade ?? 0}%`} />
          </div>

          <StudentLiveSessionsCard />

          <section className="mb-6">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold">{t('latestCourses')}</h2>
              <Link to="/student/my-courses" className="text-sm font-semibold text-primary underline">
                {t('myCourses')}
              </Link>
            </div>
            <div className="flex flex-col gap-4">
              {home.data?.latestCourses.map((e) => (
                <Link key={e.group.id} to="/student/groups/$groupId" params={{ groupId: e.group.id }} className="block w-full">
                  <Card className="w-full transition hover:border-primary">
                    <div className="mb-2 flex items-center gap-2 text-primary">
                      <BookOpen size={18} />
                      <span className="text-xs font-semibold uppercase tracking-wide">{e.group.name}</span>
                    </div>
                    <h3 className="text-lg font-bold">{e.course.title}</h3>
                    <div className="mb-3 flex flex-wrap items-center gap-1.5 text-sm text-ink-soft">
                      <span>{e.teacher.name}{e.teacher.subject ? ` · ${localizeName(e.teacher.subject, lang)}` : ''}</span>
                      {e.teacher.isTopTeacher && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-600 border border-amber-500/20"
                          title={t('topTeacher')}
                        >
                          <Sparkles size={11} className="text-amber-500" />
                          {t('topTeacher')}
                        </span>
                      )}
                    </div>
                    <Progress value={e.progress} />
                    <p className="mt-1 text-xs text-ink-soft">{t('progress')}: <span className="tabular-nums">{e.progress}%</span></p>
                  </Card>
                </Link>
              ))}
              {home.data?.latestCourses.length === 0 && (
                <EmptyState
                  title={t('noGroupsTitle')}
                  description={t('myCoursesHint')}
                  icon={BookOpen}
                  action={
                    <Button onClick={() => setJoinOpen(true)}>
                      <Plus size={18} />
                      {t('joinClass')}
                    </Button>
                  }
                />
              )}
            </div>
          </section>

          <section className="mb-6">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
              <Bell size={18} /> {t('announcements')}
            </h2>
            <Card>
              {announcements.isLoading ? <Loading /> : announcements.error ? <ErrorBox error={announcements.error} /> : (
                announcements.data?.length ? (
                  <ul className="flex flex-col divide-y divide-line">
                    {announcements.data.map((n) => (
                      <li key={n.id} className="py-3">
                        <p className={n.readAt ? 'text-sm text-ink-soft' : 'text-sm font-semibold'}>{n.message}</p>
                        <p className="mt-1 text-xs text-ink-soft">{formatDateTime(n.createdAt, lang)}</p>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-ink-soft">{t('noAnnouncements')}</p>
              )}
            </Card>
          </section>
        </>
      )}

      <JoinGroupModal open={joinOpen} onOpenChange={setJoinOpen} />
    </Page>
  );
}
