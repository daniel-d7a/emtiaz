import { useEffect, useState } from 'react';
import { Copy, QrCode } from 'lucide-react';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { useLang } from '../../lib/i18n';
import { Card, IconButton } from '../../components/ui';

function MonitoringCodeQr({ value }: { value: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, { width: 180, margin: 1 })
      .then((url) => active && setSrc(url))
      .catch(() => active && setSrc(''));
    return () => {
      active = false;
    };
  }, [value]);
  if (!src) return null;
  return (
    <img
      src={src}
      width={180}
      height={180}
      alt="QR Code"
      className="rounded-xl border border-line bg-white p-2 shadow-sm"
    />
  );
}

export function MonitoringCodeCard({ monitoringCode }: { monitoringCode?: string | null }) {
  const { t } = useLang();

  return (
    <Card>
      <div className="mb-2 flex items-center gap-2">
        <QrCode className="text-primary" size={22} />
        <h2 className="text-lg font-bold">{t('monitoringCode')}</h2>
      </div>
      <p className="mb-4 text-sm text-ink-soft">{t('monitoringCodeStudentHint')}</p>
      <div className="flex flex-col items-center gap-6 sm:flex-row">
        {monitoringCode && <MonitoringCodeQr value={monitoringCode} />}
        <div className="flex flex-col items-center gap-2 sm:items-start">
          <span className="text-xs font-semibold text-ink-soft">{t('yourMonitoringCode')}</span>
          <div className="flex items-center gap-2">
            <code className="rounded-xl border border-line bg-background px-4 py-2 font-mono text-2xl font-bold tracking-widest text-primary">
              {monitoringCode ?? '—'}
            </code>
            {monitoringCode && (
              <IconButton
                label={t('copyCode')}
                onClick={() => {
                  void navigator.clipboard.writeText(monitoringCode);
                  toast.success(t('copied'));
                }}
              >
                <Copy size={18} />
              </IconButton>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
