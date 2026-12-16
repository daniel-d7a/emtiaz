import { SessionRevocationStore, type SessionBypassRedisLike } from './session-revocation';

describe('SessionRevocationStore', () => {
  it('tracks bypassed users in memory when Redis is not configured', async () => {
    const store = new SessionRevocationStore({ redis: null });
    expect(await store.isBypassed('u1')).toBe(false);
    await store.markBypass('u1');
    expect(await store.isBypassed('u1')).toBe(true);
    expect(await store.isBypassed('u2')).toBe(false);
  });

  it('stores bypass flags in Redis when available', async () => {
    const map = new Map<string, string>();
    const redis: SessionBypassRedisLike = {
      async get(key) {
        return map.get(key) ?? null;
      },
      async set(key, value) {
        map.set(key, value);
        return 'OK';
      },
    };
    const store = new SessionRevocationStore({ redis });
    expect(await store.isBypassed('u1')).toBe(false);
    await store.markBypass('u1');
    expect(map.get('auth:bypass:u1')).toBe('1');
    expect(await store.isBypassed('u1')).toBe(true);
  });

  it('falls back safely when Redis errors during mark or check', async () => {
    const failingRedis: SessionBypassRedisLike = {
      async get() {
        throw new Error('Redis down');
      },
      async set() {
        throw new Error('Redis down');
      },
    };
    const store = new SessionRevocationStore({ redis: failingRedis });
    await store.markBypass('u1');
    // When Redis is unreachable on check, verify fresh against DB (returns true)
    expect(await store.isBypassed('u1')).toBe(true);
  });
});
