import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Copy, ExternalLink, Send, Unlink } from 'lucide-react';
import { toast } from 'sonner';
import {
  notificationsDispatcherApi,
  type TelegramConnectLinkResponse,
} from '../../lib/api';
import { isDemoMode } from '../../demo/store';
import { sessionQuery } from '../../lib/session';
import { useLang } from '../../lib/i18n';
import { Badge, Button, Card, ErrorBox } from '../../components/ui';

export function TelegramConnectCard() {
  const { t } = useLang();
  const qc = useQueryClient();
  const [linkData, setLinkData] = useState<TelegramConnectLinkResponse | null>(null);
  const { data: session } = useQuery(sessionQuery);
  const role = session?.user?.role;
  const hiddenInDemo = isDemoMode() && (role === 'STUDENT' || role === 'PARENT');

  const statusQ = useQuery({
    queryKey: ['telegram-status'],
    queryFn: () => notificationsDispatcherApi.getTelegramStatus(),
    enabled: !hiddenInDemo,
    refetchInterval: (query) => {
      if (!linkData || query.state.data?.linked) return false;
      const expiresMs = Date.parse(linkData.expiresAt);
      return Number.isFinite(expiresMs) && Date.now() < expiresMs ? 3000 : false;
    },
  });

  useEffect(() => {
    if (!linkData || !statusQ.data?.linked) return;
    setLinkData(null);
    toast.success(t('telegramConnected'));
    void qc.invalidateQueries({ queryKey: ['me'] });
  }, [linkData, statusQ.data?.linked, qc, t]);

  const createLinkMut = useMutation({
    mutationFn: () => notificationsDispatcherApi.createTelegramConnectLink(),
    onSuccess: (res) => {
      setLinkData(res);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const testMut = useMutation({
    mutationFn: () => notificationsDispatcherApi.testTelegramUser(),
    onSuccess: () => toast.success(t('telegramTestSent')),
    onError: (err: Error) => toast.error(err.message),
  });

  const disconnectMut = useMutation({
    mutationFn: () => notificationsDispatcherApi.disconnectTelegramUser(),
    onSuccess: () => {
      setLinkData(null);
      toast.success(t('saved'));
      void qc.invalidateQueries({ queryKey: ['telegram-status'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (hiddenInDemo) return null;

  const status = statusQ.data;
  if (!status?.botConfigured) return null;

  const copyCode = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('copied'));
    } catch {
      toast.error('Copy failed');
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold">{t('telegramIntegration')}</h2>
            {status?.linked ? (
              <Badge tone="primary">
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 size={13} />
                  {t('telegramConnected')}
                  {status.username ? ` (@${status.username})` : ''}
                </span>
              </Badge>
            ) : (
              <Badge tone="neutral">{t('telegramNotConnected')}</Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-ink-soft">{t('telegramPersonalConnect')}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {status?.linked ? (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => testMut.mutate()}
                disabled={testMut.isPending}
              >
                <Send size={15} /> {t('sendTestMessage')}
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={() => disconnectMut.mutate()}
                disabled={disconnectMut.isPending}
              >
                <Unlink size={15} /> {t('disconnectTelegram')}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              onClick={() => createLinkMut.mutate()}
              disabled={createLinkMut.isPending}
            >
              <Send size={15} /> {t('connectTelegram')}
            </Button>
          )}
        </div>
      </div>

      {statusQ.error && (
        <div className="mt-3">
          <ErrorBox error={statusQ.error} />
        </div>
      )}

      {linkData && !status?.linked && (
        <div className="mt-4 rounded-xl border border-line bg-surface-tint p-4">
          <p className="text-sm font-medium text-ink">{t('telegramConnectSteps')}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {linkData.deepLink && (
              <a
                href={linkData.deepLink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-95"
              >
                <ExternalLink size={15} /> {t('connectTelegram')} (@{linkData.botUsername})
              </a>
            )}
            {linkData.botUsername && (
              <a
                href={`tg://resolve?domain=${encodeURIComponent(linkData.botUsername)}&start=${encodeURIComponent(linkData.code)}`}
                className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-ink hover:bg-line/40"
              >
                <Send size={14} /> {t('openInTelegramApp')}
              </a>
            )}
            <div className="flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-1.5 font-mono text-sm" dir="ltr">
              <span>/start {linkData.code}</span>
              <button
                type="button"
                onClick={() => void copyCode(`/start ${linkData.code}`)}
                className="text-primary hover:opacity-80"
                aria-label={t('copyLinkCommand')}
              >
                <Copy size={14} />
              </button>
            </div>
            <Button
              type="button"
              variant="ghost"
              onClick={() => void qc.invalidateQueries({ queryKey: ['telegram-status'] })}
            >
              {t('refreshAction')}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
