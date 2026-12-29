import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DelayedError, Queue, QueueEvents, Worker, type Job, type JobsOptions } from 'bullmq';
import { RedisService } from '../redis/redis.service';

export const EMTIAZ_JOBS_QUEUE = 'emtiaz-jobs';

export interface JobContext<TData = any> {
  jobId?: string;
  reschedule?: (nextData: TData, delayMs: number) => Promise<never>;
}

export type JobHandler<TData = any, TResult = any> = (
  data: TData,
  ctx?: JobContext<TData>,
) => Promise<TResult>;

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private readonly handlers = new Map<string, JobHandler>();
  private queue: Queue | null = null;
  private worker: Worker | null = null;
  private queueEvents: QueueEvents | null = null;

  constructor(private readonly redis: RedisService) {}

  get isQueueEnabled(): boolean {
    return this.queue !== null;
  }

  onModuleInit(): void {
    const url = this.redis.getRedisUrl();
    if (!url) {
      this.logger.log('REDIS_URL not set; JobsService running in inline fallback mode');
      return;
    }

    const connection = { url, maxRetriesPerRequest: null };
    this.queue = new Queue(EMTIAZ_JOBS_QUEUE, { connection });
    this.queueEvents = new QueueEvents(EMTIAZ_JOBS_QUEUE, { connection });
    this.worker = new Worker(
      EMTIAZ_JOBS_QUEUE,
      async (job: Job, token?: string) => {
        const handler = this.handlers.get(job.name);
        if (!handler) {
          throw new Error(`No handler registered for job "${job.name}"`);
        }
        const ctx: JobContext = {
          jobId: job.id,
          ...(token
            ? {
                reschedule: async (nextData: unknown, delayMs: number): Promise<never> => {
                  await job.updateData(nextData);
                  await job.moveToDelayed(Date.now() + Math.max(0, delayMs), token);
                  throw new DelayedError();
                },
              }
            : {}),
        };
        return handler(job.data, ctx);
      },
      { connection, concurrency: 5 },
    );

    this.worker.on('failed', (job, err) => {
      this.logger.error(
        `BullMQ job ${job?.name ?? 'unknown'}#${job?.id ?? '?'} failed: ${err.message}`,
      );
    });
    this.queue.on('error', (err) => {
      this.logger.warn(`BullMQ queue error: ${err.message}`);
    });
    this.queueEvents.on('error', (err) => {
      this.logger.warn(`BullMQ queueEvents error: ${err.message}`);
    });
  }

  registerHandler<TData = any, TResult = any>(
    name: string,
    handler: JobHandler<TData, TResult>,
  ): void {
    this.handlers.set(name, handler);
  }

  async enqueue<TData = any>(
    name: string,
    data: TData,
    opts?: JobsOptions,
  ): Promise<{ queued: boolean; jobId?: string }> {
    if (this.queue) {
      const job = await this.queue.add(name, data, {
        removeOnComplete: 100,
        removeOnFail: 200,
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        ...opts,
      });
      return { queued: true, jobId: job.id };
    }

    const handler = this.handlers.get(name);
    if (!handler) {
      throw new Error(`No handler registered for job "${name}"`);
    }
    await handler(data);
    return { queued: false };
  }

  async enqueueAndWait<TData = any, TResult = any>(
    name: string,
    data: TData,
    opts?: JobsOptions,
    timeoutMs = 60_000,
  ): Promise<TResult> {
    if (this.queue && this.queueEvents) {
      const job = await this.queue.add(name, data, {
        removeOnComplete: 100,
        removeOnFail: 200,
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        ...opts,
      });
      return (await job.waitUntilFinished(this.queueEvents, timeoutMs)) as TResult;
    }

    const handler = this.handlers.get(name);
    if (!handler) {
      throw new Error(`No handler registered for job "${name}"`);
    }
    return (await handler(data)) as TResult;
  }

  async removeJob(jobId: string): Promise<boolean> {
    if (!this.queue) return false;
    const job = await this.queue.getJob(jobId);
    if (!job) return false;
    await job.remove();
    return true;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([
      this.worker?.close(),
      this.queueEvents?.close(),
      this.queue?.close(),
    ]);
    this.worker = null;
    this.queueEvents = null;
    this.queue = null;
  }
}
