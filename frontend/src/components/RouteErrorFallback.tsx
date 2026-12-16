import { useEffect } from 'react';
import * as Sentry from '@sentry/react';
import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { localizeError } from '../lib/errors';
import { useLang, type Lang } from '../lib/i18n';
import { Button, Card } from './ui';

function isInternalRuntimeError(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    error instanceof ReferenceError ||
    error instanceof SyntaxError ||
    error instanceof RangeError ||
    error instanceof URIError ||
    error instanceof EvalError
  );
}

function getSafeErrorMessage(error: unknown, lang: Lang, fallback: string): string {
  if (!error || isInternalRuntimeError(error)) return fallback;
  const raw =
    error instanceof Error
      ? error.message.trim()
      : typeof error === 'string'
        ? error.trim()
        : '';
  if (!raw) return fallback;
  const localized = localizeError(error, lang);
  // Only surface a raw error string when localizeError mapped it to a known user-facing message.
  return localized !== raw ? localized : fallback;
}

export function RouteErrorFallback({ error, reset }: ErrorComponentProps) {
  const { t, lang } = useLang();
  const router = useRouter({ warn: false });

  useEffect(() => {
    if (error) {
      Sentry.captureException(error);
    }
  }, [error]);

  const description = getSafeErrorMessage(error, lang, t('routeErrorDescription'));

  const handleRetry = () => {
    reset();
    if (router) {
      void router.invalidate();
    }
  };

  const handleHomeClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!router) return;
    e.preventDefault();
    reset();
    void router.navigate({ to: '/' });
  };

  return (
    <section
      role="alert"
      aria-live="assertive"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className="mx-auto my-8 w-full max-w-lg px-4"
    >
      <Card className="p-6 text-center">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-secondary-light text-secondary">
          <AlertTriangle size={24} aria-hidden="true" />
        </div>
        <h1 className="text-lg font-bold text-ink">{t('routeErrorTitle')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">{description}</p>
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          <Button type="button" onClick={handleRetry} className="inline-flex items-center justify-center gap-2">
            <RotateCcw size={16} aria-hidden="true" />
            <span>{t('tryAgain')}</span>
          </Button>
          <a
            href="/"
            onClick={handleHomeClick}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-transparent px-5 py-3 text-base font-semibold text-ink transition hover:bg-line/50"
          >
            <Home size={16} aria-hidden="true" />
            <span>{t('backToHome')}</span>
          </a>
        </div>
      </Card>
    </section>
  );
}
