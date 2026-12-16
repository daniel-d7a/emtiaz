import { Ban, CheckCircle2, KeyRound, Pencil, RotateCcw, Trash2, UserRound, Users } from 'lucide-react';
import { useLang } from '../../../lib/i18n';
import { ActionMenu, Button, Card, ErrorBox, IconButton, Loading } from '../../../components/ui';
import type { ResetTargetUser } from '../../../components/ResetPasswordModal';
import type { StudentRow } from './types';

type StudentsTableProps = {
  data: StudentRow[];
  isLoading: boolean;
  error: Error | null;
  actionError: Error | null;
  canManageUsers: boolean;
  limit: number;
  onLoadMore: () => void;
  onOpenProfile: (studentId: string) => void;
  onOpenGroups: (student: StudentRow) => void;
  onEdit: (student: StudentRow) => void;
  onToggleStatus: (student: StudentRow) => void;
  onRestore: (id: string) => void;
  onDelete: (student: StudentRow) => void;
  onResetPassword: (user: ResetTargetUser) => void;
};

export function StudentsTable({
  data,
  isLoading,
  error,
  actionError,
  canManageUsers,
  limit,
  onLoadMore,
  onOpenProfile,
  onOpenGroups,
  onEdit,
  onToggleStatus,
  onRestore,
  onDelete,
  onResetPassword,
}: StudentsTableProps) {
  const { t } = useLang();

  return (
    <Card>
      {actionError && <ErrorBox error={actionError} />}
      {isLoading ? <Loading /> : error ? <ErrorBox error={error} /> : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[700px] text-sm">
            <thead className="bg-surface text-xs font-bold text-ink-soft">
              <tr>
                <th className="px-3 py-2 text-start">{t('name')}</th>
                <th className="px-3 py-2 text-start">{t('email')}</th>
                <th className="px-3 py-2 text-start">{t('phone')}</th>
                <th className="px-3 py-2 text-start">{t('groups')}</th>
                <th className="px-3 py-2 text-start">{t('settings')}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((student) => (
                <tr key={student.id} className="border-t border-line/60">
                  <td className="px-3 py-2">
                    <button
                      onClick={() => onOpenProfile(student.id)}
                      className="font-semibold text-primary hover:underline"
                    >
                      {student.name}
                    </button>
                    {student.deletedAt && <span className="ms-2 text-xs font-bold text-secondary">{t('deleted')}</span>}
                  </td>
                  <td className="px-3 py-2" dir="ltr">{student.email}</td>
                  <td className="px-3 py-2" dir="ltr">{student.phoneNumber ?? '—'}</td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => onOpenGroups(student)}
                      title={
                        student.enrollments
                          .map((e) => `${e.courseTitle} · ${e.groupName}`)
                          .join(' / ') || t('notEnrolledYet')
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-ink transition hover:border-primary/50 hover:bg-surface-subtle"
                    >
                      <Users size={14} className="text-primary shrink-0" />
                      <span className="tabular-nums font-bold">
                        {student.enrollments.length}
                      </span>
                      <span>{t('groups')}</span>
                    </button>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <IconButton label={t('profile')} onClick={() => onOpenProfile(student.id)}>
                        <UserRound size={16} />
                      </IconButton>
                      {student.deletedAt ? (
                        canManageUsers && (
                          <IconButton
                            label={t('restore')}
                            onClick={() => onRestore(student.id)}
                          >
                            <RotateCcw size={16} />
                          </IconButton>
                        )
                      ) : (
                        <>
                          <IconButton label={t('edit')} onClick={() => onEdit(student)}>
                            <Pencil size={16} />
                          </IconButton>
                          {canManageUsers && (
                            <ActionMenu
                              label={t('moreActions')}
                              items={[
                                {
                                  label: t('resetPassword'),
                                  icon: <KeyRound size={16} />,
                                  onClick: () =>
                                    onResetPassword({
                                      id: student.id,
                                      name: student.name,
                                      phoneNumber: student.phoneNumber,
                                    }),
                                },
                                {
                                  label: student.isActive ? t('suspend') : t('activate'),
                                  icon: student.isActive ? <Ban size={16} /> : <CheckCircle2 size={16} />,
                                  onClick: () => onToggleStatus(student),
                                },
                                {
                                  label: `${t('delete')} ${student.name}`,
                                  icon: <Trash2 size={16} />,
                                  danger: true,
                                  onClick: () => onDelete(student),
                                },
                              ]}
                            />
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!data.length && (
                <tr><td colSpan={5} className="px-3 py-4 text-ink-soft">{t('noResults')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {data.length >= limit && limit < 200 && (
        <div className="mt-3"><Button variant="ghost" onClick={onLoadMore}>{t('loadMore')}</Button></div>
      )}
    </Card>
  );
}
