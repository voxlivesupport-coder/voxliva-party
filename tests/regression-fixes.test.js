'use strict';
// Regression tests for the targeted VoxLiva repair (ghost seats, DP mix-up, gifts, PK/teams, games, wallet/admin).
// In-memory stores + fake io/timers like the other hub tests: PostgreSQL and a real Socket.IO transport are NOT exercised here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRoomService } = require('../server/services/roomService');
const { createWalletService } = require('../server/services/walletService');
const { createHub } = require('../server/sockets/hub');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');
const TP = require('../server/games/teenPatti');

const mk = (id, extra) => Object.assign({ id, public_id: '6000' + id, display_name: 'U' + id, photo_url: null, level: 1, role: 'user' }, extra || {});

async function world({ pkActive = null } = {}) {
  const users = [mk(1), mk(2), mk(3), mk(4)];
  const roomStore = createMemoryRoomStore(users); const rooms = createRoomService({ store: roomStore });
  const db = { begun: [], scores: [], finished: [] };
  roomStore.pkBegin = async (o) => { db.begun.push(o); return 91; };
  roomStore.pkScore = async (o) => { if (db.scores.some((x) => x.giftTxId === o.giftTxId)) return false; db.scores.push(o); return true; };
  roomStore.pkFinish = async (o) => { db.finished.push(o); };
  roomStore.pkActive = async () => pkActive;
  const wstore = createMemoryWalletStore({ users, gifts: [{ id: 'lips', name: 'Lips', diamond_cost: 100, bean_reward: 100, active: true }] });
  const wallet = createWalletService({ store: wstore });
  const clock = { t: 2_000_000 }; const timers = []; const events = []; let sid = 0;
  const io = { to: (k) => ({ emit: (evt, p) => events.push({ k, evt, p }) }) };
  const fake = { setTimeout: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; }, clearTimeout: (t) => { if (t) t.cleared = true; } };
  const hub = createHub({ rooms, store: roomStore, io, wallet, now: () => clock.t, timers: fake, graceMs: 15000, rosterDelayMs: 0, findUserByPublicId: async (p) => users.find((u) => u.public_id === p) || null });
  // `copy` = the user object a socket got at handshake time (stale after a DP change, exactly like the real server)
  const connect = (u, copy = true) => {
    const h = {}; const s = { id: 's' + ++sid, data: { user: copy ? { ...u } : u, roomId: null }, emitted: [], join() {}, leave() {}, on(e, f) { h[e] = f; }, emit(e, p) { this.emitted.push({ e, p }); }, disconnect() {} };
    hub.onConnection(s); s.call = (e, p) => new Promise((res) => h[e](p, res)); s.drop = () => h.disconnect(); return s;
  };
  const { room } = await rooms.createRoom(users[0], { name: 'Reg' });
  return { users, rooms, room, roomStore, wstore, wallet, hub, clock, timers, events, db, connect };
}
const ev = (w, name) => w.events.filter((e) => e.evt === name).map((e) => e.p);
const seatUsers = (seats) => seats.filter((s) => s.user).map((s) => `${s.index}:${s.user.id}`);

// ---------------------------------------------------------------- ISSUE 1: owner seat / ghost users
test('ISSUE 1: occupants left in the DB by a previous run (server restart) never show up as ghosts', async () => {
  const w = await world();
  await w.roomStore.takeSeat(w.room.id, 3, 2, true);   // "Rohan" on a numbered seat
  await w.roomStore.takeSeat(w.room.id, 8, 3, true);   // another stale name on the owner's top seat — nobody is connected
  const owner = w.connect(w.users[0]);
  const r = await owner.call('room:join', { roomId: w.room.public_id });
  assert.equal(r.ok, true);
  assert.deepEqual(seatUsers(r.seats), [], 'join snapshot contains no stale occupant');
  assert.equal(r.seats.find((s) => s.index === 8).user, null);
  assert.equal((await w.roomStore.getSeats(w.room.id)).filter((s) => s.user_id).length, 0, 'DB cleaned too');
  const upd = ev(w, 'seat:update'); assert.ok(upd.some((s) => s.index === 3 && s.user === null) && upd.some((s) => s.index === 8 && s.user === null), 'everyone else is told the seats are empty');
});

test('ISSUE 1: a connected user keeps the seat across joins of others (reconcile only removes the absent)', async () => {
  const w = await world();
  const owner = w.connect(w.users[0]); const a = w.connect(w.users[1]);
  await owner.call('room:join', { roomId: w.room.public_id });
  await w.rooms.setSeatLocked(w.users[0], w.room, 1, false);
  assert.equal((await a.call('room:join', { roomId: w.room.public_id })).ok, true);
  assert.equal((await a.call('seat:take', { index: 1 })).ok, true);
  const late = w.connect(w.users[2]); const r = await late.call('room:join', { roomId: w.room.public_id });
  assert.deepEqual(seatUsers(r.seats), ['1:60002']);
});

test('ISSUE 1: owner top seat <-> numbered seat is always exactly one seat; leaving the room empties both; every client sees the same seats', async () => {
  const w = await world();
  const owner = w.connect(w.users[0]); const viewer = w.connect(w.users[1]);
  await owner.call('room:join', { roomId: w.room.public_id }); await viewer.call('room:join', { roomId: w.room.public_id });
  const sync = () => ev(w, 'seats:sync').pop();
  await owner.call('seat:take', { index: 8 }); assert.deepEqual(seatUsers(sync()), ['8:60001']);
  await owner.call('seat:take', { index: 0 }); assert.deepEqual(seatUsers(sync()), ['0:60001'], 'top seat freed when moving to No.1');
  await owner.call('seat:take', { index: 8 }); assert.deepEqual(seatUsers(sync()), ['8:60001'], 'numbered seat freed when moving back up');
  const late = w.connect(w.users[2]); const snap = await late.call('room:join', { roomId: w.room.public_id });
  assert.equal(JSON.stringify(snap.seats), JSON.stringify(sync()), 'a late joiner sees exactly what the room was told');
  await owner.call('room:leave', {});
  const upd = ev(w, 'seat:update').filter((s) => s.index === 8).pop(); assert.equal(upd.user, null, 'top seat cleared on leave');
  const after = await viewer.call('room:join', { roomId: w.room.public_id }); assert.deepEqual(seatUsers(after.seats), []);
});

test('ISSUE 1: disconnect keeps the seat only for the grace period, a reconnect inside it resumes, expiry frees it for everyone', async () => {
  const w = await world();
  const owner = w.connect(w.users[0]); await owner.call('room:join', { roomId: w.room.public_id }); await owner.call('seat:take', { index: 0 });
  owner.drop();
  const grace = w.timers.filter((t) => !t.cleared && t.ms === 15000).pop(); assert.ok(grace, 'grace timer armed');
  const back = w.connect(w.users[0]); const r = await back.call('room:join', { roomId: w.room.public_id });
  assert.deepEqual(seatUsers(r.seats), ['0:60001'], 'resumed on the same seat');
  assert.equal(grace.cleared, true, 'old grace timer cancelled by the reconnect');
  back.drop(); const g2 = w.timers.filter((t) => !t.cleared && t.ms === 15000).pop(); await g2.fn();
  const upd = ev(w, 'seat:update').filter((s) => s.index === 0).pop(); assert.equal(upd.user, null);
  assert.equal(w.hub.onlineCount(w.room.public_id), 0);
});

// ---------------------------------------------------------------- ISSUE 2: DP
test('ISSUE 2: a DP change reaches the room live and only touches that user (no cross-user mix-up)', async () => {
  const w = await world();
  const owner = w.connect(w.users[0]); const a = w.connect(w.users[1]); const b = w.connect(w.users[2]);
  for (const s of [owner, a, b]) await s.call('room:join', { roomId: w.room.public_id });
  await w.rooms.setSeatLocked(w.users[0], w.room, 1, false); await a.call('seat:take', { index: 1 });
  w.users[1].photo_url = '/uploads/' + 'a'.repeat(32) + '.jpg';   // user A uploads a DP (canonical record), sockets still hold the old object
  w.events.length = 0;
  assert.equal(await w.hub.userUpdated(2), true);
  const mu = ev(w, 'member:updated'); assert.equal(mu.length, 1); assert.equal(mu[0].user.id, '60002'); assert.equal(mu[0].user.photoUrl, w.users[1].photo_url);
  const seat = ev(w, 'seat:update').find((s) => s.index === 1); assert.equal(seat.user.photoUrl, w.users[1].photo_url);
  // B and the owner are unchanged
  const snap = await b.call('room:join', { roomId: w.room.public_id });
  const photo = (id) => snap.members.find((m) => m.id === id).photoUrl;
  assert.equal(photo('60002'), w.users[1].photo_url); assert.equal(photo('60003'), null); assert.equal(photo('60001'), null);
  assert.equal(snap.room.owner.photoUrl, null, 'owner DP, user DP and room cover are separate fields');
  assert.equal(snap.room.photoUrl, null);
});

test('ISSUE 2: DP ban clears the DP everywhere at once; unbanned users keep theirs; a user in no room is a harmless no-op', async () => {
  const w = await world();
  w.users[1].photo_url = '/uploads/' + 'b'.repeat(32) + '.png'; w.users[2].photo_url = '/uploads/' + 'c'.repeat(32) + '.png';
  const a = w.connect(w.users[1]); const b = w.connect(w.users[2]);
  await a.call('room:join', { roomId: w.room.public_id }); await b.call('room:join', { roomId: w.room.public_id });
  w.users[1].photo_url = null; w.events.length = 0;   // admin DP ban => photo_url NULL in the DB
  await w.hub.userUpdated(2);
  assert.equal(ev(w, 'member:updated')[0].user.photoUrl, null);
  const snap = await w.connect(w.users[3]).call('room:join', { roomId: w.room.public_id });
  assert.equal(snap.members.find((m) => m.id === '60003').photoUrl, w.users[2].photo_url);
  assert.equal(await w.hub.userUpdated(999), false);
});

test('ISSUE 2: the owner changing their DP refreshes the room card (room:updated) without touching the cover image', async () => {
  const w = await world();
  const owner = w.connect(w.users[0]); await owner.call('room:join', { roomId: w.room.public_id });
  w.users[0].photo_url = '/uploads/' + 'd'.repeat(32) + '.jpg'; w.events.length = 0;
  await w.hub.userUpdated(1);
  const ru = ev(w, 'room:updated').pop(); assert.equal(ru.owner.photoUrl, w.users[0].photo_url); assert.equal(ru.photoUrl, null);
});

// ---------------------------------------------------------------- ISSUE 3: gifts
async function giftWorld() {
  const w = await world(); const owner = w.connect(w.users[0]); const a = w.connect(w.users[1]); const b = w.connect(w.users[2]);
  for (const s of [owner, a, b]) await s.call('room:join', { roomId: w.room.public_id });
  await w.rooms.setSeatLocked(w.users[0], w.room, 1, false); await w.rooms.setSeatLocked(w.users[0], w.room, 2, false);
  await owner.call('seat:take', { index: 0 }); await b.call('seat:take', { index: 2 });
  w.wstore.seed(2, { diamonds: 100000 }); w.events.length = 0;
  return Object.assign(w, { owner, a, b });
}

test('ISSUE 3: gift events carry the transaction id; all members get them; sender/receiver are identified from the server', async () => {
  const w = await giftWorld();
  const r = await w.a.call('gift:send', { giftId: 'lips', quantity: 1, to: '60001', idempotencyKey: 'gift-reg-0001' });
  assert.equal(r.ok, true);
  const g = ev(w, 'gift:sent'); assert.equal(g.length, 1);
  assert.equal(g[0].id, w.wstore._state().giftTx[0].id); assert.equal(g[0].from.id, '60002'); assert.equal(g[0].to.id, '60001');
});

test('ISSUE 3: completed gifts are part of the join snapshot, so they stay visible after the animation (and after a reconnect)', async () => {
  const w = await giftWorld();
  await w.a.call('gift:send', { giftId: 'lips', quantity: 3, to: '60001', idempotencyKey: 'gift-reg-0002' });
  const late = w.connect(w.users[3]); const snap = await late.call('room:join', { roomId: w.room.public_id });
  assert.equal(snap.gifts.length, 1);
  assert.equal(snap.gifts[0].giftId, 'lips'); assert.equal(snap.gifts[0].quantity, 3); assert.equal(snap.gifts[0].from.id, '60002'); assert.equal(snap.gifts[0].to.id, '60001');
  assert.equal(snap.gifts[0].id, w.wstore._state().giftTx[0].id);
});

test('ISSUE 3: replaying a gift (reconnect/retry) never charges or records twice - even when an "everyone" retry has a different receiver set', async () => {
  const w = await giftWorld();
  const bal = async () => (await w.wstore.getBalance(2)).diamonds;
  const first = await w.a.call('gift:send', { giftId: 'lips', quantity: 2, to: 'all', idempotencyKey: 'gift-reg-0003' });
  assert.equal(first.ok, true); assert.equal(await bal(), 100000 - 200);
  await w.rooms.setSeatLocked(w.users[0], w.room, 3, false); await w.connect(w.users[3]).call('room:join', { roomId: w.room.public_id });
  await w.a.call('room:join', { roomId: w.room.public_id });   // reconnect
  // seats changed in between: a different user sits down before the retry
  const extra = w.connect(w.users[3]); await extra.call('room:join', { roomId: w.room.public_id }); await extra.call('seat:take', { index: 3 });
  const again = await w.a.call('gift:send', { giftId: 'lips', quantity: 2, to: 'all', idempotencyKey: 'gift-reg-0003' });
  assert.equal(again.ok, true); assert.equal(again.replayed, true);
  assert.equal(await bal(), 100000 - 200, 'charged exactly once');
  assert.equal(w.wstore._state().giftTx.length, 2, 'one transaction row per original receiver, none added by the retry');
  assert.equal(w.wstore._state().ledger.filter((l) => l.user_id === 2 && l.kind === 'gift_sent').length, 1);
  assert.equal(ev(w, 'gift:sent').length, 1, 'the room is not told twice');
});

// ---------------------------------------------------------------- ISSUES 4 & 5: PK timer, stars, red/blue
async function pkWorld() {
  const w = await giftWorld(); w.wstore.seed(3, { diamonds: 100000 }); w.wstore.seed(1, { diamonds: 100000 });
  await w.a.call('seat:take', { index: 1 });   // a = seat 1 (team 0 with the owner on seat 0)
  await w.owner.call('pk:open', { mins: 5 }); await w.owner.call('pk:start', {});
  w.events.length = 0; return w;
}
const pk = (w) => ev(w, 'pk:update').pop();

test('ISSUE 4/5: stars are credited to the RECEIVER\'s team (pink = seats 1,2,5,6 / blue = 3,4,7,8), teams stay separate, both update live', async () => {
  const w = await pkWorld();
  await w.a.call('gift:send', { giftId: 'lips', quantity: 1, to: '60001', idempotencyKey: 'pk-reg-0001' });   // owner on seat 0 -> pink
  await w.a.call('gift:send', { giftId: 'lips', quantity: 3, to: '60003', idempotencyKey: 'pk-reg-0002' });   // user 3 on seat 2 -> blue
  const p = pk(w); assert.deepEqual(p.teams, [100, 300]); assert.equal(p.scores[0], 100); assert.equal(p.scores[2], 300);
  assert.ok(p.serverNow > 0 && p.endsAt === w.clock.t + 5 * 60000, 'countdown is derived from the server clock / server end time');
  assert.equal(w.db.scores.length, 2); assert.deepEqual(w.db.scores.map((x) => x.team), [0, 1]);
});

test('ISSUE 4/5: simultaneous gifts from several users are each counted exactly once and the totals add up', async () => {
  const w = await pkWorld();
  await Promise.all([
    w.a.call('gift:send', { giftId: 'lips', quantity: 1, to: '60001', idempotencyKey: 'pk-sim-0001' }),
    w.b.call('gift:send', { giftId: 'lips', quantity: 2, to: '60002', idempotencyKey: 'pk-sim-0002' }),
    w.owner.call('gift:send', { giftId: 'lips', quantity: 5, to: '60003', idempotencyKey: 'pk-sim-0003' }),
    w.a.call('gift:send', { giftId: 'lips', quantity: 4, to: '60003', idempotencyKey: 'pk-sim-0004' })
  ]);
  const p = pk(w);
  assert.deepEqual(p.teams, [100 + 200, 500 + 400]); assert.equal(p.teams[0] + p.teams[1], 1200);
  assert.equal(new Set(w.db.scores.map((x) => x.giftTxId)).size, 4, 'one persisted score row per verified gift transaction');
});

test('ISSUE 4/5: replaying the same gift (repeated socket event / reconnect) adds no stars', async () => {
  const w = await pkWorld();
  const send = () => w.a.call('gift:send', { giftId: 'lips', quantity: 2, to: '60003', idempotencyKey: 'pk-rep-0001' });
  await send(); await send(); await send();
  assert.deepEqual(pk(w).teams, [0, 200]); assert.equal(w.db.scores.length, 1);
  assert.equal((await w.wstore.getBalance(2)).diamonds, 100000 - 200);
});

test('ISSUE 4: deadline boundary - 1 ms before the end counts, at/after the end does not; winner and final score are persisted', async () => {
  const w = await pkWorld(); const end = (pk(w) || {}).endsAt || w.clock.t + 5 * 60000;
  const s0 = w.clock.t; const live = w.db.begun[0].endsAtMs;
  w.clock.t = live - 1;
  await w.a.call('gift:send', { giftId: 'lips', quantity: 1, to: '60003', idempotencyKey: 'pk-dl-0001' });
  w.clock.t = live;
  await w.a.call('gift:send', { giftId: 'lips', quantity: 9, to: '60001', idempotencyKey: 'pk-dl-0002' });   // charged, but arrived at the deadline -> no stars
  assert.deepEqual(pk(w).teams, [0, 100]); assert.ok(end >= s0);
  const t = w.timers.filter((x) => !x.cleared && x.ms >= 0).pop(); await t.fn();   // server timer fires
  const fin = ev(w, 'pk:update').pop(); assert.equal(fin.running, false); assert.deepEqual(fin.result && { w: fin.result.winner, a: fin.result.a, b: fin.result.b }, { w: 1, a: 0, b: 100 });
  assert.deepEqual(w.db.finished[0], { battleId: '91', a: 0, b: 100, winner: 1 });
});

test('ISSUE 4: a running battle is rebuilt after a server restart with the right scores and the same absolute end time', async () => {
  const endsAt = 2_000_000 + 120000;
  const w = await world({ pkActive: { battleId: '91', mins: 5, endsAt, events: [{ key: 'tx-1', seat: 0, diamonds: 100, sender: { id: '60002', n: 'U2' } }, { key: 'tx-2', seat: 2, diamonds: 250, sender: { id: '60003', n: 'U3' } }] } });
  const owner = w.connect(w.users[0]); const r = await owner.call('room:join', { roomId: w.room.public_id });
  assert.equal(r.pk.running, true); assert.deepEqual(r.pk.teams, [100, 250]); assert.equal(r.pk.endsAt, endsAt);
  assert.ok(r.pk.serverNow <= endsAt, 'remaining time is endsAt - serverNow for every client');
});

// ---------------------------------------------------------------- ROOM LOCK (admin) enforced on the live app
test('ROOM LOCK: locked room requires PIN for all non-owners, including admins and reconnects', async () => {
  const w = await world();
  const owner = w.connect(w.users[0]); const inside = w.connect(w.users[1]);
  await owner.call('room:join', { roomId: w.room.public_id }); await inside.call('room:join', { roomId: w.room.public_id });
  w.roomStore._rooms[0].is_locked = true;                       // admin "lock"
  const denied = await w.connect(w.users[2]).call('room:join', { roomId: w.room.public_id });
  assert.equal(denied.ok, false); assert.equal(denied.error, 'room_locked');
  assert.equal((await w.connect(w.users[1]).call('room:join', { roomId: w.room.public_id })).ok, false, 'reconnect must also supply the PIN');
  const siteAdmin = mk(9, { role: 'admin' }); w.users.push(siteAdmin);
  assert.equal((await w.connect(siteAdmin).call('room:join', { roomId: w.room.public_id })).ok, false, 'site admins do not bypass room lock');
  w.roomStore._rooms[0].is_locked = false;
  assert.equal((await w.connect(w.users[2]).call('room:join', { roomId: w.room.public_id })).ok, true, 'unlock lets members in again');
});

// ---------------------------------------------------------------- WALLET / ADMIN
test('ADMIN WALLET: adjustments need a reason, never go negative, are audited, and a double submit applies once', async () => {
  const store = createMemoryWalletStore({ users: [{ id: 1 }, { id: 2 }] }); const wallet = createWalletService({ store });
  await assert.rejects(wallet.adminAdjust({ adminId: 1, userId: 2, currency: 'diamonds', delta: 10, reason: '' }), (e) => e.code === 'reason_required');
  const a = await wallet.adminAdjust({ adminId: 1, userId: 2, currency: 'diamonds', delta: 500, reason: 'manual top-up', idempotencyKey: 'adm-key-0001' });
  const b = await wallet.adminAdjust({ adminId: 1, userId: 2, currency: 'diamonds', delta: 500, reason: 'manual top-up', idempotencyKey: 'adm-key-0001' });
  assert.equal(a.replayed, false); assert.equal(b.replayed, true);
  assert.equal((await store.getBalance(2)).diamonds, 500);
  assert.equal(store._state().ledger.filter((l) => l.kind === 'admin_adjust').length, 1);
  assert.equal(store._state().audit.length, 1); assert.equal(store._state().audit[0].action, 'wallet.adjust');
  await assert.rejects(wallet.adminAdjust({ adminId: 1, userId: 2, currency: 'diamonds', delta: -501, reason: 'too much', idempotencyKey: 'adm-key-0002' }), (e) => e.code === 'insufficient_balance');
  assert.equal((await store.getBalance(2)).diamonds, 500, 'failed debit changed nothing');
  await assert.rejects(wallet.adminAdjust({ adminId: 1, userId: 2, currency: 'diamonds', delta: 5, reason: 'bad key', idempotencyKey: 'x' }), (e) => e.code === 'bad_idempotency_key');
});

test('ADMIN WALLET: pushWallet tells every device of that user (and nobody else) to re-read the server balance', () => {
  const sent = []; const hub = createHub({ rooms: {}, store: {}, findUserByPublicId: async () => null, io: { to: (k) => ({ emit: (e, p) => sent.push([k, e, p]) }) } });
  hub.pushWallet(42); assert.deepEqual(sent, [['u:42', 'wallet:changed', {}]]);
});

// ---------------------------------------------------------------- GAMES: duplicate / concurrent payment requests
test('GAMES: five simultaneous identical Teen Patti bets charge once; the balance can never go negative', async () => {
  const store = createMemoryWalletStore({ users: [{ id: 1 }] }); const wallet = createWalletService({ store }); const clock = { t: 7_000_000 };
  const tp = TP.createTeenPatti({ wallet, store, now: () => clock.t, timers: { setTimeout: () => ({}), clearTimeout() {} }, logger: { error() {} } });
  store.seed(1, { diamonds: 1_500_000 }); await tp.start();
  await Promise.all(Array.from({ length: 5 }, () => tp.bet(1, 'A', 1_000_000, 'tp-dupe-key-1')));
  assert.equal((await store.getBalance(1)).diamonds, 500_000);
  const res = await Promise.allSettled(Array.from({ length: 3 }, (_, i) => tp.bet(1, 'B', 500_000, 'tp-dupe-key-x' + i)));
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 1, 'only one of three distinct bets fits the balance');
  assert.equal((await store.getBalance(1)).diamonds, 0);
});

test('GAMES: Greedy Food Wheel is embedded in the former Greedy Baby popup and is server-only', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const m = html.match(/\bFW_B64=(["'])([A-Za-z0-9+/=]+)\1/); assert.ok(m, 'FW_B64');
  const game = Buffer.from(m[2], 'base64').toString('utf8');
  assert.match(game, /Greedy Market — Premium Food Wheel/);
  assert.match(game, /api\('\/api\/games\/fruitwheel\/bet'/);
  assert.doesNotMatch(game, /pickHouseSafeWinner|localStorage\.getItem\(\"fw_records/);
  assert.doesNotMatch(html, /GB_B64|greedybaby\.js|\/api\/games\/greedybaby/);
});

// ---------------------------------------------------------------- CLIENT (room bridge in a sandbox)
const bridgeCode = fs.readFileSync(path.join(__dirname, '../frontend/room-bridge.inc.js'), 'utf8').replace(/@@LT@@/g, '<');
function loadBridge({ me = '10' } = {}) {
  const log = { msgs: [], effects: [] };
  const S = { seats: Array.from({ length: 8 }, (_, i) => ({ locked: i > 0, muted: false, user: null })), vid: { on: false, list: [], cur: -1, loop: false }, contrib: [], hostPhoto: '/uploads/cached-owner.jpg' };
  const win = {};
  const ctx = {
    window: win, S, COLS: ['#111', '#222'], micOn: false, speakerOn: true, vidAuto: false,
    esc: (x) => String(x), addMsg: (h) => log.msgs.push(h), toast() {}, renderAll() {}, save() {},
    mySeat() { return S.seats.findIndex((s) => s.user && s.user.me); }, $() { return null; }, setInterval() { return 0; }, setTimeout() { return 0; }, clearTimeout() {},
    document: { getElementById: () => null, createElement: () => ({ style: {} }), head: { appendChild() {} }, addEventListener() {} },
    MU: { cur: -1, a: { paused: true, addEventListener() {} } }, vidInit() {}, vidParse: () => null, vidAdd: () => true, vidOpen: () => true, vidPlay() {}, vidSrc: null,
    GIFTS: [['🌹', 'Rose', 10, 'x', 'rose']], gIco: () => '[ico]', gbShow: (...a) => log.effects.push(['gb', ...a]), rcAdd() {}, cpGift() {}, fly() {}, gaPlay: () => log.effects.push(['ga']),
    lvN: () => 1, myG: () => 0, updTrophy() {}, pkRender() {}, rkPump() {}, rkBarSet() {}, RK_TARGET: 100,
    location: { origin: 'http://x' }, fetch: () => Promise.resolve({ status: 200, json: () => Promise.resolve({}) }), console,
    parent: { PP: { id: me }, VOX_ROOM_ID: null, VoxRoom: { frames: () => Promise.resolve({ owned: [] }) }, VoxVoice: {} }
  };
  ctx.window.addEventListener = () => {}; ctx.addEventListener = () => {}; ctx.self = ctx.window;
  vm.createContext(ctx); vm.runInContext(bridgeCode, ctx);
  return { ctx, S, log, RT: vm.runInContext('RT', ctx), A: vm.runInContext('rtAdapter', ctx), run: (c) => vm.runInContext(c, ctx) };
}
const cu = (id, extra) => Object.assign({ id: String(id), displayName: 'U' + id, photoUrl: null, level: 1 }, extra);
const seats9 = (occ) => Array.from({ length: 9 }, (_, i) => ({ index: i, locked: i > 0 && i < 8, muted: false, user: occ[i] || null }));

test('CLIENT ISSUE 2: "my" avatar is my own DP or none - never the room owner\'s picture (S.hostPhoto belongs to the owner in a live room)', () => {
  const c = loadBridge({ me: '11' });
  c.A.applySnapshot({ room: { id: '1', name: 'R', role: 'member', owner: cu(10, { photoUrl: '/uploads/owner.jpg' }) }, seats: seats9({ 8: cu(10, { photoUrl: '/uploads/owner.jpg' }) }), members: [cu(10, { photoUrl: '/uploads/owner.jpg' }), cu(11)], history: [] });
  assert.equal(c.S.hostPhoto, '/uploads/owner.jpg', 'the top seat / host card shows the owner');
  assert.equal(c.run('rtMine()'), null, 'a visitor without a DP gets the default avatar, not the owner\'s photo');
  c.A.onMemberUpdated(cu(11, { photoUrl: '/uploads/mine.png' }));
  assert.equal(c.run('rtMine()'), '/uploads/mine.png');
  assert.equal(c.S.hostPhoto, '/uploads/owner.jpg', 'my DP change never overwrites the owner\'s');
});

test('CLIENT ISSUE 2: onMemberUpdated replaces only that member (members, seat, top seat, owner card)', () => {
  const c = loadBridge({ me: '11' });
  const o = cu(10, { photoUrl: '/uploads/o.jpg' });
  c.A.applySnapshot({ room: { id: '1', name: 'R', role: 'member', owner: o }, seats: seats9({ 8: o, 2: cu(12, { photoUrl: '/uploads/x.jpg' }) }), members: [o, cu(11), cu(12, { photoUrl: '/uploads/x.jpg' })], history: [] });
  c.A.onMemberUpdated(cu(12, { photoUrl: null }));   // user 12 DP-banned
  assert.equal(c.S.seats[2].user.photo, null); assert.equal(c.S.seats[2].user.id, '12');
  assert.equal(c.RT.mem.find((m) => m.id === '10').photo, '/uploads/o.jpg', 'others keep their own DP');
  c.A.onMemberUpdated(cu(10, { photoUrl: '/uploads/o2.jpg' }));
  assert.equal(c.S.hostPhoto, '/uploads/o2.jpg'); assert.equal(c.RT.throne.photo, '/uploads/o2.jpg');
});

test('CLIENT ISSUE 1: a snapshot replaces any cached/stale seat occupant (nobody keeps an old name, id or avatar)', () => {
  const c = loadBridge({ me: '11' });
  c.S.seats[0] = { locked: false, muted: false, user: { id: '99', name: 'Rohan', photo: '/uploads/rohan.jpg', me: false } };   // restored from a stale cache
  c.A.applySnapshot({ room: { id: '1', name: 'R', role: 'member', owner: cu(10) }, seats: seats9({}), members: [cu(10), cu(11)], history: [] });
  assert.equal(c.S.seats.filter((s) => s.user).length, 0); assert.equal(c.S.ownerOn, false);
  c.A.applySeat({ index: 0, locked: false, muted: false, user: null }); assert.equal(c.S.seats[0].user, null);
  c.A.onMemberLeft({ userId: '99' }); assert.equal(c.S.seats.filter((s) => s.user).length, 0);
});

test('CLIENT ISSUE 3: a gift event is shown once (duplicates ignored), an unknown gift still appears in the chat, effects run once', () => {
  const c = loadBridge({ me: '11' });
  c.A.applySnapshot({ room: { id: '1', name: 'R', role: 'member', owner: cu(10) }, seats: seats9({ 2: cu(12) }), members: [cu(10), cu(11), cu(12)], history: [] });
  const g = { id: 'tx-1', giftId: 'rose', quantity: 2, from: cu(11), to: cu(12), at: new Date().toISOString() };
  c.A.onGift(g); c.A.onGift(g); c.A.onGift(g);
  assert.equal(c.log.msgs.length, 1); assert.equal(c.log.effects.filter((e) => e[0] === 'ga').length, 1);
  c.A.onGift({ id: 'tx-2', giftId: 'mystery-added-by-admin', quantity: 1, from: cu(11), to: cu(12), at: new Date().toISOString() });
  assert.equal(c.log.msgs.length, 2, 'a gift the client has no artwork for is still listed');
});

test('CLIENT ISSUE 3: join snapshot rebuilds gift lines from the database, merged with chat in time order, without replaying animations', () => {
  const c = loadBridge({ me: '11' });
  const t0 = Date.parse('2026-11-24T10:00:00Z');
  c.A.applySnapshot({
    room: { id: '1', name: 'R', role: 'member', owner: cu(10) }, seats: seats9({}), members: [cu(10), cu(11)],
    history: [{ id: '5', text: 'first', at: new Date(t0).toISOString(), from: cu(12) }, { id: '6', text: 'last', at: new Date(t0 + 3000).toISOString(), from: cu(12) }],
    gifts: [{ id: 'tx-9', giftId: 'rose', quantity: 1, from: cu(12), to: cu(10), at: new Date(t0 + 1500).toISOString() }]
  });
  assert.equal(c.log.msgs.length, 3); assert.match(c.log.msgs[0], /first/); assert.match(c.log.msgs[1], /Rose/); assert.match(c.log.msgs[2], /last/);
  assert.equal(c.log.effects.length, 0, 'history never replays animations');
  c.A.onGift({ id: 'tx-9', giftId: 'rose', quantity: 1, from: cu(12), to: cu(10), at: new Date(t0 + 1500).toISOString() });
  assert.equal(c.log.msgs.length, 3, 'a live event for a gift that is already in the snapshot is not shown twice');
});

// ---------------------------------------------------------------- CLIENT: one socket, no duplicated listeners
test('CLIENT ISSUE 3: emits issued before the token is ready share ONE socket (no duplicated gift/seat/chat listeners)', async () => {
  let release; const pending = new Promise((r) => { release = r; });
  let ioCalls = 0; const handlers = {};
  const sock = { on(e, f) { (handlers[e] = handlers[e] || []).push(f); }, emit(evt, payload, ack) { ack({ ok: true }); }, connect() {} };
  const w = { VoxApi: { ensureToken: () => pending, token: () => 't' }, io() { ioCalls++; return sock; }, crypto: { getRandomValues: (a) => a }, VOX_ROOM_ID: null };
  const ctx = { window: w, console, setTimeout, clearTimeout, Promise, Uint8Array, Array, Object };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/vox-room.js'), 'utf8'), ctx);
  const calls = [w.VoxRoom.seatTake(1), w.VoxRoom.chatSend('a'), w.VoxRoom.seatLeave(), w.VoxRoom.giftSend('rose', 1, '2')];
  release(); await Promise.all(calls);
  assert.equal(ioCalls, 1, 'exactly one connection');
  for (const e of ['gift:sent', 'seat:update', 'seats:sync', 'chat:message', 'pk:update', 'member:updated']) assert.equal((handlers[e] || []).length, 1, e + ' wired once');
});
