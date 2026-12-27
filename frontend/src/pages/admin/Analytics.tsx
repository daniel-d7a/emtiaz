import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type PaginationState,
  type SortingState,
} from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Clock,
  Download,
  Search,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { adminApi } from '../../lib/api';
import { formatDateTime, useLang, type Key } from '../../lib/i18n';
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorBox,
  Input,
  Loading,
  Page,
  Select,
} from '../../components/ui';
import type {
  AdminTeacherUsageRowDto,
  TeacherFollowupStatus,
  TeacherRiskFlag,
} from '../../../../shared/api';

const RISK_META: Record<TeacherRiskFlag, { key: Key; tone: 'danger' | 'secondary' | 'neutral' }> = {
  INACTIVE_30D: { key: 'riskInactive30d', tone: 'danger' },
  INACTIVE_14D: { key: 'riskInactive14d', tone: 'secondary' },
  INACTIVE_7D: { key: 'riskInactive7d', tone: 'neutral' },
  NO_STUDENTS: { key: 'riskNoStudents', tone: 'neutral' },
  ONBOARDING_INCOMPLETE: { key: 'riskOnboardingIncomplete', tone: 'neutral' },
};

const FOLLOWUP_KEY: Record<TeacherFollowupStatus, Key> = {
  NONE: 'followupNone',
  CONTACTED: 'followupContacted',
  RESOLVED: 'followupResolved',
};

export function AdminAnalyticsPage() {
  const { t, lang } = useLang();
  const qc = useQueryClient();

  const [days, setDays] = useState(30);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filter, setFilter] = useState('all');
  const [globalFilter, setGlobalFilter] = useState('');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 15 });

  const [editing, setEditing] = useState<AdminTeacherUsageRowDto | null>(null);
  const [fStatus, setFStatus] = useState<TeacherFollowupStatus>('NONE');
  const [fNote, setFNote] = useState('');

  const hasCustomRange = Boolean(from || to);
  const rangeParams = useMemo(
    () => ({
      days,
      from: from || undefined,
      to: to || undefined,
    }),
    [days, from, to],
  );

  const overviewQ = useQuery({
    queryKey: ['admin', 'analytics', 'overview', rangeParams],
    queryFn: () => adminApi.getAnalyticsOverview(rangeParams),
  });
  const funnelQ = useQuery({
    queryKey: ['admin', 'analytics', 'funnels', rangeParams],
    queryFn: () => adminApi.getAnalyticsFunnels(rangeParams),
  });
  const activityQ = useQuery({
    queryKey: ['admin', 'analytics', 'activity', rangeParams],
    queryFn: () => adminApi.getAnalyticsActivity(rangeParams),
  });
  const teachersQ = useQuery({
    queryKey: ['admin', 'analytics', 'teachers', filter, rangeParams],
    queryFn: () =>
      adminApi.getAnalyticsTeachers({
        filter,
        ...rangeParams,
      }),
  });
  const landingQ = useQuery({
    queryKey: ['admin', 'analytics', 'landing', rangeParams],
    queryFn: () => adminApi.getAnalyticsLanding(rangeParams),
  });

  const followupMut = useMutation({
    mutationFn: ({ id, status, note }: { id: string; status: TeacherFollowupStatus; note: string }) =>
      adminApi.updateTeacherFollowup(id, { status, note: note.trim() || null }),
    onSuccess: () => {
      toast.success(t('followupSaved'));
      void qc.invalidateQueries({ queryKey: ['admin', 'analytics', 'teachers'] });
      setEditing(null);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t('followupSaveError'));
    },
  });

  const ov = overviewQ.data;
  const fn = funnelQ.data;
  const activity = activityQ.data ?? [];
  const teachers = teachersQ.data ?? [];

  const exportUrl = useMemo(() => {
    const qs = new URLSearchParams({
      export: 'csv',
      filter,
      days: String(days),
    });
    if (globalFilter.trim()) qs.set('search', globalFilter.trim());
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    return `/api/admin/analytics/teachers?${qs.toString()}`;
  }, [days, filter, from, globalFilter, to]);

  const funnelSteps = fn
    ? [
        { label: t('funnelSignedUp'), value: fn.signedUp },
        { label: t('funnelOnboarded'), value: fn.onboarded },
        { label: t('funnelCreatedCourse'), value: fn.createdCourse },
        { label: t('funnelCreatedGroup'), value: fn.createdGroup },
        { label: t('funnelFirstStudent'), value: fn.gotFirstStudent },
      ]
    : [];
  const funnelMax = Math.max(1, fn?.signedUp ?? 1);
  const maxDailyEvents = Math.max(1, ...activity.map((a) => a.eventsCount));

  const columns = useMemo<ColumnDef<AdminTeacherUsageRowDto>[]>(
    () => [
      {
        id: 'name',
        accessorFn: (row) => `${row.name} ${row.phoneNumber ?? ''} ${row.email}`,
        header: () => t('teacher'),
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-ink">{row.original.name}</div>
            <div className="text-xs text-ink-soft" dir="ltr">
              {row.original.phoneNumber || row.original.email}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'lastActiveAt',
        header: () => t('lastActive'),
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-ink-soft">
            {row.original.lastActiveAt ? formatDateTime(row.original.lastActiveAt, lang) : t('neverActive')}
          </span>
        ),
      },
      {
        accessorKey: 'coursesCount',
        header: () => t('coursesGroups'),
        cell: ({ row }) => (
          <span className="tabular-nums text-xs text-ink">
            {row.original.coursesCount} / {row.original.groupsCount}
          </span>
        ),
      },
      {
        accessorKey: 'studentsCount',
        header: () => t('studentsParents'),
        cell: ({ row }) => (
          <span className="tabular-nums text-xs text-ink">
            {row.original.studentsCount} / {row.original.parentsCount}
          </span>
        ),
      },
      {
        id: 'riskFlags',
        enableSorting: false,
        header: () => t('riskFlags'),
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.riskFlags.map((flag) => (
              <Badge key={flag} tone={RISK_META[flag].tone}>
                {t(RISK_META[flag].key)}
              </Badge>
            ))}
          </div>
        ),
      },
      {
        accessorKey: 'followupStatus',
        header: () => t('followupStatus'),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <button
              type="button"
              onClick={() => {
                followupMut.reset();
                setEditing(item);
                setFStatus(item.followupStatus);
                setFNote(item.followupNote ?? '');
              }}
              className="text-start text-xs font-semibold text-primary hover:underline"
            >
              {t(FOLLOWUP_KEY[item.followupStatus])}
              {item.followupNote ? ` — ${item.followupNote.slice(0, 32)}` : ''}
            </button>
          );
        },
      },
    ],
    [followupMut, lang, t],
  );

  const table = useReactTable({
    data: teachers,
    columns,
    state: { sorting, globalFilter, pagination },
    onSortingChange: setSorting,
    onGlobalFilterChange: (value) => {
      setGlobalFilter(String(value));
      setPagination((prev) => ({ ...prev, pageIndex: 0 }));
    },
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    globalFilterFn: 'includesString',
  });

  return (
    <Page
      title={t('analytics')}
      wide
      right={
        <div className="flex flex-wrap items-center gap-2">
          {[7, 30, 90].map((d) => (
            <Button
              key={d}
              className="!min-h-9 !rounded-full !px-3 !py-1.5 text-xs"
              variant={!hasCustomRange && days === d ? 'primary' : 'ghost'}
              onClick={() => {
                setFrom('');
                setTo('');
                setDays(d);
              }}
            >
              {t('analyticsDaysPreset').replace('{days}', String(d))}
            </Button>
          ))}
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="text-xs font-semibold text-ink-soft" htmlFor="analytics-from">
              {t('dateFrom')}
            </label>
            <Input
              id="analytics-from"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="!h-9 w-36 text-xs"
            />
            <label className="text-xs font-semibold text-ink-soft" htmlFor="analytics-to">
              {t('dateTo')}
            </label>
            <Input
              id="analytics-to"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="!h-9 w-36 text-xs"
            />
            {hasCustomRange && (
              <Button
                variant="ghost"
                className="!min-h-9 !px-2.5 !py-1.5 text-xs"
                onClick={() => {
                  setFrom('');
                  setTo('');
                }}
                aria-label={t('clearDates')}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
          <a
            href={exportUrl}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-ink transition hover:bg-background"
          >
            <Download className="h-4 w-4" />
            {t('exportCsv')}
          </a>
        </div>
      }
    >
      <p className="mb-4 text-sm text-ink-soft">{t('analyticsSubtitle')}</p>

      {overviewQ.error ? (
        <ErrorBox error={overviewQ.error} />
      ) : overviewQ.isLoading ? (
        <Loading />
      ) : ov ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-soft">
              <span>{t('dauWauMau')}</span>
              <Users className="h-4 w-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-ink">
              {ov.dau} / {ov.wau} / {ov.mau}
            </div>
            <div className="mt-1 text-xs text-ink-soft">
              {t('analyticsActiveBreakdown')
                .replace('{teachers}', String(ov.activeTeachers))
                .replace('{students}', String(ov.activeStudents))
                .replace('{parents}', String(ov.activeParents))}
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-soft">
              <span>{t('activationRate')}</span>
              <TrendingUp className="h-4 w-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-ink">{ov.activationRate}%</div>
            <div className="mt-1 text-xs text-ink-soft">
              {t('analyticsActivationBreakdown')
                .replace('{activated}', String(ov.activatedTeachers))
                .replace('{newTeachers}', String(ov.newTeachers))
                .replace('{signups}', String(ov.newSignups))}
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-soft">
              <span>{t('parentAdoption')}</span>
              <UserCheck className="h-4 w-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-ink">{ov.parentAdoptionRate}%</div>
            <div className="mt-1 text-xs text-ink-soft">
              {t('analyticsParentAdoptionBreakdown')
                .replace('{avg}', String(ov.avgStudentsPerTeacher))
                .replace('{referrals}', String(ov.referralCount))
                .replace('{rate}', String(ov.referralRate))}
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-soft">
              <span>{t('timeToFirstStudent')}</span>
              <Clock className="h-4 w-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-ink">
              {ov.timeToFirstStudentDays !== null
                ? t('timeToFirstStudentDaysValue').replace('{days}', String(ov.timeToFirstStudentDays))
                : '—'}
            </div>
            <div className="mt-1 text-xs text-ink-soft">{t('timeToFirstStudentHint')}</div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-soft">
              <span>{t('churnedTeachers')}</span>
              <BarChart3 className="h-4 w-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-ink">{ov.churnedTeachers}</div>
            <div className="mt-1 text-xs text-ink-soft">{t('analyticsChurnedHint')}</div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-soft">
              <span>{t('atRiskGroups')}</span>
              <AlertTriangle className="h-4 w-4 text-secondary" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-ink">{ov.atRiskGroups}</div>
            <div className="mt-1 text-xs text-ink-soft">{t('atRiskGroupsHint')}</div>
          </Card>
        </div>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-base font-bold text-ink">{t('activationFunnel')}</h2>
          <div className="mt-4 space-y-3">
            {funnelSteps.map((step) => {
              const pct = Math.round((step.value / funnelMax) * 100);
              return (
                <div key={step.label}>
                  <div className="flex justify-between text-xs font-semibold text-ink">
                    <span>{step.label}</span>
                    <span className="tabular-nums text-ink-soft">
                      {step.value} ({pct}%)
                    </span>
                  </div>
                  <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-line">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-base font-bold text-ink">{t('dailyActivity')}</h2>
          <div className="mt-4 flex h-40 items-end gap-1 overflow-x-auto pt-2">
            {activity.slice(-30).map((point) => {
              const h = Math.max(4, Math.round((point.eventsCount / maxDailyEvents) * 100));
              const title = t('analyticsDailyPointTitle')
                .replace('{date}', formatDateTime(point.date, lang))
                .replace('{events}', String(point.eventsCount))
                .replace('{signups}', String(point.newSignups));
              return (
                <div key={point.date} title={title} className="flex flex-1 flex-col items-center gap-1">
                  <div
                    className="w-full min-w-[6px] rounded-t bg-primary/80 transition-colors hover:bg-primary"
                    style={{ height: `${h}%` }}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex justify-between text-xs text-ink-soft">
            <span>{activity[0]?.date ? formatDateTime(activity[0].date, lang) : ''}</span>
            <span>
              {activity[activity.length - 1]?.date
                ? formatDateTime(activity[activity.length - 1].date, lang)
                : ''}
            </span>
          </div>
        </Card>
      </div>

      <Card className="mt-6 !p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <h2 className="text-base font-bold text-ink">{t('teacherUsageAndFollowup')}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-ink-soft" />
              <Input
                value={globalFilter}
                onChange={(e) => {
                  setGlobalFilter(e.target.value);
                  setPagination((prev) => ({ ...prev, pageIndex: 0 }));
                }}
                placeholder={t('analyticsSearchPlaceholder')}
                aria-label={t('search')}
                className="w-56 ps-9"
              />
            </div>
            <Select
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPagination((prev) => ({ ...prev, pageIndex: 0 }));
              }}
              aria-label={t('riskFlags')}
              className="w-48"
            >
              <option value="all">{t('filterAllTeachers')}</option>
              <option value="inactive7">{t('filterInactive7')}</option>
              <option value="inactive14">{t('filterInactive14')}</option>
              <option value="inactive30">{t('filterInactive30')}</option>
              <option value="no_students">{t('filterNoStudents')}</option>
              <option value="onboarding_incomplete">{t('filterOnboardingIncomplete')}</option>
            </Select>
          </div>
        </div>

        {teachersQ.error ? (
          <div className="p-4">
            <ErrorBox error={teachersQ.error} />
          </div>
        ) : teachersQ.isLoading ? (
          <div className="p-4">
            <Loading />
          </div>
        ) : (
          <>
            <div className="max-h-[70vh] overflow-auto border-y border-line">
              <table className="w-max min-w-full border-separate border-spacing-0 text-start text-sm">
                <thead className="bg-surface">
                  {table.getHeaderGroups().map((headerGroup) => (
                    <tr key={headerGroup.id}>
                      {headerGroup.headers.map((header) => (
                        <th
                          key={header.id}
                          aria-sort={
                            header.column.getIsSorted() === 'asc'
                              ? 'ascending'
                              : header.column.getIsSorted() === 'desc'
                                ? 'descending'
                                : undefined
                          }
                          className={`sticky top-0 z-20 whitespace-nowrap border-b border-line bg-surface px-3 py-2.5 text-start text-xs font-semibold text-ink-soft ${
                            header.column.id === 'name' ? 'start-0 z-30 min-w-40' : ''
                          }`}
                        >
                          {header.isPlaceholder ? null : header.column.getCanSort() ? (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className="inline-flex items-center gap-1 font-bold text-ink"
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
                    <tr key={row.id} className="hover:bg-background">
                      {row.getVisibleCells().map((cell) => (
                        <td
                          key={cell.id}
                          className={`border-b border-line/60 px-3 py-2.5 align-middle ${
                            cell.column.id === 'name'
                              ? 'sticky start-0 z-10 min-w-40 bg-surface'
                              : ''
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
                <div className="p-4">
                  <EmptyState title={t('noResults')} icon={Users} />
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span className="tabular-nums text-ink-soft">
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
          </>
        )}
      </Card>

      <Card className="mt-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{t('landingAnalytics')}</h2>
          {landingQ.data && (
            <div className="flex flex-wrap gap-4 text-sm">
              <span>
                {t('landingVisits')}: <strong className="tabular-nums">{landingQ.data.totalVisits}</strong>
              </span>
              <span>
                {t('attributedSignups')}: <strong className="tabular-nums">{landingQ.data.attributedSignups}</strong>
              </span>
              <span>
                {t('conversionRate')}: <strong className="tabular-nums">{landingQ.data.conversionRate}%</strong>
              </span>
            </div>
          )}
        </div>
        {landingQ.isLoading ? (
          <Loading />
        ) : landingQ.error ? (
          <ErrorBox error={landingQ.error} />
        ) : landingQ.data ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-bold text-ink-soft">{t('topSources')}</h3>
              {landingQ.data.bySource.length === 0 ? (
                <p className="text-sm text-ink-soft">{t('noResults')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-start text-sm">
                    <thead className="border-b border-line text-ink-soft">
                      <tr>
                        <th className="p-2 text-start">{t('utmSource')}</th>
                        <th className="p-2 text-start">{t('utmCampaign')}</th>
                        <th className="p-2 text-end">{t('landingVisits')}</th>
                        <th className="p-2 text-end">{t('signupsCount')}</th>
                        <th className="p-2 text-end">{t('conversionRate')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {landingQ.data.bySource.map((row, idx) => (
                        <tr key={idx}>
                          <td className="p-2 font-medium" dir="ltr">{row.source}{row.medium ? ` / ${row.medium}` : ''}</td>
                          <td className="p-2 text-ink-soft" dir="ltr">{row.campaign ?? '—'}</td>
                          <td className="p-2 text-end tabular-nums">{row.visits}</td>
                          <td className="p-2 text-end tabular-nums">{row.signups}</td>
                          <td className="p-2 text-end tabular-nums">{row.conversionRate}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div>
              <h3 className="mb-2 text-sm font-bold text-ink-soft">{t('topLandingPages')}</h3>
              {landingQ.data.byPage.length === 0 ? (
                <p className="text-sm text-ink-soft">{t('noResults')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-start text-sm">
                    <thead className="border-b border-line text-ink-soft">
                      <tr>
                        <th className="p-2 text-start">URL</th>
                        <th className="p-2 text-end">{t('landingVisits')}</th>
                        <th className="p-2 text-end">{t('signupsCount')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {landingQ.data.byPage.map((row, idx) => (
                        <tr key={idx}>
                          <td className="p-2 font-mono text-xs" dir="ltr">{row.path}</td>
                          <td className="p-2 text-end tabular-nums">{row.visits}</td>
                          <td className="p-2 text-end tabular-nums">{row.signups}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </Card>

      <Dialog
        open={Boolean(editing)}
        onOpenChange={(open) => !open && setEditing(null)}
        title={editing ? `${editing.name} — ${t('followupStatus')}` : ''}
      >
        <div className="space-y-4">
          {followupMut.error && <ErrorBox error={followupMut.error} />}
          <div>
            <label className="mb-1 block text-xs font-semibold text-ink-soft">
              {t('followupStatus')}
            </label>
            <Select value={fStatus} onChange={(e) => setFStatus(e.target.value as TeacherFollowupStatus)}>
              <option value="NONE">{t('followupNone')}</option>
              <option value="CONTACTED">{t('followupContacted')}</option>
              <option value="RESOLVED">{t('followupResolved')}</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-ink-soft">
              {t('followupNote')}
            </label>
            <Input
              value={fNote}
              onChange={(e) => setFNote(e.target.value)}
              placeholder={t('followupNotePlaceholder')}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('cancel')}
            </Button>
            <Button
              disabled={followupMut.isPending}
              onClick={() =>
                editing && followupMut.mutate({ id: editing.id, status: fStatus, note: fNote })
              }
            >
              {t('save')}
            </Button>
          </div>
        </div>
      </Dialog>
    </Page>
  );
}

export default AdminAnalyticsPage;
