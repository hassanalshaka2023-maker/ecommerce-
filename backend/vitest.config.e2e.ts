import { defineConfig } from 'vitest/config';

// Runs against the Docker services (`docker compose up -d`) through their host ports.
export default defineConfig({
  test: {
    globals: true,
    include: ['test/**/*.e2e-spec.ts'],
    // One file at a time: a test that holds the replica back must not affect the others.
    fileParallelism: false,
    globalSetup: ['./test/global-setup.ts'],
    setupFiles: ['./test/setup.ts'],
    env: {
      WAREHOUSE_URL: process.env.WAREHOUSE_URL ?? 'localhost:50052',
      DATABASE_URL:
        process.env.DATABASE_URL ??
        'postgres://postgres:postgres@localhost:5433/ecommerce',
      DATABASE_REPLICA_URL:
        process.env.DATABASE_REPLICA_URL ??
        'postgres://postgres:postgres@localhost:5435/ecommerce',
      REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
      RABBITMQ_URL:
        process.env.RABBITMQ_URL ?? 'amqp://guest:guest@localhost:5672',
      // Tests use their own exchange and queues, so they never touch the real ones.
      RABBIT_PREFIX: 'test.',
      RATE_LIMIT_NAMESPACE: 'test.',
      RETRY_DELAY_MS: '300',
      JWT_SECRET: 'e2e-test-secret',
      ADMIN_EMAIL: 'admin@shop.local',
      ADMIN_PASSWORD: 'Admin12345',
    },
  },
});
