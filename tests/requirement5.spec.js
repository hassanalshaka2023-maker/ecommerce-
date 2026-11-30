import { test, expect } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const exec = promisify(execFile);
const API = process.env.TEST_API_URL || 'http://localhost:3011/api/v1';
const project = 'ecommerce-req5-test';
const docker = async args => (await exec('docker', args, { windowsHide: true })).stdout.trim();

test('the order screen reconnects to another replica and reconciles state after its server stops', async ({ page, request }) => {
  test.skip(process.env.REQ5_CHAOS !== '1', 'Run explicitly against the isolated Requirement 5 stack');
  test.setTimeout(90000);
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  expect(API).toBe('http://localhost:3011/api/v1');
  const login = await request.post(`${API}/auth/login`, { data: { email: 'admin@shop.local', password: 'Admin12345' } });
  expect(login.status()).toBe(200);
  const admin = await login.json();
  const auth = { Authorization: `Bearer ${admin.accessToken}` };
  const created = await request.post(`${API}/products`, { headers: auth, multipart: { name: `Failover lamp ${randomUUID()}`, price: '10', category: 'req5-browser' } });
  expect(created.status()).toBe(201);
  const product = await created.json();
  expect((await request.put(`${API}/products/${product.id}/stock`, { headers: auth, data: { quantity: 10 } })).ok()).toBeTruthy();
  const registration = await request.post(`${API}/auth/register`, { data: { name: 'Failover customer', email: `${randomUUID()}@test.local`, password: 'Customer123!' } });
  expect(registration.status()).toBe(201);
  const customer = await registration.json();
  const orderReply = await request.post(`${API}/orders`, { headers: { Authorization: `Bearer ${customer.accessToken}` }, data: { items: [{ productId: product.id, quantity: 1 }] } });
  expect(orderReply.status()).toBe(201);
  const order = await orderReply.json();
  await page.addInitScript(({ accessToken, user }) => {
    localStorage.setItem('ff_token', accessToken); localStorage.setItem('ff_user', JSON.stringify(user));
  }, customer);
  const handshakeInstances = [];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  cdp.on('Network.webSocketHandshakeResponseReceived', ({ response }) => {
    const name = Object.keys(response.headers).find(key => key.toLowerCase() === 'x-instance-id');
    if (name) handshakeInstances.push(response.headers[name]);
  });
  await page.goto(`/orders/${order.id}`);
  await expect(page.getByText('Live updates', { exact: true })).toBeVisible();
  await expect.poll(() => handshakeInstances.length).toBe(1);
  const original = handshakeInstances[0];
  const ids = (await docker(['compose', '--env-file', 'deploy/requirement5-test.env', 'ps', '-q', 'api'])).split(/\s+/);
  const instances = JSON.parse(await docker(['inspect', ...ids]));
  const target = instances.find(instance => instance.Config.Hostname === original);
  expect(target.Config.Labels['com.docker.compose.project']).toBe(project);
  try {
    await docker(['stop', '--time', '1', target.Id]);
    const stoppedAt = Date.now();
    await expect.poll(() => handshakeInstances.some(id => id !== original), { timeout: 20000 }).toBeTruthy();
    await expect(page.getByText('Live updates', { exact: true })).toBeVisible();
    // Wait for the configured DNS/failure window before issuing a new write.
    // Reads may be retried safely; a write sent during a membership change must not be replayed blindly.
    await expect.poll(async () => {
      const replies = await Promise.all(Array.from({ length: 6 }, () => request.get(`${API}/health/ready`)));
      const ids = replies.map(reply => reply.headers()['x-instance-id']);
      return replies.every(reply => reply.ok()) && new Set(ids).size === 2 && !ids.includes(original) && Date.now() - stoppedAt >= 3000;
    }, { timeout: 15000 }).toBeTruthy();
    expect((await request.patch(`${API}/orders/${order.id}/status`, { headers: auth, data: { status: 'confirmed' } })).ok()).toBeTruthy();
    await expect(page.locator('.tracking-steps [aria-current="step"]')).toContainText('confirmed');
    expect((await request.patch(`${API}/orders/${order.id}/status`, { headers: auth, data: { status: 'shipped' } })).ok()).toBeTruthy();
    await expect(page.locator('.tracking-steps [aria-current="step"]')).toContainText('shipped');
    await page.screenshot({ path: '.codex/qa/requirement5-browser-failover.png', fullPage: true });
    await writeFile('perf/results/requirement5-browser-failover.json', JSON.stringify({ timestamp: new Date().toISOString(), originalInstance: original, handshakeInstances, stayedAuthenticated: true, reconciledStatus: 'confirmed', receivedLiveStatusAfterReconnect: 'shipped' }, null, 2));
  } finally { await docker(['start', target.Id]); }
});
