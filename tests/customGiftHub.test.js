'use strict';
// Custom Video Gift over the real hub + wallet service: charged once by the server, video delivered to the whole room, disabled/deleted gifts refused.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoomService } = require('../server/services/roomService');
const { createWalletService } = require('../server/services/walletService');
const { createHub } = require('../server/sockets/hub');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');

const mk = (id) => ({ id, public_id: '6000' + id, display_name: 'U' + id, photo_url: null, level: 1, role: 'user' });
const LION = { id: 'cg_0123456789abcdef', name: 'Golden Lion', category: 'customized', is_custom: true, diamond_cost: 600000, bean_reward: 1000, active: true, video_url: '/uploads/gifts/' + 'a'.repeat(32) + '.mp4', thumbnail_url: '/uploads/' + 'b'.repeat(32) + '.png', duration_ms: 8200 };
async function world() {
  const users = [mk(1), mk(2), mk(3)];
  const roomStore = createMemoryRoomStore(users), rooms = createRoomService({ store: roomStore });
  const wstore = createMemoryWalletStore({ users, gifts: [{ id: 'lips', name: 'Lips', diamond_cost: 100, bean_reward: 100, active: true }, { ...LION }] });
  const wallet = createWalletService({ store: wstore });
  const events = []; let sid = 0;
  const io = { to: (k) => ({ emit: (evt, p) => events.push({ k, evt, p }) }), emit: (evt, p) => events.push({ k: '*', evt, p }) };
  const hub = createHub({ rooms, store: roomStore, io, wallet, now: () => 1e6, findUserByPublicId: async (p) => users.find((u) => u.public_id === p) || null });
  const connect = (u) => { const h = {}; const s = { id: 's' + ++sid, data: { user: u, roomId: null }, emitted: [], join() {}, leave() {}, on(e, f) { h[e] = f; }, emit(e, p) { this.emitted.push({ e, p }); }, disconnect() {} }; hub.onConnection(s); s.call = (e, b) => new Promise((r) => h[e](b, r)); return s; };
  const { room } = await rooms.createRoom(users[0], { name: 'G' });
  const owner = connect(users[0]), a = connect(users[1]);
  for (const s of [owner, a]) await s.call('room:join', { roomId: room.public_id });
  await rooms.setSeatLocked(users[0], room, 1, false); await owner.call('seat:take', { index: 0 }); await a.call('seat:take', { index: 1 });
  events.length = 0; return { wstore, events, owner, a, hub, wallet };
}

test('custom video gift: sender pays exactly the price, receiver is credited, EVERY room member gets the video in the event', async () => {
  const w = await world(); w.wstore.seed(2, { diamonds: 700000 });
  const r = await w.a.call('gift:send', { giftId: LION.id, quantity: 1, to: '60001', idempotencyKey: 'cg-send-0001' });
  assert.equal(r.ok, true);
  assert.equal((await w.wstore.getBalance(2)).diamonds, 100000);
  assert.equal((await w.wstore.getBalance(1)).beans, 1000);
  const e = w.events.filter((x) => x.evt === 'gift:sent');
  assert.equal(e.length, 1);                                  // one broadcast to the room channel -> owner, sender and every other member
  assert.deepEqual(e[0].p.video, { url: LION.video_url, thumbnailUrl: LION.thumbnail_url, durationMs: 8200, name: 'Golden Lion', unitPrice: 600000 });
  assert.equal(e[0].p.giftId, LION.id);
});
test('custom gift: quantity multiplies the price, unit price in the event stays per-gift; a retry with the same key is never charged twice', async () => {
  const w = await world(); w.wstore.seed(2, { diamonds: 2000000 });
  await w.a.call('gift:send', { giftId: LION.id, quantity: 3, to: '60001', idempotencyKey: 'cg-send-0002' });
  assert.equal((await w.wstore.getBalance(2)).diamonds, 200000);
  assert.equal(w.events.find((x) => x.evt === 'gift:sent').p.video.unitPrice, 600000);
  const again = await w.a.call('gift:send', { giftId: LION.id, quantity: 3, to: '60001', idempotencyKey: 'cg-send-0002' });
  assert.equal(again.replayed, true); assert.equal((await w.wstore.getBalance(2)).diamonds, 200000);
  assert.equal(w.events.filter((x) => x.evt === 'gift:sent').length, 1);
});
test('custom gift: not enough diamonds -> nothing is charged and nothing is shown to the room', async () => {
  const w = await world(); w.wstore.seed(2, { diamonds: 599999 });
  const r = await w.a.call('gift:send', { giftId: LION.id, quantity: 1, to: '60001', idempotencyKey: 'cg-send-0003' });
  assert.equal(r.ok, false); assert.equal(r.error, 'insufficient_balance');
  assert.equal((await w.wstore.getBalance(2)).diamonds, 599999); assert.equal(w.events.filter((x) => x.evt === 'gift:sent').length, 0);
});
test('disabled or deleted custom gift cannot be sent (server decides, not the client)', async () => {
  const w = await world(); w.wstore.seed(2, { diamonds: 5000000 });
  w.wstore._state().gifts.get(LION.id).active = false;
  assert.equal((await w.a.call('gift:send', { giftId: LION.id, quantity: 1, to: '60001', idempotencyKey: 'cg-send-0004' })).error, 'gift_not_found');
  w.wstore._state().gifts.get(LION.id).active = true; w.wstore._state().gifts.delete(LION.id);
  assert.equal((await w.a.call('gift:send', { giftId: LION.id, quantity: 1, to: '60001', idempotencyKey: 'cg-send-0005' })).error, 'gift_not_found');
  assert.equal((await w.wstore.getBalance(2)).diamonds, 5000000);
});
test('built-in gifts are unchanged: no video field in their event', async () => {
  const w = await world(); w.wstore.seed(2, { diamonds: 1000 });
  await w.a.call('gift:send', { giftId: 'lips', quantity: 1, to: '60001', idempotencyKey: 'cg-send-0006' });
  assert.equal('video' in w.events.find((x) => x.evt === 'gift:sent').p, false);
});
test('the Gift Box list contains custom gifts with their media; hub can announce a catalog change to every client', async () => {
  const w = await world();
  const list = await w.wallet.listGifts(); assert.ok(list.some((g) => g.id === LION.id && g.is_custom && g.video_url));
  w.hub.broadcastGifts(); assert.ok(w.events.some((x) => x.evt === 'gifts:changed'));
});
