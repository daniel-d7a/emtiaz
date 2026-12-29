export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export type WeekdayKey = (typeof WEEKDAYS)[number];

const DAY_ALIASES: Record<string, WeekdayKey> = {
  sun: 'Sun',
  sunday: 'Sun',
  الأحد: 'Sun',
  الاحد: 'Sun',
  أحد: 'Sun',
  احد: 'Sun',
  mon: 'Mon',
  monday: 'Mon',
  الاثنين: 'Mon',
  الإثنين: 'Mon',
  اثنين: 'Mon',
  إثنين: 'Mon',
  tue: 'Tue',
  tues: 'Tue',
  tuesday: 'Tue',
  الثلاثاء: 'Tue',
  ثلاثاء: 'Tue',
  wed: 'Wed',
  weds: 'Wed',
  wednesday: 'Wed',
  الأربعاء: 'Wed',
  الاربعاء: 'Wed',
  أربعاء: 'Wed',
  اربعاء: 'Wed',
  thu: 'Thu',
  thur: 'Thu',
  thurs: 'Thu',
  thursday: 'Thu',
  الخميس: 'Thu',
  خميس: 'Thu',
  fri: 'Fri',
  friday: 'Fri',
  الجمعة: 'Fri',
  جمعة: 'Fri',
  الجمعه: 'Fri',
  جمعه: 'Fri',
  sat: 'Sat',
  saturday: 'Sat',
  السبت: 'Sat',
  سبت: 'Sat',
};

const ARABIC_DAY_STEMS = [
  'الأحد',
  'الاحد',
  'أحد',
  'احد',
  'الاثنين',
  'الإثنين',
  'اثنين',
  'إثنين',
  'الثلاثاء',
  'ثلاثاء',
  'الأربعاء',
  'الاربعاء',
  'أربعاء',
  'اربعاء',
  'الخميس',
  'خميس',
  'الجمعة',
  'جمعة',
  'الجمعه',
  'جمعه',
  'السبت',
  'سبت',
].join('|');

const DAYS_SPLIT_RE = new RegExp(
  `[,،/]+|\\s+و\\s+|\\s+(?=و(?:يوم\\s+)?(?:${ARABIC_DAY_STEMS})(?:\\s|$))`,
);

function resolveWeekday(token: string): WeekdayKey | null {
  const cleaned = token.trim().replace(/^يوم\s+/, '').toLowerCase();
  if (DAY_ALIASES[cleaned]) return DAY_ALIASES[cleaned];
  if (cleaned.startsWith('و')) {
    const withoutWaw = cleaned.slice(1).replace(/^يوم\s+/, '').trim();
    if (DAY_ALIASES[withoutWaw]) return DAY_ALIASES[withoutWaw];
  }
  return null;
}

export function normalizeDays(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const tokens = trimmed
    .split(DAYS_SPLIT_RE)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return null;
  const resolved = tokens.map(resolveWeekday);
  if (resolved.every((day): day is WeekdayKey => day !== null)) {
    const unique = new Set(resolved);
    return WEEKDAYS.filter((day) => unique.has(day)).join(', ');
  }
  return tokens.map((token, i) => resolved[i] ?? token).join(', ');
}
