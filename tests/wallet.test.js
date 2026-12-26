'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWalletService } = require('../server/services/walletService');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');

const GIFTS = [{ id: 'lips', name: 'Lips', diamond_cost: 100, bean_reward: 100, active: true }, { id: 'off', name: 'Off', diamond_cost: 5, bean_reward: 5, active: false }];
function setup() {
  const store = createMemoryWalletStore({ users: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4, banned: true }], gifts: GIFTS });
  return { store, svc: createWalletService({ store }) };
}
const code = (c) => (e) => e.code === c;
const bal = (s, id) => s.getBalance(id);

test('new wallets start at zero (no fake balances)', async () => { const { svc } = setup(); assert.deepEqual(await svc.getBalance(1), { diamonds: 0, beans: 0 }); });

test('gift: sender charged, receiver credited beans, ledger rows written', async () => {
  const { svc, store } = setup(); store.seed(1, { diamonds: 1000 });
  const r = await svc.sendGift({ senderId: 1, receiverIds: [2], giftId: 'lips', quantity: 3, idempotencyKey: 'key-0001' });
  assert.equal(r.diamondsSpent, 300);
  assert.deepEqual(await bal(store, 1), { diamonds: 700, beans: 0 });
  assert.deepEqual(await bal(store, 2), { diamonds: 0, beans: 300 });
  const h = await svc.history(1); assert.equal(h[0].kind, 'gift_sent'); assert.equal(h[0].delta, -300);
  assert.ok(store._state().ledger.every((entry) => typeof entry.idempotency_key === 'string' && entry.idempotency_key.length >= 8), 'sender and receiver ledger rows must both be idempotent');
});
test('gift: insufficient balance rejected, nothing changes', async () => {
  const { svc, store } = setup(); store.seed(1, { diamonds: 50 });
  await assert.rejects(svc.sendGift({ senderId: 1, receiverIds: [2], giftId: 'lips', quantity: 1, idempotencyKey: 'key-0002' }), code('insufficient_balance'));
  assert.deepEqual(await bal(store, 1), { diamonds: 50, beans: 0 });
  assert.equal((await bal(store, 2)).beans, 0);
  assert.equal(store._state().giftTx.length, 0);
});
test('gift: duplicate request (same key) does not charge twice', async () => {
  const { svc, store } = setup(); store.seed(1, { diamonds: 1000 });
  const a = await svc.sendGift({ senderId: 1, receiverIds: [2], giftId: 'lips', quantity: 1, idempotencyKey: 'dup-key-01' });
  const b = await svc.sendGift({ senderId: 1, receiverIds: [2], giftId: 'lips', quantity: 1, idempotencyKey: 'dup-key-01' });
  assert.equal(a.replayed, false); assert.equal(b.replayed, true);
  assert.equal((await bal(store, 1)).diamonds, 900); assert.equal((await bal(store, 2)).beans, 100);
});
test('gift: 20 concurrent requests with balance for 5 -> exactly 5 succeed, never negative', async () => {
  const { svc, store } = setup(); store.seed(1, { diamonds: 500 });
  const res = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => svc.sendGift({ senderId: 1, receiverIds: [2], giftId: 'lips', quantity: 1, idempotencyKey: 'race-key-' + i })));
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 5);
  assert.ok(res.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'insufficient_balance'));
  assert.deepEqual(await bal(store, 1), { diamonds: 0, beans: 0 }); assert.equal((await bal(store, 2)).beans, 500);
});
test('gift: same key fired concurrently charges once', async () => {
  const { svc, store } = setup(); store.seed(1, { diamonds: 1000 });
  const res = await Promise.all(Array.from({ length: 10 }, () => svc.sendGift({ senderId: 1, receiverIds: [2], giftId: 'lips', quantity: 1, idempotencyKey: 'same-key-1' })));
  assert.equal(res.filter((r) => !r.replayed).length, 1);
  assert.equal((await bal(store, 1)).diamonds, 900);
});
test('gift: validation (self, banned/unknown receiver, inactive/unknown gift, quantity, key)', async () => {
  const { svc, store } = setup(); store.seed(1, { diamonds: 1000 });
  const g = (o) => svc.sendGift({ senderId: 1, receiverIds: [2], giftId: 'lips', quantity: 1, idempotencyKey: 'valid-key-1', ...o });
  await assert.rejects(g({ receiverIds: [4] }), code('receiver_invalid'));
  await assert.rejects(g({ receiverIds: [99] }), code('receiver_invalid'));
  await assert.rejects(g({ giftId: 'off' }), code('gift_not_found'));
  await assert.rejects(g({ giftId: 'nope' }), code('gift_not_found'));
  await assert.rejects(g({ quantity: 0 }), code('bad_quantity'));
  await assert.rejects(g({ idempotencyKey: 'x' }), code('bad_idempotency_key'));
  await assert.rejects(g({ receiverIds: [] }), code('no_receivers'));
  assert.equal((await bal(store, 1)).diamonds, 1000);
});
test('gift to several receivers is one atomic charge; failure rolls back all', async () => {
  const { svc, store } = setup(); store.seed(1, { diamonds: 250 });
  await assert.rejects(svc.sendGift({ senderId: 1, receiverIds: [2, 3, 4], giftId: 'lips', quantity: 1, idempotencyKey: 'multi-key-1' }), code('receiver_invalid'));
  assert.equal((await bal(store, 1)).diamonds, 250);
  await assert.rejects(svc.sendGift({ senderId: 1, receiverIds: [2, 3, 3], giftId: 'lips', quantity: 3, idempotencyKey: 'multi-key-2' }), code('insufficient_balance')); // 100 x 3 = 300 > 250
  assert.equal((await bal(store, 1)).diamonds, 250); assert.equal(store._state().giftTx.length, 0); assert.equal((await bal(store, 2)).beans, 0);
  const ok = await svc.sendGift({ senderId: 1, receiverIds: [2, 3], giftId: 'lips', quantity: 1, idempotencyKey: 'multi-key-3' });
  assert.equal(ok.diamondsSpent, 100);                       // price x qty charged ONCE, split between receivers
  assert.equal((await bal(store, 1)).diamonds, 150); assert.equal((await bal(store, 2)).beans + (await bal(store, 3)).beans, 100);
});
test('exchange: beans -> diamonds, idempotent, insufficient rejected', async () => {
  const { svc, store } = setup(); store.seed(1, { beans: 1500 });
  const a = await svc.exchangeBeans(1, 1000, 'exch-key-01');
  assert.deepEqual(a.balance, { diamonds: 330, beans: 500 });
  const b = await svc.exchangeBeans(1, 1000, 'exch-key-01'); assert.equal(b.replayed, true);
  assert.deepEqual(await bal(store, 1), { diamonds: 330, beans: 500 });
  await assert.rejects(svc.exchangeBeans(1, 1000, 'exch-key-02'), code('insufficient_balance'));
  await assert.rejects(svc.exchangeBeans(1, 777, 'exch-key-03'), code('bad_exchange_amount'));
  assert.deepEqual(await bal(store, 1), { diamonds: 330, beans: 500 });
});
test('admin adjust: needs reason, audited, cannot go negative', async () => {
  const { svc, store } = setup();
  await assert.rejects(svc.adminAdjust({ adminId: 9, userId: 1, currency: 'diamonds', delta: 100, reason: '' }), code('reason_required'));
  await assert.rejects(svc.adminAdjust({ adminId: 9, userId: 1, currency: 'gold', delta: 100, reason: 'test', idempotencyKey: 'bad-currency-key' }), code('bad_currency'));
  await assert.rejects(svc.adminAdjust({ adminId: 9, userId: 1, currency: 'diamonds', delta: 10, reason: 'valid reason' }), code('bad_idempotency_key'));
  await assert.rejects(svc.adminAdjust({ adminId: 9, userId: 1, currency: 'diamonds', delta: 0, reason: 'test' }), code('bad_amount'));
  await assert.rejects(svc.adminAdjust({ adminId: 9, userId: 1, currency: 'diamonds', delta: -5, reason: 'test', idempotencyKey: 'test-admin-negative' }), code('insufficient_balance'));
  const r = await svc.adminAdjust({ adminId: 9, userId: 1, currency: 'diamonds', delta: 500, reason: 'manual top-up', idempotencyKey: 'admin-topup-1' });
  assert.equal(r.balance.diamonds, 500);
  assert.equal(store._state().audit.length, 1); assert.equal(store._state().audit[0].action, 'wallet.adjust');
});
test('history is paginated newest-first', async () => {
  const { svc, store } = setup(); store.seed(1, { diamonds: 10 });
  for (let i = 1; i <= 3; i++) await svc.adminAdjust({ adminId: 9, userId: 1, currency: 'diamonds', delta: i, reason: 'seed' + i, idempotencyKey: 'admin-seed-' + i });
  const h = await svc.history(1, { limit: 2 }); assert.equal(h.length, 2); assert.ok(h[0].id > h[1].id);
  const h2 = await svc.history(1, { limit: 2, beforeId: h[1].id }); assert.equal(h2.length, 1);
});
