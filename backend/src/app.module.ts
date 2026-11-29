import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheModule } from './common/cache.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { EventsModule } from './events/events.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { ProductsModule } from './products/products.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { UsersModule } from './users/users.module.js';
import { WarehouseModule } from './warehouse/warehouse.module.js';
import { entities } from './database/entities.js';
import { HealthController } from './health/health.controller.js';

@Module({
  imports: [
    ConfigModule.forRoot(),
    TypeOrmModule.forRootAsync({
      useFactory: () => ({
        type: 'postgres',
        url: process.env.DATABASE_URL,
        autoLoadEntities: true,
        entities,
        synchronize: process.env.DB_SYNCHRONIZE !== 'false',
        extra: {
          max: Number(process.env.DB_POOL_SIZE ?? 10),
          connectionTimeoutMillis: 3000,
        },
        // DB_LOGGING=true prints every SQL query, to see what a request really costs.
        logging: process.env.DB_LOGGING === 'true',
      }),
    }),
    // Read-only copy of the database, used by the busiest read endpoints.
    // Without DATABASE_REPLICA_URL those reads simply go to the primary.
    TypeOrmModule.forRootAsync({
      name: 'replica',
      useFactory: () => ({
        type: 'postgres',
        url: process.env.DATABASE_REPLICA_URL ?? process.env.DATABASE_URL,
        autoLoadEntities: true,
        extra: {
          max: Number(process.env.DB_POOL_SIZE ?? 10),
          connectionTimeoutMillis: 3000,
        },
        logging: process.env.DB_LOGGING === 'true',
      }),
    }),
    JwtModule.registerAsync({
      global: true,
      useFactory: () => ({
        secret: process.env.JWT_SECRET,
        signOptions: { expiresIn: '1h' },
      }),
    }),
    CacheModule,
    UsersModule,
    ProductsModule,
    OrdersModule,
    NotificationsModule,
    WarehouseModule,
    EventsModule,
    RealtimeModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
