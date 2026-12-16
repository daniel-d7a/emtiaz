import type { ThrottlerStorage } from '@nestjs/throttler';

type ThrottlerStorageRecord = {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
};

type RedisEvalLike = {
  eval(
    script: string,
    numkeys: number,
    ...args: Array<string | number>
  ): Promise<unknown>;
};

const THROTTLE_LUA = `
local counter = KEYS[1]
local block = KEYS[2]
local ttl = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockDuration = tonumber(ARGV[3])

local blockedFor = redis.call('PTTL', block)
if blockedFor > 0 then
  return { limit + 1, math.ceil(ttl / 1000), 1, math.ceil(blockedFor / 1000) }
end

local totalHits = redis.call('INCR', counter)
if totalHits == 1 or redis.call('PTTL', counter) < 0 then
  redis.call('PEXPIRE', counter, ttl)
end
local remaining = redis.call('PTTL', counter)

local isBlocked = 0
local timeToBlockExpire = 0
if totalHits > limit and blockDuration > 0 then
  redis.call('SET', block, '1', 'PX', blockDuration)
  isBlocked = 1
  timeToBlockExpire = math.ceil(blockDuration / 1000)
end

return { totalHits, math.ceil(math.max(remaining, 0) / 1000), isBlocked, timeToBlockExpire }
`;

/** Shared throttle counters via atomic Lua script so limits hold across API replicas. */
export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly redis: RedisEvalLike) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const counter = `throttle:${throttlerName}:${key}`;
    const block = `${counter}:block`;
    const res = (await this.redis.eval(
      THROTTLE_LUA,
      2,
      counter,
      block,
      ttl,
      limit,
      blockDuration,
    )) as [number, number, number, number];

    return {
      totalHits: Number(res[0]),
      timeToExpire: Number(res[1]),
      isBlocked: Number(res[2]) === 1,
      timeToBlockExpire: Number(res[3]),
    };
  }
}
