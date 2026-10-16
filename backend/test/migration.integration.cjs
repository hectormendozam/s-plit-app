const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Client } = require('pg');
const { connectionConfig, Database } = require('../dist/database/database');
const { migrate } = require('../dist/database/migrate');
const { seed } = require('../dist/database/seed');
const { Config } = require('../dist/common/config');

test('Fresh database migrates and seeds twice without losing data', async () => {
  const ownerConfig = connectionConfig(true);
  assert.ok(['127.0.0.1', 'localhost'].includes(ownerConfig.host), 'Local test database only');
  const name = 'split_test_' + randomUUID().replaceAll('-', '');
  assert.match(name, /^split_test_[a-f0-9]{32}$/);
  const owner = new Client({ ...ownerConfig, database: 'postgres' });
  const previous = { DATABASE_URL: process.env.DATABASE_URL, DEMO_MODE: process.env.DEMO_MODE };
  let created = false;
  let db;
  await owner.connect();
  try {
    // This generated identifier is independent of user input and is checked above.
    await owner.query(`create database "${name}"`);
    created = true;
    process.env.DATABASE_URL = `postgresql://${ownerConfig.host}:${ownerConfig.port}/${name}`;
    process.env.DEMO_MODE = 'true';
    await migrate();
    await seed();
    db = new Database(new Config());
    await db.onModuleInit();
    const before = await db.query('select id, slug from restaurants order by slug');
    assert.equal(before.length, 2);
    const counts = () =>
      db.transaction(before[0].id, () => db.query('select count(*)::int as n from orders'));
    assert.equal((await counts())[0].n, 12);
    await migrate();
    await seed();
    assert.deepEqual(await db.query('select id, slug from restaurants order by slug'), before);
    assert.equal((await counts())[0].n, 12);
    assert.equal(
      (await db.query('select * from orders')).length,
      0,
      'RLS denies reads without tenant context',
    );
  } finally {
    await db?.onApplicationShutdown();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    // Drop only the disposable database successfully created by this test.
    if (created) await owner.query(`drop database "${name}"`);
    await owner.end();
  }
});
