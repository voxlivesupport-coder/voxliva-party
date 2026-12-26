'use strict';
// Issue 6 regression: every diamond-spending game goes through the server wallet, atomically, once per request, never below zero.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWalletService } = require('../server/services/walletService');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');
const GS = require('../server/games/gameService');

const quiet = { error() {} }; const noTimers = { setTimeout: () => ({}), clearTimeout() {} };
const mkWorld = () => { const store = createMemoryWalletStore({ users: [{ id: 1 }, { id: 2 }, { id: 3 }] }); const wallet = createWalletService({ store }); return { store, wallet }; };

test('RACE / RED PACKET / FRAMES: one charge per idempotency key, one red packet per day, no negative balance, server-side validation', async () => {
  const { store, wallet } = mkWorld(); const clock = { t: Date.parse('2026-11-24T10:00:00Z') };
  const game = GS.createGameService({ wallet, store, now: () => clock.t, rng: { int: () => 0, float: () => 0.1 }, config: {} });
  store.seed(1, { diamonds: 25 });
  const run = () => game.playRace(1, 'race-key-00001');
  const rs = await Promise.all([run(), run(), run()]);
  assert.equal(rs.filter((r) => !r.replayed).length, 1); assert.equal((await store.getBalance(1)).diamonds, 15, 'bet 10 charged once, r=0.1 pays nothing');
  await game.playRace(1, 'race-key-00002'); assert.equal((await store.getBalance(1)).diamonds, 5);
  await assert.rejects(game.playRace(1, 'race-key-00003'), (e) => e.code === 'insufficient_balance');
  assert.equal((await store.getBalance(1)).diamonds, 5);
  await assert.rejects(game.playRace(1, 'x'), (e) => e.code === 'bad_idempotency_key');
  const a = await game.claimRedPacket(1); await assert.rejects(game.claimRedPacket(1), (e) => e.code === 'already_claimed');
  assert.equal((await store.getBalance(1)).diamonds, 5 + a.amount);
  await assert.rejects(game.buyFrame(1, 'golden_fire_swirl', 'frame-key-0001'), (e) => e.code === 'insufficient_balance');
  await assert.rejects(game.buyFrame(1, 'not-a-frame', 'frame-key-0002'), (e) => e.code === 'frame_not_found');
});

test('LUCKY BAG: only the fixed amounts/user counts are accepted; sender pays once; shares + refund add up exactly; replay is a no-op', async () => {
  const { store, wallet } = mkWorld();
  const game = GS.createGameService({ wallet, store, rng: { int: (n) => n - 1, float: () => 0.5 }, config: {} });
  store.seed(1, { diamonds: 300000 });
  const send = (amount, users, key) => game.sendLuckyBag({ senderId: 1, roomId: 5, seatedUserIds: [2, 3], amount, users, idempotencyKey: key });
  await assert.rejects(send(12345, 10, 'lb-key-000001'), (e) => e.code === 'bad_amount');
  await assert.rejects(send(60000, 7, 'lb-key-000002'), (e) => e.code === 'bad_users');
  const r1 = await send(60000, 10, 'lb-key-000003'); const r2 = await send(60000, 10, 'lb-key-000003');
  assert.equal(r2.replayed, true);
  const got = r1.claims.reduce((a, c) => a + c.amount, 0);
  assert.equal(got + r1.refunded, 60000); assert.equal((await store.getBalance(1)).diamonds, 300000 - 60000 + r1.refunded);
  assert.equal(store._state().ledger.filter((l) => l.kind === 'lucky_bag_sent').length, 1);
});

test('GIFT: price is charged once for any number of receivers, never below zero, and the ledger totals equal the balance change', async () => {
  const { store, wallet } = mkWorld();
  store._state().gifts.set('lips', { id: 'lips', diamond_cost: 100, bean_reward: 100, active: true });
  store.seed(1, { diamonds: 250 });
  const r = await wallet.sendGift({ senderId: 1, receiverIds: [2, 3], giftId: 'lips', quantity: 2, roomId: 1, idempotencyKey: 'gift-wal-0001' });
  assert.equal(r.diamondsSpent, 200); assert.equal((await store.getBalance(1)).diamonds, 50);
  await assert.rejects(wallet.sendGift({ senderId: 1, receiverIds: [2], giftId: 'lips', quantity: 1, roomId: 1, idempotencyKey: 'gift-wal-0002' }).then(() => wallet.sendGift({ senderId: 1, receiverIds: [2], giftId: 'lips', quantity: 1, roomId: 1, idempotencyKey: 'gift-wal-0003' })), (e) => e.code === 'insufficient_balance');
  const led = store._state().ledger.filter((l) => l.user_id === 1 && l.currency === 'diamonds');
  assert.equal(led.reduce((a, l) => a + l.delta, 0), (await store.getBalance(1)).diamonds - 250, 'ledger sum == balance change');
  assert.ok((await store.getBalance(1)).diamonds >= 0);
});
