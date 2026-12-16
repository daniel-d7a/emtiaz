import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { useLang, type Key } from '../../../lib/i18n';
import { Button, Card, ErrorBox, Input } from '../../../components/ui';
import { sessionQuery } from '../../../lib/session';
import type { AdminPermission, AdminRole, AdminUser } from '../../../../../shared/api';

const PERMISSION_LABEL: Record<AdminPermission, Key> = {
  overview: 'overview',
  teachers: 'teachers',
  students: 'students',
  parents: 'parents',
  courses: 'courses',
  taxonomy: 'taxonomy',
  notifications: 'notifications',
  audit: 'auditLog',
  settings: 'settings',
  roles: 'rolesPermissions',
  users: 'manageUsers',
};

const PERMISSION_ORDER = Object.keys(PERMISSION_LABEL) as AdminPermission[];

export function RolesTab() {
  const { t } = useLang();
  const qc = useQueryClient();
  const roles = useQuery({
    queryKey: ['admin-roles'],
    queryFn: () => api<AdminRole[]>('/api/admin/roles'),
  });
  const admins = useQuery({
    queryKey: ['admin-admins'],
    queryFn: () => api<AdminUser[]>('/api/admin/admins'),
  });
  const [editing, setEditing] = useState<AdminRole | null>(null);
  const [name, setName] = useState('');
  const [permissions, setPermissions] = useState<AdminPermission[]>([]);

  const reset = () => {
    setEditing(null);
    setName('');
    setPermissions([]);
  };

  const save = useMutation({
    mutationFn: () => editing
      ? api(`/api/admin/roles/${editing.id}`, { method: 'PATCH', body: { name, permissions } })
      : api('/api/admin/roles', { body: { name, permissions } }),
    onSuccess: () => {
      toast.success(t('saved'));
      reset();
      void qc.invalidateQueries({ queryKey: ['admin-roles'] });
    },
  });

  const assign = useMutation({
    mutationFn: ({ userId, roleId }: { userId: string; roleId: string | null }) =>
      api(`/api/admin/admins/${userId}/role`, { method: 'PATCH', body: { roleId } }),
    onSuccess: () => {
      toast.success(t('saved'));
      void qc.invalidateQueries({ queryKey: ['admin-admins'] });
      void qc.invalidateQueries({ queryKey: sessionQuery.queryKey });
    },
  });

  const toggle = (permission: AdminPermission) =>
    setPermissions((current) =>
      current.includes(permission)
        ? current.filter((item) => item !== permission)
        : [...current, permission],
    );

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <h2 className="mb-3 text-lg font-bold">{t('rolesPermissions')}</h2>
        <ul className="mb-4 flex flex-col divide-y divide-line">
          {roles.data?.map((role) => (
            <li key={role.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <p className="font-semibold">{role.name}</p>
                <p className="text-xs text-ink-soft">
                  {role.permissions.map((permission) => t(PERMISSION_LABEL[permission])).join(' · ')}
                </p>
              </div>
              <Button
                variant="ghost"
                onClick={() => {
                  setEditing(role);
                  setName(role.name);
                  setPermissions(role.permissions);
                }}
              >
                {t('edit')}
              </Button>
            </li>
          ))}
          {roles.data?.length === 0 && <li className="py-2 text-ink-soft">—</li>}
        </ul>
        <div className="flex flex-col gap-3">
          <Input label={t('name')} value={name} onChange={(e) => setName(e.target.value)} />
          <div>
            <p className="mb-2 text-sm font-semibold text-ink-soft">{t('permissions')}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {PERMISSION_ORDER.map((permission) => (
                <label key={permission} className="flex items-center gap-3 text-sm font-semibold">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={permissions.includes(permission)}
                    onChange={() => toggle(permission)}
                  />
                  {t(PERMISSION_LABEL[permission])}
                </label>
              ))}
            </div>
          </div>
          {(save.error ?? roles.error) && <ErrorBox error={save.error ?? roles.error} />}
          <div className="flex gap-2">
            <Button
              onClick={() => save.mutate()}
              disabled={!name.trim() || permissions.length === 0 || save.isPending}
            >
              {editing ? t('save') : t('add')}
            </Button>
            {editing && <Button variant="ghost" onClick={reset}>{t('cancel')}</Button>}
          </div>
        </div>
      </Card>

      <Card>
        <h2 className="mb-3 text-lg font-bold">{t('administrator')}</h2>
        <ul className="flex flex-col divide-y divide-line">
          {admins.data?.map((admin) => (
            <li key={admin.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div>
                <p className="font-semibold">{admin.name}</p>
                <p className="text-xs text-ink-soft" dir="ltr">{admin.email}</p>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <span className="text-ink-soft">{t('assignRole')}</span>
                <select
                  value={admin.adminRoleId ?? ''}
                  onChange={(e) => assign.mutate({ userId: admin.id, roleId: e.target.value || null })}
                  className="min-h-10 rounded-lg border border-line bg-white px-3"
                >
                  <option value="">{t('fullAccess')}</option>
                  {roles.data?.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
                </select>
              </label>
            </li>
          ))}
        </ul>
        {(assign.error ?? admins.error) && <ErrorBox error={assign.error ?? admins.error} />}
      </Card>
    </div>
  );
}
