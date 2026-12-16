import { AppConfig } from '../../config/env';
import { RedisService } from '../redis/redis.service';
import { JobsService } from './jobs.service';

describe('JobsService (inline fallback when REDIS_URL is unset)', () => {
  it('executes registered job handlers inline when queue is disabled', async () => {
    const redis = new RedisService(new AppConfig({ NODE_ENV: 'test' }));
    const jobs = new JobsService(redis);
    jobs.onModuleInit();

    expect(jobs.isQueueEnabled).toBe(false);

    const processed: Array<{ msg: string }> = [];
    jobs.registerHandler('test-job', async (data: { msg: string }) => {
      processed.push(data);
      return { ok: true, msg: data.msg };
    });

    const res = await jobs.enqueue('test-job', { msg: 'hello' });
    expect(res).toEqual({ queued: false });
    expect(processed).toEqual([{ msg: 'hello' }]);

    const waited = await jobs.enqueueAndWait('test-job', { msg: 'world' });
    expect(waited).toEqual({ ok: true, msg: 'world' });

    await jobs.onModuleDestroy();
    await redis.onModuleDestroy();
  });

  it('throws when enqueueing an unregistered job inline', async () => {
    const redis = new RedisService(new AppConfig({ NODE_ENV: 'test' }));
    const jobs = new JobsService(redis);
    jobs.onModuleInit();

    await expect(jobs.enqueue('missing-job', {})).rejects.toThrow(
      'No handler registered for job "missing-job"',
    );
    await expect(jobs.enqueueAndWait('missing-job', {})).rejects.toThrow(
      'No handler registered for job "missing-job"',
    );

    await jobs.onModuleDestroy();
    await redis.onModuleDestroy();
  });
});
