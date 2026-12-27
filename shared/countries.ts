export const COUNTRY_CODES = [
  'OM',
  'EG',
  'SA',
  'AE',
  'KW',
  'QA',
  'BH',
  'JO',
  'YE',
  'IQ',
  'LB',
  'SY',
  'PS',
  'SD',
  'LY',
  'TN',
  'DZ',
  'MA',
  'MR',
  'SO',
  'DJ',
  'KM',
  'OTHER',
] as const;

export type Country = (typeof COUNTRY_CODES)[number];
export type Currency = 'OMR' | 'EGP' | 'USD';

export interface CountryMeta {
  code: Country;
  nameAr: string;
  nameEn: string;
  dialCode: string;
  currency: Currency;
  phonePlaceholder: string;
  /** Expected local national number length range (excluding leading 0 and dial code). */
  minNationalDigits: number;
  maxNationalDigits: number;
}

export const ARAB_COUNTRIES: readonly CountryMeta[] = [
  { code: 'OM', nameAr: 'سلطنة عُمان', nameEn: 'Oman', dialCode: '+968', currency: 'OMR', phonePlaceholder: '9XXXXXXX', minNationalDigits: 8, maxNationalDigits: 8 },
  { code: 'EG', nameAr: 'مصر', nameEn: 'Egypt', dialCode: '+20', currency: 'EGP', phonePlaceholder: '01XXXXXXXXX', minNationalDigits: 9, maxNationalDigits: 10 },
  { code: 'SA', nameAr: 'السعودية', nameEn: 'Saudi Arabia', dialCode: '+966', currency: 'USD', phonePlaceholder: '5XXXXXXXX', minNationalDigits: 9, maxNationalDigits: 9 },
  { code: 'AE', nameAr: 'الإمارات', nameEn: 'United Arab Emirates', dialCode: '+971', currency: 'USD', phonePlaceholder: '5XXXXXXXX', minNationalDigits: 9, maxNationalDigits: 9 },
  { code: 'KW', nameAr: 'الكويت', nameEn: 'Kuwait', dialCode: '+965', currency: 'USD', phonePlaceholder: '5XXXXXXX', minNationalDigits: 8, maxNationalDigits: 8 },
  { code: 'QA', nameAr: 'قطر', nameEn: 'Qatar', dialCode: '+974', currency: 'USD', phonePlaceholder: '5XXXXXXX', minNationalDigits: 8, maxNationalDigits: 8 },
  { code: 'BH', nameAr: 'البحرين', nameEn: 'Bahrain', dialCode: '+973', currency: 'USD', phonePlaceholder: '3XXXXXXX', minNationalDigits: 8, maxNationalDigits: 8 },
  { code: 'JO', nameAr: 'الأردن', nameEn: 'Jordan', dialCode: '+962', currency: 'USD', phonePlaceholder: '7XXXXXXXX', minNationalDigits: 9, maxNationalDigits: 9 },
  { code: 'YE', nameAr: 'اليمن', nameEn: 'Yemen', dialCode: '+967', currency: 'USD', phonePlaceholder: '7XXXXXXXX', minNationalDigits: 9, maxNationalDigits: 9 },
  { code: 'IQ', nameAr: 'العراق', nameEn: 'Iraq', dialCode: '+964', currency: 'USD', phonePlaceholder: '7XXXXXXXXX', minNationalDigits: 10, maxNationalDigits: 10 },
  { code: 'LB', nameAr: 'لبنان', nameEn: 'Lebanon', dialCode: '+961', currency: 'USD', phonePlaceholder: '7XXXXXXX', minNationalDigits: 7, maxNationalDigits: 8 },
  { code: 'SY', nameAr: 'سوريا', nameEn: 'Syria', dialCode: '+963', currency: 'USD', phonePlaceholder: '9XXXXXXXX', minNationalDigits: 9, maxNationalDigits: 9 },
  { code: 'PS', nameAr: 'فلسطين', nameEn: 'Palestine', dialCode: '+970', currency: 'USD', phonePlaceholder: '5XXXXXXXX', minNationalDigits: 9, maxNationalDigits: 9 },
  { code: 'SD', nameAr: 'السودان', nameEn: 'Sudan', dialCode: '+249', currency: 'USD', phonePlaceholder: '9XXXXXXXX', minNationalDigits: 9, maxNationalDigits: 9 },
  { code: 'LY', nameAr: 'ليبيا', nameEn: 'Libya', dialCode: '+218', currency: 'USD', phonePlaceholder: '9XXXXXXXX', minNationalDigits: 9, maxNationalDigits: 9 },
  { code: 'TN', nameAr: 'تونس', nameEn: 'Tunisia', dialCode: '+216', currency: 'USD', phonePlaceholder: '2XXXXXXX', minNationalDigits: 8, maxNationalDigits: 8 },
  { code: 'DZ', nameAr: 'الجزائر', nameEn: 'Algeria', dialCode: '+213', currency: 'USD', phonePlaceholder: '5XXXXXXXX', minNationalDigits: 9, maxNationalDigits: 9 },
  { code: 'MA', nameAr: 'المغرب', nameEn: 'Morocco', dialCode: '+212', currency: 'USD', phonePlaceholder: '6XXXXXXXX', minNationalDigits: 9, maxNationalDigits: 9 },
  { code: 'MR', nameAr: 'موريتانيا', nameEn: 'Mauritania', dialCode: '+222', currency: 'USD', phonePlaceholder: '2XXXXXXX', minNationalDigits: 8, maxNationalDigits: 8 },
  { code: 'SO', nameAr: 'الصومال', nameEn: 'Somalia', dialCode: '+252', currency: 'USD', phonePlaceholder: '6XXXXXXXX', minNationalDigits: 8, maxNationalDigits: 9 },
  { code: 'DJ', nameAr: 'جيبوتي', nameEn: 'Djibouti', dialCode: '+253', currency: 'USD', phonePlaceholder: '77XXXXXX', minNationalDigits: 8, maxNationalDigits: 8 },
  { code: 'KM', nameAr: 'جزر القمر', nameEn: 'Comoros', dialCode: '+269', currency: 'USD', phonePlaceholder: '3XXXXXX', minNationalDigits: 7, maxNationalDigits: 7 },
  { code: 'OTHER', nameAr: 'دولة أخرى', nameEn: 'Other Country', dialCode: '+', currency: 'USD', phonePlaceholder: '+1234567890', minNationalDigits: 7, maxNationalDigits: 15 },
] as const;

const COUNTRY_BY_CODE = new Map<string, CountryMeta>(
  ARAB_COUNTRIES.map((c) => [c.code, c]),
);

export function isCountryCode(value: unknown): value is Country {
  return typeof value === 'string' && COUNTRY_BY_CODE.has(value);
}

export function getCountryMeta(code?: string | null): CountryMeta {
  return (code && COUNTRY_BY_CODE.get(code)) || COUNTRY_BY_CODE.get('OM')!;
}

export function countryCurrency(country?: string | null): Currency {
  if (country === 'OM') return 'OMR';
  if (country === 'EG') return 'EGP';
  return 'USD';
}

export function gradeCountryFor(country?: string | null): 'OM' | 'EG' | 'OTHER' {
  if (country === 'OM') return 'OM';
  if (country === 'EG') return 'EG';
  return 'OTHER';
}
