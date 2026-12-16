import { useState } from 'react';
import { toast } from 'sonner';
import { useLang } from '../../../lib/i18n';
import { Button, Card, ErrorBox, Input } from '../../../components/ui';
import { useSettingsMutation, type NotificationSettings } from './shared';

export function BrandingTab({ settings }: { settings: NotificationSettings }) {
  const { t } = useLang();
  const updateSettings = useSettingsMutation();
  const [primaryColor, setPrimaryColor] = useState(settings.primaryColor);
  const [secondaryColor, setSecondaryColor] = useState(settings.secondaryColor);
  const [logoUrl, setLogoUrl] = useState(settings.logoUrl ?? '');

  const save = () => updateSettings.mutate({
    primaryColor,
    secondaryColor,
    logoUrl: logoUrl.trim() || null,
  }, { onSuccess: () => toast.success(t('saved')) });

  return (
    <Card>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <span className="mb-1 block text-sm font-semibold text-ink-soft">{t('primaryColor')}</span>
          <div className="flex items-center gap-3">
            <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="size-12 rounded-lg border border-line" />
            <Input value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} dir="ltr" aria-label={t('primaryColor')} />
          </div>
        </div>
        <div>
          <span className="mb-1 block text-sm font-semibold text-ink-soft">{t('secondaryColor')}</span>
          <div className="flex items-center gap-3">
            <input type="color" value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} className="size-12 rounded-lg border border-line" />
            <Input value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} dir="ltr" aria-label={t('secondaryColor')} />
          </div>
        </div>
      </div>
      <div className="mt-4">
        <Input
          label={t('logoUrl')}
          placeholder={t('logoUrlPlaceholder')}
          value={logoUrl}
          onChange={(e) => setLogoUrl(e.target.value)}
          dir="ltr"
        />
      </div>
      {logoUrl && <img src={logoUrl} alt="" className="mt-3 h-12 max-w-48 object-contain" />}
      {updateSettings.error && <ErrorBox error={updateSettings.error} />}
      <Button className="mt-4" onClick={save} disabled={updateSettings.isPending}>{t('save')}</Button>
    </Card>
  );
}
