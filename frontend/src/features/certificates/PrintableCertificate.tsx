import { useEffect, useId, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import type { CertificateDto, CertificateStatus, PublicCertificateDto } from '../../lib/api';
import { useLang, type Key } from '../../lib/i18n';
import { useSite } from '../../components/SiteBranding';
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

export function formatCertificateDate(value: string, lang: 'ar' | 'en'): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

export function CertificateStatusBadge({ status }: { status: CertificateStatus }) {
  const { t } = useLang();
  if (status !== 'revoked') {
    return null;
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
  size = 64,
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
      width: Math.max(size * 3, 192),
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
      <span
        style={{ width: size, height: size }}
        className="inline-block shrink-0"
        aria-label={t('certificateScanToVerify')}
      >
        <Skeleton className="h-full w-full rounded-md border border-line" />
      </span>
    );
  }

  return (
    <img
      src={qrSrc}
      width={size}
      height={size}
      alt={`${t('certificateVerificationCode')}: ${verificationCode}`}
      className="shrink-0 rounded-md border border-line bg-white p-0.5 object-contain"
    />
  );
}

function CertificateLogo({ alt }: { alt: string }) {
  const { data } = useSite();
  const customLogo =
    typeof data?.branding?.logoUrl === 'string' && data.branding.logoUrl.trim()
      ? data.branding.logoUrl
      : null;

  return (
    <img
      src={customLogo ?? '/web-app-manifest-512x512.png'}
      alt={alt}
      data-testid="certificate-brand-logo"
      className={
        customLogo
          ? 'cert-logo h-14 w-auto max-w-44 object-contain sm:h-18'
          : 'cert-logo h-14 w-14 rounded-xl border border-[#B89146]/45 object-cover sm:h-18 sm:w-18'
      }
    />
  );
}

function CornerOrnament({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none absolute h-12 w-12 sm:h-14 sm:w-14 ${className}`}
    >
      <path d="M4 4H46M4 4V46" stroke="#134E4A" strokeWidth="1.5" strokeOpacity="0.65" />
      <path d="M10 10H36M10 10V36" stroke="#B89146" strokeWidth="1" strokeOpacity="0.7" />
      <path
        d="M4 4L18 18M18 10L24 4M10 18L4 24"
        stroke="#0F766E"
        strokeWidth="0.9"
        strokeOpacity="0.45"
      />
      <rect
        x="7"
        y="7"
        width="7"
        height="7"
        transform="rotate(45 10.5 10.5)"
        fill="#FAF8F5"
        stroke="#B89146"
        strokeWidth="1"
      />
      <circle cx="10.5" cy="10.5" r="1.5" fill="#0F766E" fillOpacity="0.75" />
      <circle cx="46" cy="4" r="1.8" fill="#B89146" fillOpacity="0.75" />
      <circle cx="4" cy="46" r="1.8" fill="#B89146" fillOpacity="0.75" />
    </svg>
  );
}

function OrnamentalDivider({ compact = false }: { compact?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`mx-auto flex items-center justify-center gap-2 ${
        compact ? 'w-36' : 'w-full max-w-sm'
      }`}
    >
      <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#B89146]/65 to-[#0F766E]/55" />
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="none">
        <rect
          x="5"
          y="5"
          width="14"
          height="14"
          transform="rotate(45 12 12)"
          stroke="#B89146"
          strokeWidth="1.2"
          fill="#CCFBF1"
          fillOpacity="0.55"
        />
        <rect
          x="7"
          y="7"
          width="10"
          height="10"
          stroke="#0F766E"
          strokeWidth="1"
          fill="none"
        />
        <circle cx="12" cy="12" r="1.6" fill="#134E4A" />
      </svg>
      <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#B89146]/65 to-[#0F766E]/55" />
    </div>
  );
}

function CertificateBackgroundPattern() {
  const uid = useId().replace(/:/g, '');
  const tileId = `emtiaz-cert-tile-${uid}`;
  const glowId = `emtiaz-cert-glow-${uid}`;

  return (
    <svg
      aria-hidden="true"
      preserveAspectRatio="xMidYMid slice"
      viewBox="0 0 1000 700"
      className="pointer-events-none absolute inset-0 h-full w-full"
    >
      <defs>
        <radialGradient id={glowId} cx="50%" cy="46%" r="62%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="60%" stopColor="#FAF8F5" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#CCFBF1" stopOpacity="0.28" />
        </radialGradient>

        <pattern
          id={tileId}
          width="56"
          height="56"
          patternUnits="userSpaceOnUse"
        >
          {/* Khatam / 8-pointed Islamic geometric star */}
          <rect
            x="16"
            y="16"
            width="24"
            height="24"
            fill="none"
            stroke="#0F766E"
            strokeWidth="0.7"
            strokeOpacity="0.075"
          />
          <rect
            x="16"
            y="16"
            width="24"
            height="24"
            transform="rotate(45 28 28)"
            fill="none"
            stroke="#0F766E"
            strokeWidth="0.7"
            strokeOpacity="0.075"
          />
          {/* Subtle connecting lattice lines */}
          <path
            d="M28 0L28 11M28 45L28 56M0 28L11 28M45 28L56 28"
            stroke="#B89146"
            strokeWidth="0.6"
            strokeOpacity="0.09"
          />
          <circle cx="28" cy="28" r="2.2" fill="#B89146" fillOpacity="0.08" />
          <circle cx="0" cy="0" r="1.4" fill="#0F766E" fillOpacity="0.07" />
          <circle cx="56" cy="0" r="1.4" fill="#0F766E" fillOpacity="0.07" />
          <circle cx="0" cy="56" r="1.4" fill="#0F766E" fillOpacity="0.07" />
          <circle cx="56" cy="56" r="1.4" fill="#0F766E" fillOpacity="0.07" />
        </pattern>
      </defs>

      {/* Warm paper tonal wash */}
      <rect width="1000" height="700" fill={`url(#${glowId})`} />

      {/* Full-bleed Arabesque geometric lattice */}
      <rect width="1000" height="700" fill={`url(#${tileId})`} />

      {/* Subtle corner radial wash accents */}
      <circle cx="0" cy="0" r="220" fill="#0F766E" fillOpacity="0.025" />
      <circle cx="1000" cy="700" r="220" fill="#0F766E" fillOpacity="0.025" />
      <circle cx="1000" cy="0" r="170" fill="#EA580C" fillOpacity="0.018" />
      <circle cx="0" cy="700" r="170" fill="#EA580C" fillOpacity="0.018" />

      {/* Centered guilloché rosette watermark */}
      <g transform="translate(500 355)" fill="none">
        <circle r="215" stroke="#0F766E" strokeWidth="1" strokeOpacity="0.055" strokeDasharray="4 6" />
        <circle r="196" stroke="#B89146" strokeWidth="0.9" strokeOpacity="0.07" />
        <circle r="168" stroke="#0F766E" strokeWidth="0.8" strokeOpacity="0.05" />
        <circle r="126" stroke="#134E4A" strokeWidth="0.8" strokeOpacity="0.045" strokeDasharray="2 5" />
        {[0, 30, 60].map((angle) => (
          <rect
            key={angle}
            x="-120"
            y="-120"
            width="240"
            height="240"
            transform={`rotate(${angle})`}
            stroke="#0F766E"
            strokeWidth="0.8"
            strokeOpacity="0.045"
          />
        ))}
        {[15, 45, 75].map((angle) => (
          <rect
            key={angle}
            x="-96"
            y="-96"
            width="192"
            height="192"
            transform={`rotate(${angle})`}
            stroke="#B89146"
            strokeWidth="0.7"
            strokeOpacity="0.055"
          />
        ))}
      </g>

      {/* Delicate side vertical Arabesque accents */}
      <g stroke="#0F766E" strokeOpacity="0.06" strokeWidth="0.9" fill="none">
        <path d="M56 175C42 230 42 470 56 525" />
        <path d="M944 175C958 230 958 470 944 525" />
      </g>
    </svg>
  );
}

export function PrintableCertificate({
  certificate,
}: {
  certificate: CertificateDto | PublicCertificateDto;
}) {
  const { t, lang } = useLang();
  const scoreSummary = certificate.scoreSummary?.trim() ?? '';
  const issuedDate = formatCertificateDate(certificate.issuedAt, lang);
  const revokedDate = certificate.revokedAt
    ? formatCertificateDate(certificate.revokedAt, lang)
    : null;

  return (
    <>
      <style>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 10mm;
          }
          html,
          body {
            width: 100% !important;
            height: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: hidden !important;
            background: #FFFFFF !important;
            print-color-adjust: exact !important;
            -webkit-print-color-adjust: exact !important;
          }
          body * {
            visibility: hidden !important;
          }
          dialog[open] {
            position: static !important;
            display: block !important;
            width: auto !important;
            height: auto !important;
            max-width: none !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            background: transparent !important;
            overflow: visible !important;
            transform: none !important;
          }
          dialog::backdrop {
            display: none !important;
          }
          .printable-certificate-sheet,
          .printable-certificate-sheet * {
            visibility: visible !important;
            print-color-adjust: exact !important;
            -webkit-print-color-adjust: exact !important;
          }
          .printable-certificate-sheet {
            position: fixed !important;
            inset: 0 !important;
            box-sizing: border-box !important;
            width: 100% !important;
            height: 100% !important;
            max-width: none !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 3.5mm !important;
            border-radius: 4mm !important;
            background: #FAF8F5 !important;
            z-index: 999999 !important;
            overflow: hidden !important;
            display: flex !important;
            flex-direction: column !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            break-after: avoid !important;
            page-break-after: avoid !important;
          }
          .printable-certificate-inner {
            flex: 1 1 auto !important;
            min-height: 0 !important;
            height: 100% !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
            padding: 10mm 16mm 8mm !important;
          }
          .cert-logo {
            height: 20mm !important;
            width: auto !important;
            max-width: 55mm !important;
          }
          .cert-app-name {
            font-size: 13pt !important;
          }
          .cert-heading {
            font-size: 34pt !important;
            line-height: 1.2 !important;
          }
          .cert-lead {
            font-size: 17pt !important;
          }
          .cert-student {
            font-size: 44pt !important;
            line-height: 1.2 !important;
            margin-top: 4mm !important;
          }
          .cert-course-lead {
            font-size: 16pt !important;
            margin-top: 5mm !important;
          }
          .cert-course {
            font-size: 28pt !important;
            line-height: 1.25 !important;
            margin-top: 2.5mm !important;
          }
          .cert-teacher-main {
            font-size: 17pt !important;
            margin-top: 4.5mm !important;
          }
          .cert-score {
            font-size: 16pt !important;
            padding: 2mm 7mm !important;
            margin-top: 5mm !important;
          }
          .cert-footer-label {
            font-size: 10pt !important;
          }
          .cert-footer-value {
            font-size: 15pt !important;
          }
        }
      `}</style>
      <article
        className="printable-certificate-sheet flex flex-col rounded-2xl border-2 border-[#134E4A]/85 bg-[#FAF8F5] p-2.5 sm:p-3"
        aria-label={`${t('certificateHeading')} — ${certificate.studentName}`}
        style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
      >
        <div className="printable-certificate-inner relative flex flex-1 flex-col justify-between overflow-hidden rounded-xl border border-[#B89146]/65 bg-[#FAF8F5] px-5 py-6 sm:min-h-[500px] sm:px-10 sm:py-7">
          {/* Fine inner hairline frame */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-[5px] rounded-[9px] border border-[#0F766E]/20"
          />

          {/* Subtle Islamic geometric lattice + guilloché watermark background */}
          <CertificateBackgroundPattern />

          {/* Four symmetrical Arabesque corner ornaments */}
          <CornerOrnament className="top-1.5 left-1.5" />
          <CornerOrnament className="top-1.5 right-1.5 scale-x-[-1]" />
          <CornerOrnament className="bottom-1.5 left-1.5 scale-y-[-1]" />
          <CornerOrnament className="bottom-1.5 right-1.5 scale-[-1]" />

          {/* Header: Emtyaz logo + title */}
          <header className="relative z-10 flex flex-col items-center gap-2.5 text-center">
            <div className="flex items-center justify-center gap-4">
              <CertificateLogo alt={t('appName')} />
              <div className="text-start">
                <p className="cert-app-name text-sm font-bold tracking-wide text-[#0F766E] sm:text-base">{t('appName')}</p>
                <h2 className="cert-heading text-3xl font-bold leading-tight text-[#134E4A] sm:text-4xl">
                  {t('certificateHeading')}
                </h2>
              </div>
            </div>

            {certificate.status === 'revoked' && (
              <div className="mt-1">
                <CertificateStatusBadge status={certificate.status} />
              </div>
            )}

            <div className="mt-1 w-full">
              <OrnamentalDivider />
            </div>

            {certificate.status === 'revoked' && (
              <div className="mt-2 w-full max-w-xl rounded-xl border border-danger/30 bg-danger-light/95 px-3.5 py-2 text-center text-xs text-danger">
                <p className="font-bold">{t('certificateVerifiedRevokedHint')}</p>
                {revokedDate && (
                  <p className="mt-0.5">
                    {t('certificateRevokedAt')}: {revokedDate}
                  </p>
                )}
                {certificate.revokedReason && (
                  <p className="mt-0.5">
                    {t('certificateRevokedReason')}: {certificate.revokedReason}
                  </p>
                )}
              </div>
            )}
          </header>

          {/* Main Certificate Content */}
          <main className="relative z-10 flex flex-1 flex-col items-center justify-center py-6 text-center sm:py-8">
            <p className="cert-lead text-base font-semibold text-ink-soft sm:text-xl">
              {lang === 'ar' ? 'تشهد منصة امتياز بأنّ' : 'This is to certify that'}
            </p>

            <h3 className="cert-student mt-3 text-4xl font-bold leading-snug text-[#134E4A] sm:text-5xl">
              {certificate.studentName}
            </h3>

            <div className="mt-3">
              <OrnamentalDivider compact />
            </div>

            <p className="cert-course-lead mt-4 text-base text-ink-soft sm:text-xl">
              {t('certificateForCompleting')}
            </p>

            <p className="cert-course mt-1.5 text-2xl font-bold leading-snug text-ink sm:text-3xl">
              {certificate.courseTitle}
            </p>

            <p className="cert-teacher-main mt-3 text-base text-ink-soft sm:text-lg">
              {lang === 'ar' ? 'تحت إشراف المعلم ' : 'under the instruction of '}
              <span className="font-bold text-[#134E4A]">{certificate.teacherName}</span>
            </p>

            {scoreSummary && (
              <div
                data-testid="certificate-score-summary"
                className="cert-score mt-5 inline-flex items-center gap-2 rounded-full border border-[#B89146]/55 bg-[#CCFBF1]/65 px-5 py-1.5 text-sm font-bold text-[#134E4A] sm:text-base"
              >
                <span>{t('certificateScoreSummary')}:</span>
                <span className="tabular-nums">{scoreSummary}</span>
              </div>
            )}
          </main>

          {/* Compact Attribution Footer (Teacher + Date) & Verification Cluster */}
          <footer className="relative z-10 mt-1 border-t border-[#B89146]/40 pt-3">
            <div className="flex flex-col items-center justify-between gap-3 sm:flex-row sm:items-end">
              {/* Teacher Name & Date */}
              <div className="flex w-full flex-wrap items-end justify-center gap-x-10 gap-y-2.5 sm:w-auto sm:justify-start">
                <div className="min-w-36 text-center">
                  <p className="cert-footer-label text-xs font-semibold text-ink-soft">
                    {t('certificateIssuedBy')}
                  </p>
                  <p className="cert-footer-value mt-0.5 text-base font-bold text-[#134E4A] sm:text-lg">
                    {certificate.teacherName}
                  </p>
                  <div className="mx-auto mt-1 h-px w-full bg-[#0F766E]/35" />
                </div>

                <div className="min-w-32 text-center">
                  <p className="cert-footer-label text-xs font-semibold text-ink-soft">
                    {t('certificateIssuedAt')}
                  </p>
                  <p className="cert-footer-value mt-0.5 text-base font-semibold text-ink tabular-nums sm:text-lg">
                    {issuedDate}
                  </p>
                  <div className="mx-auto mt-1 h-px w-full bg-[#0F766E]/35" />
                </div>
              </div>

              {/* Compact Verification Block */}
              <div
                data-testid="certificate-verification-block"
                className="flex shrink-0 items-center gap-2 rounded-lg border border-[#0F766E]/20 bg-white/85 px-2 py-1.5"
              >
                <CertificateQrCode verificationCode={certificate.verificationCode} size={56} />
                <div className="text-start">
                  <span className="block text-[9px] font-semibold leading-tight text-ink-soft">
                    {t('certificateVerificationCode')}
                  </span>
                  <span
                    dir="ltr"
                    className="block font-mono text-[10px] font-bold leading-tight tracking-wider text-[#134E4A]"
                  >
                    {certificate.verificationCode}
                  </span>
                  <span className="mt-0.5 block text-[8px] leading-tight text-ink-soft">
                    {lang === 'ar' ? 'امسح للتحقق' : 'Scan to verify'}
                  </span>
                </div>
              </div>
            </div>
          </footer>
        </div>
      </article>
    </>
  );
}
