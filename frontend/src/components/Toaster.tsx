import { Toaster as Sonner } from 'sonner';
import { useLang } from '../lib/i18n';

export function Toaster() {
  const { lang } = useLang();
  const fontFamily = lang === 'ar' ? 'var(--font-arabic)' : 'var(--font-english)';
  return (
    <Sonner
      position="top-center"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      theme="light"
      closeButton
      style={{ fontFamily }}
      toastOptions={{
        style: { fontFamily },
        className: 'rounded-xl border border-line bg-surface text-ink',
      }}
    />
  );
}
