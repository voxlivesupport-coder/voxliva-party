'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const r = require('../server/services/walletRules');

test('exchange table matches HTML (1000 beans -> 330 diamonds)', () => {
  assert.deepEqual(r.exchangeFor(1000), { beans: 1000, diamonds: 330 });
  assert.deepEqual(r.exchangeFor(1000000000), { beans: 1000000000, diamonds: 330000000 });
});
test('exchange rejects arbitrary amounts', () => {
  assert.throws(() => r.exchangeFor(1234), (e) => e.code === 'bad_exchange_amount');
  assert.throws(() => r.exchangeFor(-1000), (e) => e.code === 'bad_exchange_amount');
  assert.throws(() => r.exchangeFor('abc'), (e) => e.code === 'bad_exchange_amount');
});
test('idempotency key validation', () => {
  assert.equal(r.validateIdempotencyKey('abcd1234'), 'abcd1234');
  for (const bad of ['', 'short', 'has space here', 'x'.repeat(81), null, 123]) {
    assert.throws(() => r.validateIdempotencyKey(bad), (e) => e.code === 'bad_idempotency_key');
  }
});
test('quantity validation', () => {
  assert.equal(r.validateQuantity('5'), 5);
  for (const bad of [0, -1, 1.5, 10000, 'x', null]) assert.throws(() => r.validateQuantity(bad), (e) => e.code === 'bad_quantity');
});
test('gift total multiplies exactly and rejects overflow', () => {
  assert.equal(r.giftTotal(100, 3), 300);
  assert.throws(() => r.giftTotal(Number.MAX_SAFE_INTEGER, 9999), (e) => e.code === 'bad_amount');
});
test('splitEvenly keeps the exact total', () => {
  assert.deepEqual(r.splitEvenly(100, 3), [34, 33, 33]); assert.deepEqual(r.splitEvenly(10, 1), [10]); assert.deepEqual(r.splitEvenly(2, 4), [1, 1, 0, 0]);
  for (const [t, n] of [[500000, 7], [99, 8], [0, 3]]) assert.equal(r.splitEvenly(t, n).reduce((a, b) => a + b, 0), t);
  assert.throws(() => r.splitEvenly(-1, 2)); assert.throws(() => r.splitEvenly(5, 0));
});
