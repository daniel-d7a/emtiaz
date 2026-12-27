import { useEffect, useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowLeft, KeyRound, Users } from 'lucide-react';
import { teacherApi } from '../../lib/api';
import { formatDateTime, useLang } from '../../lib/i18n';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Input,
  Loading,
  Page,
} from '../../components/ui';

const PAGE_LIMIT = 20;

export default function EntryCodeUsagesPage() {
  const { groupId, codeId } = useParams({
    from: '/teacher/groups/$groupId/entry-codes/$codeId',
  });
  const { t, lang } = useLang();
  const [search, setSearch] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['entry-code-usages', groupId, codeId, page, debouncedQ],
    queryFn: () =>
      teacherApi.getEntryCodeUsages(groupId, codeId, {
        page,
        limit: PAGE_LIMIT,
        q: debouncedQ || undefined,
      }),
    placeholderData: keepPreviousData,
  });

  const backLink = (
    <Link
      to="/teacher/groups/$groupId"
      params={{ groupId }}
      search={{ tab: 'entry-codes' }}
      className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-primary hover:underline"
    >
      <ArrowLeft size={16} className="rtl:rotate-180" />
      <span>{t('backToEntryCodes')}</span>
    </Link>
  );

  return (
    <Page title={t('entryCodeUsages')} wide right={backLink}>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : !data ? (
        <EmptyState title={t('noResults')} icon={KeyRound} />
      ) : (
        <div className="flex flex-col gap-5">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <span
                  dir="ltr"
                  className="rounded-xl border border-line bg-background px-3 py-2 font-mono text-lg font-bold text-ink"
                >
                  {data.code.code}
                </span>
                <Badge tone={data.code.usedUp ? 'danger' : 'primary'}>
                  {data.code.usedUp ? t('usedUp') : t('available')}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-sm text-ink-soft">
                <Link
                  to="/teacher/groups/$groupId"
                  params={{ groupId }}
                  search={{ tab: 'entry-codes' }}
                  className="font-semibold text-ink hover:text-primary hover:underline"
                >
                  {data.group.name}
                </Link>
                <span className="tabular-nums">
                  {t('usedBy')}:{' '}
                  <strong className="text-ink">
                    {data.code.usedCount} / {data.code.maxUses}
                  </strong>
                </span>
              </div>
            </div>
          </Card>

          <Card className="!p-0">
            <div className="flex flex-wrap items-end justify-between gap-3 p-4">
              <div className="min-w-60 grow sm:max-w-md">
                <Input
                  label={t('search')}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('searchByNameOrPhone')}
                />
              </div>
              <span className="text-xs font-semibold tabular-nums text-ink-soft">
                {data.pagination.total} {t('students')}
                {isFetching ? '…' : ''}
              </span>
            </div>

            <div className="overflow-x-auto border-y border-line">
              <table className="w-full min-w-[36rem] border-separate border-spacing-0 text-sm">
                <thead className="bg-surface">
                  <tr className="text-xs font-bold text-ink-soft">
                    <th className="sticky top-0 z-10 border-b border-line bg-surface px-4 py-2.5 text-start">
                      {t('name')}
                    </th>
                    <th className="sticky top-0 z-10 border-b border-line bg-surface px-4 py-2.5 text-start">
                      {t('phone')}
                    </th>
                    <th className="sticky top-0 z-10 border-b border-line bg-surface px-4 py-2.5 text-start">
                      {t('timestamp')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-8">
                        <EmptyState
                          icon={Users}
                          title={debouncedQ ? t('noResults') : t('noUsagesYet')}
                        />
                      </td>
                    </tr>
                  ) : (
                    data.items.map((item) => (
                      <tr key={`${item.studentId}-${item.usedAt}`} className="hover:bg-primary-light/15">
                        <td className="border-b border-line px-4 py-3 font-semibold text-ink">
                          {item.name}
                        </td>
                        <td className="border-b border-line px-4 py-3 text-ink-soft tabular-nums">
                          {item.phoneNumber ? <span dir="ltr">{item.phoneNumber}</span> : '—'}
                        </td>
                        <td className="whitespace-nowrap border-b border-line px-4 py-3 text-xs text-ink-soft">
                          {formatDateTime(item.usedAt, lang)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
              <span className="tabular-nums text-ink-soft">
                {t('pageOf')} {data.pagination.page} / {Math.max(1, data.pagination.totalPages)}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="!min-h-9 !px-3 whitespace-nowrap"
                  disabled={data.pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {t('prevPage')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="!min-h-9 !px-3 whitespace-nowrap"
                  disabled={data.pagination.page >= Math.max(1, data.pagination.totalPages)}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {t('nextPage')}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </Page>
  );
}
