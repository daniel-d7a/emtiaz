import { useNavigate, useRouterState } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, FlaskConical, Globe, GraduationCap, RotateCcw, UserCheck, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useLang } from '../lib/i18n';
import { sessionQuery } from '../lib/session';
import { DEMO_TEACHER_SLUG, type DemoRole } from './seed';
import {
  exitDemo,
  getDemoSession,
  resetDemo,
  switchDemoRole,
  useDemoStatus,
} from './store';

export function DemoBanner() {
  const { active, role } = useDemoStatus();
  const { t } = useLang();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  if (!active) return null;

  const isPublicPage = pathname.startsWith(`/t/${DEMO_TEACHER_SLUG}`);

  const handleRoleSwitch = (nextRole: DemoRole, to: '/teacher/dashboard' | '/student/dashboard' | '/parent/children') => {
    const state = switchDemoRole(nextRole);
    qc.clear();
    qc.setQueryData(sessionQuery.queryKey, getDemoSession(state));
    void navigate({ to });
  };

  const handlePublicPage = () => {
    void navigate({
      to: '/t/$slug',
      params: { slug: DEMO_TEACHER_SLUG },
    });
  };

  const handleReset = () => {
    const state = resetDemo();
    qc.setQueryData(sessionQuery.queryKey, getDemoSession(state));
    void qc.invalidateQueries();
    toast.success(t('demoResetDone'));
  };

  const handleStartFree = () => {
    exitDemo();
    qc.clear();
    qc.setQueryData(sessionQuery.queryKey, null);
    void navigate({
      to: '/register/$role',
      params: { role: 'teacher' },
      search: {},
    });
  };

  const rolePills: Array<{
    key: DemoRole;
    label: string;
    to: '/teacher/dashboard' | '/student/dashboard' | '/parent/children';
    icon: typeof GraduationCap;
  }> = [
    { key: 'TEACHER', label: t('demoRoleTeacher'), to: '/teacher/dashboard', icon: GraduationCap },
    { key: 'STUDENT', label: t('demoRoleStudent'), to: '/student/dashboard', icon: UserCheck },
    { key: 'PARENT', label: t('demoRoleParent'), to: '/parent/children', icon: Users },
  ];

  return (
    <div
      role="region"
      aria-label={t('demoModeLabel')}
      data-testid="demo-banner"
      className="sticky top-0 z-50 border-b border-white/15 bg-primary-dark px-3 py-2 text-white shadow-sm"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold sm:text-sm">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold">
            <FlaskConical size={14} className="shrink-0" />
            <span>{t('demoModeLabel')}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('accountRole')}>
          {rolePills.map((pill) => {
            const Icon = pill.icon;
            const isActive = !isPublicPage && role === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                aria-pressed={isActive}
                data-testid={`demo-switch-${pill.key.toLowerCase()}`}
                onClick={() => handleRoleSwitch(pill.key, pill.to)}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  isActive
                    ? 'bg-white text-primary-dark shadow-xs'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <Icon size={13} className="shrink-0" />
                <span>{pill.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={isPublicPage}
            data-testid="demo-switch-public"
            onClick={handlePublicPage}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
              isPublicPage
                ? 'bg-white text-primary-dark shadow-xs'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Globe size={13} className="shrink-0" />
            <span>{t('demoPublicPage')}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="demo-reset-btn"
            onClick={handleReset}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-white/25 bg-white/10 px-2.5 py-1 text-xs font-bold text-white transition hover:bg-white/20"
          >
            <RotateCcw size={13} className="shrink-0" />
            <span>{t('demoReset')}</span>
          </button>
          <button
            type="button"
            data-testid="demo-start-free-btn"
            onClick={handleStartFree}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-secondary px-3 py-1 text-xs font-bold text-white transition hover:opacity-95"
          >
            <span>{t('demoStartFree')}</span>
            <ArrowUpRight size={13} className="shrink-0 rtl:-scale-x-100" />
          </button>
        </div>
      </div>
    </div>
  );
}
