import { RefreshCw } from 'lucide-react';
import { useLang } from '../lib/i18n';
import { useUpdateAvailable, type VersionChecker } from '../lib/versionCheck';

export type UpdateBannerProps = {
  checker?: VersionChecker;
  onReload?: () => void;
};

export function UpdateBanner({ checker, onReload }: UpdateBannerProps = {}) {
  const updateAvailable = useUpdateAvailable(checker);
  const { t, lang } = useLang();

  if (!updateAvailable) {
    return null;
  }

  const handleReload = () => {
    if (onReload) {
      onReload();
      return;
    }
    window.location.reload();
  };

  return (
    <div
      role="alert"
      aria-live="assertive"
      data-testid="update-banner"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="border-b border-primary bg-primary-dark px-4 py-2 text-white"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5 text-sm font-semibold">
          <RefreshCw size={18} className="shrink-0" aria-hidden="true" />
          <p className="min-w-0 leading-snug">{t('updateAvailableMessage')}</p>
        </div>
        <button
          type="button"
          onClick={handleReload}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-surface px-4 py-2 text-sm font-bold text-primary-dark transition-colors hover:bg-primary-light"
        >
          <RefreshCw size={16} aria-hidden="true" />
          <span>{t('refreshPage')}</span>
        </button>
      </div>
    </div>
  );
}
