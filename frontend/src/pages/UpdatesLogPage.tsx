import { Link } from '@tanstack/react-router';
import { Sparkles } from 'lucide-react';
import { isDemoMode } from '../demo/store';
import { CHANGELOG_ENTRIES } from '../lib/changelog';
import { useLang } from '../lib/i18n';
import { Badge, Card, Page } from '../components/ui';

export default function UpdatesLogPage() {
  const { t, lang } = useLang();

  return (
    <Page title={t('updatesLog')}>
      <p className="mb-6 text-sm text-ink-soft">{t('updatesLogSubtitle')}</p>
      <div className="flex flex-col gap-5">
        {CHANGELOG_ENTRIES.map((entry) => (
          <Card key={entry.id}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="primary">
                <span className="inline-flex items-center gap-1">
                  <Sparkles size={13} />
                  {lang === 'ar' ? entry.badgeAr : entry.badgeEn}
                </span>
              </Badge>
              <span className="text-xs font-medium text-ink-soft" dir="ltr">
                {entry.date}
              </span>
            </div>
            <h2 className="mt-3 text-lg font-bold text-ink">
              {lang === 'ar' ? entry.titleAr : entry.titleEn}
            </h2>
            <p className="mt-1 text-sm text-ink-soft">
              {lang === 'ar' ? entry.summaryAr : entry.summaryEn}
            </p>
            <ul className="mt-3 list-disc space-y-1.5 ps-5 text-sm text-ink">
              {(lang === 'ar' ? entry.highlightsAr : entry.highlightsEn).map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
            {entry.ctaPath && !(isDemoMode() && entry.ctaPath === '/teacher/notifications') && (
              <div className="mt-4">
                <Link
                  to={entry.ctaPath as any}
                  className="inline-flex items-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-95"
                >
                  {lang === 'ar' ? entry.ctaLabelAr : entry.ctaLabelEn}
                </Link>
              </div>
            )}
          </Card>
        ))}
      </div>
    </Page>
  );
}
