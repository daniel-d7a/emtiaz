import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { AlertCircle, Link2Off, Loader2 } from 'lucide-react';
import { Card, ErrorBox } from '../components/ui';
import { exitDemo, isDemoMode } from '../demo/store';
import { authApi, onboardingApi } from '../lib/api';
import { useLang } from '../lib/i18n';
import { sessionQuery } from '../lib/session';

type ClaimStatus = 'missing' | 'claiming' | 'error';

export default function ClaimAccountPage() {
  const { t } = useLang();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const search = useSearch({ from: '/claim-account' }) as { token?: string };
  const token = search.token?.trim() ?? '';

  const [status, setStatus] = useState<ClaimStatus>(token ? 'claiming' : 'missing');
  const [error, setError] = useState<unknown>(null);

  const isMountedRef = useRef(true);
  const submittedTokenRef = useRef<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!token) {
      setStatus('missing');
      setError(null);
      return;
    }

    if (submittedTokenRef.current === token) {
      return;
    }
    submittedTokenRef.current = token;

    setStatus('claiming');
    setError(null);

    if (isDemoMode()) {
      exitDemo();
    }

    void (async () => {
      try {
        await onboardingApi.claimAccount(token);
        await queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey });
        await queryClient
          .fetchQuery({
            queryKey: sessionQuery.queryKey,
            queryFn: () => authApi.session(),
            staleTime: 0,
          })
          .catch(() => undefined);
        if (isMountedRef.current) {
          void navigate({ to: '/change-password' });
        }
      } catch (err) {
        if (isMountedRef.current) {
          setError(err);
          setStatus('error');
        }
      }
    })();
  }, [token, navigate, queryClient]);

  return (
    <div className="mx-auto max-w-md p-4">
      <Card className="mt-10 text-center">
        {status === 'claiming' ? (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-col items-center gap-3 py-4"
          >
            <Loader2
              className="h-10 w-10 animate-spin text-primary motion-reduce:animate-none"
              aria-hidden="true"
            />
            <h1 className="text-xl font-bold text-ink">{t('claimAccountTitle')}</h1>
            <p className="text-sm text-ink-soft">{t('claimAccountLoading')}</p>
          </div>
        ) : status === 'missing' ? (
          <>
            <Link2Off
              className="mx-auto mb-3 h-12 w-12 text-secondary"
              aria-hidden="true"
            />
            <h1 className="text-xl font-bold text-ink">
              {t('claimAccountMissingTitle')}
            </h1>
            <p className="mt-2 text-sm text-ink-soft">
              {t('claimAccountMissingDesc')}
            </p>
            <div className="mt-6">
              <Link
                to="/login"
                className="inline-flex min-h-10 items-center justify-center rounded-xl bg-primary px-5 py-2 text-sm font-bold text-white hover:bg-primary-dark"
              >
                {t('claimAccountGoToLogin')}
              </Link>
            </div>
          </>
        ) : (
          <>
            <AlertCircle
              className="mx-auto mb-3 h-12 w-12 text-secondary"
              aria-hidden="true"
            />
            <h1 className="text-xl font-bold text-ink">
              {t('claimAccountErrorTitle')}
            </h1>
            <p className="mt-2 text-sm text-ink-soft">
              {t('claimAccountErrorDesc')}
            </p>
            {error ? (
              <div className="mt-4 text-start">
                <ErrorBox error={error} />
              </div>
            ) : null}
            <div className="mt-6">
              <Link
                to="/login"
                className="inline-flex min-h-10 items-center justify-center rounded-xl bg-primary px-5 py-2 text-sm font-bold text-white hover:bg-primary-dark"
              >
                {t('claimAccountGoToLogin')}
              </Link>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
