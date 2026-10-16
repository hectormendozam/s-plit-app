require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHmac } = require('node:crypto');
const { Client } = require('pg');
const { Test } = require('@nestjs/testing');
const tenant = randomUUID(),
  other = randomUUID();
Object.assign(process.env, {
  DEMO_MODE: 'false',
  PUBLIC_ORIGIN: 'https://split.test',
  ALLOWED_ORIGINS: 'https://split.test',
  COOKIE_SECURE: 'true',
  PAYMENTS_ENABLED: 'true',
  PAYMENTS_LIVE: 'false',
  PAYMENT_WORKER_ENABLED: 'false',
  STRIPE_SECRET_KEY: 'sk_test_fixture',
  STRIPE_ACCOUNT_ID: 'acct_platform',
  STRIPE_WEBHOOK_SECRET: 'fixture-platform-secret',
  STRIPE_CONNECT_WEBHOOK_SECRET: 'fixture-connect-secret',
  MP_ACCESS_TOKEN: 'fixture-token',
  MP_USER_ID: '100',
  MP_WEBHOOK_SECRET: 'fixture-mp-secret',
  RESTAURANT_PAYMENT_ACCOUNTS: JSON.stringify({
    [tenant]: {
      stripeAccount: 'acct_restaurant',
      mercadoPagoToken: 'fixture-restaurant-token',
      mercadoPagoUser: '200',
      mercadoPagoWebhookSecret: 'fixture-mp-restaurant-secret',
    },
  }),
});
const { AppModule } = require('../dist/app.module');
const { Database, connectionConfig } = require('../dist/database/database');
const { Checkout } = require('../dist/payments/checkout.service');
const { Gateway } = require('../dist/payments/gateway');
const { PaymentRepository } = require('../dist/payments/payment.repository');
const { Webhooks } = require('../dist/payments/webhooks.service');
const { PaymentWorker } = require('../dist/payments/payment.worker');
const { Settlement } = require('../dist/payments/settlement.service');
const { Entitlements } = require('../dist/billing/entitlements');
const { Billing } = require('../dist/billing/billing.service');
const { Guests } = require('../dist/orders/guests.service');
const { Orders } = require('../dist/orders/orders.service');
const { OrderRepository } = require('../dist/orders/orders.repository');
const { OrdersQuery } = require('../dist/orders/orders.dto');

test('PostgreSQL migration, tenant isolation, batching and durable payment processing', async (t) => {
  let db,
    failNetwork = false,
    ambiguousMP = false,
    creationCalls = 0,
    mpCalls = 0,
    mpPayment;
  let releaseStripe;
  const sessions = new Map();
  const gateway = {
    async stripe(path, merchant, form, key) {
      assert.equal(db.inTransaction(), false, 'Provider requests must release the database connection');
      if (failNetwork) throw new Error('Simulated provider outage');
      if (path === '/account') return { id: merchant.account, charges_enabled: true };
      if (path === '/checkout/sessions') {
        creationCalls++;
        assert.equal(key, 'split-' + form.client_reference_id);
        if (releaseStripe) await releaseStripe;
        const id = 'cs_test_' + form.client_reference_id.replaceAll('-', '');
        const result = {
          id,
          url: 'https://checkout.stripe.com/c/pay/' + id,
          client_reference_id: form.client_reference_id,
          metadata: { attempt_id: form.client_reference_id },
          amount_total: Number(form['line_items[0][price_data][unit_amount]']),
          currency: 'mxn',
          payment_status: 'paid',
          payment_intent: 'pi_' + id,
          livemode: false,
        };
        sessions.set(id, result);
        return result;
      }
      return sessions.get(path.split('/').at(-1));
    },
    async mercado(path, merchant, body, key) {
      assert.equal(db.inTransaction(), false);
      if (path === '/users/me') return { id: merchant.account, site_id: 'MLM' };
      if (path === '/checkout/preferences') {
        mpCalls++;
        assert.equal(key, 'split-' + body.external_reference);
        if (ambiguousMP) throw new Error('Response lost after provider accepted request');
        return {
          id: 'pref_' + randomUUID(),
          collector_id: merchant.account,
          sandbox_init_point: 'https://sandbox.mercadopago.com.mx/checkout/pay?pref_id=fixture',
        };
      }
      return mpPayment;
    },
  };
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Gateway)
    .useValue(gateway)
    .compile();
  await module.init();
  db = module.get(Database);
  const checkout = module.get(Checkout),
    repo = module.get(PaymentRepository),
    hooks = module.get(Webhooks),
    worker = module.get(PaymentWorker),
    entitlements = module.get(Entitlements),
    guests = module.get(Guests),
    orders = module.get(Orders),
    orderRepo = module.get(OrderRepository);
  const owner = new Client(connectionConfig(true));
  await owner.connect();
  const fixtures = [tenant, other];
  const slug = 'test-nest-' + tenant.slice(0, 8);
  const attempt = (id) => db.transaction(tenant, () => repo.attempt(id));
  const paidUntil = async () =>
    db.transaction(tenant, async () =>
      (
        await db.query('select paid_until from billing_accounts where tenant_id=$1', [tenant])
      )[0].paid_until?.toISOString(),
    );
  const stripeEvent = (session, id = 'evt_' + randomUUID(), connected = false) => {
    const event = {
      id,
      type: 'checkout.session.completed',
      livemode: false,
      data: { object: session },
      ...(connected ? { account: 'acct_restaurant' } : {}),
    };
    const body = Buffer.from(JSON.stringify(event)),
      time = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', connected ? 'fixture-connect-secret' : 'fixture-platform-secret')
      .update(time + '.')
      .update(body)
      .digest('hex');
    return { body, signature: `t=${time},v1=${signature}` };
  };
  const sendStripe = async (event) => hooks.stripe(event.body, event.signature);
  const sendMP = async (id, dataId = '123') => {
    const time = String(Date.now()),
      secret = mpPayment.collector_id === '200' ? 'fixture-mp-restaurant-secret' : 'fixture-mp-secret';
    const signature = createHmac('sha256', secret)
      .update(`id:${dataId};request-id:req_test;ts:${time};`)
      .digest('hex');
    return hooks.mercado(id, dataId, 'req_test', `ts=${time},v1=${signature}`);
  };
  try {
    for (const tid of fixtures)
      await db.transaction(tid, async () => {
        await db.query("insert into restaurants(id,slug,name,tagline) values($1,$2,'Nest test','Test')", [
          tid,
          tid === tenant ? slug : 'test-nest-' + tid.slice(0, 8),
        ]);
        await db.query("insert into billing_accounts(tenant_id,terms_version) values($1,'fixture')", [tid]);
      });
    await t.test('Existing schema and RLS reject an absent tenant and a context switch', async () => {
      const [role] = await db.query('select rolsuper,rolbypassrls from pg_roles where rolname=current_user');
      assert.equal(role.rolsuper, false);
      assert.equal(role.rolbypassrls, false);
      assert.deepEqual(await db.query('select * from billing_accounts'), []);
      await assert.rejects(
        db.transaction(tenant, () => db.transaction(other, async () => true)),
        /Cross-tenant/,
      );
      const contexts = await Promise.all(
        Array.from({ length: 30 }, (_, i) =>
          db.transaction(i % 2 ? tenant : other, async () =>
            (await db.query('select tenant_id from billing_accounts')).map((r) => r.tenant_id),
          ),
        ),
      );
      contexts.forEach((ids, i) => assert.deepEqual(ids, [i % 2 ? tenant : other]));
      assert.deepEqual(
        await db.query('select * from billing_accounts'),
        [],
        'Pooled connections must not retain context',
      );
      const [migrations] = await owner
        .query('select count(*)::int as n from split_schema_migrations')
        .then((r) => r.rows);
      assert.ok(migrations.n >= 3);
    });
    let first, session, event;
    await t.test(
      'Initial payment is 10,000 MXN and concurrent checkout claims cannot duplicate creation',
      async () => {
        assert.equal(await entitlements.active(tenant), false);
        let release;
        releaseStripe = new Promise((r) => {
          release = r;
        });
        const opening = checkout.open(tenant, 'stripe');
        while (!creationCalls) await new Promise((r) => setTimeout(r, 10));
        await assert.rejects(checkout.open(tenant, 'stripe'), (e) => e.getStatus() === 409);
        await db.query('select 1');
        assert.ok(db.pool.idleCount > 0);
        release();
        first = await opening;
        releaseStripe = undefined;
        const p = await attempt(first.attemptId);
        assert.equal(p.amount, 1000000);
        assert.equal(p.merchant, 'acct_platform');
        assert.deepEqual(await checkout.open(tenant, 'stripe'), first);
        assert.equal(creationCalls, 1);
        await assert.rejects(checkout.open(tenant, 'mercadopago'));
        session = sessions.get(p.provider_id);
        event = stripeEvent(session);
      },
    );
    await t.test('Signatures, amounts, currencies and replay cannot activate an account', async () => {
      await assert.rejects(hooks.stripe(event.body, 't=1,v1=invalid'));
      assert.equal(await entitlements.active(tenant), false);
      await sendStripe(event);
      assert.equal(await entitlements.active(tenant), false, 'Receipt only persists a job');
      session.amount_total = 1;
      await worker.drain();
      assert.equal(await entitlements.active(tenant), false);
      session.amount_total = 1000000;
      session.currency = 'usd';
      await owner.query('update webhook_inbox set available_at=now() where tenant_id=$1', [tenant]);
      await worker.drain();
      assert.equal(await entitlements.active(tenant), false);
      session.currency = 'mxn';
      failNetwork = true;
      await owner.query('update webhook_inbox set available_at=now() where tenant_id=$1', [tenant]);
      await worker.drain();
      assert.equal(await entitlements.active(tenant), false);
      failNetwork = false;
      await owner.query('update webhook_inbox set available_at=now() where tenant_id=$1', [tenant]);
      await worker.drain();
      assert.equal(await entitlements.active(tenant), true);
      const until = await paidUntil();
      await sendStripe(event);
      await sendStripe(stripeEvent(session));
      await worker.drain();
      assert.equal(await paidUntil(), until);
      assert.equal((await attempt(first.attemptId)).status, 'PAID');
      await assert.rejects(checkout.open(tenant, 'stripe'));
    });
    await t.test(
      'Monthly renewal is 1,500 MXN and an ambiguous Mercado Pago call blocks a second charge',
      async () => {
        await db.transaction(tenant, () =>
          db.query("update billing_accounts set paid_until=now()+interval '2 days' where tenant_id=$1", [
            tenant,
          ]),
        );
        ambiguousMP = true;
        await assert.rejects(checkout.open(tenant, 'mercadopago'));
        const [renewal] = await db.transaction(tenant, () =>
          db.query("select * from payment_attempts where purpose='SAAS_RENEWAL'"),
        );
        assert.equal(renewal.amount, 150000);
        assert.equal(renewal.status, 'REVIEW');
        await assert.rejects(checkout.open(tenant, 'mercadopago'));
        assert.equal(mpCalls, 1);
        await assert.rejects(
          checkout.open(tenant, 'stripe'),
          'Must not switch providers after an ambiguous response',
        );
        ambiguousMP = false;
        mpPayment = {
          id: '123',
          external_reference: renewal.id,
          live_mode: false,
          status: 'approved',
          transaction_amount: 1500,
          currency_id: 'MXN',
          collector_id: '100',
        };
        await sendMP(renewal.id);
        await worker.drain();
        assert.equal((await attempt(renewal.id)).status, 'PAID');
        const until = await paidUntil();
        await sendMP(renewal.id);
        await worker.drain();
        assert.equal(await paidUntil(), until);
      },
    );
    let product, table, qr, value, order;
    await t.test(
      'Diner payment uses the restaurant account and cannot extend the SaaS subscription',
      async () => {
        product = randomUUID();
        table = randomUUID();
        qr = randomUUID();
        await db.transaction(tenant, async () => {
          await db.query("insert into products values($1,$2,'Meal','Test','Test',18500,'tacos',true,false)", [
            product,
            tenant,
          ]);
          await db.query('insert into dining_tables values($1,$2,1,2,$3,true)', [table, tenant, qr]);
        });
        value = (await guests.session(slug, qr)).token;
        order = await orders.checkout(slug, value, {
          guestName: 'Fixture',
          notes: '',
          tipPercent: 10,
          items: [{ productId: product, quantity: 1 }],
          requestKey: randomUUID(),
        });
        const otherGuest = (await guests.session(slug, qr)).token;
        await assert.rejects(checkout.open(tenant, 'stripe', order.id, otherGuest));
        const opened = await checkout.open(tenant, 'stripe', order.id, value),
          p = await attempt(opened.attemptId);
        assert.equal(p.amount, 20350);
        assert.equal(p.merchant, 'acct_restaurant');
        const connectedEvent = stripeEvent(sessions.get(p.provider_id), 'evt_diner_' + randomUUID(), true);
        await assert.rejects(hooks.stripe(connectedEvent.body, event.signature));
        const until = await paidUntil();
        await sendStripe(connectedEvent);
        await worker.drain();
        assert.equal((await orders.guestOrders(slug, value))[0].status, 'SENT_TO_BAR');
        assert.equal(await paidUntil(), until);
        await assert.rejects(db.transaction(other, () => orderRepo.one(order.id)));
      },
    );
    await t.test('A crashed worker lease can be reclaimed and duplicate delivery is idempotent', async () => {
      const p = await attempt(first.attemptId);
      const duplicate = stripeEvent(sessions.get(p.provider_id));
      await sendStripe(duplicate);
      const oldClaim = await repo.claim();
      assert.ok(oldClaim);
      await owner.query("update webhook_inbox set lease_until=now()-interval '1 second' where id=$1", [
        oldClaim.id,
      ]);
      const newClaim = await repo.claim();
      assert.equal(oldClaim.id, newClaim.id);
      assert.notEqual(oldClaim.claim_token, newClaim.claim_token);
      await repo.finish(oldClaim);
      const [state] = (await owner.query('select status from webhook_inbox where id=$1', [newClaim.id])).rows;
      assert.equal(state.status, 'PROCESSING');
      await module.get(Settlement).process(newClaim);
      await repo.finish(newClaim);
    });
    await t.test(
      'Pagination and statistics include more than 200 orders using a constant query count',
      async () => {
        const [guest] = await db.transaction(tenant, () =>
          db.query('select id from guest_sessions where table_id=$1 limit 1', [table]),
        );
        await db.transaction(tenant, () =>
          db.query(
            `insert into orders(id,tenant_id,guest_id,table_id,guest_name,notes,status,payment_status,subtotal,tip,total,request_key,request_hash)
        select gen_random_uuid(),$1,$2,$3,'bulk-fixture','','COMPLETED','PAID',1000,0,1000,gen_random_uuid(),'fixture' from generate_series(1,220)`,
            [tenant, guest.id, table],
          ),
        );
        const before = db.metrics.queries;
        const data = await orders.staffData({
          id: randomUUID(),
          tenantId: tenant,
          role: 'ADMIN',
          name: 'Fixture',
          slug,
        });
        assert.equal(data.orders.length, 200);
        assert.equal(data.summary.paidOrders, 221);
        assert.equal(data.summary.revenue, 220000 + 20350);
        assert.equal(data.pagination.hasMore, true);
        assert.ok(
          db.metrics.queries - before <= 15,
          `Queries grew with number of orders: ${db.metrics.queries - before}`,
        );
        const page = await db.transaction(tenant, () =>
          orderRepo.page(Object.assign(new OrdersQuery(), { page: 5, limit: 50 })),
        );
        assert.equal(page.items.length, 21);
        assert.equal(page.total, 221);
        const injection = await db.transaction(tenant, () =>
          orderRepo.page(Object.assign(new OrdersQuery(), { search: "' OR 1=1 --" })),
        );
        assert.equal(injection.total, 0);
      },
    );
    await t.test('A registered account remains inactive without a verified payment', async () => {
      const id = await module
        .get(Billing)
        .register({
          name: 'Fixture signup',
          slug: 'test-nest-' + randomUUID().slice(0, 8),
          email: 'fixture@example.invalid',
          password: 'Fixture-password-only-2026',
          acceptedTerms: true,
        });
      fixtures.push(id);
      assert.equal(await entitlements.active(id), false);
    });
  } finally {
    await module.close();
    for (const tid of fixtures) {
      const [row] = (await owner.query('select slug from restaurants where id=$1', [tid])).rows;
      if (!row) continue;
      assert.ok(row.slug.startsWith('test-nest-'));
      await owner.query('BEGIN');
      try {
        for (const table of [
          'webhook_inbox',
          'payment_events',
          'payment_attempts',
          'payment_routes',
          'billing_accounts',
          'order_events',
          'order_items',
          'orders',
          'guest_sessions',
          'dining_tables',
          'products',
        ])
          await owner.query(`delete from ${table} where tenant_id=$1`, [tid]);
        await owner.query(
          'delete from staff_sessions where staff_id in (select id from staff_accounts where tenant_id=$1)',
          [tid],
        );
        await owner.query('delete from staff_accounts where tenant_id=$1', [tid]);
        await owner.query('delete from restaurants where id=$1', [tid]);
        await owner.query('COMMIT');
      } catch (error) {
        await owner.query('ROLLBACK');
        throw error;
      }
    }
    await owner.end();
  }
});
