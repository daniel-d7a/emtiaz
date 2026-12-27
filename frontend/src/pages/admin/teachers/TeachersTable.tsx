import { Link } from '@tanstack/react-router';
import {
  flexRender, getCoreRowModel, getSortedRowModel, useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import { ArrowUpDown, Ban, CheckCircle2, CreditCard, KeyRound, Pencil, RotateCcw, Sparkles, Trash2, UserCheck } from 'lucide-react';
import { localizeName, useLang } from '../../../lib/i18n';
import { ActionMenu, type ActionMenuItem, Button, Card, ErrorBox, IconButton, Loading } from '../../../components/ui';
import type { ResetTargetUser } from '../../../components/ResetPasswordModal';
import type { TeacherRow } from './types';

function SortHeader({ label, onClick }: { label: string; onClick?: (event: unknown) => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1">
      {label} <ArrowUpDown size={12} />
    </button>
  );
}

type TeachersTableProps = {
  data: TeacherRow[];
  isLoading: boolean;
  error: Error | null;
  actionError: Error | null;
  canManageUsers: boolean;
  limit: number;
  onLoadMore: () => void;
  onEdit: (teacher: TeacherRow) => void;
  onOpenEntitlements: (teacher: TeacherRow) => void;
  onToggleTopTeacher: (teacher: TeacherRow) => void;
  onToggleStatus: (teacher: TeacherRow) => void;
  onRestore: (id: string) => void;
  onDelete: (teacher: TeacherRow) => void;
  onResetPassword: (user: ResetTargetUser) => void;
  onImpersonate: (teacher: TeacherRow) => void;
};

export function TeachersTable({
  data,
  isLoading,
  error,
  actionError,
  canManageUsers,
  limit,
  onLoadMore,
  onEdit,
  onOpenEntitlements,
  onToggleTopTeacher,
  onToggleStatus,
  onRestore,
  onDelete,
  onResetPassword,
  onImpersonate,
}: TeachersTableProps) {
  const { t, lang } = useLang();

  const columns: ColumnDef<TeacherRow>[] = [
    {
      accessorKey: 'name',
      header: ({ column }) => <SortHeader label={t('name')} onClick={column.getToggleSortingHandler()} />,
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5 font-semibold">
          <span>{row.original.name}</span>
          {row.original.isTopTeacher && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-bold text-amber-600 border border-amber-500/20 shadow-sm"
              title={t('topTeacher')}
            >
              <Sparkles size={12} className="text-amber-500" />
              {t('topTeacher')}
            </span>
          )}
          {row.original.deletedAt && <span className="ms-2 text-xs font-bold text-secondary">{t('deleted')}</span>}
        </div>
      ),
    },
    {
      id: 'contact',
      header: t('phone'),
      cell: ({ row }) => (
        <div className="text-sm" dir="ltr">
          <p>{row.original.email}</p>
          <p className="text-ink-soft">{row.original.phoneNumber ?? '—'}</p>
        </div>
      ),
    },
    {
      id: 'specialization',
      header: t('specialization'),
      cell: ({ row }) => row.original.subject?.name
        ? localizeName(row.original.subject.name, lang)
        : '—',
    },
    {
      id: 'publicPage',
      header: t('publicPage'),
      cell: ({ row }) => row.original.landingPublished && row.original.landingSlug ? (
        <Link
          to="/t/$slug"
          params={{ slug: row.original.landingSlug }}
          className="font-semibold text-primary hover:underline"
        >
          {t('publicPage')}
        </Link>
      ) : '—',
    },
    {
      accessorKey: 'courseCount',
      header: ({ column }) => <SortHeader label={t('courses')} onClick={column.getToggleSortingHandler()} />,
      cell: ({ row }) => <span className="tabular-nums">{row.original.courseCount}</span>,
    },
    {
      accessorKey: 'groupCount',
      header: ({ column }) => <SortHeader label={t('groups')} onClick={column.getToggleSortingHandler()} />,
      cell: ({ row }) => <span className="tabular-nums">{row.original.groupCount}</span>,
    },
    {
      accessorKey: 'uniqueStudentCount',
      header: ({ column }) => <SortHeader label={t('uniqueStudents')} onClick={column.getToggleSortingHandler()} />,
      cell: ({ row }) => <span className="tabular-nums">{row.original.uniqueStudentCount}</span>,
    },
    {
      id: 'actions',
      header: t('settings'),
      cell: ({ row }) => {
        const teacher = row.original;
        if (teacher.deletedAt) {
          return (
            <div className="flex flex-wrap items-center gap-1">
              {canManageUsers && (
                <IconButton
                  label={t('restore')}
                  onClick={() => onRestore(teacher.id)}
                >
                  <RotateCcw size={16} />
                </IconButton>
              )}
            </div>
          );
        }

        const menuItems: ActionMenuItem[] = [
          ...(!teacher.deletedAt && teacher.isActive
            ? [
                {
                  label: t('impersonateTeacher'),
                  icon: <UserCheck size={16} />,
                  onClick: () => onImpersonate(teacher),
                },
              ]
            : []),
          {
            label: teacher.isTopTeacher ? t('unmarkTopTeacher') : t('topTeacherToggle'),
            icon: <Sparkles size={16} className={teacher.isTopTeacher ? 'text-amber-500' : ''} />,
            onClick: () => onToggleTopTeacher(teacher),
          },
          ...(canManageUsers
            ? [
                {
                  label: t('resetPassword'),
                  icon: <KeyRound size={16} />,
                  onClick: () =>
                    onResetPassword({
                      id: teacher.id,
                      name: teacher.name,
                      phoneNumber: teacher.phoneNumber,
                    }),
                },
                {
                  label: teacher.isActive ? t('suspend') : t('activate'),
                  icon: teacher.isActive ? <Ban size={16} /> : <CheckCircle2 size={16} />,
                  onClick: () => onToggleStatus(teacher),
                },
                {
                  label: `${t('delete')} ${teacher.name}`,
                  icon: <Trash2 size={16} />,
                  danger: true,
                  onClick: () => onDelete(teacher),
                },
              ]
            : []),
        ];

        return (
          <div className="flex flex-wrap items-center gap-1">
            <IconButton label={t('edit')} onClick={() => onEdit(teacher)}>
              <Pencil size={16} />
            </IconButton>
            <IconButton
              label={t('subscriptionAndEntitlements')}
              onClick={() => onOpenEntitlements(teacher)}
            >
              <CreditCard size={16} />
            </IconButton>
            <ActionMenu label={t('moreActions')} items={menuItems} />
          </div>
        );
      },
    },
  ];

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <Card>
      {actionError && <ErrorBox error={actionError} />}
      {isLoading ? <Loading /> : error ? <ErrorBox error={error} /> : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-surface">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id} className="text-xs font-bold text-ink-soft">
                  {headerGroup.headers.map((header) => (
                    <th key={header.id} className="sticky top-0 whitespace-nowrap bg-surface px-3 py-2 text-start">
                      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="border-t border-line/60">
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-3 py-2 align-top">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
              {!table.getRowModel().rows.length && (
                <tr><td colSpan={columns.length} className="px-3 py-4 text-ink-soft">{t('noResults')}</td></tr>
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
