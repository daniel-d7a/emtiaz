import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Link2, Plus, Printer, Users } from 'lucide-react';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Badge, Button, Card, ErrorBox, InfoHint, Input, Loading } from '../../../components/ui';
import { PrintQrCodesDialog } from './PrintableEntryCodes';
import { copyToClipboard } from './shared';
import type { TeacherCourse, TeacherEntryCodes } from '../../../../../shared/api';

export function EntryCodesTab({ groupId }: { groupId: string }) {
  const { t } = useLang();
  const qc = useQueryClient();
  const [maxUses, setMaxUses] = useState('10');
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ['entry-codes', groupId],
    queryFn: () => api<TeacherEntryCodes>(`/api/teacher/groups/${groupId}/entry-codes`),
  });
  const courses = useQuery({
    queryKey: ['teacher-courses'],
    queryFn: () => api<TeacherCourse[]>('/api/teacher/courses'),
  });
  const courseTitle = courses.data?.find((c) => c.groups.some((g) => g.id === groupId))?.title;
  const create = useMutation({
    mutationFn: () =>
      api(`/api/teacher/groups/${groupId}/entry-codes`, {
        body: { maxUses: Number(maxUses) },
      }),
    onSuccess: () => {
      toast.success(t('saved'));
      void qc.invalidateQueries({ queryKey: ['entry-codes', groupId] });
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;

  const copy = (value: string) => copyToClipboard(value, t('copied'), t('errorOccurred'));

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <h3 className="flex items-center gap-2 font-bold">
          <KeyRound size={18} /> {t('entryCodes')}
          <InfoHint
            title={t('hintEntryCodesTitle')}
            steps={[
              { title: t('hintEntryCodesStep1Title'), body: t('hintEntryCodesStep1Body') },
              { title: t('hintEntryCodesStep2Title'), body: t('hintEntryCodesStep2Body') },
              { title: t('hintEntryCodesStep3Title'), body: t('hintEntryCodesStep3Body') },
            ]}
          />
        </h3>
        <p className="mt-1 text-sm text-ink-soft">{t('entryCodeHint')}</p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="min-w-40">
            <Input
              label={t('maxUses')}
              type="number"
              min={1}
              max={1000}
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
              dir="ltr"
            />
          </div>
          <Button
            onClick={() => create.mutate()}
            disabled={create.isPending || Number(maxUses) < 1}
          >
            <Plus className="inline" size={16} /> {t('generateCode')}
          </Button>
          <Button
            variant="ghost"
            onClick={() => setPrintModalOpen(true)}
            disabled={data.codes.length === 0}
          >
            <Printer className="inline" size={16} /> {t('printQrCodes')}
          </Button>
        </div>
        {create.error && <div className="mt-3"><ErrorBox error={create.error} /></div>}
      </Card>

      {data.codes.length === 0 ? (
        <Card><p className="text-sm text-ink-soft">{t('noEntryCodes')}</p></Card>
      ) : (
        data.codes.map((code) => {
          const joinUrl = `${window.location.origin}/join/${data.group.joinCode}?entry=${encodeURIComponent(code.code)}`;
          return (
            <Card key={code.id}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span dir="ltr" className="rounded bg-background px-3 py-2 font-mono text-lg font-bold">
                      {code.code}
                    </span>
                    <Badge tone={code.usedUp ? 'danger' : 'primary'}>
                      {code.usedUp ? t('usedUp') : t('available')}
                    </Badge>
                  </div>
                  <p className="mt-2 text-sm text-ink-soft">
                    {t('maxUses')}: <span className="tabular-nums">{code.maxUses}</span>
                    {' · '}
                    {t('usedBy')}: <span className="tabular-nums">{code.usedCount}</span>
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button variant="ghost" className="!min-h-9 !px-3 whitespace-nowrap" onClick={() => copy(code.code)}>
                      <Copy className="inline" size={16} /> {t('copyJoinCode')}
                    </Button>
                    <Button variant="ghost" className="!min-h-9 !px-3 whitespace-nowrap" onClick={() => copy(joinUrl)}>
                      <Link2 className="inline" size={16} /> {t('copyJoinLink')}
                    </Button>
                    <Link
                      to="/teacher/groups/$groupId/entry-codes/$codeId"
                      params={{ groupId, codeId: code.id }}
                      className="inline-flex min-h-9 items-center gap-2 whitespace-nowrap rounded-xl border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-ink transition hover:border-primary hover:bg-primary-light/30 hover:text-primary-dark"
                    >
                      <Users size={16} className="shrink-0 text-primary" />
                      <span>{t('viewUsages')}</span>
                      <span className="tabular-nums text-xs text-ink-soft">
                        ({code.usedCount}/{code.maxUses})
                      </span>
                    </Link>
                  </div>
                </div>
                <EntryCodeQr value={joinUrl} />
              </div>
            </Card>
          );
        })
      )}

      <PrintQrCodesDialog
        open={printModalOpen}
        onOpenChange={setPrintModalOpen}
        group={data.group}
        courseTitle={courseTitle}
        codes={data.codes}
      />
    </div>
  );
}

function EntryCodeQr({ value }: { value: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, { width: 160, margin: 1 })
      .then((url) => active && setSrc(url))
      .catch(() => active && setSrc(''));
    return () => {
      active = false;
    };
  }, [value]);
  if (!src) return null;
  return <img src={src} width={160} height={160} alt="" className="rounded-lg border border-line bg-white p-1" />;
}
