import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const base = process.env.SPLIT_TEST_URL ?? 'http://127.0.0.1:8080';
const url = new URL(base);
assert.ok(
  ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname),
  'Load tests are restricted to a local test instance.',
);
const users = Number(process.env.SPLIT_LOAD_USERS ?? 50),
  seconds = Number(process.env.SPLIT_LOAD_SECONDS ?? 30);
assert.ok(Number.isInteger(users) && users >= 1 && users <= 500 && seconds >= 5 && seconds <= 300);
const run = randomUUID(),
  marker = 'SPLIT_LOAD_TEST:' + run,
  ids = [],
  guests = new Set(),
  measurements = [],
  errors = [];
const require = createRequire(new URL('../backend/package.json', import.meta.url));
const { Client } = require('pg');
const { connectionConfig } = require('../backend/dist/database/database.js');
let tenant;
async function request(path, { method = 'GET', body, cookie, token, measure = true } = {}) {
  const start = performance.now();
  let status = 0;
  try {
    const response = await fetch(base + '/api' + path, {
      method,
      headers: {
        Origin: base,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...(token ? { 'X-Guest-Token': token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
    status = response.status;
    const data = await response.json();
    if (!response.ok) throw Error(`${method} ${path}: HTTP ${status}`);
    return { data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  } finally {
    if (measure)
      measurements.push({
        ms: performance.now() - start,
        status,
        operation: path.replace(/\/[0-9a-f-]{36}/g, '/:id').split('?')[0],
        method,
      });
  }
}
const health = (await request('/health', { measure: false })).data;
assert.equal(health.demo, true, 'This test creates simulated orders and requires DEMO_MODE=true.');
assert.equal(health.backend, 'NestJS');
const admin = (
  await request('/auth/demo', { method: 'POST', body: { slug: 'lumbre', role: 'ADMIN' }, measure: false })
).cookie;
const kitchen = (
  await request('/auth/demo', { method: 'POST', body: { slug: 'lumbre', role: 'KITCHEN' }, measure: false })
).cookie;
const setup = (await request('/staff/data', { cookie: admin, measure: false })).data;
tenant = setup.restaurant.id;
const table = setup.tables.find((t) => t.active),
  product = setup.products.find((p) => p.available);
assert.ok(table && product && setup.restaurant.acceptingOrders);
const started = performance.now(),
  deadline = started + seconds * 1000;
async function customer(index) {
  await sleep((Math.min(5000, seconds * 200) * index) / users);
  const menu = (await request('/public/lumbre/menu?table=' + table.qrToken)).data;
  assert.equal(menu.restaurant.id, tenant);
  const token = (
    await request('/public/lumbre/session', { method: 'POST', body: { qrToken: table.qrToken } })
  ).data.token;
  const key = randomUUID();
  const body = {
    guestName: 'Carga ' + index,
    notes: marker,
    tipPercent: 0,
    requestKey: key,
    items: [{ productId: product.id, quantity: 1 }],
  };
  const order = (await request('/public/lumbre/orders', { method: 'POST', body, token })).data;
  ids.push(order.id);
  if (index % 10 === 0) {
    const retried = (await request('/public/lumbre/orders', { method: 'POST', body, token })).data;
    assert.equal(retried.id, order.id, 'A retry duplicated an order');
  }
  const paid = (
    await request('/public/lumbre/orders/' + order.id + '/demo-payment', {
      method: 'POST',
      body: { success: true },
      token,
    })
  ).data;
  assert.equal(paid.status, 'SENT_TO_BAR');
  while (performance.now() < deadline) {
    const own = (await request('/public/lumbre/orders', { token })).data;
    assert.equal(own.length, 1, 'A guest saw another customer order');
    assert.equal(own[0].id, order.id);
    await sleep(Math.min(5000, Math.max(0, deadline - performance.now())));
  }
}
async function operator(cookie, path, interval) {
  while (performance.now() < deadline) {
    const result = (await request(path, { cookie })).data;
    assert.equal(result.restaurant.id, tenant);
    if (path.endsWith('kitchen')) assert.ok(result.orders.every((o) => o.total === undefined));
    await sleep(Math.min(interval, Math.max(0, deadline - performance.now())));
  }
}
let report;
try {
  const results = await Promise.allSettled([
    ...Array.from({ length: users }, (_, i) => customer(i)),
    operator(admin, '/staff/data', 15000),
    operator(kitchen, '/staff/kitchen', 5000),
  ]);
  for (const result of results) if (result.status === 'rejected') errors.push(String(result.reason));
  const elapsed = (performance.now() - started) / 1000,
    sorted = measurements.map((m) => m.ms).sort((a, b) => a - b);
  const percentile = (p) =>
    Math.round((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0) * 100) / 100;
  const failures = measurements.filter((m) => m.status < 200 || m.status >= 300).length;
  const p95 = percentile(0.95),
    maxP95 = Number(process.env.SPLIT_LOAD_P95_MS ?? 500);
  report = {
    timestamp: new Date().toISOString(),
    run,
    target: base,
    scenario:
      'Local demo: ramped guests, one order + simulated payment each, 5-second order/kitchen reads, 15-second administration reads',
    users,
    operators: 2,
    requestedSeconds: seconds,
    elapsedSeconds: Math.round(elapsed * 100) / 100,
    requests: measurements.length,
    requestsPerSecond: Math.round((measurements.length / elapsed) * 100) / 100,
    createdOrders: ids.length,
    httpFailures: failures,
    assertionErrors: errors,
    p50Ms: percentile(0.5),
    p95Ms: p95,
    p99Ms: percentile(0.99),
    threshold: { p95Ms: maxP95, httpFailures: 0 },
    passed: errors.length === 0 && failures === 0 && p95 <= maxP95,
    limitations:
      'Same computer for client, API and PostgreSQL. No real provider latency, production network, long-duration soak or hardware capacity guarantee.',
  };
} finally {
  // Remove only this run's tagged demo fixtures. Never touch other orders or existing guests.
  const client = new Client(connectionConfig(true));
  await client.connect();
  try {
    const [restaurant] = (await client.query('select slug from restaurants where id=$1', [tenant])).rows;
    assert.equal(restaurant.slug, 'lumbre');
    await client.query('BEGIN');
    const fixtures = (
      await client.query('select id,guest_id from orders where tenant_id=$1 and notes=$2', [tenant, marker])
    ).rows;
    const orderIds = fixtures.map((o) => o.id);
    for (const o of fixtures) guests.add(o.guest_id);
    for (const tableName of ['order_events', 'order_items'])
      await client.query(`delete from ${tableName} where tenant_id=$1 and order_id=ANY($2::uuid[])`, [
        tenant,
        orderIds,
      ]);
    await client.query('delete from orders where tenant_id=$1 and id=ANY($2::uuid[]) and notes=$3', [
      tenant,
      orderIds,
      marker,
    ]);
    await client.query(
      'delete from guest_sessions g where g.tenant_id=$1 and g.id=ANY($2::uuid[]) and not exists(select 1 from orders o where o.guest_id=g.id)',
      [tenant, [...guests]],
    );
    await client.query('COMMIT');
    if (report) report.cleanedOrders = orderIds.length;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
  await request('/auth/logout', { method: 'POST', body: {}, cookie: admin, measure: false });
  await request('/auth/logout', { method: 'POST', body: {}, cookie: kitchen, measure: false });
}
await mkdir('tmp', { recursive: true });
const file = `tmp/load-${users}-${run}.json`;
await writeFile(file, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ...report, evidence: file }, null, 2));
if (!report.passed) process.exitCode = 1;
