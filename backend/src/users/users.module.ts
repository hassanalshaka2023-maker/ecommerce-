import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './user.entity.js';
import { ProfileController, UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';
import { CacheModule } from '../common/cache.module.js';
import { RedisThrottleStorage } from '../common/redis-throttle.storage.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    // Used only by the login route: 5 attempts per minute per IP.
    ThrottlerModule.forRootAsync({
      imports: [CacheModule],
      inject: [RedisThrottleStorage],
      useFactory: (storage: RedisThrottleStorage) => ({
        throttlers: [{ ttl: 60_000, limit: 5 }],
        storage,
      }),
    }),
  ],
  controllers: [UsersController, ProfileController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
