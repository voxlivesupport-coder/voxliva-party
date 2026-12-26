'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoomService } = require('../server/services/roomService');
const { createWalletService } = require('../server/services/walletService');
const { createGameService } = require('../server/games/gameService');
const { createHub } = require('../server/sockets/hub');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');

const mk = (id, role = 'user') => ({ id, public_id: '5000' + id, display_name: 'U' + id, photo_url: null, level: 1, role });
function setup() {
  const users = [mk(1), mk(2), mk(3), mk(4)];
  const roomStore = createMemoryRoomStore(users); const rooms = createRoomService({ store: roomStore });
  const wstore = createMemoryWalletStore({ users, gifts: [{ id: 'dragon', name: 'Dragon', diamond_cost: 500000, bean_reward: 0, active: true }, { id: 'lips', name: 'Lips', diamond_cost: 100, bean_reward: 100, active: true }] });
  const wallet = createWalletService({ store: wstore });
  const clock = { t: 1_000_000 }; const timers = []; const events = []; let sid = 0;
  const game = createGameService({ wallet, store: wstore, now: () => clock.t, rng: { int: (n) => 0, float: () => 0.5 } });
  const io = { to: (k) => ({ emit: (evt, p) => events.push({ k, evt, p }) }) };
  const fake = { setTimeout: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; }, clearTimeout: (t) => { if (t) t.cleared = true; } };
  const hub = createHub({ rooms, store: roomStore, io, wallet, game, now: () => clock.t, timers: fake, findUserByPublicId: async (p) => users.find((u) => u.public_id === p) || null });
  const connect = (u) => { const h = {}; const s = { id: 's' + ++sid, data: { user: u, roomId: null }, emitted: [], join() {}, leave() {}, on(e, f) { h[e] = f; }, emit(e, p) { this.emitted.push({ e, p }); }, disconnect() {} }; hub.onConnection(s); s.call = (e, p) => new Promise((r) => h[e](p, r)); return s; };
  return { users, rooms, wstore, clock, timers, events, connect };
}
async function world() {
  const c = setup(); const { room } = await c.rooms.createRoom(c.users[0], { name: 'G' });
  const owner = c.connect(c.users[0]), a = c.connect(c.users[1]), b = c.connect(c.users[2]);
  for (const s of [owner, a, b]) await s.call('room:join', { roomId: room.public_id });
  await c.rooms.setSeatLocked(c.users[0], room, 1, false); await c.rooms.setSeatLocked(c.users[0], room, 2, false);
  await owner.call('seat:take', { index: 0 }); await a.call('seat:take', { index: 1 }); await b.call('seat:take', { index: 2 });
  c.events.length = 0; return { ...c, room, owner, a, b };
}
const ev = (c, n) => c.events.filter((e) => e.evt === n);

test('lucky bag over the socket: server picks receivers and shares, broadcasts, conserves money', async () => {
  const c = await world(); c.wstore.seed(2, { diamonds: 100000 });
  const r = await c.a.call('luckybag:send', { amount: 60000, users: 10, idempotencyKey: 'lb-key-00001' });
  assert.equal(r.ok, true); const e = ev(c, 'luckybag:sent')[0].p;
  assert.equal(e.from.id, '50002'); assert.equal(e.claims.length, 2); assert.equal(e.claims.reduce((x, y) => x + y.amount, 0) + e.refunded, 60000);
  const sum = (await c.wstore.getBalance(1)).diamonds + (await c.wstore.getBalance(2)).diamonds + (await c.wstore.getBalance(3)).diamonds; assert.equal(sum, 100000);
  const again = await c.a.call('luckybag:send', { amount: 60000, users: 10, idempotencyKey: 'lb-key-00001' }); assert.equal(again.replayed, true); assert.equal(ev(c, 'luckybag:sent').length, 1);
  assert.equal((await c.a.call('luckybag:send', { amount: 5, users: 10, idempotencyKey: 'lb-key-00002' })).error, 'bad_amount');
});
test('PK: only owner/admin controls it; gifts to seats score only while running; timer ends it', async () => {
  const c = await world(); c.wstore.seed(2, { diamonds: 1000 });
  assert.equal((await c.a.call('pk:open', { mins: 5 })).error, 'forbidden');
  assert.equal((await c.owner.call('pk:open', { mins: 7 })).error, 'bad_pk_minutes');
  await c.owner.call('pk:open', { mins: 5 });
  await c.a.call('gift:send', { giftId: 'lips', quantity: 1, to: '50003', idempotencyKey: 'pk-gift-0001' }); // not running: no score
  assert.equal(ev(c, 'pk:update').filter((x) => x.p.running && x.p.scores.some(Boolean)).length, 0);
  const st = await c.owner.call('pk:start', {}); assert.equal(st.pk.endsAt, c.clock.t + 300000);
  await c.a.call('gift:send', { giftId: 'lips', quantity: 1, to: '50003', idempotencyKey: 'pk-gift-0002' });
  const last = ev(c, 'pk:update').pop().p; assert.equal(last.scores[2], 100); assert.deepEqual(last.teams, [0, 100]);   // seat 2 -> team 1
  assert.equal((await c.owner.call('pk:close', {})).error, 'pk_running');
  const timer = c.timers.filter((t) => !t.cleared).pop(); assert.equal(timer.ms, 300000); c.clock.t += 300000; timer.fn();
  const done = ev(c, 'pk:update').pop().p; assert.equal(done.running, false); assert.equal(done.result.winner, 1);
  assert.equal((await c.owner.call('pk:close', {})).ok, true); assert.equal(ev(c, 'pk:update').pop().p.on, false);
});
test('PK: gift to "all" is split between the seated receivers by team', async () => {
  const c = await world(); c.wstore.seed(2, { diamonds: 1000 });
  await c.owner.call('pk:open', { mins: 5 }); await c.owner.call('pk:start', {});
  await c.a.call('gift:send', { giftId: 'lips', quantity: 1, to: 'all', idempotencyKey: 'pk-all-00001' });
  const p = ev(c, 'pk:update').pop().p; assert.equal(p.scores[0], 50); assert.equal(p.scores[2], 50); assert.deepEqual(p.teams, [50, 50]);
});
test('rocket: gifts fill the bar; a full bar pays one winner and broadcasts; bar progress returned', async () => {
  const c = await world(); c.wstore.seed(2, { diamonds: 5000000 });
  const r1 = await c.a.call('gift:send', { giftId: 'dragon', quantity: 3, to: '50003', idempotencyKey: 'rk-gift-00001' });
  assert.deepEqual(r1.rocket, { bar: 1500000, target: 2000000 }); assert.equal(ev(c, 'rocket:launch').length, 0);
  const r2 = await c.a.call('gift:send', { giftId: 'dragon', quantity: 1, to: '50003', idempotencyKey: 'rk-gift-00002' });
  assert.equal(r2.rocket.bar, 0); const L = ev(c, 'rocket:launch'); assert.equal(L.length, 1);
  assert.equal(L[0].p.events.length, 1); assert.equal(L[0].p.events[0].amount, 10000); assert.ok(L[0].p.events[0].winner);
  assert.equal((await c.wstore.getBalance(1)).diamonds, 10000);                // rng.int -> first present member (owner)
});
test('join snapshot carries current PK state for late joiners', async () => {
  const c = await world(); await c.owner.call('pk:open', { mins: 10 });
  const late = c.connect(c.users[3]); const r = await late.call('room:join', { roomId: c.room.public_id });
  assert.equal(r.pk.on, true); assert.equal(r.pk.mins, 10);
});
