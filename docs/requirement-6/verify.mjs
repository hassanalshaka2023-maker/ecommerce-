import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const envFile = fileURLToPath(new URL('./lab.env', import.meta.url));
const lab = parseEnv(readFileSync(envFile, 'utf8'));
const local = (port) => `http://127.0.0.1:${Number(port)}`;
const api = local(lab.API_PORT);
const prometheus = local(lab.PROMETHEUS_PORT);
const grafana = local(lab.GRAFANA_PORT);
const manager = local(lab.ALERTMANAGER_PORT);
const grafanaPassword = process.env.GRAFANA_ADMIN_PASSWORD ?? 'admin';
const grafanaHeaders = { Authorization: 'Basic ' + Buffer.from(`admin:${grafanaPassword}`).toString('base64') };
const compose = (...args) => {
  const runner = process.env.REQ6_COMPOSE_COMMAND;
  const dockerArgs = ['compose', '-p', 'ecommerce-req6-lab', '--env-file', envFile, '-f', 'docker-compose.yml', '-f', 'docker-compose.observability.yml', ...args];
  return execFileSync(runner || 'docker', runner ? args : dockerArgs, {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
};
const docker = (...args) => execFileSync('docker', args, {encoding:'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();
function serviceInstances(service) {
  const ids = compose('ps', '-q', service).split(/\s+/).filter(Boolean);
  for (const id of ids) {
    const project = docker('inspect','-f','{{index .Config.Labels "com.docker.compose.project"}}',id);
    assert.equal(project, 'ecommerce-req6-lab', 'Fault tests apply only to the isolated requirement 6 Compose project');
  }
  return ids;
}
const now = () => new Date().toISOString();

async function json(url, options = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(8000) });
  assert(res.ok, `HTTP ${res.status} from ${new URL(url).pathname}`);
  return res.json();
}
async function until(check, label, timeout = 90000) {
  const end = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await delay(1000);
  } while (Date.now() < end);
  assert.fail(label);
}
async function prom(query, base = prometheus, options) {
  return (await json(`${base}/api/v1/query?${new URLSearchParams({query})}`, options)).data.result;
}
async function request(path, options = {}) {
  const { method = 'GET', body, token, headers = {} } = options;
  const res = await fetch(api + '/api/v1' + path, {
    method,
    headers: { ...(body ? {'Content-Type':'application/json'} : {}), ...(token ? {Authorization:`Bearer ${token}`} : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  return { status: res.status, headers: res.headers, body: await res.json() };
}
async function fixtures() {
  const suffix = randomUUID();
  const email = `req6-${suffix}@example.test`;
  const password = `Proof-${randomUUID()}!`;
  const admin = await request('/auth/login', {method:'POST', body:{email:'admin@shop.local', password:'Admin12345'}});
  assert.equal(admin.status, 200);
  const registration = await request('/auth/register', {method:'POST', body: {name:'Req6 fixture',email,password}});
  assert.equal(registration.status, 201);
  const customer = await request('/auth/login', {method:'POST', body:{email,password}});
  assert.equal(customer.status, 200);
  const product = await request('/products', {method:'POST', body:{name:'Req6 '+suffix, price:'10.00', category:'Req6'}, token:admin.body.accessToken});
  assert.equal(product.status, 201);
  const stock = await request(`/products/${product.body.id}/stock`, {method:'PUT', body:{quantity:100}, token:admin.body.accessToken});
  assert.equal(stock.status, 200);
  return { email, password, token: customer.body.accessToken, order: {items:[{productId:product.body.id,quantity:1}]} };
}

const mode = process.argv[2];
const result = { stage: Number(mode), startedAt: now() };
if (mode === '1') {
  const targets = await until(async () => {
    const items = (await json(prometheus + '/api/v1/targets')).data.activeTargets;
    return items.length === 4 && items.every(t => t.health === 'up') && items;
  }, 'Expected 3 API targets and RabbitMQ healthy');
  const counts = {};
  for (let i = 0; i < 24; i++) {
    const response = await request('/products');
    assert.equal(response.status, 200);
    assert(Array.isArray(response.body.items));
    const id = response.headers.get('x-instance-id');
    assert(id);
    counts[id] = (counts[id] ?? 0) + 1;
  }
  assert.equal(Object.keys(counts).length, 3);
  const counters = await until(async () => {
    const items = await prom('sum by (replica) (ecommerce_http_requests_total{status="200"})');
    return items.length === 3 && items;
  }, 'Prometheus missed API counters');
  const histograms = await prom('ecommerce_http_request_duration_seconds_count');
  assert.equal(histograms.length, 3);
  const queue = await prom('rabbitmq_detailed_queue_messages_ready{queue="emails"}');
  assert.equal(queue.length, 1);
  const gatewayBlock = await fetch(api + '/internal/metrics');
  assert.equal(gatewayBlock.status, 404);
  Object.assign(result, {
    targets: targets.map(t => ({job:t.labels.job, target:t.labels.instance, health:t.health})),
    requestCountsSent: counts, scrapedCounters: counters,
    histogramObservationCounts: histograms.map(({metric,value}) => ({replica:metric.replica, samples:Number(value[1])})),
    mainEmailQueue: {ready:Number(queue[0].value[1])}, nginxMetricsStatus:gatewayBlock.status,
  });
} else if (mode === '2') {
  const metadata = await json(grafana + '/api/dashboards/uid/ecommerce-overview', {headers:grafanaHeaders});
  assert.equal(metadata.dashboard.panels.length, 4);
  const proxy = grafana + '/api/datasources/proxy/uid/ecommerce-prometheus';
  const panels = [];
  for (const panel of metadata.dashboard.panels) {
    const queries = [];
    for (const target of panel.targets) {
      const values = await prom(target.expr, proxy, {headers:grafanaHeaders});
      assert(values.length, panel.title);
      queries.push({series:values.map(({metric,value}) => ({replica:metric.replica, queue:metric.queue, value:Number(value[1])}))});
    }
    panels.push({title:panel.title,queries});
  }
  assert(panels[0].queries[0].series.filter(s => s.value > 0).length === 3);
  result.panels = panels;
} else if (mode === '3') {
  async function alert(name) {
    return until(async () => {
      const rules = (await json(prometheus + '/api/v1/rules')).data.groups.flatMap(g => g.rules);
      const firing = rules.find(r => r.name === name && r.state === 'firing');
      if (!firing) return;
      const delivered = (await json(manager + '/api/v2/alerts')).find(a => a.labels.alertname === name && a.status.state === 'active');
      if (delivered) return { name, prometheus: firing.state, alertmanager: delivered.status.state, startsAt: delivered.startsAt, observedAt: now() };
    }, 'Alert did not fire: ' + name);
  }
  const { token, order } = await fixtures();
  const orderRequest = () => request('/orders', {method:'POST', body:order, token});
  const workers = serviceInstances('worker');
  assert.equal(workers.length, 3);
  try {
    docker('stop', '--time', '2', ...workers);
    const responses = [];
    for (let i = 0; i < 8; i++) responses.push((await orderRequest()).status);
    assert(responses.every(s => s === 201));
    result.queue = {...await alert('EmailQueueBacklog'), successfulOrders: responses.length,
      ready: Number((await prom('rabbitmq_detailed_queue_messages_ready{queue="emails"}'))[0].value[1])};
    assert(result.queue.ready >= 5);
  } finally {
    docker('start', ...workers);
  }
  await until(async () => Number((await prom('rabbitmq_detailed_queue_messages_ready{queue="emails"}'))[0]?.value[1]) === 0, 'Queue never drained');
  result.queue.readyAfterWorkerRecovery = 0;

  const warehouse = serviceInstances('warehouse');
  assert.equal(warehouse.length, 1);
  try {
    docker('stop', '--time', '2', warehouse[0]);
    result.errors = {statusCounts:{}};
    for (let round = 0; round < 8; round++) {
      await Promise.all(Array.from({length: 12}, async () => {
        const { status } = await orderRequest();
        assert([503,504].includes(status));
        result.errors.statusCounts[status] = (result.errors.statusCounts[status] ?? 0) + 1;
      }));
      await delay(600);
    }
    Object.assign(result.errors, await alert('HighApiErrorRate'));
  } finally {
    docker('start', warehouse[0]);
  }
  const apis = serviceInstances('api');
  assert.equal(apis.length, 3);
  try {
    docker('stop', '--time', '1', apis[0]);
    result.replica = await alert('ApiReplicaMissing');
    const response = await request('/products');
    assert.equal(response.status, 200);
    result.replica.catalogStatusWhileStopped = response.status;
    result.replica.healthyApiScrapes = Number((await prom('count(up{job="api"} == 1)'))[0].value[1]);
    assert.equal(result.replica.healthyApiScrapes, 2);
  } finally {
    docker('start', apis[0]);
  }
  result.activeAlertsAfterRecovery = await until(async () => {
    const items = (await json(manager + '/api/v2/alerts')).filter(a => a.status.state === 'active');
    return items.length === 0 && [];
  }, 'Alerts never resolved', 150000);
} else if (mode === '4') {
  const { password, token, order, email } = await fixtures();
  const injected = `secret-${randomUUID()}`;
  const response = await request('/orders?proof=' + injected, {
    method:'POST', body:order, token,
    headers:{'x-correlation-id':injected,'x-probe-secret':injected},
  });
  assert.equal(response.status, 201);
  const id = response.headers.get('x-correlation-id');
  assert(typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id) && id !== injected, 'Expected a generated correlation UUID');
  const events = await until(() => {
    const lines = compose('logs', '--no-color', '--no-log-prefix', 'api', 'warehouse', 'worker').split('\n');
    const parsed = lines.flatMap(line => {
      try { return [JSON.parse(line)]; } catch { return []; }
    }).filter(event => event.correlation_id === id);
    const required = [
      ['api','http.request.completed'], ['api','outbox.published'],
      ['warehouse','rpc.completed'], ['worker','email.received'], ['worker','email.sent'],
    ];
    return required.every(([service,event]) => parsed.some(p => p.service === service && p.event === event)) && parsed;
  }, 'Missing correlated JSON records');
  assert(events.some(e => e.service === 'warehouse' && e.rpc === 'ReserveStock' && e.outcome === 'ok'));
  assert(events.some(e => e.event === 'http.request.completed' && e.status === 201));
  const logs = compose('logs', '--no-color', '--no-log-prefix', 'api', 'warehouse', 'worker', 'load-balancer');
  const checked = { registrationPassword:password, bearerToken:token, injectedValue:injected, customerEmail:email };
  for (const [label, value] of Object.entries(checked)) assert(!logs.includes(value), 'Secret canary found: ' + label);
  const mail = await until(async () => {
    const data = await json(local(lab.MAILPIT_PORT) + '/api/v1/messages');
    return data.messages.find(item => item.Subject.includes(response.body.id.slice(0,8)));
  }, 'Confirmation was not received by Mailpit');
  Object.assign(result, {httpStatus:response.status, correlationId:id, mailpitConfirmed:Boolean(mail),
    matchingJsonRecords:events.sort((a,b) => a.timestamp.localeCompare(b.timestamp)),
    secretCanariesAbsent:Object.keys(checked)});
} else {
  assert.fail('Specify a stage from 1 to 4');
}
result.finishedAt = now();
console.log(JSON.stringify(result, null, 2));
