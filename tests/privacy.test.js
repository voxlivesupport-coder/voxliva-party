'use strict';
// SVIP-screen privacy toggles: validation + server-side enforcement (visits, DMs, room presence).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthService } = require('../server/auth/authService');
const { createProfileService } = require('../server/services/profileService');
const { createDmService } = require('../server/services/dmService');
const { createRoomService } = require('../server/services/roomService');
const { createHub } = require('../server/sockets/hub');
const { createMemoryStore } = require('./helpers/memoryStore');
const { createMemoryProfileStore } = require('./helpers/memoryProfileStore');
const { createMemoryDmStore } = require('./helpers/memoryDmStore');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');

async function world() {
  let t = 1_700_000_000_000;
  const base = createMemoryStore(() => t);
  const pstore = createMemoryProfileStore(base, () => t);
  const cfg = { jwtSecret: 'q'.repeat(48), accessTtl: 900, refreshTtlDays: 30, otpTtl: 300, otpMaxAttempts: 5 };
  const auth = createAuthService({ store: base, config: cfg, now: () => t });
  const mk = async (n) => { await auth.register({ username: n, password: 'password123', displayName: n }, 'ip' + n); return base._users.find((u) => u.username === n); };
  const profile = createProfileService({ store: pstore });
  const dm = createDmService({ store: createMemoryDmStore(base, () => t), findUserByPublicId: base.findByPublicId, isFollowing: pstore.isFollowing });
  return { base, pstore, profile, dm, mk };
}

test('settings default to false and update only with real booleans', async () => {
  const w = await world(); const a = await w.mk('alice');
  assert.deepEqual((await w.profile.getSettings(a)).settings, { hideVisitorRecords: false, avoidDisturbing: false, hideOnlineStatus: false, wornMedals: [] });
  const r = await w.profile.updateSettings(a, { hideVisitorRecords: true });
  assert.deepEqual(r.settings, { hideVisitorRecords: true, avoidDisturbing: false, hideOnlineStatus: false, wornMedals: [] });
  for (const bad of [{ avoidDisturbing: 'yes' }, { hideOnlineStatus: 1 }, {}, { unknown: true }]) {
    await assert.rejects(() => w.profile.updateSettings(a, bad), (e) => e.code === 'validation_error');
  }
});

test('Hide visitor records: no visit is stored when the viewer hides', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob');
  await w.profile.updateSettings(a, { hideVisitorRecords: true });
  const hidden = await w.pstore.findByPublicId(a.public_id);          // fresh row, as the auth middleware would load it
  await w.profile.getProfile(hidden, b.public_id);
  assert.equal(w.pstore._visits.length, 0);
  await w.profile.updateSettings(a, { hideVisitorRecords: false });
  await w.profile.getProfile(await w.pstore.findByPublicId(a.public_id), b.public_id);
  assert.equal(w.pstore._visits.length, 1);
});

test('Avoid Disturbing: only people the recipient follows can DM; others get 403', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob'); const c = await w.mk('carol');
  await w.profile.updateSettings(b, { avoidDisturbing: true });
  await assert.rejects(() => w.dm.send(a, b.public_id, 'hi'), (e) => e.code === 'recipient_restricted' && e.status === 403);
  await w.pstore.follow(b.id, a.id);                                   // bob follows alice -> allowed
  assert.equal((await w.dm.send(a, b.public_id, 'hi')).message.from, 'me');
  await assert.rejects(() => w.dm.send(c, b.public_id, 'hey'), (e) => e.code === 'recipient_restricted');
  await w.profile.updateSettings(b, { avoidDisturbing: false });
  assert.equal((await w.dm.send(c, b.public_id, 'hey')).message.from, 'me');
});

test('Hide Online Status: invisible in member list and join/leave events, still sees self', async () => {
  const mk = (id) => ({ id, public_id: '2000' + id, display_name: 'U' + id, photo_url: null, level: 1, role: 'user' });
  const users = [mk(1), mk(2), mk(3)]; users[1].hide_online_status = true;
  const store = createMemoryRoomStore(users); const rooms = createRoomService({ store });
  const events = []; let sid = 0;
  const io = { to: (k) => ({ emit: (evt, p) => events.push({ evt, p }) }) };
  const timers = { setTimeout: (fn) => ({ fn }), clearTimeout() {} };
  const hub = createHub({ rooms, store, io, graceMs: 15000, timers, findUserByPublicId: async (pid) => users.find((u) => u.public_id === pid) || null });
  const connect = (user) => { const h = {}; const s = { id: 's' + (++sid), data: { user, roomId: null }, rooms: new Set(), join() {}, leave() {}, on(e, f) { h[e] = f; }, emit() {}, disconnect() {} }; hub.onConnection(s); s.call = (e, p) => new Promise((res) => h[e](p, res)); return s; };
  const { room } = await rooms.createRoom(users[0], { name: 'R' });
  const hidden = connect(users[1]); const normal = connect(users[2]);
  const rj = await hidden.call('room:join', { roomId: room.public_id });
  assert.equal(events.filter((e) => e.evt === 'room:member-joined').length, 0);
  assert.ok(rj.members.some((m) => m.id === users[1].public_id), 'hidden user still sees themselves');
  const nj = await normal.call('room:join', { roomId: room.public_id });
  assert.equal(nj.members.some((m) => m.id === users[1].public_id), false, 'others cannot see the hidden user');
  assert.equal(events.filter((e) => e.evt === 'room:member-joined').length, 1);
});
