import { GraduationCap, HeartHandshake, Users } from 'lucide-react';
import { useLang } from '../../lib/i18n';
import type { AuthRoleSlug } from '../Login';

export function RegisterHeader({
  activeRole,
  currentRoleLabel,
  step,
  onSelectRole,
}: {
  activeRole: AuthRoleSlug;
  currentRoleLabel: string;
  step: 1 | 2 | 3;
  onSelectRole: (role: AuthRoleSlug) => void;
}) {
  const { t } = useLang();

  const roleTabs: Array<{ slug: AuthRoleSlug; label: string; icon: typeof GraduationCap }> = [
    { slug: 'teacher', label: t('teacherRoleTab'), icon: GraduationCap },
    { slug: 'student', label: t('studentRoleTab'), icon: Users },
    { slug: 'parent', label: t('parentRoleTab'), icon: HeartHandshake },
  ];

  return (
    <>
      <div
        role="tablist"
        aria-label={t('register')}
        className="mb-5 grid grid-cols-3 gap-1.5 rounded-xl bg-background p-1.5"
      >
        {roleTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeRole === tab.slug;
          return (
            <button
              key={tab.slug}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectRole(tab.slug)}
              className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-bold transition-colors sm:text-sm ${
                active
                  ? 'bg-primary text-white'
                  : 'text-ink-soft hover:bg-surface hover:text-ink'
              }`}
            >
              <Icon size={16} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="mb-4">
        <div className="mb-2 flex items-center justify-between text-xs font-bold text-ink-soft">
          <span>
            {currentRoleLabel} — {t('register')}
          </span>
          <span data-testid="wizard-step-indicator">
            {t('stepProgress').replace('{step}', String(step))}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2" aria-hidden="true">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`h-2 rounded-full transition-colors ${
                idx <= step ? 'bg-primary' : 'bg-line'
              }`}
            />
          ))}
        </div>
      </div>
    </>
  );
}
