import {
  Injectable,
  ServiceUnavailableException,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';

// Sliding window and block state change atomically, including simultaneous replicas.
const increment = `
local clock = redis.call('TIME')
local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
local ttl, limit, block = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - ttl)
local count = redis.call('ZCARD', KEYS[1])
local blocked = redis.call('PTTL', KEYS[2])
if blocked > 0 then return {count, math.ceil(ttl / 1000), 1, math.ceil(blocked / 1000)} end
if count >= limit then
  if block > 0 then redis.call('SET', KEYS[2], '1', 'PX', block) end
  local first = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  local wait = block > 0 and block or (tonumber(first[2]) + ttl - now)
  return {count + 1, math.ceil(ttl / 1000), 1, math.ceil(wait / 1000)}
end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], ttl)
return {count + 1, math.ceil(ttl / 1000), 0, 0}
`;

@Injectable()
export class RedisThrottleStorage implements ThrottlerStorage, OnModuleDestroy {
  private readonly redis = new Redis(
    process.env.REDIS_URL ?? 'redis://localhost:6379',
    {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    },
  ).on('error', () => {});

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    name: string,
  ) {
    const scope =
      process.env.RATE_LIMIT_NAMESPACE ?? process.env.RABBIT_PREFIX ?? 'app';
    const id = `throttle:${scope}:${name}:${key}`;
    try {
      const [totalHits, timeToExpire, blocked, timeToBlockExpire] =
        (await this.redis.eval(
          increment,
          2,
          id,
          `${id}:block`,
          ttl,
          limit,
          blockDuration,
          randomUUID(),
        )) as number[];
      return {
        totalHits,
        timeToExpire,
        isBlocked: blocked === 1,
        timeToBlockExpire,
      };
    } catch {
      // An unavailable security store must not silently remove login protection.
      throw new ServiceUnavailableException(
        'Login protection temporarily unavailable',
      );
    }
  }

  onModuleDestroy() {
    this.redis.disconnect();
  }
}
