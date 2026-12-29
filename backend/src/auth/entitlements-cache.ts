import type { TeacherEntitlementsResponse } from '../../shared/api';
import { logger } from '../lib/logger';

export const ENTITLEMENTS_CACHE_TTL_SEC = 60;
const KEY_PREFIX = 'entitlements:';

export type EntitlementsRedisLike = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiryMode: 'EX', ttlSeconds: number): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
  scan?(
    cursor: string | number,
    matchToken: 'MATCH',
    pattern: string,
    countToken: 'COUNT',
    count: number,
  ): Promise<[string, string[]]>;
};

let sharedClient: EntitlementsRedisLike | null = null;

export function setSharedEntitlementsRedis(client: EntitlementsRedisLike | null): void {
  sharedClient = client;
}

export class EntitlementsCache {
  private readonly customRedis?: EntitlementsRedisLike | null;

  constructor(opts: { redis?: EntitlementsRedisLike | null } = {}) {
    this.customRedis = opts.redis;
  }

  private get client(): EntitlementsRedisLike | null {
    if (this.customRedis !== undefined) return this.customRedis;
    return sharedClient;
  }

  private key(teacherId: string): string {
    return `${KEY_PREFIX}${teacherId}`;
  }

  async get(teacherId: string): Promise<TeacherEntitlementsResponse | null> {
    const client = this.client;
    if (!client) return null;
    try {
      const raw = await client.get(this.key(teacherId));
      if (!raw) return null;
      return JSON.parse(raw) as TeacherEntitlementsResponse;
    } catch (err) {
      logger.warn({ err, teacherId }, 'entitlements cache get failed; falling back to DB');
      return null;
    }
  }

  async set(
    teacherId: string,
    value: TeacherEntitlementsResponse,
    ttlSeconds: number = ENTITLEMENTS_CACHE_TTL_SEC,
  ): Promise<void> {
    const client = this.client;
    if (!client) return;

    const now = new Date();
    let ttl = Math.max(1, Math.floor(ttlSeconds));
    if (value.activePlan.endsAt) {
      const remainingSec = Math.ceil(
        (new Date(value.activePlan.endsAt).getTime() - now.getTime()) / 1000,
      );
      if (remainingSec <= 0) return;
      ttl = Math.min(ttl, remainingSec);
    }

    const nextMonthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
    const remainingMonthSec = Math.floor((nextMonthStart - now.getTime()) / 1000);
    if (remainingMonthSec <= 0) return;
    ttl = Math.min(ttl, remainingMonthSec);

    try {
      await client.set(this.key(teacherId), JSON.stringify(value), 'EX', ttl);
    } catch (err) {
      logger.warn({ err, teacherId }, 'entitlements cache set failed');
    }
  }

  async invalidate(teacherId: string): Promise<void> {
    const client = this.client;
    if (!client) return;
    try {
      await client.del(this.key(teacherId));
    } catch (err) {
      logger.warn({ err, teacherId }, 'entitlements cache invalidate failed');
    }
  }

  async invalidateAll(): Promise<void> {
    const client = this.client;
    if (!client?.scan) return;
    try {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await client.scan(
          cursor,
          'MATCH',
          `${KEY_PREFIX}*`,
          'COUNT',
          100,
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await client.del(...keys);
        }
      } while (cursor !== '0');
    } catch (err) {
      logger.warn({ err }, 'entitlements cache invalidateAll failed');
    }
  }
}

export async function invalidateTeacherEntitlementsCache(teacherId: string): Promise<void> {
  await new EntitlementsCache().invalidate(teacherId);
}
