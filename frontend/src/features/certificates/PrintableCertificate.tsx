import { useEffect, useState } from 'react';
import { Award, ShieldAlert, ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import type { CertificateDto, CertificateStatus, PublicCertificateDto } from '../../lib/api';
import { formatDateTime, useLang, type Key } from '../../lib/i18n';
import { Badge, Skeleton } from '../../components/ui';

export function buildCertificateVerifyPath(verificationCode: string): string {
  return `/c/${encodeURIComponent(verificationCode)}`;
}

export function buildCertificateVerifyUrl(verificationCode: string): string {
  const path = buildCertificateVerifyPath(verificationCode);
  if (typeof window === 'undefined') return path;
  return `${window.location.origin}${path}`;
}

export function copyCertificateVerifyLink(verificationCode: string, t: (k: Key) => string): void {
  const url = buildCertificateVerifyUrl(verificationCode);
  if (typeof navigator === 'undefined' || !navigator.clipboard) {
    toast.error(t('copyFailed'));
    return;
  }
  navigator.clipboard.writeText(url).then(
    () => toast.success(t('copied')),
    () => toast.error(t('copyFailed')),
  );
}

export function CertificateStatusBadge({ status }: { status: CertificateStatus }) {
  const { t } = useLang();
  if (status === 'valid') {
    return (
      <Badge className="gap-1.5 border-emerald-300 bg-emerald-50 text-emerald-800">
        <ShieldCheck size={14} aria-hidden="true" />
        <span>{t('certificateStatusValid')}</span>
      </Badge>
    );
  }
  return (
    <Badge tone="danger" className="gap-1.5">
      <ShieldAlert size={14} aria-hidden="true" />
      <span>{t('certificateStatusRevoked')}</span>
    </Badge>
  );
}

export function CertificateQrCode({
  verificationCode,
  size = 136,
}: {
  verificationCode: string;
  size?: number;
}) {
  const { t } = useLang();
  const [qrSrc, setQrSrc] = useState('');
  const verifyUrl = buildCertificateVerifyUrl(verificationCode);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(verifyUrl, {
      width: size,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#134E4A',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrSrc(url);
      })
      .catch(() => {
        if (active) setQrSrc('');
      });
    return () => {
      active = false;
    };
  }, [verifyUrl, size]);

  if (!qrSrc) {
    return (
      <Skeleton
        className="rounded-xl border border-line"
        aria-label={t('certificateScanToVerify')}
      />
    );
  }

  return (
    <img
      src={qrSrc}
      width={size}
      height={size}
      alt={`${t('certificateVerificationCode')}: ${verificationCode}`}
      className="rounded-xl border border-line bg-white p-1.5 object-contain"
    />
  );
}

export function PrintableCertificate({
  certificate,
}: {
  certificate: CertificateDto | PublicCertificateDto;
}) {
  const { t, lang } = useLang();

  return (
    <>
      <style>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 12mm;
          }
          body * {
            visibility: hidden !important;
          }
          .printable-certificate-sheet,
          .printable-certificate-sheet * {
            visibility: visible !important;
          }
          .printable-certificate-sheet {
            position: fixed !important;
            inset: 0 !important;
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #FFFFFF !important;
            z-index: 999999 !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }
      `}</style>
      <article
        className="printable-certificate-sheet rounded-2xl border-2 border-primary/30 bg-surface p-3 sm:p-4"
        aria-label={`${t('certificateHeading')} — ${certificate.studentName}`}
      >
        <div className="rounded-xl border border-line bg-background/40 p-5 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-light text-primary-dark">
                <Award size={24} aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-bold text-primary-dark">{t('appName')}</p>
                <h2 className="text-xl font-bold text-ink">{t('certificateHeading')}</h2>
              </div>
            </div>
            <CertificateStatusBadge status={certificate.status} />
          </div>

          {certificate.status === 'revoked' && (
            <div className="mt-4 rounded-xl border border-danger/30 bg-danger-light p-3 text-sm text-danger">
              <p className="font-bold">{t('certificateVerifiedRevokedHint')}</p>
              {certificate.revokedAt && (
                <p className="mt-1 text-xs">
                  {t('certificateRevokedAt')}: {formatDateTime(certificate.revokedAt, lang)}
                </p>
              )}
              {certificate.revokedReason && (
                <p className="mt-1 text-xs">
                  {t('certificateRevokedReason')}: {certificate.revokedReason}
                </p>
              )}
            </div>
          )}

          <div className="my-6 text-center sm:my-8">
            <p className="text-sm font-semibold text-ink-soft">{t('certificatePresentedTo')}</p>
            <h3 className="mt-2 text-2xl font-bold text-primary-dark sm:text-3xl">
              {certificate.studentName}
            </h3>
            <p className="mt-3 text-base text-ink-soft">{t('certificateForCompleting')}</p>
            <p className="mt-1 text-xl font-bold text-ink">{certificate.courseTitle}</p>
            <p className="mt-1 text-sm font-semibold text-ink-soft">
              {t('certificateGroupLabel')}: <span className="text-ink">{certificate.groupName}</span>
            </p>
            {certificate.scoreSummary && (
              <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary-light px-4 py-1.5 text-sm font-bold text-primary-dark">
                <span>{t('certificateScoreSummary')}:</span>
                <span className="tabular-nums">{certificate.scoreSummary}</span>
              </div>
            )}
          </div>

          <div className="flex flex-col-reverse items-center justify-between gap-6 border-t border-line pt-5 sm:flex-row">
            <dl className="grid w-full gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold text-ink-soft">{t('certificateIssuedBy')}</dt>
                <dd className="mt-0.5 font-bold text-ink">{certificate.teacherName}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-ink-soft">{t('certificateIssuedAt')}</dt>
                <dd className="mt-0.5 font-semibold text-ink">
                  {formatDateTime(certificate.issuedAt, lang)}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-semibold text-ink-soft">
                  {t('certificateVerificationCode')}
                </dt>
                <dd
                  dir="ltr"
                  className="mt-0.5 inline-block rounded-lg border border-line bg-surface px-2.5 py-1 font-mono text-sm font-bold tracking-wider text-primary-dark"
                >
                  {certificate.verificationCode}
                </dd>
              </div>
            </dl>

            <div className="flex shrink-0 flex-col items-center gap-1.5 text-center">
              <CertificateQrCode verificationCode={certificate.verificationCode} size={124} />
              <p className="max-w-36 text-[11px] leading-tight text-ink-soft">
                {t('certificateScanToVerify')}
              </p>
            </div>
          </div>
        </div>
      </article>
    </>
  );
}
