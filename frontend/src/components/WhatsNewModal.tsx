import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { api, changelogApi, type SessionUser } from '../lib/api';
import { CHANGELOG_ENTRIES, LATEST_CHANGELOG_ID } from '../lib/changelog';
import { useLang } from '../lib/i18n';
import { isDemoMode } from '../demo/store';
import { Badge, Button, Dialog } from './ui';
import type { MeResponse } from '../../../shared/api';

const LOCAL_SEEN_KEY = 'emtiaz_last_seen_changelog';

export function WhatsNewModal({ user }: { user: SessionUser }) {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const meQ = useQuery({
    queryKey: ['me'],
    queryFn: () => api<MeResponse>('/api/me'),
    enabled: user.role === 'TEACHER' && !isDemoMode(),
    staleTime: 60_000,
  });

  const markSeenMut = useMutation({
    mutationFn: () => changelogApi.markSeen(LATEST_CHANGELOG_ID),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
  });

  useEffect(() => {
    if (user.role !== 'TEACHER' || isDemoMode()) return;
    if (!meQ.data) return;
    let localSeen: string | null = null;
    try {
      localSeen = localStorage.getItem(LOCAL_SEEN_KEY);
    } catch {
      // ignore
    }
    const serverSeen = meQ.data.user.lastSeenChangelogId ?? null;
    if (serverSeen !== LATEST_CHANGELOG_ID && localSeen !== LATEST_CHANGELOG_ID) {
      setOpen(true);
    }
  }, [user.role, meQ.data]);

  const dismiss = () => {
    setOpen(false);
    try {
      localStorage.setItem(LOCAL_SEEN_KEY, LATEST_CHANGELOG_ID);
    } catch {
      // ignore
    }
    markSeenMut.mutate();
  };

  if (user.role !== 'TEACHER' || !open) return null;

  const latest = CHANGELOG_ENTRIES[0];

  return (
    <Dialog open={open} onOpenChange={(v) => !v && dismiss()} title={t('whatsNew')}>
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Badge tone="primary">
            <span className="inline-flex items-center gap-1">
              <Sparkles size={13} />
              {lang === 'ar' ? latest.badgeAr : latest.badgeEn}
            </span>
          </Badge>
          <span className="text-xs text-ink-soft" dir="ltr">
            {latest.date}
          </span>
        </div>

        <h3 className="text-base font-bold text-ink">
          {lang === 'ar' ? latest.titleAr : latest.titleEn}
        </h3>
        <p className="text-sm text-ink-soft">
          {lang === 'ar' ? latest.summaryAr : latest.summaryEn}
        </p>

        <ul className="list-disc space-y-1.5 ps-5 text-sm text-ink">
          {(lang === 'ar' ? latest.highlightsAr : latest.highlightsEn).map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <Link
            to="/updates"
            onClick={dismiss}
            className="text-sm font-semibold text-primary underline"
          >
            {t('viewAllUpdates')}
          </Link>
          <div className="flex gap-2">
            {latest.ctaPath && (
              <Link
                to={latest.ctaPath as any}
                onClick={dismiss}
                className="inline-flex items-center justify-center rounded-xl border border-primary px-4 py-2 text-sm font-semibold text-primary hover:bg-primary-light"
              >
                {lang === 'ar' ? latest.ctaLabelAr : latest.ctaLabelEn}
              </Link>
            )}
            <Button type="button" onClick={dismiss}>
              {t('gotIt')}
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
