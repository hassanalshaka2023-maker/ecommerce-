import { Redis } from 'ioredis';

// Each test starts with a fresh login window. During one test ALL replicas share it.
// Namespace isolation keeps this cleanup away from the running storefront's limits.
const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379').on(
  'error',
  () => {},
);
async function resetLimits() {
  const keys = await redis.keys('throttle:test.:*');
  if (keys.length) await redis.del(...keys);
}
beforeAll(resetLimits);
afterEach(resetLimits);
afterAll(() => redis.disconnect());
