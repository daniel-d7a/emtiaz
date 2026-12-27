import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, GraduationCap, Link2, Mail, Phone, Unlink } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useLang, type Lang } from '../../lib/i18n';
import { isSyntheticEmail } from '../../lib/session';
import {
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorBox,
  InfoHint,
  Input,
  Loading,
  Page,
} from '../../components/ui';
import { OnboardingGuide } from '../../components/OnboardingGuide';
import type { ParentChild as Child } from '../../../../shared/api';

export function formatDate(value: string | Date, lang: Lang) {
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-OM-u-nu-latn' : 'en-GB', {
    dateStyle: 'medium',
  }).format(new Date(value));
}

export function ChildAvatar({
  name,
  avatarUrl,
  size = 'md',
}: {
  name: string;
  avatarUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const sizeClasses = {
    sm: 'h-9 w-9 text-sm',
    md: 'h-12 w-12 text-lg',
    lg: 'h-16 w-16 text-2xl',
  }[size];

  const initial = (name.trim().charAt(0) || '?').toUpperCase();

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${sizeClasses} shrink-0 rounded-full border border-line object-cover`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${sizeClasses} inline-flex shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary-light font-bold text-primary-dark`}
    >
      {initial}
    </span>
  );
}

export default function ParentChildren() {
  const { t } = useLang();
  const qc = useQueryClient();
  const [connectOpen, setConnectOpen] = useState(false);
  const [unlinkTarget, setUnlinkTarget] = useState<Child | null>(null);

  const children = useQuery({
    queryKey: ['parent-students'],
    queryFn: () => api<Child[]>('/api/parent/students'),
  });

  const schema = z.object({
    monitoringCode: z
      .string()
      .trim()
      .length(8, t('monitoringCodeInvalid')),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<{ monitoringCode: string }>({
    resolver: zodResolver(schema),
    defaultValues: { monitoringCode: '' },
  });

  const link = useMutation({
    mutationFn: (monitoringCode: string) =>
      api('/api/parent/link', {
        body: { monitoringCode: monitoringCode.trim().toUpperCase() },
      }),
    onSuccess: () => {
      reset();
      setConnectOpen(false);
      toast.success(t('linked'));
      void qc.invalidateQueries({ queryKey: ['parent-students'] });
    },
  });

  const unlink = useMutation({
    mutationFn: (studentId: string) =>
      api(`/api/parent/students/${studentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success(t('unlinked'));
      void qc.invalidateQueries({ queryKey: ['parent-students'] });
    },
  });

  const handleConnectOpenChange = (next: boolean) => {
    setConnectOpen(next);
    if (!next) {
      reset();
      link.reset();
    }
  };

  return (
    <Page
      title={t('myChildren')}
      right={
        <Button onClick={() => setConnectOpen(true)} className="shrink-0">
          <Link2 size={18} /> {t('connectChild')}
        </Button>
      }
      wide
    >
      <OnboardingGuide
        role="PARENT"
        completedSteps={[
          (children.data?.length ?? 0) > 0,
          Boolean(children.data?.some((c) => c.groups.length > 0 || c.reports.length > 0)),
        ]}
      />

      {unlink.error && (
        <div className="mb-4">
          <ErrorBox error={unlink.error} />
        </div>
      )}

      {children.isLoading ? (
        <Loading />
      ) : children.error ? (
        <ErrorBox error={children.error} />
      ) : !children.data || children.data.length === 0 ? (
        <EmptyState
          title={t('noChildrenTitle')}
          description={t('noChildrenHint')}
          icon={GraduationCap}
          action={
            <Button onClick={() => setConnectOpen(true)}>
              <Link2 size={18} /> {t('connectChild')}
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {children.data.map((child) => {
            const showEmail = Boolean(child.email && !isSyntheticEmail(child.email));
            return (
              <Card
                key={child.id}
                data-testid={`child-card-${child.id}`}
                className="flex h-full flex-col gap-4"
              >
                <div className="flex items-center gap-3">
                  <ChildAvatar name={child.name} avatarUrl={child.avatarUrl} size="md" />
                  <div className="min-w-0 grow">
                    <h2 className="truncate text-lg font-bold text-ink">{child.name}</h2>
                    <p className="flex items-center gap-1.5 text-sm text-ink-soft">
                      <BookOpen size={14} className="shrink-0 text-primary" />
                      <span className="tabular-nums">
                        {child.groups.length} {t('childCourses')}
                      </span>
                    </p>
                  </div>
                </div>

                {(showEmail || child.phoneNumber) && (
                  <div className="flex flex-col gap-1.5 text-sm text-ink-soft">
                    {showEmail && (
                      <div className="flex items-center gap-2 min-w-0">
                        <Mail size={14} className="shrink-0" />
                        <span dir="ltr" className="truncate">
                          {child.email}
                        </span>
                      </div>
                    )}
                    {child.phoneNumber && (
                      <div className="flex items-center gap-2 min-w-0">
                        <Phone size={14} className="shrink-0" />
                        <span dir="ltr" className="tabular-nums">
                          {child.phoneNumber}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-auto flex items-center gap-2 border-t border-line pt-4">
                  <Link
                    to="/parent/children/$studentId"
                    params={{ studentId: child.id }}
                    className="inline-flex min-h-12 grow items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-5 py-3 text-base font-semibold text-white transition hover:bg-primary-dark"
                  >
                    {t('viewData')}
                  </Link>
                  <button
                    type="button"
                    aria-label={`${t('unlinkChild')} ${child.name}`}
                    title={t('unlinkChild')}
                    onClick={() => setUnlinkTarget(child)}
                    className="inline-flex min-h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-line bg-transparent text-ink-soft transition hover:border-danger/40 hover:bg-danger-light/50 hover:text-danger"
                  >
                    <Unlink size={18} />
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={connectOpen}
        onOpenChange={handleConnectOpenChange}
        title={t('connectChild')}
        className="!max-w-md"
      >
        <div className="mb-4 flex items-center gap-2">
          <span className="text-sm text-ink-soft">{t('studentMonitoringCodeHint')}</span>
          <InfoHint title={t('hintParentLinkTitle')} hint={t('hintParentLinkBody')} />
        </div>
        <form
          onSubmit={handleSubmit(({ monitoringCode }) =>
            link.mutate(monitoringCode.trim().toUpperCase()),
          )}
          noValidate
          className="flex flex-col gap-4"
        >
          <Input
            label={t('studentMonitoringCode')}
            error={errors.monitoringCode?.message}
            placeholder={t('monitoringCodePlaceholder')}
            dir="ltr"
            maxLength={8}
            autoComplete="off"
            {...register('monitoringCode')}
          />
          {link.error && <ErrorBox error={link.error} />}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleConnectOpenChange(false)}
            >
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={link.isPending}>
              <Link2 size={18} /> {t('linkChild')}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(unlinkTarget)}
        onOpenChange={(next) => !next && setUnlinkTarget(null)}
        title={`${t('unlinkChild')} ${unlinkTarget?.name ?? ''}?`}
        confirmLabel={t('unlinkChild')}
        cancelLabel={t('cancel')}
        destructive
        onConfirm={() => unlinkTarget && unlink.mutate(unlinkTarget.id)}
      />
    </Page>
  );
}
