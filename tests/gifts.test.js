'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoomService } = require('../server/services/roomService');
const { createWalletService } = require('../server/services/walletService');
const { createHub } = require('../server/sockets/hub');
const { createWalletHandlers } = require('../server/routes/wallet');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');

const mk = (id, role = 'user') => ({ id, public_id: '3000' + id, display_name: 'U' + id, photo_url: null, level: 1, role });
function setup() {
  const users = [mk(1), mk(2), mk(3), mk(9, 'admin')];
  const roomStore = createMemoryRoomStore(users);
  const rooms = createRoomService({ store: roomStore });
  const wstore = createMemoryWalletStore({ users, gifts: [{ id: 'lips', name: 'Lips', diamond_cost: 100, bean_reward: 100, active: true }] });
  const wallet = createWalletService({ store: wstore });
  const events = []; let sid = 0;
  const io = { to: (k) => ({ emit: (evt, p) => events.push({ k, evt, p }) }) };
  const hub = createHub({ rooms, store: roomStore, io, wallet, findUserByPublicId: async (pid) => users.find((u) => u.public_id === pid) || null, timers: { setTimeout: () => ({}), clearTimeout() {} } });
  const connect = (user) => {
    const handlers = {};
    const s = { id: 's' + (++sid), data: { user, roomId: null }, emitted: [], join() {}, leave() {}, on(e, f) { handlers[e] = f; }, emit(e, p) { this.emitted.push({ e, p }); }, disconnect() {} };
    hub.onConnection(s); s.call = (evt, p) => new Promise((res) => handlers[evt](p, res)); return s;
  };
  return { users, rooms, wallet, wstore, events, connect };
}
async function inRoom(c) {
  const { room } = await c.rooms.createRoom(c.users[0], { name: 'R' });
  const owner = c.connect(c.users[0]); const a = c.connect(c.users[1]); const b = c.connect(c.users[2]);
  for (const s of [owner, a, b]) await s.call('room:join', { roomId: room.public_id });
  return { room, owner, a, b };
}
const gifts = (c) => c.events.filter((e) => e.evt === 'gift:sent');

test('gift:send to one user: server charges, broadcasts, notifies wallets', async () => {
  const c = setup(); const { room, a, b } = await inRoom(c); c.wstore.seed(2, { diamonds: 1000 });
  const r = await a.call('gift:send', { giftId: 'lips', quantity: 2, to: '30003', idempotencyKey: 'gift-key-01' });
  assert.equal(r.ok, true); assert.equal(r.balance.diamonds, 800); assert.equal(r.diamondsSpent, 200);
  assert.equal((await c.wstore.getBalance(3)).beans, 200);
  const g = gifts(c); assert.equal(g.length, 1); assert.equal(g[0].k, 'room:' + room.public_id);
  assert.equal(g[0].p.from.id, '30002'); assert.equal(g[0].p.to.id, '30003'); assert.equal(g[0].p.quantity, 2);
  assert.ok(a.emitted.some((x) => x.e === 'wallet:changed')); assert.ok(b.emitted.some((x) => x.e === 'wallet:changed'));
});
test('gift:send identity comes from the socket, a forged sender is impossible', async () => {
  const c = setup(); const { a } = await inRoom(c); c.wstore.seed(1, { diamonds: 5000 }); c.wstore.seed(2, { diamonds: 100 });
  const r = await a.call('gift:send', { giftId: 'lips', quantity: 1, to: '30003', idempotencyKey: 'forge-key-1', senderId: 1, from: '30001' });
  assert.equal(r.ok, true); assert.equal((await c.wstore.getBalance(1)).diamonds, 5000); assert.equal((await c.wstore.getBalance(2)).diamonds, 0);
});
test('gift:send insufficient balance: error, no broadcast, no credit', async () => {
  const c = setup(); const { a } = await inRoom(c); c.wstore.seed(2, { diamonds: 10 });
  const r = await a.call('gift:send', { giftId: 'lips', quantity: 1, to: '30003', idempotencyKey: 'poor-key-01' });
  assert.equal(r.ok, false); assert.equal(r.error, 'insufficient_balance');
  assert.equal(gifts(c).length, 0); assert.equal((await c.wstore.getBalance(3)).beans, 0);
});
test('gift:send replay with same key does not charge or broadcast twice', async () => {
  const c = setup(); const { a } = await inRoom(c); c.wstore.seed(2, { diamonds: 1000 });
  const p = { giftId: 'lips', quantity: 1, to: '30003', idempotencyKey: 'replay-key-1' };
  const r1 = await a.call('gift:send', p); const r2 = await a.call('gift:send', p);
  assert.equal(r1.replayed, false); assert.equal(r2.replayed, true);
  assert.equal((await c.wstore.getBalance(2)).diamonds, 900); assert.equal(gifts(c).length, 1);
});
test('gift:send needs receiver in the same room, a joined sender, and a known user', async () => {
  const c = setup(); const { room, a } = await inRoom(c); c.wstore.seed(2, { diamonds: 1000 });
  const outside = c.connect(c.users[3]);
  assert.equal((await outside.call('gift:send', { giftId: 'lips', quantity: 1, to: '30003', idempotencyKey: 'out-key-001' })).error, 'not_in_room');
  const lone = setup(); await lone.rooms.createRoom(lone.users[0], { name: 'X' });
  assert.equal((await a.call('gift:send', { giftId: 'lips', quantity: 1, to: '30009', idempotencyKey: 'nr-key-0001' })).error, 'receiver_not_in_room');
  assert.equal((await a.call('gift:send', { giftId: 'lips', quantity: 1, to: '99999', idempotencyKey: 'nf-key-0001' })).error, 'not_found');
  assert.equal((await c.wstore.getBalance(2)).diamonds, 1000);
  assert.equal((await a.call('gift:send', { giftId: 'lips', quantity: 1, to: '30002', idempotencyKey: 'me-key-0001' })).ok, true, 'self gifting is allowed');
  const mine = await c.wstore.getBalance(2); assert.ok(mine.diamonds < 1000 && mine.beans > 0);
});
test('gift:send to "all" charges price x qty once and splits it between seated users (excluding sender)', async () => {
  const c = setup(); const { room, owner, a, b } = await inRoom(c);
  await c.rooms.setSeatLocked(c.users[0], room, 1, false); await c.rooms.setSeatLocked(c.users[0], room, 2, false);
  await owner.call('seat:take', { index: 0 }); await b.call('seat:take', { index: 1 }); await a.call('seat:take', { index: 2 });
  c.wstore.seed(2, { diamonds: 1000 });
  const r = await a.call('gift:send', { giftId: 'lips', quantity: 1, to: 'all', idempotencyKey: 'all-key-0001' });
  assert.equal(r.ok, true); assert.equal(r.diamondsSpent, 100); assert.equal(r.balance.diamonds, 900);   // charged once, split
  assert.equal((await c.wstore.getBalance(1)).beans, 50); assert.equal((await c.wstore.getBalance(3)).beans, 50);
  assert.equal(gifts(c)[0].p.to, 'all'); assert.equal(gifts(c)[0].p.receivers.length, 2);
});
test('gift:send "all" with nobody seated is refused', async () => {
  const c = setup(); const { a } = await inRoom(c); c.wstore.seed(2, { diamonds: 1000 });
  const r = await a.call('gift:send', { giftId: 'lips', quantity: 1, to: 'all', idempotencyKey: 'none-key-001' });
  assert.equal(r.ok, false); assert.equal(r.error, 'no_receivers');
});
test('gift:send is rate limited (5 per 3s)', async () => {
  const c = setup(); const { a } = await inRoom(c); c.wstore.seed(2, { diamonds: 100000 });
  const out = []; for (let i = 0; i < 7; i++) out.push(await a.call('gift:send', { giftId: 'lips', quantity: 1, to: '30003', idempotencyKey: 'rl-key-000' + i }));
  assert.equal(out.filter((x) => x.ok).length, 5); assert.equal(out[6].error, 'rate_limited');
});
test('wallet HTTP handlers: balance, ledger shape, exchange, admin adjust by public id', async () => {
  const c = setup(); const h = createWalletHandlers({ wallet: c.wallet, findUserByPublicId: async (pid) => c.users.find((u) => u.public_id === pid) || null });
  c.wstore.seed(2, { beans: 1000 });
  assert.deepEqual((await h.balance({ user: c.users[1] })).body.balance, { diamonds: 0, beans: 1000 });
  await h.exchange({ user: c.users[1], body: { beans: 1000, idempotencyKey: 'http-exch-01' } });
  const led = (await h.ledger({ user: c.users[1], query: {} })).body.entries; assert.equal(led.length, 2); assert.equal(typeof led[0].id, 'string');
  const adj = await h.adminAdjust({ user: c.users[3], body: { userId: '30001', currency: 'diamonds', delta: 50, reason: 'support credit', idempotencyKey: 'http-admin-01' } });
  assert.equal(adj.body.balance.diamonds, 50);
  await assert.rejects(h.adminAdjust({ user: c.users[3], body: { userId: '00000', currency: 'diamonds', delta: 5, reason: 'xx test' } }), (e) => e.code === 'not_found');
  assert.equal((await h.gifts()).body.gifts[0].diamondCost, 100);
});
test('wallet HTTP balance also returns the real gifted/received stats (drives the level badge)', async () => {
  const c = setup(); const { a } = await inRoom(c); const h = createWalletHandlers({ wallet: c.wallet, findUserByPublicId: async () => null });
  const sender = c.users[1], receiver = c.users[2];
  assert.deepEqual((await h.balance({ user: sender })).body.stats, { gifted: 0, received: 0 });
  c.wstore.seed(2, { diamonds: 1000 });
  const r = await a.call('gift:send', { giftId: 'lips', quantity: 3, to: '30003', idempotencyKey: 'stats-key-001' });
  assert.equal(r.ok, true);
  const s1 = (await h.balance({ user: sender })).body.stats; const s2 = (await h.balance({ user: receiver })).body.stats;
  assert.deepEqual(s1, { gifted: 300, received: 0 }); assert.deepEqual(s2, { gifted: 0, received: 300 });
});
