'use strict';
// PK battle over the hub: deadline, in-flight gifts, persistence hooks, restore after restart, replay protection.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoomService } = require('../server/services/roomService');
const { createWalletService } = require('../server/services/walletService');
const { createHub } = require('../server/sockets/hub');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');

const mk = (id) => ({ id, public_id: '5000' + id, display_name: 'U' + id, photo_url: null, level: 1, role: 'user' });
async function world({ active = null } = {}) {
  const users = [mk(1), mk(2), mk(3)];
  const roomStore = createMemoryRoomStore(users); const rooms = createRoomService({ store: roomStore });
  const db = { begun: [], scores: [], finished: [] };
  roomStore.pkBegin = async (o) => { db.begun.push(o); return 77; };
  roomStore.pkScore = async (o) => { if (db.scores.some((x) => x.giftTxId === o.giftTxId)) return false; db.scores.push(o); return true; };
  roomStore.pkFinish = async (o) => { db.finished.push(o); };
  roomStore.pkActive = async () => active;
  const wstore = createMemoryWalletStore({ users, gifts: [{ id: 'lips', name: 'Lips', diamond_cost: 100, bean_reward: 100, active: true }] });
  const wallet = createWalletService({ store: wstore });
  const clock = { t: 1_000_000 }; const timers = []; const events = []; let sid = 0;
  const io = { to: () => ({ emit: (evt, p) => events.push({ evt, p }) }) };
  const fake = { setTimeout: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; }, clearTimeout: (t) => { if (t) t.cleared = true; } };
  const hub = createHub({ rooms, store: roomStore, io, wallet, now: () => clock.t, timers: fake, findUserByPublicId: async (p) => users.find((u) => u.public_id === p) || null });
  const connect = (u) => { const h = {}; const s = { id: 's' + ++sid, data: { user: u, roomId: null }, emitted: [], join() {}, leave() {}, on(e, f) { h[e] = f; }, emit(e, p) { this.emitted.push({ e, p }); }, disconnect() {} }; hub.onConnection(s); s.call = (e, p) => new Promise((r) => h[e](p, r)); return s; };
  const { room } = await rooms.createRoom(users[0], { name: 'PK' });
  const owner = connect(users[0]), a = connect(users[1]), b = connect(users[2]);
  return { users, rooms, room, wstore, clock, timers, events, db, owner, a, b, roomStore, hub, connect, prep: async () => {
    for (const s of [owner, a, b]) await s.call('room:join', { roomId: room.public_id });
    await rooms.setSeatLocked(users[0], room, 1, false); await rooms.setSeatLocked(users[0], room, 2, false);
    await owner.call('seat:take', { index: 0 }); await a.call('seat:take', { index: 1 }); await b.call('seat:take', { index: 2 });
    wstore.seed(2, { diamonds: 100000 }); events.length = 0;
  } };
}
const last = (c) => c.events.filter((e) => e.evt === 'pk:update').pop().p;
const live = (c) => c.timers.filter((t) => !t.cleared).pop();

test('PK persists battle + one row per verified gift tx, finish records the winner', async () => {
  const c = await world(); await c.prep();
  await c.owner.call('pk:open', { mins: 5 }); await c.owner.call('pk:start', {});
  assert.equal(c.db.begun.length, 1); assert.equal(c.db.begun[0].mins, 5);
  await c.a.call('gift:send', { giftId: 'lips', quantity: 1, to: '50003', idempotencyKey: 'pkh-gift-001' });
  await c.a.call('gift:send', { giftId: 'lips', quantity: 1, to: '50003', idempotencyKey: 'pkh-gift-001' });   // replay of the same request
  assert.equal(c.db.scores.length, 1); assert.equal(c.db.scores[0].team, 1); assert.equal(c.db.scores[0].diamonds, 100);
  assert.deepEqual(last(c).teams, [0, 100]);
  assert.equal(last(c).gifters[1][0].n, 'U2');
  c.clock.t += 300000; live(c).fn(); await new Promise((r) => setImmediate(r));
  assert.equal(last(c).result.winner, 1); assert.deepEqual(c.db.finished, [{ battleId: '77', a: 0, b: 100, winner: 1 }]);
});

test('PK: a gift that arrives after the deadline is not scored (timer not fired yet)', async () => {
  const c = await world(); await c.prep();
  await c.owner.call('pk:open', { mins: 5 }); await c.owner.call('pk:start', {});
  const t = live(c); c.clock.t += 300000;
  await c.a.call('gift:send', { giftId: 'lips', quantity: 1, to: '50003', idempotencyKey: 'pkh-late-0001' });
  assert.equal(c.db.scores.length, 0); t.fn(); await new Promise((r) => setImmediate(r));
  assert.equal(last(c).result.winner, -1); assert.equal(last(c).result.a, 0);
});

test('PK: a gift received before the deadline is still scored when the timer fires mid-charge', async () => {
  const c = await world(); await c.prep();
  await c.owner.call('pk:open', { mins: 5 }); await c.owner.call('pk:start', {});
  const t = live(c);
  const p = c.a.call('gift:send', { giftId: 'lips', quantity: 1, to: '50003', idempotencyKey: 'pkh-race-0001' });   // starts at t0 < deadline
  c.clock.t += 300000; t.fn();                                                                                           // timer fires while the gift is in flight
  assert.equal(last(c).running, true);                                                                                   // not finished yet: waits for the gift
  await p; await new Promise((r) => setImmediate(r));
  assert.equal(last(c).running, false); assert.equal(last(c).result.winner, 1); assert.equal(last(c).result.b, 100);
});

test('PK: a running battle is rebuilt from the DB after a restart (and finishes if its time is over)', async () => {
  const ev = [{ key: 'tx-1', seat: 2, diamonds: 100, sender: { id: '50002', n: 'U2' } }, { key: 'tx-2', seat: 0, diamonds: 30, sender: { id: '50002', n: 'U2' } }];
  const c = await world({ active: { battleId: '9', mins: 5, endsAt: 1_000_000 + 60000, events: ev } });
  const s = await c.owner.call('room:join', { roomId: c.room.public_id });
  assert.equal(s.pk.running, true); assert.deepEqual(s.pk.teams, [30, 100]); assert.equal(s.pk.battleId, '9');
  assert.equal(live(c).ms, 60000);
  const d = await world({ active: { battleId: '10', mins: 5, endsAt: 1_000_000 - 5, events: ev } });
  const s2 = await d.owner.call('room:join', { roomId: d.room.public_id });
  assert.equal(s2.pk.running, false); assert.equal(s2.pk.result.winner, 1); assert.equal(d.db.finished[0].battleId, '10');
});
