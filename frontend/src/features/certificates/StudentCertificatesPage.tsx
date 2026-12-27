import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Award, Copy, ExternalLink, Printer } from 'lucide-react';
import { certificatesApi, type CertificateDto } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorBox,
  Page,
  Skeleton,
} from '../../components/ui';
import {
  CertificateStatusBadge,
  copyCertificateVerifyLink,
  formatCertificateDate,
  PrintableCertificate,
} from './PrintableCertificate';

export function StudentCertificatesPage() {
  const { t, lang } = useLang();
  const [printingCert, setPrintingCert] = useState<CertificateDto | null>(null);

  const certsQuery = useQuery({
    queryKey: ['student-certificates'],
    queryFn: () => certificatesApi.listMyCertificates(),
  });

  return (
    <Page title={t('myCertificates')}>
      {certsQuery.isLoading ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-36 w-full" />
        </div>
      ) : certsQuery.error ? (
        <ErrorBox error={certsQuery.error} />
      ) : !certsQuery.data || certsQuery.data.length === 0 ? (
        <EmptyState
          icon={Award}
          title={t('noStudentCertificatesTitle')}
          description={t('noStudentCertificatesHint')}
        />
      ) : (
        <div className="flex flex-col gap-4">
          {certsQuery.data.map((cert) => (
            <Card key={cert.id} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    {cert.status === 'revoked' && (
                      <CertificateStatusBadge status={cert.status} />
                    )}
                    {cert.scoreSummary?.trim() && (
                      <Badge tone="primary" className="tabular-nums">
                        {cert.scoreSummary.trim()}
                      </Badge>
                    )}
                    <span
                      dir="ltr"
                      className="rounded-lg border border-line bg-background px-2 py-0.5 font-mono text-xs font-bold text-primary-dark"
                    >
                      {cert.verificationCode}
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-ink">{cert.courseTitle}</h2>
                  <p className="mt-0.5 text-sm text-ink-soft">
                    {cert.groupName} · {t('certificateIssuedBy')}:{' '}
                    <span className="font-semibold text-ink">{cert.teacherName}</span>
                  </p>
                  <p className="mt-1 text-xs text-ink-soft">
                    {t('certificateIssuedAt')}: {formatCertificateDate(cert.issuedAt, lang)}
                  </p>
                </div>
              </div>

              {cert.status === 'revoked' && (
                <div className="rounded-xl border border-danger/20 bg-danger-light px-3 py-2 text-xs text-danger">
                  <p className="font-bold">{t('certificateVerifiedRevokedHint')}</p>
                  {cert.revokedReason && (
                    <p className="mt-0.5">
                      {t('certificateRevokedReason')}: {cert.revokedReason}
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    onClick={() => setPrintingCert(cert)}
                    className="!min-h-10 !px-3.5 !py-2 text-sm"
                    data-testid={`print-certificate-${cert.id}`}
                  >
                    <Printer size={16} className="inline me-1.5" aria-hidden="true" />
                    {t('certificatePrintSavePdf')}
                  </Button>
                  <Button
                    variant="ghost"
                    className="!min-h-10 !px-3 text-sm"
                    onClick={() => copyCertificateVerifyLink(cert.verificationCode, t)}
                  >
                    <Copy size={15} className="inline me-1.5" aria-hidden="true" />
                    {t('certificateCopyVerificationLink')}
                  </Button>
                </div>

                <Link
                  to="/c/$code"
                  params={{ code: cert.verificationCode }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-sm font-semibold text-ink transition hover:bg-line/50"
                >
                  <ExternalLink size={15} aria-hidden="true" />
                  {t('certificateViewPublicPage')}
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={Boolean(printingCert)}
        onOpenChange={(open) => {
          if (!open) setPrintingCert(null);
        }}
        title={t('certificatePrintSavePdf')}
        className="max-w-4xl print:m-0 print:w-full print:max-w-none print:border-0 print:p-0"
      >
        {printingCert && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
              <Button
                variant="ghost"
                onClick={() => setPrintingCert(null)}
              >
                {t('close')}
              </Button>
              <Button
                onClick={() => window.print()}
                data-testid="trigger-window-print-btn"
              >
                <Printer size={16} className="inline me-1.5" aria-hidden="true" />
                {t('certificatePrintSavePdf')}
              </Button>
            </div>
            <PrintableCertificate certificate={printingCert} />
          </div>
        )}
      </Dialog>
    </Page>
  );
}

export default StudentCertificatesPage;
