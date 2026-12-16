import { useLang } from '../../lib/i18n';
import { Badge, Button, InfoHint } from '../../components/ui';
import type { TeacherEntitlementsResponse } from '../../lib/api';

type SavedGift = NonNullable<TeacherEntitlementsResponse['savedGifts']>[number];

export function TeacherSavedGiftsSection({
  savedGifts,
  activeTierRank,
  isActivating,
  isDeleting,
  onActivate,
  onDelete,
}: {
  savedGifts: SavedGift[];
  activeTierRank: number;
  isActivating: boolean;
  isDeleting: boolean;
  onActivate: (giftId: string) => void;
  onDelete: (giftId: string) => void;
}) {
  const { t, lang } = useLang();

  return (
    <div className="mt-6 border-t border-line pt-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-bold text-ink">{t('savedGifts')}</h3>
          <InfoHint
            title={t('hintEntitlementsTitle')}
            steps={[
              { title: t('hintEntitlementsStep1Title'), body: t('hintEntitlementsStep1Body') },
              { title: t('hintEntitlementsStep2Title'), body: t('hintEntitlementsStep2Body') },
              { title: t('hintEntitlementsStep3Title'), body: t('hintEntitlementsStep3Body') },
            ]}
          />
        </div>
        <span className="text-xs text-ink-soft font-semibold">
          {t('giftSlotsUsed').replace('{count}', String(savedGifts.length))}
        </span>
      </div>

      {savedGifts.length === 0 ? (
        <p className="text-xs text-ink-soft py-2">{t('noSavedGifts')}</p>
      ) : (
        <div className="space-y-3">
          {savedGifts.map((gift) => {
            const isLowerTier = activeTierRank > gift.tierRank;
            const giftPlanName = lang === 'ar' ? gift.planNameAr : gift.planNameEn;
            return (
              <div
                key={gift.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-background p-3"
              >
                <div className="flex items-center gap-2">
                  <Badge tone="secondary">
                    {t('giftDaysBonus').replace('{n}', String(gift.durationDays))}
                  </Badge>
                  <div>
                    <span className="font-bold text-sm text-ink">{giftPlanName}</span>
                    <span className="text-xs text-ink-soft ml-2 mr-2">({gift.source})</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex flex-col items-end">
                    <Button
                      type="button"
                      variant="primary"
                      className="!min-h-9 !py-1 !px-3 text-xs"
                      disabled={isLowerTier || isActivating}
                      onClick={() => onActivate(gift.id)}
                    >
                      {t('activateGift')}
                    </Button>
                    {isLowerTier && (
                      <span className="text-[11px] text-secondary mt-1">
                        {t('alreadyOnHigherPlan')}
                      </span>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    className="!min-h-9 !py-1 !px-3 text-xs text-danger hover:text-danger hover:border-danger"
                    disabled={isDeleting}
                    onClick={() => onDelete(gift.id)}
                  >
                    {t('deleteGift')}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
