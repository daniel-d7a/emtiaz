import { useEffect } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Copy, Printer, ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import { ApiError, certificatesApi } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { applyPageMeta } from '../../lib/meta';
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Skeleton,
} from '../../components/ui';
import {
  CertificateStatusBadge,
  copyCertificateVerifyLink,
  formatCertificateDate,
  PrintableCertificate,
} from './PrintableCertificate';

function isNotFoundError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof ApiError && error.status === 404) return true;
  const maybeStatus = (error as { status?: number })?.status;
  if (maybeStatus === 404) return true;
  const msg = (error as Error)?.message ?? '';
  return /not found|غير موجودة?/i.test(msg);
}

export function PublicCertificatePage() {
  const { code } = useParams({ from: '/c/$code' });
  const { t, lang } = useLang();

  const certQuery = useQuery({
    queryKey: ['public-certificate', code],
    queryFn: () => certificatesApi.verifyPublic(code),
    retry: false,
  });

  const data = certQuery.data;

  useEffect(() => {
    if (!data) return;
    const title = `${t('certificateHeading')}: ${data.studentName} — ${data.courseTitle} | ${t('appName')}`;
    const description =
      data.status === 'revoked'
        ? t('certificateVerifiedRevokedHint')
        : `${data.courseTitle} — ${data.teacherName}`;
    return applyPageMeta({
      title,
      description,
      image: `/api/public/certificates/${encodeURIComponent(data.verificationCode)}/og.png`,
      type: 'website',
      locale: lang,
    });
  }, [data, t, lang]);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 p-4">
      {certQuery.isLoading ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      ) : certQuery.error ? (
        isNotFoundError(certQuery.error) ? (
          <EmptyState
            icon={ShieldX}
            title={t('certificateNotFoundTitle')}
            description={t('certificateNotFoundHint')}
            action={
              <Link
                to="/"
                className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-5 py-3 text-base font-semibold text-white transition hover:bg-primary-dark"
              >
                {t('backToHome')}
              </Link>
            }
          />
        ) : (
          <ErrorBox error={certQuery.error} />
        )
      ) : !data ? (
        <EmptyState
          icon={ShieldX}
          title={t('certificateNotFoundTitle')}
          description={t('certificateNotFoundHint')}
          action={
            <Link
              to="/"
              className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-5 py-3 text-base font-semibold text-white transition hover:bg-primary-dark"
            >
              {t('backToHome')}
            </Link>
          }
        />
      ) : (
        <>
          <Card
            className={`print:hidden ${
              data.status === 'valid'
                ? 'border-emerald-300 bg-emerald-50/70'
                : 'border-danger/30 bg-danger-light'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                    data.status === 'valid'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-white/80 text-danger'
                  }`}
                >
                  {data.status === 'valid' ? (
                    <ShieldCheck size={20} aria-hidden="true" />
                  ) : (
                    <ShieldAlert size={20} aria-hidden="true" />
                  )}
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    {data.status === 'revoked' && (
                      <CertificateStatusBadge status={data.status} />
                    )}
                    <span
                      dir="ltr"
                      className="rounded-lg border border-line bg-surface px-2 py-0.5 font-mono text-xs font-bold text-primary-dark"
                    >
                      {data.verificationCode}
                    </span>
                  </div>
                  <p
                    className={`mt-1.5 text-sm font-semibold ${
                      data.status === 'valid' ? 'text-emerald-900' : 'text-danger'
                    }`}
                  >
                    {data.status === 'valid'
                      ? t('certificateVerifiedValidHint')
                      : t('certificateVerifiedRevokedHint')}
                  </p>
                  {data.status === 'revoked' && data.revokedAt && (
                    <p className="mt-1 text-xs text-danger">
                      {t('certificateRevokedAt')}: {formatCertificateDate(data.revokedAt, lang)}
                    </p>
                  )}
                  {data.status === 'revoked' && data.revokedReason && (
                    <p className="mt-0.5 text-xs font-semibold text-danger">
                      {t('certificateRevokedReason')}: {data.revokedReason}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="ghost"
                  className="!min-h-10 !px-3 text-sm bg-surface"
                  onClick={() => copyCertificateVerifyLink(data.verificationCode, t)}
                >
                  <Copy size={15} className="inline me-1.5" aria-hidden="true" />
                  {t('certificateCopyVerificationLink')}
                </Button>
                <Button
                  className="!min-h-10 !px-3.5 !py-2 text-sm"
                  onClick={() => window.print()}
                  data-testid="public-certificate-print-btn"
                >
                  <Printer size={16} className="inline me-1.5" aria-hidden="true" />
                  {t('certificatePrintSavePdf')}
                </Button>
              </div>
            </div>
          </Card>

          <PrintableCertificate certificate={data} />

          <footer className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-5 py-3 text-xs text-ink-soft print:hidden">
            <span>{t('appName')}</span>
            <div className="flex items-center gap-4">
              <Link to="/terms" className="font-semibold text-primary hover:underline">
                {t('termsOfService')}
              </Link>
              <Link to="/privacy" className="font-semibold text-primary hover:underline">
                {t('privacyPolicy')}
              </Link>
            </div>
          </footer>
        </>
      )}
    </div>
  );
}

export default PublicCertificatePage;
