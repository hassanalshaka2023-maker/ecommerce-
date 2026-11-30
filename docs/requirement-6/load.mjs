import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:3001');
assert(['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname), 'Use a local test gateway');
const distribution = {};
const latencies = [];
const failures = [];
let next = 0;

async function reader() {
  while (next < 500) {
    const index = next++;
    const started = performance.now();
    try {
      const response = await fetch(new URL('/api/v1/products?limit=10', origin), {
        signal: AbortSignal.timeout(5000),
      });
      const json = await response.json();
      const replica = response.headers.get('x-instance-id');
      if (response.status !== 200 || !Array.isArray(json.items) || !replica) {
        failures.push({ index, status: response.status });
      } else {
        distribution[replica] = (distribution[replica] ?? 0) + 1;
      }
    } catch (error) {
      failures.push({ index, reason: error.name });
    } finally {
      latencies.push(performance.now() - started);
    }
    // Spread samples over several Prometheus scrapes.
    await delay(650);
  }
}

const startedAt = new Date().toISOString();
await Promise.all(Array.from({ length: 10 }, reader));
latencies.sort((a, b) => a - b);
console.log(JSON.stringify({
  startedAt,
  finishedAt: new Date().toISOString(),
  requests: latencies.length,
  successful: latencies.length - failures.length,
  distribution,
  clientP95Ms: Math.round(latencies[474] * 100) / 100,
  failures,
}, null, 2));
assert.equal(failures.length, 0);
assert.equal(Object.keys(distribution).length, 3);
