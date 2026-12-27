import {
  ARAB_COUNTRIES,
  COUNTRY_CODES,
  countryCurrency,
  getCountryMeta,
  gradeCountryFor,
  isCountryCode,
  type Country,
  type CountryMeta,
  type Currency,
} from '../../../shared/countries';

export {
  ARAB_COUNTRIES,
  COUNTRY_CODES,
  countryCurrency,
  getCountryMeta,
  gradeCountryFor,
  isCountryCode,
  type Country,
  type CountryMeta,
  type Currency,
};

export function detectDefaultCurrency(): Currency {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz === 'Africa/Cairo') return 'EGP';
    if (tz === 'Asia/Muscat') return 'OMR';
    const lang = (navigator.language || '').toUpperCase();
    if (lang.endsWith('-EG')) return 'EGP';
    if (lang.endsWith('-OM')) return 'OMR';
  } catch {
    // Fallback below
  }
  return 'USD';
}

const DIAL_CODE_DIGITS = ARAB_COUNTRIES.filter((c) => c.dialCode.length > 1)
  .map((c) => ({
    code: c.code,
    digits: c.dialCode.slice(1),
    minTotal: c.dialCode.length - 1 + c.minNationalDigits,
    maxTotal: c.dialCode.length - 1 + c.maxNationalDigits,
  }))
  .sort((a, b) => b.digits.length - a.digits.length);

export function normalizePhone(input: string, country?: Country): string {
  const digits = input.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return `+${digits.slice(2)}`;

  for (const entry of DIAL_CODE_DIGITS) {
    if (
      digits.startsWith(entry.digits) &&
      digits.length >= entry.minTotal &&
      digits.length <= entry.maxTotal + 1
    ) {
      const rest = digits.slice(entry.digits.length);
      if (rest.startsWith('0') && rest.length - 1 >= entry.minTotal - entry.digits.length) {
        return `+${entry.digits}${rest.slice(1)}`;
      }
      return `+${digits}`;
    }
  }

  if (country && country !== 'OTHER') {
    const meta = getCountryMeta(country);
    const dial = meta.dialCode.slice(1);
    const national = digits.startsWith('0') ? digits.slice(1) : digits;
    if (
      national.length >= meta.minNationalDigits &&
      national.length <= meta.maxNationalDigits
    ) {
      return `+${dial}${national}`;
    }
  }

  if (!country && digits.startsWith('01') && digits.length === 11) {
    return `+20${digits.slice(1)}`;
  }
  if (!country && digits.length === 8) {
    return `+968${digits.startsWith('0') ? digits.slice(1) : digits}`;
  }
  return `+${digits}`;
}

export function isValidPhoneForCountry(phone: string, country?: Country): boolean {
  if (!/^\+[1-9]\d{6,14}$/.test(phone)) return false;
  if (!country || country === 'OTHER') return true;
  const meta = getCountryMeta(country);
  if (!meta.dialCode || meta.dialCode === '+') return true;
  if (!phone.startsWith(meta.dialCode)) return false;
  const national = phone.slice(meta.dialCode.length);
  return (
    national.length >= meta.minNationalDigits &&
    national.length <= meta.maxNationalDigits
  );
}
