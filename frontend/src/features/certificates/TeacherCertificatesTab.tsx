import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  Award,
  Copy,
  ExternalLink,
  Plus,
  ShieldOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  api,
  certificatesApi,
  type CertificateDto,
} from '../../lib/api';
import type { TeacherRoster } from '../../../../shared/api';
import { useLang } from '../../lib/i18n';
import { useDemoStatus } from '../../demo/store';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorBox,
  Input,
  Skeleton,
} from '../../components/ui';
import {
  buildCertificateVerifyPath,
  CertificateStatusBadge,
  copyCertificateVerifyLink,
  formatCertificateDate,
} from './PrintableCertificate';

type IssueFormValues = {
  studentIds: string[];
  scoreSummary: string;
};

export function TeacherCertificatesTab({ groupId }: { groupId: string }) {
  const { t, lang } = useLang();
  const { active: demoMode } = useDemoStatus();
  const qc = useQueryClient();

  const certificatesQuery = useQuery({
    queryKey: ['teacher-group-certificates', groupId],
    queryFn: () => certificatesApi.listGroupCertificates(groupId),
  });

  const rosterQuery = useQuery({
    queryKey: ['roster', groupId],
    queryFn: () => api<TeacherRoster>(`/api/teacher/groups/${groupId}/roster`),
  });

  const [issueOpen, setIssueOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<CertificateDto | null>(null);
  const [revokeReason, setRevokeReason] = useState('');

  const revokeMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string | null }) =>
      certificatesApi.revokeCertificate(id, { revokedReason: reason }),
    onSuccess: () => {
      toast.success(t('certificateRevokedSuccess'));
      setRevokeTarget(null);
      setRevokeReason('');
      void qc.invalidateQueries({ queryKey: ['teacher-group-certificates', groupId] });
      void qc.invalidateQueries({ queryKey: ['student-certificates'] });
    },
    onError: (err) => {
      toast.error((err as Error).message || t('errorOccurred'));
    },
  });

  if (certificatesQuery.isLoading) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }

  if (certificatesQuery.error) {
    return <ErrorBox error={certificatesQuery.error} />;
  }

  const certificates = certificatesQuery.data ?? [];

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-light text-primary-dark">
            <Award size={20} aria-hidden="true" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-ink">{t('certificates')}</h2>
              <Badge tone="primary" className="tabular-nums">
                {certificates.length}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-ink-soft">
              {t('certificatesNoCompletionLockHint')}
            </p>
          </div>
        </div>
        <Button
          onClick={() => setIssueOpen(true)}
          data-testid="open-issue-certificates-btn"
        >
          <Plus size={18} className="inline me-1" aria-hidden="true" />
          {t('issueCertificates')}
        </Button>
      </Card>

      {certificates.length === 0 ? (
        <EmptyState
          icon={Award}
          title={t('noGroupCertificatesTitle')}
          description={t('noGroupCertificatesHint')}
          action={
            <Button onClick={() => setIssueOpen(true)}>
              <Plus size={18} className="inline me-1" aria-hidden="true" />
              {t('issueCertificates')}
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          {certificates.map((cert) => (
            <Card key={cert.id} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex flex-wrap items-center gap-2">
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
                  <h3 className="text-lg font-bold text-ink">{cert.studentName}</h3>
                  <p className="mt-0.5 text-xs text-ink-soft">
                    {t('certificateIssuedAt')}: {formatCertificateDate(cert.issuedAt, lang)}
                  </p>
                  {cert.status === 'revoked' && (
                    <div className="mt-2 rounded-xl border border-danger/20 bg-danger-light px-3 py-2 text-xs text-danger">
                      {cert.revokedAt && (
                        <p className="font-semibold">
                          {t('certificateRevokedAt')}: {formatCertificateDate(cert.revokedAt, lang)}
                        </p>
                      )}
                      {cert.revokedReason && (
                        <p className="mt-0.5">
                          {t('certificateRevokedReason')}: {cert.revokedReason}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    className="!min-h-10 !px-3 text-sm"
                    onClick={() => copyCertificateVerifyLink(cert.verificationCode, t)}
                  >
                    <Copy size={15} className="inline me-1.5" aria-hidden="true" />
                    {t('certificateCopyVerificationLink')}
                  </Button>
                  {demoMode ? (
                    <Link
                      to="/c/$code"
                      params={{ code: cert.verificationCode }}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-sm font-semibold text-ink transition hover:bg-line/50"
                    >
                      <ExternalLink size={15} aria-hidden="true" />
                      {t('certificateViewPublicPage')}
                    </Link>
                  ) : (
                    <a
                      href={buildCertificateVerifyPath(cert.verificationCode)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-sm font-semibold text-ink transition hover:bg-line/50"
                    >
                      <ExternalLink size={15} aria-hidden="true" />
                      {t('certificateViewPublicPage')}
                    </a>
                  )}
                </div>

                {cert.status === 'valid' && (
                  <Button
                    variant="ghost"
                    className="!min-h-10 !px-3 text-sm text-danger hover:border-danger"
                    onClick={() => {
                      setRevokeTarget(cert);
                      setRevokeReason('');
                    }}
                    data-testid={`revoke-certificate-${cert.id}`}
                  >
                    <ShieldOff size={15} className="inline me-1.5" aria-hidden="true" />
                    {t('revokeCertificate')}
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <IssueCertificatesDialog
        open={issueOpen}
        onOpenChange={setIssueOpen}
        groupId={groupId}
        students={rosterQuery.data?.students ?? []}
        rosterLoading={rosterQuery.isLoading}
        rosterError={rosterQuery.error}
      />

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setRevokeTarget(null);
            setRevokeReason('');
          }
        }}
        title={t('certificateRevokeTitle')}
        description={t('certificateRevokeConfirm')}
        confirmLabel={t('certificateRevokeAction')}
        cancelLabel={t('cancel')}
        destructive
        confirmDisabled={revokeMutation.isPending}
        onConfirm={() => {
          if (!revokeTarget) return;
          revokeMutation.mutate({
            id: revokeTarget.id,
            reason: revokeReason.trim() || null,
          });
        }}
      >
        {revokeTarget && (
          <div className="flex flex-col gap-3">
            <div className="rounded-xl border border-line bg-background p-3 text-sm">
              <p className="font-bold text-ink">{revokeTarget.studentName}</p>
              <p dir="ltr" className="mt-0.5 inline-block font-mono text-xs text-ink-soft">
                {revokeTarget.verificationCode}
              </p>
            </div>
            <Input
              label={t('certificateRevokeReasonLabel')}
              placeholder={t('certificateRevokeReasonPlaceholder')}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
            />
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}

function IssueCertificatesDialog({
  open,
  onOpenChange,
  groupId,
  students,
  rosterLoading,
  rosterError,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  students: TeacherRoster['students'];
  rosterLoading: boolean;
  rosterError: Error | null;
}) {
  const { t } = useLang();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');

  const schema = useMemo(
    () =>
      z.object({
        studentIds: z.array(z.string()).min(1, t('atLeastOneStudentRequired')),
        scoreSummary: z.string().max(120),
      }),
    [t],
  );

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<IssueFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      studentIds: [],
      scoreSummary: '',
    },
  });

  useEffect(() => {
    if (open) {
      reset({ studentIds: [], scoreSummary: '' });
      setSearch('');
    }
  }, [open, reset]);

  const selectedIds = watch('studentIds');

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.phoneNumber ?? '').toLowerCase().includes(q),
    );
  }, [students, search]);

  const allFilteredSelected =
    filteredStudents.length > 0 &&
    filteredStudents.every((s) => selectedIds.includes(s.studentId));

  const toggleStudent = (studentId: string) => {
    const exists = selectedIds.includes(studentId);
    const next = exists
      ? selectedIds.filter((id) => id !== studentId)
      : [...selectedIds, studentId];
    setValue('studentIds', next, { shouldValidate: true });
  };

  const toggleAllFiltered = () => {
    const filteredIds = filteredStudents.map((s) => s.studentId);
    if (allFilteredSelected) {
      const next = selectedIds.filter((id) => !filteredIds.includes(id));
      setValue('studentIds', next, { shouldValidate: true });
    } else {
      const next = Array.from(new Set([...selectedIds, ...filteredIds]));
      setValue('studentIds', next, { shouldValidate: true });
    }
  };

  const issueMutation = useMutation({
    mutationFn: (values: IssueFormValues) =>
      certificatesApi.issueCertificates(groupId, {
        studentIds: values.studentIds,
        scoreSummary: values.scoreSummary.trim() || null,
      }),
    onSuccess: (issued) => {
      toast.success(t('certificatesIssuedSuccess').replace('{count}', String(issued.length)));
      void qc.invalidateQueries({ queryKey: ['teacher-group-certificates', groupId] });
      void qc.invalidateQueries({ queryKey: ['student-certificates'] });
      onOpenChange(false);
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('issueCertificates')}
      description={t('certificatesNoCompletionLockHint')}
    >
      <form
        onSubmit={handleSubmit((values) => issueMutation.mutate(values))}
        className="flex flex-col gap-4"
        noValidate
      >
        {rosterLoading ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : rosterError ? (
          <ErrorBox error={rosterError} />
        ) : students.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line bg-background p-4 text-center text-sm text-ink-soft">
            {t('noEnrolledStudentsForCerts')}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink-soft">
                {t('selectStudentsForCertificate')}
              </span>
              <div className="flex items-center gap-2">
                <Badge tone="primary" className="tabular-nums">
                  {t('selectedStudentsCount').replace('{count}', String(selectedIds.length))}
                </Badge>
                <Button
                  type="button"
                  variant="ghost"
                  className="!min-h-8 !px-2.5 text-xs"
                  onClick={toggleAllFiltered}
                  disabled={filteredStudents.length === 0}
                >
                  {allFilteredSelected ? t('deselectAllStudents') : t('selectAllStudents')}
                </Button>
              </div>
            </div>

            {students.length > 5 && (
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('searchStudents')}
              />
            )}

            <div className="max-h-56 overflow-y-auto rounded-xl border border-line bg-background p-1.5">
              {filteredStudents.map((student) => {
                const checked = selectedIds.includes(student.studentId);
                return (
                  <label
                    key={student.studentId}
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm transition ${
                      checked ? 'bg-primary-light/60 text-primary-dark' : 'hover:bg-surface'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleStudent(student.studentId)}
                        className="h-4 w-4 accent-primary"
                      />
                      <span className="truncate font-semibold text-ink">{student.name}</span>
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-ink-soft tabular-nums">
                      {student.progress}%
                    </span>
                  </label>
                );
              })}
            </div>

            {errors.studentIds?.message && (
              <span role="alert" className="text-xs font-semibold text-secondary">
                {errors.studentIds.message}
              </span>
            )}
          </div>
        )}

        <Input
          label={t('certificateScoreSummaryLabel')}
          placeholder={t('certificateScoreSummaryPlaceholder')}
          hint={t('certificateScoreSummaryHint')}
          error={errors.scoreSummary?.message}
          {...register('scoreSummary')}
        />

        {issueMutation.error && <ErrorBox error={issueMutation.error} />}

        <div className="mt-1 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
          >
            {t('cancel')}
          </Button>
          <Button
            type="submit"
            disabled={issueMutation.isPending || students.length === 0}
            data-testid="submit-issue-certificates-btn"
          >
            {t('issueSelectedCertificates')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
