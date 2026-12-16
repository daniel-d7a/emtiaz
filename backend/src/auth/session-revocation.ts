import { logger } from '../lib/logger';

const BYPASS_TTL_SEC = 310; // slightly exceeds Better Auth's 5-min cookieCache maxAge
const KEY_PREFIX = 'auth:bypass:';

export type SessionBypassRedisLike = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiryMode: 'EX', ttlSeconds: number): Promise<unknown>;
};

export class SessionRevocationStore {
  private readonly memory = new Map<string, number>();
  private readonly customRedis?: SessionBypassRedisLike | null;
  private sharedClient: SessionBypassRedisLike | null = null;

  constructor(opts: { redis?: SessionBypassRedisLike | null } = {}) {
    this.customRedis = opts.redis;
  }

  setSharedClient(client: SessionBypassRedisLike | null): void {
    this.sharedClient = client;
  }

  private get client(): SessionBypassRedisLike | null {
    if (this.customRedis !== undefined) return this.customRedis;
    return this.sharedClient;
  }

  async markBypass(userId: string): Promise<void> {
    const client = this.client;
    if (client) {
      try {
        await client.set(`${KEY_PREFIX}${userId}`, '1', 'EX', BYPASS_TTL_SEC);
        return;
      } catch (err) {
        logger.warn({ err, userId }, 'session bypass mark failed in Redis');
      }
    }
    this.memory.set(userId, Date.now() + BYPASS_TTL_SEC * 1000);
  }

  async isBypassed(userId: string): Promise<boolean> {
    const client = this.client;
    if (client) {
      try {
        const val = await client.get(`${KEY_PREFIX}${userId}`);
        if (val) return true;
      } catch (err) {
        logger.warn({ err, userId }, 'session bypass check failed in Redis; verifying fresh');
        return true;
      }
    }
    const expiresAt = this.memory.get(userId);
    if (!expiresAt) return false;
    if (expiresAt <= Date.now()) {
      this.memory.delete(userId);
      return false;
    }
    return true;
  }
}

export const sessionRevocationStore = new SessionRevocationStore();
