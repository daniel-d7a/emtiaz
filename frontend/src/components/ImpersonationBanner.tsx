import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { authApi } from '../lib/api';
import { useLang } from '../lib/i18n';
import { sessionQuery, useSession } from '../lib/session';

export function ImpersonationBanner() {
  const { data } = useSession();
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);

  if (!data?.impersonation || !data?.user) {
    return null;
  }

  const teacherName = data.user.name;
  const adminName = data.impersonation.adminName;
  const bannerMessage = t('impersonationBannerText')
    .replace('{teacher}', teacherName)
    .replace('{admin}', adminName);

  const handleExit = async () => {
    if (pending) return;
    setPending(true);
    try {
      await authApi.stopImpersonation();
      qc.clear();
      await qc.fetchQuery(sessionQuery);
      void navigate({ to: '/admin/teachers' });
    } catch (err) {
      toast.error((err as Error).message || t('errorOccurred'));
    } finally {
      setPending(false);
    }
  };

  return (
    <div
      role="region"
      aria-label={t('impersonationBannerRegion')}
      data-testid="impersonation-banner"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="border-b-2 border-secondary bg-secondary-light px-4 py-2 text-ink"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5 text-sm font-semibold">
          <UserCheck size={18} className="shrink-0 text-secondary" aria-hidden="true" />
          <p className="min-w-0 leading-snug">{bannerMessage}</p>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={() => void handleExit()}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-secondary px-4 py-2 text-sm font-bold text-white transition-colors hover:opacity-95 disabled:opacity-60"
        >
          <LogOut size={16} aria-hidden="true" />
          <span>{pending ? t('exitingImpersonation') : t('exitImpersonation')}</span>
        </button>
      </div>
    </div>
  );
}
