import type { RedisService } from './redis.service';

export const CACHE_TTL_SEC = {
  notificationSettings: 300,
  taxonomy: 300,
  plans: 300,
  publicTeacher: 120,
  sitemap: 300,
} as const;

export const CACHE_PREFIXES = {
  publicTeacher: 'cache:public:teacher:',
} as const;

export const CACHE_KEYS = {
  notificationSettings: 'cache:notification-settings:global',
  grades: (country?: string) =>
    `cache:taxonomy:grades:${country ? country.toUpperCase() : 'ALL'}`,
  allGradeKeys: [
    'cache:taxonomy:grades:OM',
    'cache:taxonomy:grades:EG',
    'cache:taxonomy:grades:OTHER',
    'cache:taxonomy:grades:ALL',
  ],
  categories: 'cache:taxonomy:categories',
  semesters: 'cache:taxonomy:semesters',
  plansAll: 'cache:plans:all',
  publicPlans: 'cache:plans:public',
  publicTeacher: (slug: string) =>
    `${CACHE_PREFIXES.publicTeacher}${slug.trim().toLowerCase()}`,
  sitemap: 'cache:public:sitemap',
} as const;

export async function invalidatePublicTeacherCaches(
  redis: RedisService | undefined,
  ...slugs: Array<string | null | undefined>
): Promise<void> {
  if (!redis) return;
  const specific = slugs
    .map((s) => s?.trim().toLowerCase())
    .filter((s): s is string => Boolean(s))
    .map((s) => CACHE_KEYS.publicTeacher(s));
  if (specific.length > 0) {
    await redis.del(...specific, CACHE_KEYS.sitemap);
  } else {
    await Promise.all([
      redis.delByPrefix(CACHE_PREFIXES.publicTeacher),
      redis.del(CACHE_KEYS.sitemap),
    ]);
  }
}
