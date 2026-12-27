import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, Copy, Download, MessageCircle, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { formatDateTime, useLang } from '../../../lib/i18n';
import { Button, Card, ConfirmDialog, Dialog, ErrorBox, IconButton, Loading, Progress, Select } from '../../../components/ui';
import { copyToClipboard, downloadCsv } from './shared';
import type { TeacherRoster as Roster } from '../../../../../shared/api';

export function RosterTab({ groupId }: { groupId: string }) {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ['roster', groupId],
    queryFn: () => api<Roster>(`/api/teacher/groups/${groupId}/roster`),
  });
  const { data: allCourses } = useQuery({
    queryKey: ['teacher-courses'],
    queryFn: () => api<Array<{ id: string; groups: Array<{ id: string; name: string }> }>>('/api/teacher/courses'),
    enabled: true,
  });
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['roster', groupId] });
  const [announcement, setAnnouncement] = useState('');
  const [announceMsg, setAnnounceMsg] = useState('');
  const [removeTarget, setRemoveTarget] = useState<{ id: string; name: string } | null>(null);
  const [moveTarget, setMoveTarget] = useState<{ id: string; name: string } | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const announce = useMutation({
    mutationFn: () =>
      api<{ sent: number }>(`/api/teacher/groups/${groupId}/announce`, {
        body: { message: announcement },
      }),
    onSuccess: (res) => {
      setAnnouncement('');
      setAnnounceMsg(`${res.sent} notified`);
      toast.success(t('sent'));
    },
  });
  const remove = useMutation({
    mutationFn: (studentId: string) => api(`/api/teacher/groups/${groupId}/students/${studentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success(t('deleted'));
      invalidate();
    },
  });
  const move = useMutation({
    mutationFn: ({ studentId, toGroupId }: { studentId: string; toGroupId: string }) =>
      api(`/api/teacher/groups/${groupId}/students/${studentId}/move`, { body: { toGroupId } }),
    onSuccess: () => {
      setMoveTarget(null);
      setMoveTo('');
      toast.success(t('saved'));
      invalidate();
    },
  });

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;

  const siblingGroups = (allCourses ?? [])
    .find((c) => c.id === data.group.courseId)
    ?.groups?.filter((g) => g.id !== groupId) ?? [];
  const inviteUrl = `https://wa.me/?text=${encodeURIComponent(
    (data.group.whatsappMessage || t('joinMessage')) +
      data.group.joinCode +
      '\n' +
      window.location.origin +
      '/join/' +
      data.group.joinCode,
  )}`;
  const exportRoster = () => {
    const rows = [
      [t('roster'), t('phone'), t('progress'), t('joined')],
      ...data.students.map((s) => [
        s.name,
        s.phoneNumber ?? '',
        `${s.progress}% (${s.completedLessons}/${s.totalLessons})`,
        s.joinedAt.slice(0, 10),
      ]),
    ];
    downloadCsv(`roster-${data.group.name}.csv`, rows);
  };

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex items-center justify-between">
          <h3 className="font-bold">{data.group.name}</h3>
          <div className="flex items-center gap-2 text-sm">
            <span dir="ltr" className="rounded bg-background px-2 py-1 font-bold">{data.group.joinCode}</span>
            <IconButton
              label={t('copyWhatsapp')}
              onClick={() =>
                copyToClipboard(
                  `${window.location.origin}/join/${data.group.joinCode}`,
                  t('copied'),
                  t('errorOccurred'),
                )
              }
            >
              <Copy size={16} />
            </IconButton>
            <a href={inviteUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-semibold text-primary" onClick={(e) => e.stopPropagation()}>
              <MessageCircle size={14} /> WhatsApp
            </a>
            <button onClick={exportRoster} className="flex items-center gap-1 font-semibold text-primary" aria-label={t('download')} title={t('download')}>
              <Download size={14} /> CSV
            </button>
          </div>
        </div>
        <p className="mt-2 text-sm text-ink-soft">{t('oneStepJoin')}</p>
      </Card>
      <Card>
        <h3 className="font-bold">{t('announce')}</h3>
        <textarea
          className="mt-2 min-h-20 w-full rounded-lg border border-line px-3 py-2 text-sm"
          placeholder={t('announcePlaceholder')}
          value={announcement}
          onChange={(e) => { setAnnouncement(e.target.value); setAnnounceMsg(''); }}
        />
        <div className="mt-2 flex items-center gap-3">
          <button
            onClick={() => announce.mutate()}
            disabled={!announcement.trim() || announce.isPending}
            className="rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {t('send')}
          </button>
          {announceMsg && <span className="text-sm font-semibold text-primary">{announceMsg}</span>}
          {announce.error && <ErrorBox error={announce.error} />}
        </div>
      </Card>
      <Card className="!p-0">
        <div className="flex items-center justify-between gap-2 p-4">
          <h3 className="font-bold">{t('students')}</h3>
          <span className="text-xs font-semibold tabular-nums text-ink-soft">
            {data.students.length}
          </span>
        </div>
        <div className="overflow-x-auto border-t border-line">
          <table className="w-full min-w-[44rem] border-separate border-spacing-0 text-sm">
            <thead className="bg-surface">
              <tr className="text-xs font-bold text-ink-soft">
                <th className="sticky top-0 z-10 border-b border-line bg-surface px-4 py-2.5 text-start">{t('name')}</th>
                <th className="sticky top-0 z-10 border-b border-line bg-surface px-4 py-2.5 text-start">{t('phone')}</th>
                <th className="sticky top-0 z-10 border-b border-line bg-surface px-4 py-2.5 text-start">{t('progress')}</th>
                <th className="sticky top-0 z-10 border-b border-line bg-surface px-4 py-2.5 text-start">{t('joined')}</th>
                <th className="sticky top-0 z-10 border-b border-line bg-surface px-4 py-2.5 text-end">{t('actions')}</th>
              </tr>
            </thead>
            <tbody>
              {data.students.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-sm text-ink-soft">
                    {t('noStudentsRoster')}
                  </td>
                </tr>
              ) : (
                data.students.map((s) => (
                  <tr key={s.studentId} className="hover:bg-primary-light/15">
                    <td className="border-b border-line px-4 py-3 font-semibold text-ink">
                      {s.name}
                    </td>
                    <td className="border-b border-line px-4 py-3 text-ink-soft tabular-nums">
                      {s.phoneNumber ? <span dir="ltr">{s.phoneNumber}</span> : '—'}
                    </td>
                    <td className="border-b border-line px-4 py-3">
                      <div className="flex min-w-36 items-center gap-2">
                        <div className="w-24 shrink-0">
                          <Progress value={s.progress} />
                        </div>
                        <span className="whitespace-nowrap text-xs font-bold tabular-nums text-ink">
                          {s.progress}%
                        </span>
                        <span className="whitespace-nowrap text-xs tabular-nums text-ink-soft">
                          ({s.completedLessons}/{s.totalLessons})
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap border-b border-line px-4 py-3 text-xs text-ink-soft">
                      {formatDateTime(s.joinedAt, lang)}
                    </td>
                    <td className="border-b border-line px-4 py-3 text-end">
                      <div className="inline-flex items-center justify-end gap-1">
                        {siblingGroups.length > 0 && (
                          <IconButton
                            label={`${t('moveStudent')} ${s.name}`}
                            onClick={() => {
                              setMoveTarget({ id: s.studentId, name: s.name });
                              setMoveTo('');
                            }}
                          >
                            <ArrowRightLeft size={15} />
                          </IconButton>
                        )}
                        <IconButton
                          label={`${t('revokeAccess')} ${s.name}`}
                          onClick={() => setRemoveTarget({ id: s.studentId, name: s.name })}
                          tone="danger"
                        >
                          <Trash2 size={15} />
                        </IconButton>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {(remove.error || move.error) && (
          <div className="p-4">
            <ErrorBox error={remove.error ?? move.error} />
          </div>
        )}
      </Card>
      <Dialog
        open={Boolean(moveTarget)}
        onOpenChange={(next) => !next && setMoveTarget(null)}
        title={`${t('moveStudent')} ${moveTarget?.name ?? ''}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setMoveTarget(null)}>{t('cancel')}</Button>
            <Button
              disabled={!moveTo || move.isPending}
              onClick={() =>
                moveTarget && move.mutate({ studentId: moveTarget.id, toGroupId: moveTo })
              }
            >
              {t('save')}
            </Button>
          </>
        }
      >
        <Select label={t('moveTo')} value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
          <option value="">—</option>
          {siblingGroups.map((group) => (
            <option key={group.id} value={group.id}>{group.name}</option>
          ))}
        </Select>
        {move.error && <div className="mt-3"><ErrorBox error={move.error} /></div>}
      </Dialog>
      <ConfirmDialog
        open={Boolean(removeTarget)}
        onOpenChange={(next) => !next && setRemoveTarget(null)}
        title={`${t('revokeAccess')} ${removeTarget?.name ?? ''}?`}
        description={t('revokeAccessHint')}
        confirmLabel={t('revokeAccess')}
        cancelLabel={t('cancel')}
        destructive
        onConfirm={() => removeTarget && remove.mutate(removeTarget.id)}
      />
    </div>
  );
}
