'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { createRoomService } = require('../server/services/roomService');
const { createHub } = require('../server/sockets/hub');
const { createSalaryService } = require('../server/salary/salaryService');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');

const mk = (id) => ({ id, public_id: '2000000' + id, display_name: 'U' + id, photo_url: null, level: 1, role: 'user' });
async function setup(wallet) {
  const users = [mk(1), mk(2)], store = createMemoryRoomStore(users), rooms = createRoomService({ store }), calls = [];
  const voice = { setPublish: async (r, id, can) => { calls.push(['publish', id, can]); }, removeParticipant: async (r, id) => { calls.push(['remove', id]); } };
  const hub = createHub({ rooms, store, wallet, voice, io: { to: () => ({ emit() {} }) }, rosterDelayMs: 0, findUserByPublicId: async (p) => users.find((u) => u.public_id === p) || null });
  let sid = 0;
  const connect = (user) => {
    const h = {}; const s = { id: 's' + (++sid), data: { user }, join() {}, leave() {}, emit() {}, to: () => ({ emit() {} }), on(e, f) { h[e] = f; } };
    hub.onConnection(s); return (evt, p) => new Promise((res) => h[evt](p, res));
  };
  const { room } = await rooms.createRoom(users[0], { name: 'R' });
  await rooms.setSeatLocked(users[0], room, 1, false);
  return { users, store, rooms, room, hub, calls, connect };
}

test('the room feed only restores gifts from the last 30 seconds', async () => {
  const gift = (id, ageMs) => ({ id, gift_id: 'rose', quantity: 1, diamonds_spent: 10, idempotency_key: 'k' + id + '#2', created_at: new Date(Date.now() - ageMs), sender_public_id: '20000002', sender_name: 'U2', receiver_public_id: '20000001', receiver_name: 'U1' });
  const c = await setup({ roomGifts: async () => [gift('2', 1000), gift('1', 60000)] });
  const r = await c.connect(c.users[1])('room:join', { roomId: c.room.public_id });
  assert.equal(r.gifts.length, 1);
});

test('taking a muted seat never grants microphone publishing', async () => {
  const c = await setup();
  await c.store.setSeatMuted(c.room.id, 1, true);
  const call = c.connect(c.users[1]); await call('room:join', { roomId: c.room.public_id });
  assert.equal((await call('seat:take', { index: 1 })).ok, true);
  assert.deepEqual(c.calls.filter((x) => x[0] === 'publish').pop(), ['publish', '20000002', false]);
});

test('a listener publishing with an old token is revoked', async () => {
  const c = await setup();
  await c.hub.handleVoiceWebhook({ event: 'track_published', room: { name: 'room-' + c.room.public_id }, participant: { identity: '20000002' } });
  assert.deepEqual(c.calls, [['publish', '20000002', false]]);
});

test('eviction frees the seat and removes the voice participant at once', async () => {
  const c = await setup();
  const call = c.connect(c.users[1]); await call('room:join', { roomId: c.room.public_id }); await call('seat:take', { index: 1 });
  await c.hub.evictUser(2);
  assert.equal((await c.store.getSeats(c.room.id)).some((s) => s.user_id === 2), false);
  assert.ok(c.calls.some((x) => x[0] === 'remove' && x[1] === '20000002'));
});

test('a partly paid salary week cannot be recalculated', async () => {
  let saved = 0;
  const p = { id: 1, startsAt: 0, endsAt: 1, status: 'calculated' };
  const svc = createSalaryService({ now: () => 0.5, store: {
    getSettings: async () => ({ closeDow: 1, closeMinute: 0, tzOffset: 330 }), latestPeriod: async () => ({ ...p, endsAt: 1 }), getPeriod: async () => ({ ...p, endsAt: 0 }),
    listPayouts: async () => [{ status: 'paid' }], saveCalculation: async () => { saved++; } } });
  await assert.rejects(svc.calculate(1, null), (e) => e.code === 'partly_paid');
  assert.equal(saved, 0);
});

test('optional tier correction matches the published policy page exactly', () => {
  const html = fs.readFileSync(__dirname + '/../public/policy/weekly-target.html', 'utf8');
  const num = (s) => Math.round(parseFloat(s) * (s.endsWith('B') ? 1e9 : 1e6));
  const policy = [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].map((m) => m[1].replace(/<[^>]+>/g, ' ').trim().split(/\s+/)).filter((r) => r.length === 3 && /^\d+$/.test(r[0]));
  const sql = fs.readFileSync(__dirname + '/../database/optional/salary_tiers_published_policy.sql', 'utf8');
  const rows = [...sql.matchAll(/\((\d+),(\d+),(\d+)\)/g)].map((m) => m.slice(1).map(Number));
  assert.equal(policy.length, 19);
  assert.deepEqual(rows, policy.map((r) => [Number(r[0]), num(r[1]), num(r[2])]));
});

test('a ban on one instance evicts the user from a room held by another', async () => {
  const c = await setup();
  const call = c.connect(c.users[1]); await call('room:join', { roomId: c.room.public_id }); await call('seat:take', { index: 1 });
  const relayed = [];
  const other = createHub({ rooms: c.rooms, store: c.store, io: { to: () => ({ emit() {} }) } });
  other.bind({ on() {}, to: () => ({ emit() {} }), emit() {}, serverSideEmit: (name, msg) => relayed.push([name, msg]) });
  await other.evictUser(2);
  assert.deepEqual(relayed, [['vox:moderation', { kind: 'evict', userId: 2 }]]);
  await c.hub.applyRemote(relayed[0][1]);
  assert.equal((await c.store.getSeats(c.room.id)).some((s) => s.user_id === 2), false);
});

test('reading an existing wallet balance does not write', async () => {
  const db = require('../server/db'), original = db.getPool, seen = [];
  db.getPool = () => ({ query: async (sql) => { seen.push(sql); return { rows: [{ diamonds: '5', beans: '0' }] }; } });
  try {
    delete require.cache[require.resolve('../server/wallet/pgWalletStore')];
    const m = require('../server/wallet/pgWalletStore');
    const store = m.createPgWalletStore ? m.createPgWalletStore() : (m.pgWalletStore || m);
    assert.deepEqual(await store.getBalance(1), { diamonds: 5, beans: 0 });
    assert.equal(seen.some((s) => /INSERT/i.test(s)), false);
  } finally { db.getPool = original; }
});

test('a failed ranking read is not reported as an empty ranking', async () => {
  const c = await setup({ roomContrib: async () => { throw new Error('db down'); } });
  const r = await c.connect(c.users[1])('room:join', { roomId: c.room.public_id });
  assert.equal(r.ok, true);
  assert.equal(r.contrib, undefined);
});

test('the join response hands the room screen everything it reads, including the ranking', () => {
  const page = fs.readFileSync(__dirname + '/../public/index.html', 'utf8');
  const relay = fs.readFileSync(__dirname + '/../public/js/vox-room.js', 'utf8');
  const body = page.slice(page.indexOf('applySnapshot: function (d) {'), page.indexOf('applySnapshot: function (d) {') + 3500);
  const sent = relay.match(/call\('applySnapshot', \{(.*?)\}\); return ack;/)[1];
  for (const k of ['contrib', 'giftTotal', 'gifts', 'history']) { assert.ok(body.includes('d.' + k), 'screen reads ' + k); assert.ok(sent.includes(k + ': ack.' + k), 'relay forwards ' + k); }
});
