import {
  ARAB_COUNTRIES,
  countryCurrency,
  getCountryMeta,
  type Country,
  type Currency,
} from '../../shared/countries';

export { countryCurrency, getCountryMeta, type Country, type Currency };

const DIAL_CODE_DIGITS = ARAB_COUNTRIES.filter((c) => c.dialCode.length > 1)
  .map((c) => ({
    code: c.code,
    digits: c.dialCode.slice(1),
    minTotal: c.dialCode.length - 1 + c.minNationalDigits,
    maxTotal: c.dialCode.length - 1 + c.maxNationalDigits,
  }))
  .sort((a, b) => b.digits.length - a.digits.length);

/**
 * Normalizes Arab and international numbers to E.164 so parent↔student
 * matching is not defeated by spaces, dashes, or a missing country code.
 */
export function normalizePhone(input: string, country?: Country): string {
  const digits = input.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return `+${digits.slice(2)}`;

  // If the user already included a recognized Arab dial code, keep it.
  for (const entry of DIAL_CODE_DIGITS) {
    if (
      digits.startsWith(entry.digits) &&
      digits.length >= entry.minTotal &&
      digits.length <= entry.maxTotal + 1
    ) {
      // Strip trunk leading 0 after country code if present (e.g., 20010... -> +2010...)
      const rest = digits.slice(entry.digits.length);
      if (rest.startsWith('0') && rest.length - 1 >= entry.minTotal - entry.digits.length) {
        return `+${entry.digits}${rest.slice(1)}`;
      }
      return `+${digits}`;
    }
  }

  // Country-specific local number normalization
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

  // Fallback heuristics when no country is supplied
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
