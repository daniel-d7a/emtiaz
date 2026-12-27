import type { ComponentProps } from 'react';
import { ARAB_COUNTRIES, type Country } from '../../../shared/countries';
import { useLang } from '../lib/i18n';
import { Select } from './ui';

type CountrySelectProps = Omit<ComponentProps<typeof Select>, 'children'> & {
  showDialCode?: boolean;
};

export function CountrySelect({ showDialCode = true, ...props }: CountrySelectProps) {
  const { lang } = useLang();
  return (
    <Select {...props}>
      {ARAB_COUNTRIES.map((c) => (
        <option key={c.code} value={c.code as Country}>
          {lang === 'ar' ? c.nameAr : c.nameEn}
          {showDialCode && c.dialCode !== '+' ? ` (${c.dialCode})` : ''}
        </option>
      ))}
    </Select>
  );
}
