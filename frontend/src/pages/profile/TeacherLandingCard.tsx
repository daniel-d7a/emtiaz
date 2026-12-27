import { ExternalLink } from 'lucide-react';
import { localizeName, useLang } from '../../lib/i18n';
import { Button, Card, ErrorBox, Input, Select } from '../../components/ui';
import { ThemeHero, ThemeSurface } from '../../components/TeacherTheme';
import { embedUrl } from '../../../../shared/embed';
import type { TeacherTheme } from '../../../../shared/api';

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-ink-soft">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-12 w-14 cursor-pointer rounded-xl border border-line bg-white p-1"
        />
        <span className="text-sm text-ink-soft" dir="ltr">{value}</span>
      </div>
    </label>
  );
}

type TeacherLandingCardProps = {
  landingSlug: string;
  onLandingSlugChange: (value: string) => void;
  landingBio: string;
  onLandingBioChange: (value: string) => void;
  landingVideoUrl: string;
  onLandingVideoUrlChange: (value: string) => void;
  landingPublished: boolean;
  onLandingPublishedChange: (value: boolean) => void;
  theme: TeacherTheme;
  onThemeChange: (theme: TeacherTheme) => void;
  bannerPreview: string | null;
  currentBannerUrl: string | null;
  removeBanner: boolean;
  onRemoveBanner: () => void;
  onPickBanner: (file: File) => void;
  bannerErr: Error | null;
  isSaving: boolean;
  displayName: string;
  subjectName: string | null;
};

export function TeacherLandingCard({
  landingSlug,
  onLandingSlugChange,
  landingBio,
  onLandingBioChange,
  landingVideoUrl,
  onLandingVideoUrlChange,
  landingPublished,
  onLandingPublishedChange,
  theme,
  onThemeChange,
  bannerPreview,
  currentBannerUrl,
  removeBanner,
  onRemoveBanner,
  onPickBanner,
  bannerErr,
  isSaving,
  displayName,
  subjectName,
}: TeacherLandingCardProps) {
  const { t, lang } = useLang();

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{t('landingPage')}</h2>
        {landingSlug.trim() && (
          <a
            href={`/t/${landingSlug.trim()}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-10 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-primary bg-primary-light/50 px-4 py-2 text-sm font-semibold text-primary-dark transition hover:bg-primary-light"
          >
            <ExternalLink size={16} className="shrink-0" />
            {t('viewLanding')}
          </a>
        )}
      </div>

      {/* Live Preview above settings */}
      <div className="mb-6 border-b border-line pb-6">
        <ThemeSurface theme={theme}>
          <ThemeHero
            theme={theme}
            bannerUrl={bannerPreview ?? (removeBanner ? null : currentBannerUrl)}
            name={displayName}
            subject={subjectName ? localizeName(subjectName, lang) : null}
            bio={landingBio || null}
          />
        </ThemeSurface>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Input
            label={t('landingSlug')}
            value={landingSlug}
            onChange={(e) => onLandingSlugChange(e.target.value.toLowerCase())}
            placeholder={t('landingSlugPlaceholder')}
            dir="ltr"
          />
        </div>
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-sm font-semibold text-ink-soft">{t('landingBio')}</span>
          <textarea
            className="w-full rounded-xl border border-line bg-white px-3 py-2"
            rows={3}
            maxLength={500}
            value={landingBio}
            onChange={(e) => onLandingBioChange(e.target.value)}
          />
        </label>
        <div className="sm:col-span-2">
          <Input
            label={t('introVideoUrl')}
            hint={t('introVideoHint')}
            value={landingVideoUrl}
            onChange={(e) => onLandingVideoUrlChange(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=..."
            dir="ltr"
          />
          {landingVideoUrl.trim() && embedUrl(landingVideoUrl.trim()) && (
            <div className="mt-2 aspect-video w-full max-w-lg overflow-hidden rounded-xl border border-line bg-black">
              <iframe
                src={embedUrl(landingVideoUrl.trim())!}
                title={t('introVideoTitle')}
                className="h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          )}
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-2">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={landingPublished}
            onChange={(e) => onLandingPublishedChange(e.target.checked)}
          />
          {t('publishLanding')}
        </label>

        <div className="mt-2 border-t border-line pt-4 sm:col-span-2">
          <h3 className="mb-3 font-bold">{t('theme')}</h3>
          <div className="flex flex-col gap-3">
            <Select
              label={t('themeLayout')}
              value={theme.layout}
              onChange={(e) => onThemeChange({ ...theme, layout: e.target.value as TeacherTheme['layout'] })}
            >
              <option value="banner">{t('layoutBanner')}</option>
              <option value="split">{t('layoutSplit')}</option>
            </Select>
            <div className="grid gap-3 sm:grid-cols-2">
              <ColorField
                label={t('primaryColor')}
                value={theme.primary}
                onChange={(primary) => onThemeChange({ ...theme, primary })}
              />
              <ColorField
                label={t('secondaryColor')}
                value={theme.secondary}
                onChange={(secondary) => onThemeChange({ ...theme, secondary })}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label={t('arabicFont')}
                value={theme.arabicFont}
                onChange={(e) => onThemeChange({ ...theme, arabicFont: e.target.value as TeacherTheme['arabicFont'] })}
              >
                <option value="cairo">{t('fontCairo')}</option>
                <option value="readex">{t('fontReadex')}</option>
                <option value="tajawal">{t('fontTajawal')}</option>
              </Select>
              <Select
                label={t('englishFont')}
                value={theme.englishFont}
                onChange={(e) => onThemeChange({ ...theme, englishFont: e.target.value as TeacherTheme['englishFont'] })}
              >
                <option value="dm-sans">{t('fontDmSans')}</option>
                <option value="inter">{t('fontInter')}</option>
                <option value="cairo">{t('fontCairo')}</option>
              </Select>
            </div>
            <Input
              label={t('marquee')}
              hint={t('marqueeHint')}
              value={theme.marquee}
              maxLength={200}
              onChange={(e) => onThemeChange({ ...theme, marquee: e.target.value })}
              placeholder={t('marqueeHint')}
            />
            <div>
              <span className="mb-1 block text-sm font-semibold text-ink-soft">{t('banner')}</span>
              {bannerPreview || (currentBannerUrl && !removeBanner) ? (
                <div className="flex flex-col gap-2">
                  <img
                    src={bannerPreview ?? currentBannerUrl!}
                    alt=""
                    className="h-32 w-full rounded-xl border border-line object-cover"
                  />
                  <Button variant="danger" onClick={onRemoveBanner}>
                    {t('delete')}
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-ink-soft">{t('noBanner')}</p>
              )}
              <label className="mt-2 inline-block cursor-pointer text-sm font-semibold text-primary hover:underline">
                {isSaving ? '…' : t('uploadBanner')}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onPickBanner(f);
                  }}
                />
              </label>
              <p className="text-xs text-ink-soft">{t('fileFormats')}</p>
              {bannerErr && <div className="mt-2"><ErrorBox error={bannerErr} /></div>}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
