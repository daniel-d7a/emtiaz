import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { formatDateTime, useLang } from '../../lib/i18n';
import { Badge, Button, Progress } from '../../components/ui';
import type { TeacherEntitlementsResponse } from '../../lib/api';

export function TeacherReferralSection({
  referral,
  onOpenPlansModal,
}: {
  referral: TeacherEntitlementsResponse['referral'];
  onOpenPlansModal: () => void;
}) {
  const { t, lang } = useLang();
  const [copied, setCopied] = useState(false);

  return (
    <div className="mt-6 border-t border-line pt-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-ink">{t('teacherReferralProgram')}</h3>
        {referral?.referralCode && (
          <span className="text-xs text-ink-soft font-semibold">
            {t('referralsProgress')
              .replace('{used}', String(referral.usedCount))
              .replace('{max}', String(referral.maxReferrals))}
          </span>
        )}
      </div>

      {referral?.referralCode ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4">
            <div>
              <span className="text-xs font-semibold text-ink-soft block mb-1">
                {t('yourReferralCode')}
              </span>
              <span className="font-mono text-xl font-bold tracking-wider text-primary">
                {referral.referralCode}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                className="!min-h-10 !py-2 !px-4 text-xs font-bold"
                onClick={() => {
                  navigator.clipboard.writeText(referral.referralCode!);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? t('copiedCode') : t('copyCode')}
              </Button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  t('referralShareMessage').replace('{code}', referral.referralCode),
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center justify-center rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white transition hover:bg-emerald-700"
              >
                {t('shareViaWhatsapp')}
              </a>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-ink-soft">
              <span>{t('referralsProgress').replace('{used}', String(referral.usedCount)).replace('{max}', String(referral.maxReferrals))}</span>
              <span>{Math.round((referral.usedCount / referral.maxReferrals) * 100)}%</span>
            </div>
            <Progress value={Math.min(100, (referral.usedCount / referral.maxReferrals) * 100)} />
          </div>

          <div className="mt-3">
            <h4 className="text-xs font-bold text-ink mb-2">{t('recentReferrals')}</h4>
            {referral.referrals.length === 0 ? (
              <p className="text-xs text-ink-soft py-1">{t('noReferralsYet')}</p>
            ) : (
              <div className="space-y-2">
                {referral.referrals.map((r, i) => {
                  const statusTone =
                    r.status === 'REWARDED'
                      ? 'primary'
                      : r.status === 'DROPPED_FULL_INVENTORY'
                        ? 'danger'
                        : 'secondary';
                  const statusText =
                    r.status === 'REWARDED'
                      ? t('referralStatusRewarded')
                      : r.status === 'DROPPED_FULL_INVENTORY'
                        ? t('referralStatusDropped')
                        : t('referralStatusPending');
                  return (
                    <div
                      key={i}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-background p-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-ink">{r.takerName}</span>
                        <span className="text-ink-soft">
                          ({formatDateTime(r.createdAt, lang)})
                        </span>
                      </div>
                      <Badge tone={statusTone}>{statusText}</Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-line bg-background p-4 text-center">
          <p className="text-xs text-ink-soft mb-3">{t('referralUpgradePrompt')}</p>
          <Button
            onClick={onOpenPlansModal}
            className="inline-flex h-9 items-center justify-center gap-1 rounded-xl bg-primary px-4 text-xs font-bold text-white transition hover:bg-primary-dark"
          >
            <Sparkles size={14} />
            <span>{t('upgradeOrViewPlans')}</span>
          </Button>
        </div>
      )}
    </div>
  );
}
