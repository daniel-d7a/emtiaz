import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime, useLang } from '../lib/i18n';
import { useEscapeDismiss } from '../lib/useEscapeDismiss';
import type { InboxItem, UnreadCount } from '../../../shared/api';

export function NotificationBell() {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useEscapeDismiss(open, close, triggerRef);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (backdropRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
    };
  }, [open]);
  const list = useQuery({
    queryKey: ['inbox'],
    queryFn: () => api<InboxItem[]>('/api/notifications?limit=30'),
    enabled: open,
    staleTime: 0,
    refetchInterval: open ? 30_000 : false,
  });
  const unread = useQuery({
    queryKey: ['inbox-unread'],
    queryFn: () => api<UnreadCount>('/api/notifications/unread-count'),
    refetchInterval: 30_000,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['inbox'] });
    void qc.invalidateQueries({ queryKey: ['inbox-unread'] });
  };
  const markRead = useMutation({
    mutationFn: (id: string) => api(`/api/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: refresh,
  });
  const markAll = useMutation({
    mutationFn: () => api('/api/notifications/read-all', { method: 'POST' }),
    onSuccess: refresh,
  });
  const count = unread.data?.unread ?? 0;

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={t('notifications')}
        title={t('notifications')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="relative rounded-lg px-3 py-2 hover:bg-line/60"
      >
        <Bell size={18} />
        {count > 0 && (
          <span className="absolute -end-1 -top-1 min-w-5 rounded-full bg-secondary px-1 text-center text-xs font-bold tabular-nums text-white">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>
      {open && (
        <>
          <button
            ref={backdropRef}
            type="button"
            tabIndex={-1}
            aria-label={t('cancel')}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 cursor-default"
          />
          <div
            role="dialog"
            aria-label={t('notifications')}
            className="popover-enter absolute end-0 z-50 mt-2 w-80 rounded-xl border border-line bg-background"
          >
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <span className="font-bold">{t('notifications')}</span>
              {count > 0 && (
                <button onClick={() => markAll.mutate()} className="text-xs font-semibold text-primary">
                  {t('markAllRead')}
                </button>
              )}
            </div>
            <ul className="max-h-96 overflow-y-auto">
              {list.data?.map((n) => (
                <li key={n.id}>
                  <button
                    onClick={() => !n.readAt && markRead.mutate(n.id)}
                    className={`block w-full px-3 py-2 text-start text-sm hover:bg-line/40 ${n.readAt ? 'text-ink-soft' : 'font-semibold'}`}
                  >
                    <span className="block">{n.message}</span>
                    <span className="mt-1 block text-xs text-ink-soft">
                      {formatDateTime(n.createdAt, lang)}
                    </span>
                  </button>
                </li>
              ))}
              {list.data?.length === 0 && <li className="px-3 py-4 text-sm text-ink-soft">{t('noNotifications')}</li>}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
