import { useEffect, useState } from 'react';
import { createRoute, Link, useSearch } from '@tanstack/react-router';
import { CheckCircle2, MailWarning } from 'lucide-react';
import { rootRoute } from '../routes/__root';
import { authApi } from '../lib/api';
import { useLang } from '../lib/i18n';
import { isSyntheticEmail } from '../lib/session';
import { Button, Card, ErrorBox } from '../components/ui';
import type { Session } from '../../../shared/api';

function VerifyEmailPage() {
  const { t } = useLang();
  const search = useSearch({ from: verifyEmailRoute.id }) as { error?: string; token?: string };
  const [session, setSession] = useState<Session>(null);
  const [resent, setResent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => {
    void authApi.session().then(setSession);
  }, []);

  const hasError = Boolean(search.error);

  const resend = async () => {
    if (!session?.user?.email) return;
    setBusy(true);
    setErr(null);
    try {
      await authApi.sendVerificationEmail(session.user.email);
      setResent(true);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md p-4">
      <Card className="mt-10 text-center">
        {hasError ? (
          <>
            <MailWarning className="mx-auto mb-3 h-12 w-12 text-secondary" />
            <h1 className="text-xl font-bold">
              {t('verifyEmailInvalidTitle')}
            </h1>
            <p className="mt-2 text-sm text-ink-soft">
              {t('verifyEmailInvalidDesc')}
            </p>
            {err ? <div className="mt-3"><ErrorBox error={err} /></div> : null}
            {session?.user?.email && !isSyntheticEmail(session.user.email) ? (
              <div className="mt-5">
                {resent ? (
                  <p className="text-sm font-semibold text-primary">
                    {t('verifyEmailResent')}
                  </p>
                ) : (
                  <Button disabled={busy} onClick={() => void resend()}>
                    {t('resendVerificationEmail')}
                  </Button>
                )}
              </div>
            ) : null}
          </>
        ) : (
          <>
            <CheckCircle2 className="mx-auto mb-3 h-12 w-12 text-primary" />
            <h1 className="text-xl font-bold">
              {t('verifyEmailSuccessTitle')}
            </h1>
            <p className="mt-2 text-sm text-ink-soft">
              {t('verifyEmailSuccessDesc')}
            </p>
          </>
        )}
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex min-h-10 items-center justify-center rounded-xl bg-primary px-5 py-2 text-sm font-bold text-white hover:bg-primary-dark"
          >
            {t('goToHome')}
          </Link>
        </div>
      </Card>
    </div>
  );
}

export const verifyEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/verify-email',
  validateSearch: (s: Record<string, unknown>) => ({
    error: typeof s.error === 'string' ? s.error : undefined,
    token: typeof s.token === 'string' ? s.token : undefined,
  }),
  component: VerifyEmailPage,
});
