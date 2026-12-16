import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { AppConfig, config as defaultConfig } from '../../config/env';
import { setSharedEntitlementsRedis } from '../../auth/entitlements-cache';
import { sessionRevocationStore } from '../../auth/session-revocation';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private readonly redisUrl: string | undefined;

  constructor(private readonly config: AppConfig = defaultConfig) {
    const url = this.config.env.REDIS_URL?.trim();
    this.redisUrl = url || undefined;
    if (this.redisUrl) {
      this.client = new Redis(this.redisUrl, {
        maxRetriesPerRequest: 1,
        connectTimeout: 2000,
        enableOfflineQueue: false,
      });
      this.client.on('error', (err) => {
        this.logger.warn(`Redis error: ${err.message}`);
      });
      sessionRevocationStore.setSharedClient(this.client);
      setSharedEntitlementsRedis(this.client);
    }
  }

  get isEnabled(): boolean {
    return this.client !== null;
  }

  getRedisUrl(): string | undefined {
    return this.redisUrl;
  }

  getClient(): Redis | null {
    return this.client;
  }

  async getString(key: string): Promise<string | null> {
    if (!this.client) return null;
    try {
      return await this.client.get(key);
    } catch (err) {
      this.logger.warn(`Redis GET failed for ${key}: ${(err as Error).message}`);
      return null;
    }
  }

  async setString(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (!this.client) return;
    const ttl = Math.max(1, Math.floor(ttlSeconds));
    try {
      await this.client.set(key, value, 'EX', ttl);
    } catch (err) {
      this.logger.warn(`Redis SET failed for ${key}: ${(err as Error).message}`);
    }
  }

  async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.getString(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch (err) {
      this.logger.warn(`Redis JSON parse failed for ${key}: ${(err as Error).message}`);
      return null;
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
      await this.setString(key, JSON.stringify(value), ttlSeconds);
    } catch (err) {
      this.logger.warn(`Redis JSON stringify failed for ${key}: ${(err as Error).message}`);
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (!this.client || keys.length === 0) return;
    try {
      await this.client.del(...keys);
    } catch (err) {
      this.logger.warn(`Redis DEL failed: ${(err as Error).message}`);
    }
  }

  async delByPrefix(prefix: string): Promise<void> {
    if (!this.client) return;
    try {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await this.client.scan(
          cursor,
          'MATCH',
          `${prefix}*`,
          'COUNT',
          100,
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await this.client.del(...keys);
        }
      } while (cursor !== '0');
    } catch (err) {
      this.logger.warn(`Redis prefix invalidation failed for ${prefix}: ${(err as Error).message}`);
    }
  }

  /** Distributed NX lock; returns true when Redis is unconfigured so single-replica dev/test still runs. */
  async acquireLock(key: string, ttlMs: number): Promise<boolean> {
    if (!this.client) return true;
    try {
      const ok = await this.client.set(key, '1', 'PX', Math.max(1, Math.floor(ttlMs)), 'NX');
      return ok === 'OK';
    } catch (err) {
      this.logger.warn(`Redis lock failed for ${key}: ${(err as Error).message}`);
      return true;
    }
  }

  async onModuleDestroy(): Promise<void> {
    sessionRevocationStore.setSharedClient(null);
    setSharedEntitlementsRedis(null);
    if (!this.client) return;
    const c = this.client;
    this.client = null;
    try {
      await c.quit();
    } catch {
      try {
        c.disconnect();
      } catch {
        // ignore disconnect errors on shutdown
      }
    }
  }
}
