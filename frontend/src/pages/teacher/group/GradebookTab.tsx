import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, BookOpen, Download, Users } from 'lucide-react';
import {
  flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel,
  useReactTable, type ColumnDef, type PaginationState, type SortingState,
} from '@tanstack/react-table';
import { api } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Button, Card, EmptyState, ErrorBox, InfoHint, Input, Loading } from '../../../components/ui';
import { HomeworkSubmissionsDialog } from '../HomeworkGrading';
import { QuizSubmissionsDialog } from './QuizSubmissionsDialog';
import { downloadCsv } from './shared';
import type { TeacherGradebook as Gradebook } from '../../../../../shared/api';

export function GradebookTab({ groupId }: { groupId: string }) {
  const { t } = useLang();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ['gradebook', groupId],
    queryFn: () => api<Gradebook>(`/api/teacher/groups/${groupId}/gradebook`),
  });
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['gradebook', groupId] });
  const exportCsv = () => {
    if (!data) return;
    const cell = (studentId: string, columnId: string, quiz: boolean) =>
      quiz
        ? data.quizCells[`${studentId}:${columnId}`] ?? ''
        : data.manualCells.find((c) => c.studentId === studentId && c.columnId === columnId)?.score ?? '';
    const homeworkCell = (studentId: string, homeworkId: string) => {
      const c = data.homeworkCells?.[`${studentId}:${homeworkId}`];
      if (!c) return '';
      if (c.status === 'GRADED' && c.score !== null) return `${c.score}${c.isLate ? ' (Late)' : ''}`;
      return `${c.status}${c.isLate ? ' (Late)' : ''}`;
    };
    const hwCols = data.homeworkColumns ?? [];
    const rows: unknown[][] = [
      [
        t('roster'),
        t('attendance'),
        ...data.quizColumns.map((c) => `${c.lessonTitle} (/${c.maxScore})`),
        ...hwCols.map((c) => `${c.title} (/${c.maxScore})`),
        ...data.manualColumns.map((c) => `${c.title}${c.maxScore ? ` (/${c.maxScore})` : ''}`),
      ],
      ...data.students.map((s) => [
        s.name,
        `${data.attendance[s.id] ?? 0}%`,
        ...data.quizColumns.map((c) => cell(s.id, c.quizId, true)),
        ...hwCols.map((c) => homeworkCell(s.id, c.id)),
        ...data.manualColumns.map((c) => cell(s.id, c.id, false)),
      ]),
    ];
    downloadCsv(`gradebook-${data.group.name}.csv`, rows);
  };
  const setCell = useMutation({
    mutationFn: (v: { studentId: string; columnId: string; score: number | null }) =>
      api(`/api/teacher/groups/${groupId}/gradebook/cell`, { method: 'PUT', body: v }),
    onSuccess: invalidate,
  });
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 12 });
  const [submissionsFor, setSubmissionsFor] = useState<{ quizId: string; title: string } | null>(null);
  const [selectedHomework, setSelectedHomework] = useState<{ id: string; title: string; maxScore: number } | null>(null);
  const manualScore = (studentId: string, columnId: string) =>
    data?.manualCells.find((c) => c.studentId === studentId && c.columnId === columnId)?.score ?? null;
  const columns = useMemo<ColumnDef<Gradebook['students'][number]>[]>(() => {
    if (!data) return [];
    const cols: ColumnDef<Gradebook['students'][number]>[] = [
      {
        id: 'name',
        accessorKey: 'name',
        header: t('roster'),
        cell: ({ getValue }) => <span className="font-semibold">{String(getValue())}</span>,
      },
      {
        id: 'attendance',
        accessorFn: (s) => data.attendance[s.id] ?? 0,
        header: t('attendance'),
        cell: ({ getValue }) => <span className="font-bold tabular-nums">{String(getValue())}%</span>,
      },
    ];
    for (const c of data.quizColumns) {
      cols.push({
        id: `quiz-${c.quizId}`,
        header: `${c.lessonTitle} (${c.maxScore})`,
        accessorFn: (s) => data.quizCells[`${s.id}:${c.quizId}`] ?? null,
        cell: ({ getValue }) => (
          <button
            type="button"
            title={t('viewSubmissions')}
            onClick={() => setSubmissionsFor({ quizId: c.quizId, title: c.lessonTitle })}
            className="font-bold tabular-nums text-primary hover:underline"
          >
            {(getValue() as number | null) ?? '—'}
          </button>
        ),
      });
    }
    for (const hw of data.homeworkColumns ?? []) {
      cols.push({
        id: `homework-${hw.id}`,
        header: () => (
          <button
            type="button"
            title={t('submissions')}
            onClick={() => setSelectedHomework({ id: hw.id, title: hw.title, maxScore: hw.maxScore })}
            className="inline-flex items-center gap-1 font-bold text-primary hover:underline"
          >
            <BookOpen size={13} className="shrink-0" />
            <span>{hw.title} (/{hw.maxScore})</span>
          </button>
        ),
        accessorFn: (s) => data.homeworkCells?.[`${s.id}:${hw.id}`]?.score ?? null,
        cell: ({ row }) => {
          const cell = data.homeworkCells?.[`${row.original.id}:${hw.id}`];
          if (!cell || cell.status === 'NOT_SUBMITTED') {
            return <span className="text-ink-soft">—</span>;
          }
          return (
            <button
              type="button"
              title={t('submissions')}
              onClick={() => setSelectedHomework({ id: hw.id, title: hw.title, maxScore: hw.maxScore })}
              className="inline-flex items-center gap-1 font-bold tabular-nums text-primary hover:underline"
            >
              {cell.status === 'GRADED' && cell.score !== null ? (
                <span>
                  {cell.score} <span className="text-xs text-ink-soft">/{hw.maxScore}</span>
                </span>
              ) : cell.status === 'REVISION_REQUESTED' ? (
                <span className="rounded bg-secondary-light px-1.5 py-0.5 text-xs font-semibold text-secondary">
                  {t('revisionRequested')}
                </span>
              ) : (
                <span className="rounded bg-primary-light px-1.5 py-0.5 text-xs font-semibold text-primary-dark">
                  {t('submitted')}
                </span>
              )}
              {cell.isLate && (
                <span className="text-xs font-normal text-rose-500">({t('late')})</span>
              )}
            </button>
          );
        },
      });
    }
    for (const c of data.manualColumns) {
      cols.push({
        id: `manual-${c.id}`,
        header: c.title,
        accessorFn: (s) => manualScore(s.id, c.id),
        enableSorting: false,
        cell: ({ row }) => (
          <input
            className="w-16 rounded border border-line px-2 py-1 text-end text-sm tabular-nums"
            defaultValue={manualScore(row.original.id, c.id) ?? ''}
            onBlur={(e) => {
              const raw = e.target.value.trim();
              setCell.mutate({ studentId: row.original.id, columnId: c.id, score: raw === '' ? null : Number(raw) });
            }}
          />
        ),
      });
    }
    return cols;
  }, [data, t]);
  const table = useReactTable({
    data: data?.students ?? [],
    columns,
    state: { sorting, globalFilter, pagination },
    onSortingChange: setSorting,
    onGlobalFilterChange: (value) => {
      setGlobalFilter(value);
      setPagination((p) => ({ ...p, pageIndex: 0 }));
    },
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    globalFilterFn: 'includesString',
  });

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;

  return (
    <div className="flex flex-col gap-4">
      <Card className="!p-0">
        <div className="flex flex-wrap items-end gap-2 p-3">
          <div className="min-w-0 grow">
            <Input
              label={t('search')}
              value={globalFilter}
              onChange={(e) => {
                setGlobalFilter(e.target.value);
                setPagination((p) => ({ ...p, pageIndex: 0 }));
              }}
              placeholder={t('roster')}
            />
          </div>
          <InfoHint title={t('hintGradebookTitle')} hint={t('hintGradebookBody')} />
          <Button variant="ghost" onClick={exportCsv}>
            <Download className="inline" size={16} /> {t('exportCsv')}
          </Button>
        </div>
        <div className="max-h-[70vh] overflow-auto border-y border-line">
          <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
            <thead className="bg-surface">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <th
                      key={header.id}
                      aria-sort={
                        header.column.getIsSorted() === 'asc'
                          ? 'ascending'
                          : header.column.getIsSorted() === 'desc' ? 'descending' : undefined
                      }
                      className={`sticky top-0 z-20 whitespace-nowrap border-b border-line bg-surface px-3 py-2 ${
                        header.column.id === 'name' ? 'start-0 z-30 min-w-40 text-start' : 'text-end'
                      }`}
                    >
                      {header.isPlaceholder ? null : header.column.getCanSort() ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1 font-bold"
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {header.column.getIsSorted() === 'asc' ? (
                            <ArrowUp size={13} />
                          ) : header.column.getIsSorted() === 'desc' ? (
                            <ArrowDown size={13} />
                          ) : (
                            <ArrowUpDown size={13} className="text-ink-soft" />
                          )}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="border-b border-line/60">
                  {row.getVisibleCells().map((cell) => (
                    <td
                      key={cell.id}
                      className={`border-b border-line/60 px-3 py-2 ${
                        cell.column.id === 'name'
                          ? 'sticky start-0 z-10 min-w-40 bg-surface font-semibold'
                          : 'text-end tabular-nums'
                      }`}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {table.getRowModel().rows.length === 0 && (
            <div className="p-3">
              <EmptyState
                title={data.students.length === 0 ? t('noStudentsRoster') : t('noResults')}
                icon={Users}
              />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
          <span className="text-ink-soft tabular-nums">
            {table.getState().pagination.pageIndex + 1} / {Math.max(1, table.getPageCount())}
          </span>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              className="!min-h-9 !px-3"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
            >
              {t('previous')}
            </Button>
            <Button
              variant="ghost"
              className="!min-h-9 !px-3"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
            >
              {t('next')}
            </Button>
          </div>
        </div>
      </Card>
      {submissionsFor && (
        <QuizSubmissionsDialog
          groupId={groupId}
          quizId={submissionsFor.quizId}
          title={submissionsFor.title}
          onClose={() => setSubmissionsFor(null)}
        />
      )}
      {selectedHomework && (
        <HomeworkSubmissionsDialog
          groupId={groupId}
          homeworkId={selectedHomework.id}
          title={selectedHomework.title}
          maxScore={selectedHomework.maxScore}
          onClose={() => setSelectedHomework(null)}
        />
      )}
    </div>
  );
}
