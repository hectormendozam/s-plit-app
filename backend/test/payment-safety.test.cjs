const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { stripeSignature, mercadoSignature } = require('../dist/payments/signatures');
const { safeCheckout, Gateway } = require('../dist/payments/gateway');
const { cents } = require('../dist/payments/settlement.service');
const { canTransition, fingerprint } = require('../dist/orders/orders.service');
const hmac = (value, secret = 'fixture-secret') => createHmac('sha256', secret).update(value).digest('hex');

test('Stripe validates raw bytes, replay window and multiple rotation signatures', () => {
  const body = Buffer.from('{"amount":1000000}'),
    time = String(Math.floor(Date.now() / 1000));
  const header = `t=${time},v1=${'0'.repeat(64)},v1=${hmac(time + '.' + body)}`;
  stripeSignature(header, body, 'fixture-secret');
  assert.throws(() => stripeSignature(header, Buffer.from('{"amount":1}'), 'fixture-secret'));
  assert.throws(() => stripeSignature(header, body, 'another-account-secret'));
  assert.throws(() => stripeSignature(`t=1,v1=${hmac('1.' + body)}`, body, 'fixture-secret'));
  assert.throws(() => stripeSignature(header + `,t=${time}`, body, 'fixture-secret'));
});
test('Mercado Pago binds payment id, request id and timestamp to its merchant', () => {
  const time = String(Date.now()),
    header = `ts=${time},v1=${hmac(`id:123;request-id:req_test;ts:${time};`)}`;
  mercadoSignature(header, 'req_test', '123', 'fixture-secret');
  assert.throws(() => mercadoSignature(header, 'req_test', '124', 'fixture-secret'));
  assert.throws(() => mercadoSignature(header, 'injected;ts:1', '123', 'fixture-secret'));
  assert.throws(() => mercadoSignature(header, 'req_test', '123', 'another-account-secret'));
});
test('Checkout redirects allow only exact HTTPS provider hosts', () => {
  assert.equal(
    safeCheckout('https://checkout.stripe.com/c/pay/cs_test_one', 'stripe'),
    'https://checkout.stripe.com/c/pay/cs_test_one',
  );
  for (const url of [
    'http://checkout.stripe.com/pay',
    'https://checkout.stripe.com.evil.invalid',
    'https://user@checkout.stripe.com',
    'https://checkout.stripe.com:8443/pay',
    'javascript:alert(1)',
  ])
    assert.throws(() => safeCheckout(url, 'stripe'));
  assert.throws(() => safeCheckout('https://checkout.stripe.com', 'mercadopago'));
});
test('Decimal money does not acquire floating-point rounding errors', () => {
  assert.equal(cents(19.9), 1990);
  assert.equal(cents('10000.00'), 1000000);
  assert.equal(cents('0.01'), 1);
  for (const amount of [-1, '1.001', Infinity, '1e5', 'abc']) assert.throws(() => cents(amount));
});
test('Kitchen transitions and the existing Java idempotency fingerprint remain compatible', () => {
  assert.equal(canTransition('PAYMENT_PENDING', 'PREPARING'), false);
  assert.equal(canTransition('SENT_TO_BAR', 'PREPARING'), true);
  assert.equal(canTransition('READY', 'COMPLETED'), true);
  assert.equal(canTransition('COMPLETED', 'READY'), false);
  const input = {
    guestName: '  Ada ',
    notes: '',
    tipPercent: 10,
    items: [
      { productId: 'b', quantity: 1 },
      { productId: 'a', quantity: 2 },
    ],
  };
  const expected = require('node:crypto').createHash('sha256').update('Ada||10|[a:2, b:1]').digest('hex');
  assert.equal(fingerprint(input), expected);
  assert.equal(fingerprint({ ...input, items: [...input.items].reverse() }), expected);
});
test('Provider I/O is rejected inside a database transaction', async () => {
  const gateway = new Gateway({ inTransaction: () => true });
  await assert.rejects(
    gateway.stripe('/account', { token: 'never-sent', account: 'acct_test', connected: false }),
    /cannot run inside/,
  );
});
