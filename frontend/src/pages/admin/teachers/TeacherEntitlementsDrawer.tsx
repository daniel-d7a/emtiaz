import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CreditCard, KeyRound, Sparkles } from 'lucide-react';
import { adminApi } from '../../../lib/api';
import { formatDateTime, useLang } from '../../../lib/i18n';
import { Badge, Button, ErrorBox, Loading, Progress, Sheet } from '../../../components/ui';
import { useAdminPermissions } from '../../../lib/session';
import { AssignSubscriptionDialog } from './AssignSubscriptionDialog';
import { GrantGiftDialog } from './GrantGiftDialog';
import type { TeacherRow } from './types';

export function TeacherEntitlementsDrawer({
  teacher,
  onClose,
  onResetPassword,
}: {
  teacher: TeacherRow;
  onClose: () => void;
  onResetPassword?: () => void;
}) {
  const { t, lang } = useLang();
  const canManageUsers = useAdminPermissions()('users');

  const entitlements = useQuery({
    queryKey: ['admin-teacher-entitlements', teacher.id],
    queryFn: () => adminApi.getTeacherEntitlements(teacher.id),
  });

  const plans = useQuery({
    queryKey: ['admin-plans'],
    queryFn: () => adminApi.getPlans(),
  });

  const [assignOpen, setAssignOpen] = useState(false);
  const [grantOpen, setGrantOpen] = useState(false);

  return (
    <Sheet
      open={true}
      onOpenChange={(v) => !v && onClose()}
      title={teacher.name}
      closeLabel={t('close')}
      className="w-full sm:w-[580px] md:w-[720px]"
    >
      {entitlements.isLoading ? (
        <Loading />
      ) : entitlements.error ? (
        <ErrorBox error={entitlements.error} />
      ) : entitlements.data ? (
        <div className="space-y-5 pb-8">
          {/* Header Info */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
            <div className="text-sm">
              <span className="font-semibold">{teacher.email}</span>
              {teacher.phoneNumber && (
                <span className="ms-3 text-ink-soft" dir="ltr">
                  {teacher.phoneNumber}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Badge tone="neutral">{entitlements.data.country}</Badge>
              <Badge tone="neutral">{entitlements.data.currency}</Badge>
              {canManageUsers && onResetPassword && (
                <button
                  type="button"
                  onClick={onResetPassword}
                  className="rounded-full border border-line px-3 py-1 text-xs font-bold hover:bg-surface-subtle"
                  title={t('resetPassword')}
                >
                  <KeyRound className="inline me-1" size={12} />
                  {t('resetPassword')}
                </button>
              )}
            </div>
          </div>

          {/* Active Plan Card */}
          <div className="rounded-xl border border-line bg-surface-tint p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-ink-soft">
                  {t('activePlan')}
                </div>
                <div className="text-lg font-bold text-ink">
                  {lang === 'ar'
                    ? entitlements.data.activePlan.nameAr
                    : entitlements.data.activePlan.nameEn}
                </div>
              </div>
              <Badge
                tone={
                  entitlements.data.activePlan.status === 'ACTIVE'
                    ? 'primary'
                    : entitlements.data.activePlan.status === 'TRIAL'
                      ? 'secondary'
                      : 'neutral'
                }
              >
                {entitlements.data.activePlan.status === 'ACTIVE'
                  ? t('planStatusActive')
                  : entitlements.data.activePlan.status === 'TRIAL'
                    ? t('planStatusTrial')
                    : entitlements.data.activePlan.status === 'FREE'
                      ? t('planStatusFree')
                      : t('planStatusExpired')}
              </Badge>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div>
                <span className="text-ink-soft">{t('billingCycle')}: </span>
                <span className="font-semibold">
                  {entitlements.data.activePlan.billingCycle ?? '—'}
                </span>
              </div>
              <div>
                <span className="text-ink-soft">{t('pricePaid')}: </span>
                <span className="font-semibold">
                  {entitlements.data.activePlan.pricePaid ?? 0}{' '}
                  {entitlements.data.currency}
                </span>
              </div>
              <div className="col-span-2">
                <span className="text-ink-soft">{t('expiresOn')}: </span>
                <span className="font-semibold">
                  {entitlements.data.activePlan.endsAt
                    ? formatDateTime(entitlements.data.activePlan.endsAt, lang)
                    : t('noExpiration')}
                </span>
              </div>
            </div>

            {entitlements.data.referral?.referralCode && (
              <div className="mt-3 border-t border-line/50 pt-2 text-xs">
                <span className="text-ink-soft">{t('yourReferralCode')}: </span>
                <span className="font-mono font-bold text-primary">
                  {entitlements.data.referral.referralCode}
                </span>
                <span className="ms-2 text-ink-soft">
                  ({entitlements.data.referral.usedCount} /{' '}
                  {entitlements.data.referral.maxReferrals})
                </span>
              </div>
            )}
          </div>

          {/* Usage Meters */}
          <div className="space-y-3 rounded-xl border border-line p-4">
            <div className="text-xs font-bold uppercase tracking-wide text-ink-soft">
              {t('storageUsage')} & {t('activeStudentsUsage')}
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold">
                <span>{t('activeStudentsUsage')}</span>
                <span className="tabular-nums">
                  {entitlements.data.usage.activeStudentCount} /{' '}
                  {entitlements.data.activePlan.maxStudents ?? t('unlimited')}
                </span>
              </div>
              <Progress
                value={
                  entitlements.data.activePlan.maxStudents
                    ? Math.min(
                        100,
                        (entitlements.data.usage.activeStudentCount /
                          entitlements.data.activePlan.maxStudents) *
                          100,
                      )
                    : 0
                }
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold">
                <span>{t('storageUsage')}</span>
                <span className="tabular-nums">
                  {(
                    entitlements.data.usage.usedStorageBytes /
                    (1024 * 1024)
                  ).toFixed(1)}{' '}
                  MB /{' '}
                  {entitlements.data.activePlan.maxStorageBytes
                    ? `${(entitlements.data.activePlan.maxStorageBytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
                    : t('unlimited')}
                </span>
              </div>
              <Progress
                value={
                  entitlements.data.activePlan.maxStorageBytes
                    ? Math.min(
                        100,
                        (entitlements.data.usage.usedStorageBytes /
                          entitlements.data.activePlan.maxStorageBytes) *
                          100,
                      )
                    : 0
                }
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold">
                <span>{t('monthlyGoogleMeetUsage')}</span>
                {entitlements.data.activePlan.googleMeetEnabled ? (
                  <span className="tabular-nums">
                    {entitlements.data.usage.monthlyGoogleMeetSessionsCount ?? 0} /{' '}
                    {entitlements.data.activePlan.maxMonthlyLiveSessions ?? t('unlimited')}
                  </span>
                ) : (
                  <span className="text-ink-soft">{t('googleMeetDisabled')}</span>
                )}
              </div>
              {entitlements.data.activePlan.googleMeetEnabled && (
                <Progress
                  value={
                    entitlements.data.activePlan.maxMonthlyLiveSessions
                      ? Math.min(
                          100,
                          ((entitlements.data.usage.monthlyGoogleMeetSessionsCount ?? 0) /
                            entitlements.data.activePlan.maxMonthlyLiveSessions) *
                            100,
                        )
                      : 0
                  }
                />
              )}
            </div>

            <div className="text-xs text-ink-soft">
              {t('groups')}:{' '}
              <span className="font-semibold text-ink">
                {entitlements.data.usage.activeGroupCount}
              </span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => setAssignOpen(true)}>
              <CreditCard size={16} className="me-1.5" />
              {t('assignPaidSubscription')}
            </Button>
            <Button variant="ghost" onClick={() => setGrantOpen(true)}>
              <Sparkles size={16} className="me-1.5" />
              {t('grantGiftDays')}
            </Button>
          </div>

          {/* Saved Gifts Inventory */}
          <div className="rounded-xl border border-line p-4">
            <h3 className="mb-2 text-sm font-bold">
              {t('savedGiftsInventory')} (
              {entitlements.data.savedGifts.length}/3)
            </h3>
            {entitlements.data.savedGifts.length === 0 ? (
              <p className="text-xs text-ink-soft">{t('noSavedGifts')}</p>
            ) : (
              <ul className="divide-y divide-line text-xs">
                {entitlements.data.savedGifts.map((g) => (
                  <li
                    key={g.id}
                    className="flex items-center justify-between py-2"
                  >
                    <div>
                      <span className="font-semibold">
                        {lang === 'ar' ? g.planNameAr : g.planNameEn}
                      </span>
                      <span className="ms-2 text-ink-soft">({g.planSlug})</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone="secondary">+{g.durationDays}d</Badge>
                      <span className="text-ink-soft">{g.source}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Discount Ledger History */}
          <div className="rounded-xl border border-line p-4">
            <h3 className="mb-2 text-sm font-bold">
              {t('discountLedger')} ({entitlements.data.discounts.length})
            </h3>
            {entitlements.data.discounts.length === 0 ? (
              <p className="text-xs text-ink-soft">{t('noDiscountsRecorded')}</p>
            ) : (
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-start text-xs">
                  <thead className="sticky top-0 border-b border-line bg-surface text-ink-soft">
                    <tr>
                      <th className="p-2 text-start">{t('occasion')}</th>
                      <th className="p-2 text-start">{t('activePlan')}</th>
                      <th className="p-2 text-start">{t('note')}</th>
                      <th className="p-2 text-end">{t('date')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {entitlements.data.discounts.map((d) => (
                      <tr key={d.id} className="hover:bg-surface-tint">
                        <td className="p-2">
                          <Badge
                            tone={
                              d.occasion.startsWith('LIMIT_CROSS')
                                ? 'primary'
                                : 'neutral'
                            }
                          >
                            {d.occasion}
                          </Badge>
                        </td>
                        <td className="p-2 font-mono text-ink-soft">
                          {d.planSlug}
                        </td>
                        <td className="p-2 text-ink">{d.description ?? '—'}</td>
                        <td className="p-2 text-end tabular-nums text-ink-soft">
                          {formatDateTime(d.createdAt, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Modals */}
      {assignOpen && plans.data && (
        <AssignSubscriptionDialog
          open={assignOpen}
          teacherId={teacher.id}
          country={entitlements.data?.country ?? 'OM'}
          plans={plans.data}
          onClose={() => setAssignOpen(false)}
        />
      )}
      {grantOpen && plans.data && (
        <GrantGiftDialog
          open={grantOpen}
          teacherId={teacher.id}
          plans={plans.data}
          onClose={() => setGrantOpen(false)}
        />
      )}
    </Sheet>
  );
}
