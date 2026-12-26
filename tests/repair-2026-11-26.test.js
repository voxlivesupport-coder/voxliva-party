'use strict';
// Extra regression tests for the 2026-11-26 repair (complements regression-fixes / admin-modules / games-wallet).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createUserHandlers } = require('../server/routes/users');
const { createPhotoService } = require('../server/services/photoService');
const { createWalletService } = require('../server/services/walletService');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');

test('DP: an upload / profile edit tells the live room about THAT user only, and a failing push never fails the request', async () => {
  const pushed = [];
  const h = createUserHandlers({ profile: { updateMe: async () => ({ ok: 1 }) }, photos: { savePhoto: async () => ({ photoUrl: '/uploads/' + 'a'.repeat(32) + '.jpg' }) }, hub: { userUpdated: async (id) => { pushed.push(id); throw new Error('room gone'); } } });
  const r = await h.photo({ user: { id: 5 }, body: Buffer.alloc(16) });
  assert.match(r.body.photoUrl, /^\/uploads\//);
  await h.updateMe({ user: { id: 6 }, body: {} });
  await new Promise((res) => setImmediate(res));
  assert.deepEqual(pushed, [5, 6]);
  const noHub = createUserHandlers({ profile: { updateMe: async () => ({ ok: 1 }) }, photos: { savePhoto: async () => ({ photoUrl: null }) } });
  assert.equal((await noHub.updateMe({ user: { id: 1 }, body: {} })).body.ok, 1, 'works without a hub (tests / tooling)');
});

test('DP BAN: a DP-banned account cannot upload a profile picture (server-side)', async () => {
  const photos = createPhotoService({ config: { storage: { dir: '/tmp/vox-unused', driver: 'local', maxBytes: 1e6 } }, store: {} });
  await assert.rejects(photos.savePhoto({ id: 1, dp_banned: true }, Buffer.alloc(32)), (e) => e.code === 'dp_banned' && e.status === 403);
});

test('GIFTS: a retry with the same key is a replay even when the receiver list differs; a different key is a new gift', async () => {
  const users = [{ id: 1, public_id: '1' }, { id: 2, public_id: '2' }, { id: 3, public_id: '3' }];
  const store = createMemoryWalletStore({ users, gifts: [{ id: 'rose', diamond_cost: 10, bean_reward: 0, active: true }] });
  const wallet = createWalletService({ store }); store.seed(1, { diamonds: 1000 });
  const a = await wallet.sendGift({ senderId: 1, receiverIds: [2], giftId: 'rose', quantity: 1, roomId: 7, idempotencyKey: 'key-aaaa-0001' });
  const b = await wallet.sendGift({ senderId: 1, receiverIds: [3, 2], giftId: 'rose', quantity: 1, roomId: 7, idempotencyKey: 'key-aaaa-0001' });
  assert.equal(a.replayed, false); assert.equal(b.replayed, true);
  assert.equal((await store.getBalance(1)).diamonds, 990);
  await wallet.sendGift({ senderId: 1, receiverIds: [2], giftId: 'rose', quantity: 1, roomId: 7, idempotencyKey: 'key-aaaa-0002' });
  assert.equal((await store.getBalance(1)).diamonds, 980);
  assert.equal((await wallet.roomGifts(7)).length, 2, 'both completed gifts stay in the room history');
});

test('WALLET (admin): a debit that would go negative is refused and changes nothing; beans work too', async () => {
  const store = createMemoryWalletStore({ users: [{ id: 2 }] }); const wallet = createWalletService({ store });
  await wallet.adminAdjust({ adminId: 1, userId: 2, currency: 'beans', delta: 40, reason: 'support credit', idempotencyKey: 'beans-credit-01' });
  await assert.rejects(wallet.adminAdjust({ adminId: 1, userId: 2, currency: 'beans', delta: -41, reason: 'too much', idempotencyKey: 'beans-debit-01' }), (e) => e.code === 'insufficient_balance');
  assert.equal((await store.getBalance(2)).beans, 40); assert.equal(store._state().audit.length, 1);
});
