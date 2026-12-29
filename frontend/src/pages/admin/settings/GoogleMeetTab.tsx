import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { googleIntegrationApi } from '../../../lib/api';
import { formatDateTime, useLang } from '../../../lib/i18n';
import { Badge, Button, Card, ConfirmDialog, ErrorBox, Loading } from '../../../components/ui';
import type { GoogleAccountTier, PlatformGoogleConnectionStatus } from '../../../../../shared/api';

function statusBadgeTone(status: PlatformGoogleConnectionStatus) {
  if (status === 'CONNECTED') return 'primary' as const;
  if (status === 'NEEDS_RECONNECT') return 'danger' as const;
  return 'neutral' as const;
}

function tierBadgeTone(tier: GoogleAccountTier) {
  if (tier === 'WORKSPACE') return 'primary' as const;
  if (tier === 'PERSONAL') return 'secondary' as const;
  return 'neutral' as const;
}

export function GoogleMeetTab() {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const statusQ = useQuery({
    queryKey: ['admin-google-integration'],
    queryFn: () => googleIntegrationApi.getStatus(),
  });

  const connectMut = useMutation({
    mutationFn: () => googleIntegrationApi.connect(),
    onSuccess: ({ authUrl }) => {
      window.location.assign(authUrl);
    },
  });

  const probeMut = useMutation({
    mutationFn: () => googleIntegrationApi.probe(),
    onSuccess: (next) => {
      qc.setQueryData(['admin-google-integration'], next);
      toast.success(t('googleProbeSuccess'));
    },
  });

  const disconnectMut = useMutation({
    mutationFn: () => googleIntegrationApi.disconnect(),
    onSuccess: (next) => {
      qc.setQueryData(['admin-google-integration'], next);
      toast.success(t('googleDisconnectedToast'));
    },
  });

  if (statusQ.isLoading) return <Loading />;
  if (statusQ.error) return <ErrorBox error={statusQ.error} />;
  const data = statusQ.data;
  if (!data) return null;

  const statusLabel =
    data.status === 'CONNECTED'
      ? t('googleStatusConnected')
      : data.status === 'NEEDS_RECONNECT'
        ? t('googleStatusNeedsReconnect')
        : t('googleStatusDisconnected');

  const tierShortLabel =
    data.accountTier === 'WORKSPACE'
      ? t('googleTierWorkspaceShort')
      : data.accountTier === 'PERSONAL'
        ? t('googleTierPersonalShort')
        : t('googleTierUnknown');

  const tierLabel =
    data.accountTier === 'WORKSPACE'
      ? t('googleTierWorkspace')
      : data.accountTier === 'PERSONAL'
        ? t('googleTierPersonal')
        : t('googleTierUnknown');

  const meetApiLabel =
    data.meetApiSupported === true
      ? t('googleMeetApiSupportedYes')
      : data.meetApiSupported === false
        ? t('googleMeetApiSupportedNo')
        : t('googleMeetApiSupportedUnknown');

  const mutationError = connectMut.error ?? probeMut.error ?? disconnectMut.error;
  const isConnected = data.status === 'CONNECTED';
  const isDisconnected = data.status === 'DISCONNECTED';

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">{t('googleMeetTitle')}</h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-soft">{t('googleMeetDescription')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={statusBadgeTone(data.status)}>{statusLabel}</Badge>
          {isConnected && <Badge tone={tierBadgeTone(data.accountTier)}>{tierShortLabel}</Badge>}
        </div>
      </div>

      {!data.oauthConfigured && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-danger/30 bg-danger-light px-4 py-3 text-sm font-medium text-danger"
        >
          {t('googleOAuthNotConfigured')}
        </div>
      )}

      {data.lastError && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-danger/25 bg-danger-light px-4 py-3 text-sm text-danger"
        >
          <span className="font-semibold">{t('googleLastError')}: </span>
          <span dir="ltr">{data.lastError}</span>
        </div>
      )}

      <dl className="mt-5 grid gap-4 rounded-xl border border-line bg-background/60 p-4 sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold text-ink-soft">{t('googleConnectedEmail')}</dt>
          <dd className="mt-1 text-sm font-semibold text-ink" dir="ltr">
            {data.email ?? '—'}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-ink-soft">{t('googleAccountTier')}</dt>
          <dd className="mt-1 text-sm font-semibold text-ink">{tierLabel}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-ink-soft">{t('googleMeetApiSupport')}</dt>
          <dd className="mt-1 text-sm font-semibold text-ink">{meetApiLabel}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-ink-soft">{t('googleConnectedAt')}</dt>
          <dd className="mt-1 text-sm font-semibold text-ink">
            {data.connectedAt ? formatDateTime(data.connectedAt, lang) : '—'}
          </dd>
        </div>
      </dl>

      {mutationError && (
        <div className="mt-4">
          <ErrorBox error={mutationError} />
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button
          onClick={() => connectMut.mutate()}
          disabled={!data.oauthConfigured || connectMut.isPending}
        >
          {isDisconnected ? t('googleConnectButton') : t('googleReconnectButton')}
        </Button>
        {isConnected && (
          <Button
            variant="ghost"
            onClick={() => probeMut.mutate()}
            disabled={probeMut.isPending}
          >
            {t('googleProbeButton')}
          </Button>
        )}
        {data.status !== 'DISCONNECTED' && (
          <Button
            variant="danger"
            onClick={() => setConfirmOpen(true)}
            disabled={disconnectMut.isPending}
          >
            {t('googleDisconnectButton')}
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('googleDisconnectConfirmTitle')}
        description={t('googleDisconnectConfirmDesc')}
        confirmLabel={t('googleDisconnectButton')}
        cancelLabel={t('cancel')}
        destructive
        onConfirm={() => disconnectMut.mutate()}
      />
    </Card>
  );
}
