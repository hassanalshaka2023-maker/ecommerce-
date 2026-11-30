import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../backend/package.json', import.meta.url));
const amqp = require('amqplib');
const { DataSource } = require('typeorm');
const root = fileURLToPath(new URL('../', import.meta.url));
const project = 'ecommerce-req5-test';
const compose = ['compose', '--env-file', 'deploy/requirement5-test.env', '-f', 'docker-compose.backend.yml'];
const results = { timestamp: new Date().toISOString(), project };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const docker = args => new Promise((resolve, reject) => {
  const child = spawn('docker', args, { cwd: root, windowsHide: true });
  let out = '', err = '';
  child.stdout.on('data', b => { out += b; }); child.stderr.on('data', b => { err += b; });
  child.once('error', reject); child.once('exit', code => code === 0 ? resolve(out.trim()) : reject(new Error(err || out)));
});
async function inspect(service) {
  const ids = (await docker([...compose, 'ps', '-q', service])).split(/\s+/).filter(Boolean);
  const data = JSON.parse(await docker(['inspect', ...ids]));
  data.forEach(c => assert.equal(c.Config.Labels['com.docker.compose.project'], project));
  return data;
}
async function until(condition, timeout = 30000) {
  const end = Date.now() + timeout;
  while (!(await condition())) { if (Date.now() > end) throw new Error('Timed out'); await pause(100); }
}
const db = await new DataSource({ type: 'postgres', url: 'postgres://postgres:postgres@localhost:5543/ecommerce' }).initialize();
const broker = await amqp.connect('amqp://guest:guest@localhost:5673');
const channel = await broker.createConfirmChannel();
let holder, paused = false, stoppedWorker;
const mail = async prefix => {
  const response = await fetch('http://localhost:8026/api/v1/messages?limit=200');
  const body = await response.json();
  return body.messages.filter(m => m.To.some(to => to.Address.includes(prefix)));
};
function publish(prefix, count, copies = 1) {
  const ids = [];
  for (let i = 0; i < count; i++) {
    const id = randomUUID(); ids.push(`emails:${id}`);
    const payload = { order: { id, userId: randomUUID(), status: 'pending', totalPrice: '10.00', createdAt: new Date().toISOString(), items: [] }, customer: { name: 'Infrastructure test', email: `${prefix}-${i}@test.local` } };
    for (let c = 0; c < copies; c++) channel.publish('orders.events', 'order.created', Buffer.from(JSON.stringify(payload)), { persistent: true, messageId: id });
  }
  return ids;
}
try {
  const apis = await inspect('api'); assert.equal(apis.length, 3);
  const target = apis[0];
  const network = `${project}_default`;
  const oldIp = target.NetworkSettings.Networks[network].IPAddress;
  // Allocate another endpoint between removal and recreation; verify IP change below.
  await docker(['rm', '-f', target.Id]);
  holder = await docker(['run', '-d', '--name', `${project}-ip-holder`, '--network', network, '--entrypoint', 'sh', 'nginx:1.28-alpine', '-c', 'sleep 120']);
  await docker([...compose, 'up', '-d', '--no-build', '--no-deps', 'api']);
  await until(async () => (await inspect('api')).every(c => c.State.Health.Status === 'healthy'));
  const replaced = (await inspect('api')).find(c => !apis.some(old => old.Id === c.Id));
  assert(replaced, 'A replacement was not created');
  const newIp = replaced.NetworkSettings.Networks[network].IPAddress;
  assert.notEqual(newIp, oldIp);
  await until(async () => {
    for (let i = 0; i < 6; i++) {
      const response = await fetch('http://localhost:3011/api/v1/health/ready');
      await response.json();
      if (response.headers.get('x-instance-id') === replaced.Config.Hostname) return true;
    }
    return false;
  });
  results.dnsReplacement = { oldInstance: target.Config.Hostname, newInstance: replaced.Config.Hostname, oldIp, newIp, discoveredWithoutNginxRestart: true };
  await docker(['rm', '-f', holder]); holder = undefined;

  assert.equal((await inspect('worker')).length, 3);
  assert.equal((await channel.checkQueue('emails')).consumerCount, 3);
  const prefix = `distribution-${randomUUID()}`;
  const ids = publish(prefix, 30, 2); await channel.waitForConfirms();
  await until(async () => (await db.query('SELECT count(*)::int AS n FROM email_deliveries WHERE message_id = ANY($1::text[])', [ids]))[0].n === 30);
  await until(async () => (await mail(prefix)).length === 30);
  await pause(500);
  const delivered = await mail(prefix); assert.equal(delivered.length, 30);
  const groups = await db.query('SELECT worker_id, count(*)::int AS sent FROM email_deliveries WHERE message_id = ANY($1::text[]) GROUP BY worker_id', [ids]);
  assert.equal(groups.length, 3);
  results.realSmtpWorkers = { consumers: 3, deliveriesPublished: 60, uniqueMessages: 30, mailpitMessages: delivered.length, workers: groups };

  // Freeze only this test stack's SMTP server, then kill a consumer before SMTP can accept its email.
  const workers = await inspect('worker'); stoppedWorker = workers[0];
  await docker(['pause', `${project}-mailpit-1`]); paused = true;
  const crashPrefix = `worker-crash-${randomUUID()}`;
  const crashIds = publish(crashPrefix, 3); await channel.waitForConfirms();
  await until(async () => (await channel.checkQueue('emails')).messageCount === 0, 5000);
  await pause(300);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM email_deliveries WHERE message_id = ANY($1::text[])', [crashIds]))[0].n, 0);
  await docker(['stop', '--time', '1', stoppedWorker.Id]);
  await docker(['unpause', `${project}-mailpit-1`]); paused = false;
  await until(async () => (await mail(crashPrefix)).length === 3);
  await pause(500); assert.equal((await mail(crashPrefix)).length, 3);
  const recovered = await db.query('SELECT worker_id, count(*)::int AS sent FROM email_deliveries WHERE message_id = ANY($1::text[]) GROUP BY worker_id', [crashIds]);
  assert(recovered.every(row => row.worker_id !== stoppedWorker.Config.Hostname));
  results.workerCrash = { stoppedInstance: stoppedWorker.Config.Hostname, pendingMessages: 3, smtpMessages: 3, recoveredBy: recovered };
  console.log(JSON.stringify(results, null, 2));
} finally {
  if (paused) await docker(['unpause', `${project}-mailpit-1`]);
  if (stoppedWorker) await docker(['start', stoppedWorker.Id]);
  if (holder) await docker(['rm', '-f', holder]);
  await docker([...compose, 'up', '-d', '--no-build', '--no-deps', 'api']);
  await broker.close(); await db.destroy();
  await writeFile(new URL('results/requirement5-infrastructure.json', import.meta.url), JSON.stringify(results, null, 2));
}
