import {
  ENTITLEMENTS_CACHE_TTL_SEC,
  EntitlementsCache,
  type EntitlementsRedisLike,
} from './entitlements-cache';
import type { TeacherEntitlementsResponse } from '../../shared/api';

function sampleEntitlements(endsAt: string | null = null): TeacherEntitlementsResponse {
  return {
    activePlan: {
      slug: endsAt ? 'pro' : 'free',
      nameAr: 'مجاني',
      nameEn: 'Free Plan',
      tierRank: endsAt ? 40 : 0,
      maxStudents: 10,
      maxStorageBytes: 1024,
      maxGroups: null,
      googleMeetEnabled: Boolean(endsAt),
      maxMonthlyLiveSessions: null,
      startsAt: null,
      endsAt,
      source: endsAt ? 'ADMIN_PAID' : 'FREE',
      status: endsAt ? 'ACTIVE' : 'FREE',
    },
    usage: {
      activeStudentCount: 2,
      usedStorageBytes: 512,
      activeGroupCount: 1,
    },
    country: 'OM',
    currency: 'OMR',
    isLockedOut: false,
    supportWhatsapp: null,
    upgradeOptions: [],
    customPlanPrompt: null,
    savedGifts: [],
    referral: {
      referralCode: null,
      usedCount: 0,
      maxReferrals: 10,
      referrals: [],
    },
  };
}

function fakeRedis() {
  const store = new Map<string, { value: string; ttl: number }>();
  const redis: EntitlementsRedisLike & {
    store: Map<string, { value: string; ttl: number }>;
  } = {
    store,
    async get(key) {
      return store.get(key)?.value ?? null;
    },
    async set(key, value, _mode, ttl) {
      store.set(key, { value, ttl });
      return 'OK';
    },
    async del(...keys) {
      let deleted = 0;
      for (const k of keys) {
        if (store.delete(k)) deleted++;
      }
      return deleted;
    },
    async scan(_cursor, ...args) {
      const matchIdx = args.indexOf('MATCH');
      const pattern = matchIdx >= 0 ? String(args[matchIdx + 1]).replace('*', '') : '';
      const keys = [...store.keys()].filter((k) => k.startsWith(pattern));
      return ['0', keys];
    },
  };
  return redis;
}

describe('EntitlementsCache', () => {
  it('returns null when Redis is disabled', async () => {
    const cache = new EntitlementsCache({ redis: null });
    await cache.set('t1', sampleEntitlements());
    expect(await cache.get('t1')).toBeNull();
    await cache.invalidate('t1');
    await cache.invalidateAll();
  });

  it('caches and invalidates teacher entitlements with 60s TTL', async () => {
    const redis = fakeRedis();
    const cache = new EntitlementsCache({ redis });
    const payload = sampleEntitlements();

    expect(await cache.get('t1')).toBeNull();
    await cache.set('t1', payload);

    expect(redis.store.get('entitlements:t1')?.ttl).toBe(ENTITLEMENTS_CACHE_TTL_SEC);
    expect(await cache.get('t1')).toEqual(payload);

    await cache.invalidate('t1');
    expect(await cache.get('t1')).toBeNull();
  });

  it('caps TTL to subscription endsAt when expiring sooner than 60s', async () => {
    const redis = fakeRedis();
    const cache = new EntitlementsCache({ redis });
    const endsSoon = new Date(Date.now() + 15_000).toISOString();

    await cache.set('t1', sampleEntitlements(endsSoon));
    const ttl = redis.store.get('entitlements:t1')?.ttl ?? 0;
    expect(ttl).toBeGreaterThanOrEqual(1);
    expect(ttl).toBeLessThanOrEqual(16);
  });

  it('clamps TTL to UTC month boundary so monthly usage does not cross into next UTC month', async () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-04-30T23:59:40.000Z'));
      const redis = fakeRedis();
      const cache = new EntitlementsCache({ redis });

      await cache.set('t1', sampleEntitlements());
      expect(redis.store.get('entitlements:t1')?.ttl).toBe(20);

      jest.setSystemTime(new Date('2026-04-30T23:59:59.500Z'));
      await cache.set('t2', sampleEntitlements());
      expect(redis.store.has('entitlements:t2')).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('clears all cached entries via invalidateAll', async () => {
    const redis = fakeRedis();
    const cache = new EntitlementsCache({ redis });
    await cache.set('t1', sampleEntitlements());
    await cache.set('t2', sampleEntitlements());

    await cache.invalidateAll();
    expect(await cache.get('t1')).toBeNull();
    expect(await cache.get('t2')).toBeNull();
  });

  it('fails open when Redis errors or returns malformed JSON', async () => {
    const brokenRedis: EntitlementsRedisLike = {
      async get() {
        throw new Error('ECONNREFUSED');
      },
      async set() {
        throw new Error('ECONNREFUSED');
      },
      async del() {
        throw new Error('ECONNREFUSED');
      },
      async scan() {
        throw new Error('ECONNREFUSED');
      },
    };
    const cache = new EntitlementsCache({ redis: brokenRedis });

    await expect(cache.get('t1')).resolves.toBeNull();
    await expect(cache.set('t1', sampleEntitlements())).resolves.toBeUndefined();
    await expect(cache.invalidate('t1')).resolves.toBeUndefined();
    await expect(cache.invalidateAll()).resolves.toBeUndefined();

    const badJsonRedis = fakeRedis();
    badJsonRedis.store.set('entitlements:t1', { value: '{broken', ttl: 60 });
    const badCache = new EntitlementsCache({ redis: badJsonRedis });
    await expect(badCache.get('t1')).resolves.toBeNull();
  });
});
