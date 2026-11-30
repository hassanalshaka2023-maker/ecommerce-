import { Global, Module } from '@nestjs/common';
import { CacheService } from './cache.service.js';
import { RedisThrottleStorage } from './redis-throttle.storage.js';

@Global()
@Module({
  providers: [CacheService, RedisThrottleStorage],
  exports: [CacheService, RedisThrottleStorage],
})
export class CacheModule {}
