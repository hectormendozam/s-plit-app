require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { Safety } = require('../dist/common/safety');
const { AccessGuard } = require('../dist/identity/access');

test('Rate limit is shared by replicas and forged forwarded IPs cannot bypass it', async () => {
  const windows = new Map();
  const db = {
    async query(_sql, [key]) {
      const count = (windows.get(key) ?? 0) + 1;
      windows.set(key, count);
      return [{ count }];
    },
  };
  const makeServer = async () => {
    const app = express();
    app.set('trust proxy', false);
    const safety = new Safety({ origins: new Set(['https://split.test']) }, db);
    app.use((req, res, next) => void safety.use(req, res, next));
    app.post('/api/auth/login', (_req, res) => res.json({ ok: true }));
    const server = await new Promise((resolve) => {
      const server = app.listen(0, '127.0.0.1', () => resolve(server));
    });
    return server;
  };
  const servers = await Promise.all([makeServer(), makeServer()]);
  try {
    for (let i = 0; i <= 20; i++) {
      const server = servers[i % 2];
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
        method: 'POST',
        headers: {
          Origin: 'https://split.test',
          'Content-Type': 'application/json',
          'X-Forwarded-For': `192.0.2.${i}`,
        },
        body: '{}',
      });
      assert.equal(response.status, i === 20 ? 429 : 200);
      if (i === 20) assert.equal(response.headers.get('Retry-After'), '60');
      await response.text();
    }
    assert.equal(windows.size, 1);
  } finally {
    await Promise.all(
      servers.map(
        (server) =>
          new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
      ),
    );
  }
});

test('Undeclared routes deny access and kitchen cannot use an administrator route', async () => {
  let policy;
  let identityCalls = 0;
  const request = {};
  const guard = new AccessGuard(
    { getAllAndOverride: () => policy },
    {
      identify: async () => {
        identityCalls++;
        return { role: 'KITCHEN' };
      },
    },
    {
      requireActive: () => {
        throw Error('Should not reach active check');
      },
    },
  );
  const context = { getHandler() {}, getClass() {}, switchToHttp: () => ({ getRequest: () => request }) };
  await assert.rejects(guard.canActivate(context), (error) => error.getStatus() === 403);
  assert.equal(identityCalls, 0);
  policy = { admin: true, active: true };
  await assert.rejects(guard.canActivate(context), (error) => error.getStatus() === 403);
  policy = { public: true };
  assert.equal(await guard.canActivate(context), true);
});
