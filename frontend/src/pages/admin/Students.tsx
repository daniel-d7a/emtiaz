import { useEffect, useState } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { Button, ConfirmDialog, FilterLayout, Input, Page } from '../../components/ui';
import { ResetPasswordModal, type ResetTargetUser } from '../../components/ResetPasswordModal';
import type { TaxonomyItem } from '../../../../shared/api';
import { useAdminPermissions } from '../../lib/session';
import { CreateStudentDialog, EditStudentDialog } from './students/StudentDialogs';
import { StudentGroupsDialog } from './students/StudentGroupsDialog';
import { StudentProfileDialog } from './students/StudentProfileDialog';
import { StudentsTable } from './students/StudentsTable';
import type { StudentRow } from './students/types';

export default function AdminStudents() {
  const { t } = useLang();
  const qc = useQueryClient();
  const canManageUsers = useAdminPermissions()('users');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const debouncedName = useDebouncedValue(name);
  const debouncedPhone = useDebouncedValue(phone);
  const [showDeleted, setShowDeleted] = useState(false);
  const [limit, setLimit] = useState(20);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<StudentRow | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [groupsModalStudent, setGroupsModalStudent] = useState<StudentRow | null>(null);
  const { studentId: linkedStudentId, groupId: linkedGroupId } = useSearch({ from: '/admin/students' });
  useEffect(() => {
    if (linkedStudentId) setProfileId(linkedStudentId);
  }, [linkedStudentId]);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [resetPasswordTarget, setResetPasswordTarget] = useState<ResetTargetUser | null>(null);

  const students = useQuery({
    queryKey: ['admin-students', debouncedName, debouncedPhone, linkedGroupId, showDeleted, limit],
    queryFn: () => {
      const params = new URLSearchParams({
        limit: String(limit),
        deleted: String(showDeleted),
      });
      if (debouncedName.trim()) params.set('name', debouncedName.trim());
      if (debouncedPhone.trim()) params.set('phone', debouncedPhone.trim());
      if (linkedGroupId) params.set('groupId', linkedGroupId);
      return api<StudentRow[]>(`/api/admin/students?${params}`);
    },
    placeholderData: keepPreviousData,
  });
  const grades = useQuery({
    queryKey: ['grades-list'],
    queryFn: () => api<TaxonomyItem[]>('/api/admin/taxonomy/grades'),
  });
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['admin-students'] });
    void qc.invalidateQueries({ queryKey: ['admin-student-profile'] });
    void qc.invalidateQueries({ queryKey: ['admin-overview'] });
  };
  const setStatus = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api(`/api/admin/users/${id}/status`, { method: 'PATCH', body: { isActive } }),
    onSuccess: () => {
      toast.success(t('saved'));
      invalidate();
    },
  });
  const restoreUser = useMutation({
    mutationFn: (id: string) => api(`/api/admin/users/${id}/restore`, { method: 'POST' }),
    onSuccess: () => {
      toast.success(t('restored'));
      invalidate();
    },
  });
  const deleteUser = useMutation({
    mutationFn: (id: string) => api(`/api/admin/users/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success(t('deleted'));
      setDeleteTarget(null);
      invalidate();
    },
  });

  const hasFilters = !!(name.trim() || phone.trim() || showDeleted);
  const clearFilters = () => {
    setName('');
    setPhone('');
    setShowDeleted(false);
  };

  return (
    <Page title={t('students')} wide>
      <FilterLayout
        search={
          <>
            <div className="min-w-44 grow"><Input label={t('name')} value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="min-w-44 grow"><Input label={t('phone')} value={phone} onChange={(e) => setPhone(e.target.value)} dir="ltr" /></div>
          </>
        }
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="inline" size={16} /> {t('createStudent')}
          </Button>
        }
        filters={
          <>
            {linkedGroupId && (
              <p className="text-xs font-semibold text-primary">
                {t('filteredByGroup')}{' '}
                <Link to="/admin/students" search={{}} className="underline">{t('clearFilters')}</Link>
              </p>
            )}
            <label className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-ink-soft">
              <input
                type="checkbox"
                checked={showDeleted}
                onChange={(e) => setShowDeleted(e.target.checked)}
                className="size-4 accent-primary"
              />
              {t('showDeleted')}
            </label>
            {hasFilters && (
              <button type="button" onClick={clearFilters} className="text-start text-sm font-semibold text-primary underline">
                {t('clearFilters')}
              </button>
            )}
          </>
        }
      >
        <StudentsTable
          data={students.data ?? []}
          isLoading={students.isLoading}
          error={students.error}
          actionError={setStatus.error ?? restoreUser.error ?? deleteUser.error}
          canManageUsers={canManageUsers}
          limit={limit}
          onLoadMore={() => setLimit((l) => l + 20)}
          onOpenProfile={setProfileId}
          onOpenGroups={setGroupsModalStudent}
          onEdit={setEditing}
          onToggleStatus={(student) =>
            setStatus.mutate({ id: student.id, isActive: !student.isActive })
          }
          onRestore={(id) => restoreUser.mutate(id)}
          onDelete={setDeleteTarget}
          onResetPassword={setResetPasswordTarget}
        />
      </FilterLayout>

      {createOpen && (
        <CreateStudentDialog grades={grades.data ?? []} onClose={() => setCreateOpen(false)} onCreated={invalidate} />
      )}
      {editing && (
        <EditStudentDialog
          key={editing.id}
          student={editing}
          grades={grades.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={invalidate}
        />
      )}
      {profileId && (
        <StudentProfileDialog
          key={profileId}
          studentId={profileId}
          onClose={() => setProfileId(null)}
          onChanged={invalidate}
          onResetPassword={(student) => setResetPasswordTarget(student)}
        />
      )}
      {groupsModalStudent && (
        <StudentGroupsDialog
          key={groupsModalStudent.id}
          student={groupsModalStudent}
          onClose={() => setGroupsModalStudent(null)}
          onOpenProfile={() => {
            const sid = groupsModalStudent.id;
            setGroupsModalStudent(null);
            setProfileId(sid);
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => !next && setDeleteTarget(null)}
        title={`${t('delete')} ${deleteTarget?.name ?? ''}?`}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        destructive
        onConfirm={() => deleteTarget && deleteUser.mutate(deleteTarget.id)}
      />
      <ResetPasswordModal
        user={resetPasswordTarget}
        onClose={() => setResetPasswordTarget(null)}
      />
    </Page>
  );
}
