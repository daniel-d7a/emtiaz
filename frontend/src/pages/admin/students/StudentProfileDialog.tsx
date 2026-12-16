import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { localizeName, useLang } from '../../../lib/i18n';
import { Button, Dialog, ErrorBox, Loading, Select } from '../../../components/ui';
import type { ResetTargetUser } from '../../../components/ResetPasswordModal';
import { useAdminPermissions } from '../../../lib/session';
import { formatStudentDate, type GroupOption, type StudentProfile } from './types';

function enrollmentError(...errors: Array<Error | null>) {
  return errors.find((error): error is Error => Boolean(error)) ?? null;
}

export function StudentProfileDialog({
  studentId, onClose, onChanged, onResetPassword,
}: {
  studentId: string;
  onClose: () => void;
  onChanged: () => void;
  onResetPassword?: (student: ResetTargetUser) => void;
}) {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const canManageUsers = useAdminPermissions()('users');
  const [addGroupId, setAddGroupId] = useState('');
  const profile = useQuery({
    queryKey: ['admin-student-profile', studentId],
    queryFn: () => api<StudentProfile>(`/api/admin/students/${studentId}`),
  });
  const groups = useQuery({
    queryKey: ['admin-groups'],
    queryFn: () => api<GroupOption[]>('/api/admin/groups'),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin-student-profile', studentId] });
    onChanged();
  };
  const enroll = useMutation({
    mutationFn: (groupId: string) =>
      api(`/api/admin/students/${studentId}/enroll`, { body: { groupId } }),
    onSuccess: () => {
      toast.success(t('saved'));
      setAddGroupId('');
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (groupId: string) =>
      api(`/api/admin/students/${studentId}/groups/${groupId}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success(t('saved'));
      refresh();
    },
  });
  const move = useMutation({
    mutationFn: ({ fromGroupId, targetGroupId }: { fromGroupId: string; targetGroupId: string }) =>
      api(`/api/admin/students/${studentId}/groups/${fromGroupId}/move`, {
        method: 'PATCH',
        body: { targetGroupId },
      }),
    onSuccess: () => {
      toast.success(t('saved'));
      refresh();
    },
  });
  const actionError = enrollmentError(enroll.error, remove.error, move.error);
  const enrolledGroupIds = new Set(profile.data?.groups.map((g) => g.groupId));

  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={profile.data?.name ?? t('studentProfile')}
      className="max-w-2xl"
      footer={<Button variant="ghost" onClick={onClose}>{t('close')}</Button>}
    >
      {profile.isLoading ? <Loading /> : profile.error ? <ErrorBox error={profile.error} /> : profile.data && (
        <div className="max-h-[65vh] overflow-y-auto pe-1">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
            <div>
              <p className="text-sm text-ink-soft" dir="ltr">{profile.data.email} · {profile.data.phoneNumber ?? '—'}</p>
              <p className="mt-1 text-sm">{t('grade')}: {profile.data.gradeName ? localizeName(profile.data.gradeName, lang) : '—'}</p>
            </div>
            {canManageUsers && onResetPassword && (
              <button
                type="button"
                className="rounded-full border border-line px-3 py-1 text-xs font-bold hover:bg-surface-subtle"
                onClick={() =>
                  onResetPassword({
                    id: profile.data!.id,
                    name: profile.data!.name,
                    phoneNumber: profile.data!.phoneNumber,
                  })
                }
              >
                <KeyRound className="inline me-1" size={12} />
                {t('resetPassword')}
              </button>
            )}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-line p-3">
              <p className="text-xs font-bold text-ink-soft">{t('quizAttempts')}</p>
              <p className="text-xl font-bold tabular-nums">{profile.data.quiz.attempts}</p>
            </div>
            <div className="rounded-xl border border-line p-3">
              <p className="text-xs font-bold text-ink-soft">{t('quizAverage')}</p>
              <p className="text-xl font-bold tabular-nums">{profile.data.quiz.averagePercent}%</p>
            </div>
          </div>

          <section className="mt-4">
            <h3 className="mb-2 font-bold">{t('parents')}</h3>
            {profile.data.parents.length ? (
              <ul className="flex flex-col gap-2">
                {profile.data.parents.map((parent) => (
                  <li key={parent.id} className="rounded-xl border border-line p-3 text-sm">
                    <p className="font-semibold">{parent.name}</p>
                    <p className="text-ink-soft" dir="ltr">{parent.email} · {parent.phoneNumber ?? '—'}</p>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-ink-soft">{t('noParentsLinked')}</p>}
          </section>

          <section className="mt-4">
            <h3 className="mb-2 font-bold">{t('groupHistory')}</h3>
            {profile.data.groups.length ? (
              <div className="flex flex-col gap-2">
                {profile.data.groups.map((group) => (
                  <div key={group.groupId} className="rounded-xl border border-line p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{group.courseTitle}</p>
                        <p className="text-xs text-ink-soft">{group.groupName} · {group.teacherName}</p>
                        <p className="text-xs text-ink-soft">
                          {t('enrolled')} {formatStudentDate(group.joinedAt, lang)} · {t('attendance')} <span className="tabular-nums">{group.attendancePercent}%</span>
                        </p>
                      </div>
                      <button
                        onClick={() => remove.mutate(group.groupId)}
                        className="text-xs font-bold text-danger hover:underline"
                      >
                        {t('removeFromGroup')}
                      </button>
                    </div>
                    <Select
                      value=""
                      onChange={(e) => e.target.value && move.mutate({ fromGroupId: group.groupId, targetGroupId: e.target.value })}
                      className="mt-2"
                    >
                      <option value="">{t('moveTo')}</option>
                      {groups.data?.filter((option) => !enrolledGroupIds.has(option.id)).map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.courseTitle} · {option.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                ))}
              </div>
            ) : <p className="text-sm text-ink-soft">{t('notEnrolledYet')}</p>}
          </section>

          <section className="mt-4">
            <h3 className="mb-2 font-bold">{t('addToGroup')}</h3>
            <div className="flex items-end gap-2">
              <div className="grow">
                <Select value={addGroupId} onChange={(e) => setAddGroupId(e.target.value)}>
                  <option value="">{t('choose')}</option>
                  {groups.data?.filter((option) => !enrolledGroupIds.has(option.id)).map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.courseTitle} · {option.name}
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                disabled={!addGroupId || enroll.isPending}
                onClick={() => enroll.mutate(addGroupId)}
              >
                {t('add')}
              </Button>
            </div>
          </section>
          {actionError && <div className="mt-3"><ErrorBox error={actionError} /></div>}
        </div>
      )}
    </Dialog>
  );
}
