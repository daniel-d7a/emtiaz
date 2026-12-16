import { AppConfig } from '../../config/env';
import { RedisService } from './redis.service';

describe('RedisService', () => {
  it('stays disabled and fails open when REDIS_URL is unset', async () => {
    const cfg = new AppConfig({ NODE_ENV: 'test' });
    const service = new RedisService(cfg);

    expect(service.isEnabled).toBe(false);
    expect(service.getClient()).toBeNull();
    expect(await service.getString('missing')).toBeNull();
    expect(await service.getJson('missing')).toBeNull();
    await expect(service.setJson('k', { a: 1 }, 60)).resolves.toBeUndefined();
    await expect(service.del('k')).resolves.toBeUndefined();
    await expect(service.delByPrefix('k:')).resolves.toBeUndefined();
    expect(await service.acquireLock('lock:1', 1000)).toBe(true);
    await expect(service.onModuleDestroy()).resolves.toBeUndefined();
  });

  it('fails open when the underlying Redis client throws', async () => {
    const cfg = new AppConfig({ NODE_ENV: 'test' });
    const service = new RedisService(cfg);
    (service as any).client = {
      get: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      set: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      del: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      scan: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      quit: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      disconnect: jest.fn(),
    };

    expect(service.isEnabled).toBe(true);
    expect(await service.getJson('k')).toBeNull();
    await expect(service.setJson('k', { ok: true }, 60)).resolves.toBeUndefined();
    await expect(service.del('k')).resolves.toBeUndefined();
    await expect(service.delByPrefix('k:')).resolves.toBeUndefined();
    expect(await service.acquireLock('lock:1', 1000)).toBe(true);
    await expect(service.onModuleDestroy()).resolves.toBeUndefined();
  });
});
