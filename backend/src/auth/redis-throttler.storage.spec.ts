import { RedisThrottlerStorage } from './redis-throttler.storage';

function fakeRedis() {
  const counts = new Map<string, number>();
  const ttls = new Map<string, number>();
  const blocks = new Map<string, number>();
  return {
    counts,
    ttls,
    blocks,
    eval: async (
      _script: string,
      _numkeys: number,
      counter: string,
      block: string,
      ttlRaw: string | number,
      limitRaw: string | number,
      blockDurationRaw: string | number,
    ) => {
      const ttl = Number(ttlRaw);
      const limit = Number(limitRaw);
      const blockDuration = Number(blockDurationRaw);
      const blockedFor = blocks.get(block) ?? -2;
      if (blockedFor > 0) {
        return [limit + 1, Math.ceil(ttl / 1000), 1, Math.ceil(blockedFor / 1000)];
      }
      const totalHits = (counts.get(counter) ?? 0) + 1;
      counts.set(counter, totalHits);
      if (totalHits === 1 || !ttls.has(counter)) {
        ttls.set(counter, ttl);
      }
      const remaining = ttls.get(counter) ?? ttl;
      let isBlocked = 0;
      let timeToBlockExpire = 0;
      if (totalHits > limit && blockDuration > 0) {
        blocks.set(block, blockDuration);
        isBlocked = 1;
        timeToBlockExpire = Math.ceil(blockDuration / 1000);
      }
      return [totalHits, Math.ceil(Math.max(remaining, 0) / 1000), isBlocked, timeToBlockExpire];
    },
  };
}

describe('RedisThrottlerStorage', () => {
  it('counts hits atomically and blocks past the limit', async () => {
    const redis = fakeRedis();
    const storage = new RedisThrottlerStorage(redis);
    const first = await storage.increment('ip', 60_000, 2, 30_000, 'default');
    expect(first).toMatchObject({ totalHits: 1, isBlocked: false, timeToExpire: 60 });
    await storage.increment('ip', 60_000, 2, 30_000, 'default');
    const third = await storage.increment('ip', 60_000, 2, 30_000, 'default');
    expect(third).toMatchObject({ totalHits: 3, isBlocked: true, timeToBlockExpire: 30 });
  });

  it('rejects while the block key is live without incrementing', async () => {
    const redis = fakeRedis();
    redis.blocks.set('throttle:default:ip:block', 15_000);
    const storage = new RedisThrottlerStorage(redis);
    const res = await storage.increment('ip', 60_000, 2, 30_000, 'default');
    expect(res).toMatchObject({ isBlocked: true, timeToBlockExpire: 15 });
    expect(redis.counts.get('throttle:default:ip')).toBeUndefined();
  });
});
