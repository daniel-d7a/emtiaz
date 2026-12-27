import { useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { adminApi, api } from '../../lib/api';
import { localizeName, useLang } from '../../lib/i18n';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { Button, ConfirmDialog, FilterLayout, Input, Page, Select } from '../../components/ui';
import { ResetPasswordModal, type ResetTargetUser } from '../../components/ResetPasswordModal';
import type { TaxonomyItem } from '../../../../shared/api';
import { sessionQuery, useAdminPermissions } from '../../lib/session';
import { CreateTeacherDialog, EditTeacherDialog } from './teachers/TeacherDialogs';
import { TeacherEntitlementsDrawer } from './teachers/TeacherEntitlementsDrawer';
import { TeachersTable } from './teachers/TeachersTable';
import type { TeacherRow } from './teachers/types';

export default function AdminTeachers() {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const canManageUsers = useAdminPermissions()('users');
  const { name: linkedName } = useSearch({ from: '/admin/teachers' });
  const [name, setName] = useState(linkedName ?? '');
  const [phone, setPhone] = useState('');
  const debouncedName = useDebouncedValue(name);
  const debouncedPhone = useDebouncedValue(phone);
  const [subjectId, setSubjectId] = useState('');
  const [showDeleted, setShowDeleted] = useState(false);
  const [limit, setLimit] = useState(20);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<TeacherRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TeacherRow | null>(null);
  const [entitlementsTeacher, setEntitlementsTeacher] = useState<TeacherRow | null>(null);
  const [resetPasswordTarget, setResetPasswordTarget] = useState<ResetTargetUser | null>(null);
  const [impersonateTarget, setImpersonateTarget] = useState<TeacherRow | null>(null);

  const teachers = useQuery({
    queryKey: ['admin-teachers', debouncedName, debouncedPhone, subjectId, showDeleted, limit],
    queryFn: () => {
      const params = new URLSearchParams({
        limit: String(limit),
        deleted: String(showDeleted),
      });
      if (debouncedName.trim()) params.set('name', debouncedName.trim());
      if (debouncedPhone.trim()) params.set('phone', debouncedPhone.trim());
      if (subjectId) params.set('subjectId', subjectId);
      return api<TeacherRow[]>(`/api/admin/teachers?${params}`);
    },
    placeholderData: keepPreviousData,
  });
  const categories = useQuery({
    queryKey: ['categories-list'],
    queryFn: () => api<TaxonomyItem[]>('/api/admin/taxonomy/categories'),
  });
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['admin-teachers'] });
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
  const toggleTopTeacher = useMutation({
    mutationFn: ({ id, isTopTeacher }: { id: string; isTopTeacher: boolean }) =>
      api(`/api/admin/teachers/${id}`, { method: 'PATCH', body: { isTopTeacher } }),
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
  const impersonateTeacher = useMutation({
    mutationFn: (id: string) => adminApi.impersonateTeacher(id),
    onSuccess: async () => {
      setImpersonateTarget(null);
      qc.clear();
      await qc.fetchQuery(sessionQuery);
      void navigate({ to: '/teacher/dashboard' });
    },
  });

  const hasFilters = !!(name.trim() || phone.trim() || subjectId || showDeleted);
  const clearFilters = () => {
    setName('');
    setPhone('');
    setSubjectId('');
    setShowDeleted(false);
  };

  return (
    <Page title={t('teachers')} wide>
      <FilterLayout
        search={
          <>
            <div className="min-w-40 grow"><Input label={t('name')} value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="min-w-40 grow"><Input label={t('phone')} value={phone} onChange={(e) => setPhone(e.target.value)} dir="ltr" /></div>
          </>
        }
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="inline" size={16} /> {t('createTeacher')}
          </Button>
        }
        filters={
          <>
            <label className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-ink-soft">
              <input
                type="checkbox"
                checked={showDeleted}
                onChange={(e) => setShowDeleted(e.target.checked)}
                className="size-4 accent-primary"
              />
              {t('showDeleted')}
            </label>
            <Select label={t('specialization')} value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="">{t('allSpecializations')}</option>
              {categories.data?.map((category) => (
                <option key={category.id} value={category.id}>{localizeName(category.name, lang)}</option>
              ))}
            </Select>
            {hasFilters && (
              <button type="button" onClick={clearFilters} className="text-start text-sm font-semibold text-primary underline">
                {t('clearFilters')}
              </button>
            )}
          </>
        }
      >
        <TeachersTable
          data={teachers.data ?? []}
          isLoading={teachers.isLoading}
          error={teachers.error}
          actionError={setStatus.error ?? restoreUser.error ?? deleteUser.error ?? impersonateTeacher.error}
          canManageUsers={canManageUsers}
          limit={limit}
          onLoadMore={() => setLimit((l) => l + 20)}
          onEdit={setEditing}
          onOpenEntitlements={setEntitlementsTeacher}
          onToggleTopTeacher={(teacher) =>
            toggleTopTeacher.mutate({ id: teacher.id, isTopTeacher: !teacher.isTopTeacher })
          }
          onToggleStatus={(teacher) =>
            setStatus.mutate({ id: teacher.id, isActive: !teacher.isActive })
          }
          onRestore={(id) => restoreUser.mutate(id)}
          onDelete={setDeleteTarget}
          onResetPassword={setResetPasswordTarget}
          onImpersonate={setImpersonateTarget}
        />
      </FilterLayout>

      {createOpen && (
        <CreateTeacherDialog
          categories={categories.data ?? []}
          onClose={() => setCreateOpen(false)}
          onCreated={invalidate}
        />
      )}
      {editing && (
        <EditTeacherDialog
          key={editing.id}
          teacher={editing}
          categories={categories.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={invalidate}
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
      <ConfirmDialog
        open={Boolean(impersonateTarget)}
        onOpenChange={(next) => !next && setImpersonateTarget(null)}
        title={`${t('impersonateTeacherTitle')} — ${impersonateTarget?.name ?? ''}`}
        description={t('impersonateTeacherDescription').replace('{name}', impersonateTarget?.name ?? '')}
        confirmLabel={t('impersonateTeacherConfirm')}
        cancelLabel={t('cancel')}
        confirmDisabled={impersonateTeacher.isPending}
        onConfirm={() => impersonateTarget && impersonateTeacher.mutate(impersonateTarget.id)}
      />
      {entitlementsTeacher && (
        <TeacherEntitlementsDrawer
          teacher={entitlementsTeacher}
          onClose={() => setEntitlementsTeacher(null)}
          onResetPassword={() =>
            setResetPasswordTarget({
              id: entitlementsTeacher.id,
              name: entitlementsTeacher.name,
              phoneNumber: entitlementsTeacher.phoneNumber,
            })
          }
        />
      )}
      <ResetPasswordModal
        user={resetPasswordTarget}
        onClose={() => setResetPasswordTarget(null)}
      />
    </Page>
  );
}
