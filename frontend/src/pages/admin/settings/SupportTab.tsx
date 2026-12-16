import { useState, type ChangeEvent } from 'react';
import { toast } from 'sonner';
import { useLang } from '../../../lib/i18n';
import { Button, Card, ErrorBox, Input } from '../../../components/ui';
import { useSettingsMutation, type NotificationSettings } from './shared';

export function SupportTab({ settings }: { settings: NotificationSettings }) {
  const { t } = useLang();
  const updateSettings = useSettingsMutation();
  const [support, setSupport] = useState({
    supportEmail: settings.supportEmail ?? '',
    supportPhone: settings.supportPhone ?? '',
    supportWhatsapp: settings.supportWhatsapp ?? '',
  });
  const field = (key: keyof typeof support) => ({
    value: support[key],
    onChange: (e: ChangeEvent<HTMLInputElement>) =>
      setSupport((current) => ({ ...current, [key]: e.target.value })),
  });

  return (
    <Card>
      <div className="flex max-w-lg flex-col gap-4">
        <Input label={t('email')} type="email" dir="ltr" {...field('supportEmail')} />
        <Input label={t('phone')} type="tel" dir="ltr" {...field('supportPhone')} />
        <Input label={t('whatsapp')} type="tel" dir="ltr" {...field('supportWhatsapp')} />
      </div>
      {updateSettings.error && <ErrorBox error={updateSettings.error} />}
      <Button
        className="mt-4"
        onClick={() => updateSettings.mutate(support, { onSuccess: () => toast.success(t('saved')) })}
        disabled={updateSettings.isPending}
      >
        {t('save')}
      </Button>
    </Card>
  );
}
