import { useState } from 'react';
import { authApi, getLastAuthMethod, getLastGoogleEmail, setLastGoogleEmail } from '../lib/api';
import { useLang } from '../lib/i18n';

export function GoogleSignInButton() {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [lastEmail, setLastEmail] = useState<string | null>(() => getLastGoogleEmail());
  const isLastUsed = getLastAuthMethod() === 'google';

  const handleSignIn = async (hint?: string) => {
    setBusy(true);
    try {
      await authApi.signInWithGoogle(undefined, hint);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        disabled={busy}
        onClick={() => handleSignIn(lastEmail ?? undefined)}
        className="flex min-h-11 w-full flex-wrap items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-2 text-sm font-bold text-ink transition hover:bg-background disabled:opacity-50"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
          />
          <path
            fill="#FBBC05"
            d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
          />
        </svg>
        <span className="truncate">
          {lastEmail ? t('loginAsEmail').replace('{email}', lastEmail) : t('continueWithGoogle')}
        </span>
        {isLastUsed && (
          <span className="rounded-full bg-primary-light px-2 py-0.5 text-[11px] font-bold text-primary-dark">
            {t('lastUsed')}
          </span>
        )}
      </button>
      {lastEmail && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setLastGoogleEmail(null);
            setLastEmail(null);
            void handleSignIn(undefined);
          }}
          className="self-center text-xs font-semibold text-ink-soft hover:text-primary hover:underline disabled:opacity-50"
        >
          {t('useAnotherGoogleAccount')}
        </button>
      )}
    </div>
  );
}

export function GoogleSignInSection() {
  const { t } = useLang();
  return (
    <>
      <div className="relative my-1 flex items-center justify-center">
        <span className="h-px flex-1 bg-line" />
        <span className="px-3 text-xs text-ink-soft">{t('orDivider')}</span>
        <span className="h-px flex-1 bg-line" />
      </div>
      <GoogleSignInButton />
    </>
  );
}
