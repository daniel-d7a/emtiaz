import { useLang } from '../../lib/i18n';
import { Button, ErrorBox, Input, Select } from '../../components/ui';
import type { Country } from '../../lib/api';

export function Step2ContactForm({
  currentRoleLabel,
  country,
  onCountryChange,
  phone,
  onPhoneChange,
  error,
  busy,
  onPrevious,
  onSubmit,
}: {
  currentRoleLabel: string;
  country: Country;
  onCountryChange: (country: Country) => void;
  phone: string;
  onPhoneChange: (phone: string) => void;
  error: Error | null;
  busy: boolean;
  onPrevious: () => void;
  onSubmit: () => void;
}) {
  const { t } = useLang();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <h1 className="text-xl font-bold">
        {currentRoleLabel} — {t('wizardStep2Title')}
      </h1>
      <Select
        label={t('country')}
        value={country}
        onChange={(e) => onCountryChange(e.target.value as Country)}
      >
        <option value="OM">OM — {t('oman')} (+968)</option>
        <option value="EG">EG — {t('egypt')} (+20)</option>
      </Select>
      <Input
        label={t('phone')}
        value={phone}
        onChange={(e) => onPhoneChange(e.target.value)}
        placeholder={country === 'EG' ? '010XXXXXXXX' : '94XXXXXX'}
        required
        dir="ltr"
      />
      {error && <ErrorBox error={error} />}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="ghost"
          onClick={onPrevious}
          disabled={busy}
        >
          {t('previous')}
        </Button>
        <Button type="submit" className="flex-1" disabled={busy}>
          {busy ? t('checkingAvailability') : t('next')}
        </Button>
      </div>
    </form>
  );
}
