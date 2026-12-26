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

// Production (pg) returns BIGINT columns as TEXT, so seat rows carry user_id "2" while the wallet's shares carry the number 2.
// The in-memory store returns numbers, which hid a bug: no PK gift was ever scored on the real database.
test('PK scores a gift when the database returns user ids as text (pg BIGINT)', async () => {
  const c = await world(); await c.prep();
  const real = c.roomStore.getSeats;
  c.roomStore.getSeats = async (id) => (await real(id)).map((s) => ({ ...s, user_id: s.user_id == null ? s.user_id : String(s.user_id) }));
  await c.owner.call('pk:open', { mins: 5 }); await c.owner.call('pk:start', {});
  await c.a.call('gift:send', { giftId: 'lips', quantity: 1, to: '50003', idempotencyKey: 'pk-text-id-001' });
  assert.deepEqual(last(c).teams, [0, 100]);       // seat No.3 = Team 2
  assert.equal(last(c).scores[2], 100);
  assert.equal(c.db.scores.length, 1);
});

test('room join snapshot carries the gift ranking rows from the database (survives leaving the room)', async () => {
  const c = await world(); await c.prep();
  await c.a.call('gift:send', { giftId: 'lips', quantity: 2, to: '50003', idempotencyKey: 'contrib-gift-0001' });
  const late = c.connect(c.users[2]);
  const r = await late.call('room:join', { roomId: c.room.public_id });
  assert.ok(Array.isArray(r.contrib) && r.contrib.length === 1);
  assert.equal(r.contrib[0][0], 'U2'); assert.equal(r.contrib[0][1], 200);
});
