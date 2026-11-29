import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const envFile = process.env.REQ5_ENV_FILE || 'deploy/requirement5-test.env';
const project = process.env.REQ5_PROJECT || 'ecommerce-req5-test';
const origin = process.env.REQ5_URL || 'http://localhost:3011';
const compose = ['compose', '--env-file', envFile, '-p', project, '-f', 'docker-compose.backend.yml'];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const timestamp = () => new Date().toISOString();

function docker(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { cwd: root, windowsHide: true });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve(stdout.trim()) : reject(new Error(stderr || stdout)));
  });
}
async function containers() {
  const ids = (await docker([...compose, 'ps', '-q', 'api'])).split(/\s+/).filter(Boolean);
  return Promise.all(ids.map(async id => JSON.parse(await docker(['inspect', id]))[0]));
}
async function waitHealthy() {
  const end = Date.now() + 90000;
  while (Date.now() < end) {
    const instances = await containers();
    if (instances.length === 3 && instances.every(c => c.State.Health?.Status === 'healthy')) return instances;
    await pause(500);
  }
  throw new Error('Three healthy API replicas were not available');
}
async function request(path, options) {
  const response = await fetch(`${origin}${path}`, { ...options, signal: AbortSignal.timeout(10000) });
  const body = await response.json();
  assert(response.ok, `Setup failed: ${response.status} ${JSON.stringify(body)}`);
  return body;
}
const results = { timestamp: timestamp(), project, origin, requestsPerScenario: 500, concurrency: 50, scenarios: [] };
const initial = await waitHealthy();
for (const c of initial) assert.equal(c.Config.Labels['com.docker.compose.project'], project);
const expected = new Set(initial.map(c => c.Config.Hostname));
const session = await request('/api/v1/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'admin@shop.local', password: 'Admin12345' }),
});
const headers = { Authorization: `Bearer ${session.accessToken}` };
const routes = ['/api/v1/products?limit=10', '/api/v1/products?limit=10', '/api/v1/products/categories', '/api/v1/users/me', '/api/v1/orders?limit=10'];

async function sample(name, fault) {
  let next = 0, completed = 0, faultTask;
  const rows = [];
  const started = performance.now();
  await Promise.all(Array.from({ length: 50 }, async () => {
    while (next < 500) {
      const number = next++;
      const path = routes[number % routes.length];
      const start = performance.now();
      let row;
      try {
        const response = await fetch(`${origin}${path}`, { headers, signal: AbortSignal.timeout(10000) });
        const body = await response.json();
        const instance = response.headers.get('x-instance-id');
        assert(expected.has(instance), `Unknown instance: ${instance}`);
        assert(response.ok, `HTTP ${response.status}`);
        if (path.includes('/users/me')) assert.equal(body.role, 'admin');
        else if (path.includes('/categories')) assert(Array.isArray(body));
        else assert(Array.isArray(body.items));
        row = { number, status: response.status, instance, ms: performance.now() - start };
      } catch (error) { row = { number, error: error.message, ms: performance.now() - start }; }
      rows.push(row); completed++;
      if (fault && completed === 100) faultTask = fault(() => completed);
      // Keep requests in progress while Docker stops the target container.
      await pause(100);
    }
  }));
  await faultTask;
  const distribution = {};
  for (const row of rows) if (!row.error) distribution[row.instance] = (distribution[row.instance] || 0) + 1;
  const latencies = rows.map(r => r.ms).sort((a, b) => a - b);
  const errors = rows.filter(row => row.error);
  const result = { name, requests: rows.length, successes: rows.length - errors.length, errors: errors.length, distribution,
    p50Ms: +latencies[249].toFixed(2), p95Ms: +latencies[474].toFixed(2), maxMs: +latencies.at(-1).toFixed(2),
    elapsedMs: +(performance.now() - started).toFixed(2), failures: errors };
  results.scenarios.push(result);
  console.log(JSON.stringify(result, null, 2));
  assert.equal(rows.length, 500);
  assert.equal(errors.length, 0, `${name}: requests failed`);
  return result;
}

let stopped;
try {
  const healthy = await sample('healthy-three-replicas');
  assert.equal(Object.keys(healthy.distribution).length, 3);
  assert(Math.max(...Object.values(healthy.distribution)) - Math.min(...Object.values(healthy.distribution)) <= 25, 'Unexpected imbalance');
  stopped = initial[1];
  await sample('stop-one-replica-during-load', async completed => {
    results.fault = { container: stopped.Name, instance: stopped.Config.Hostname, requestedAt: timestamp() };
    await docker(['stop', '--time', '1', stopped.Id]);
    results.fault.stoppedAt = timestamp();
    results.fault.completedRequestsWhenStopped = completed();
    assert(results.fault.completedRequestsWhenStopped < 500, 'The stop must complete while requests are still being issued');
    const state = JSON.parse(await docker(['inspect', stopped.Id]))[0].State;
    assert.equal(state.Running, false);
  });
  // Verify sustained service from exactly two replicas after the stop completed.
  const degraded = await sample('one-replica-stopped');
  assert.equal(Object.keys(degraded.distribution).length, 2);
  assert(!(stopped.Config.Hostname in degraded.distribution));
} finally {
  if (stopped) await docker(['start', stopped.Id]);
  await waitHealthy();
  await mkdir(new URL('results/', import.meta.url), { recursive: true });
  await writeFile(new URL('results/requirement5-load.json', import.meta.url), JSON.stringify(results, null, 2));
}

const recovered = await sample('recovered-three-replicas');
assert.equal(Object.keys(recovered.distribution).length, 3);
results.recoveredAt = timestamp();
await writeFile(new URL('results/requirement5-load.json', import.meta.url), JSON.stringify(results, null, 2));
console.log('PASS: distribution, live failover, sustained two-replica service and recovery');
