'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoomService } = require('../server/services/roomService');
const { createHub } = require('../server/sockets/hub');
const { createRoomMedia } = require('../server/media/roomMedia');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');

const mk = (id) => ({ id, public_id: '3000' + id, display_name: 'U' + id, photo_url: null, level: 1, role: 'user' });
function setup() {
  const users = [mk(1), mk(2), mk(3)];
  const store = createMemoryRoomStore(users); const rooms = createRoomService({ store });
  const events = []; let sid = 0;
  const io = { to: (k) => ({ emit: (evt, p) => events.push({ k, evt, p }) }) };
  const hub = createHub({ rooms, store, io, rosterDelayMs: 0, timers: { setTimeout: () => ({}), clearTimeout() {} }, findUserByPublicId: async (p) => users.find((u) => u.public_id === p) || null });
  const connect = (user) => { const h = {}; const s = { id: 's' + (++sid), data: { user, roomId: null }, join() {}, leave() {}, on(e, f) { h[e] = f; }, emit() {}, disconnect() {} }; hub.onConnection(s); s.call = (e, p) => new Promise((res) => h[e](p, res)); return s; };
  return { users, store, rooms, hub, events, connect };
}
const seatsOf = async (c, room) => (await c.store.getSeats(room.id)).filter((s) => s.user_id).map((s) => [s.seat_index, s.user_id]);

test('owner is on exactly ONE seat: top seat <-> numbered seat moves, never duplicates', async () => {
  const c = setup(); const { room } = await c.rooms.createRoom(c.users[0], { name: 'R' });
  const o = c.connect(c.users[0]); await o.call('room:join', { roomId: room.public_id });
  assert.equal((await o.call('seat:take', { index: 8 })).ok, true);          // top seat
  assert.deepEqual(await seatsOf(c, room), [[8, 1]]);
  assert.equal((await o.call('seat:take', { index: 0 })).ok, true);          // go down: top seat must be freed
  assert.deepEqual(await seatsOf(c, room), [[0, 1]]);
  assert.equal((await o.call('seat:take', { index: 8 })).ok, true);          // and back up: numbered seat freed
  assert.deepEqual(await seatsOf(c, room), [[8, 1]]);
  const snap = await o.call('room:join', { roomId: room.public_id });
  assert.equal(snap.seats.filter((s) => s.user && s.user.id === '30001').length, 1);
});

test('top seat is owner-only and cannot be locked / muted / kicked by others', async () => {
  const c = setup(); const { room } = await c.rooms.createRoom(c.users[0], { name: 'R' });
  await c.rooms.setRoomAdmin?.call; // (admin role set below through the store)
  await c.store.setRoomAdmin(room.id, 2, true);
  const m = c.connect(c.users[1]); await m.call('room:join', { roomId: room.public_id });
  assert.equal((await m.call('seat:take', { index: 8 })).error, 'owner_seat_only');
  const o = c.connect(c.users[0]); await o.call('room:join', { roomId: room.public_id }); await o.call('seat:take', { index: 8 });
  for (const [evt, p] of [['seat:lock', { index: 8, locked: true }], ['seat:mute', { index: 8, muted: true }], ['seat:kick', { index: 8 }]]) {
    const r = await m.call(evt, p); assert.equal(r.ok, false, evt); assert.equal(r.error, 'owner_seat_only', evt);
  }
  assert.deepEqual(await seatsOf(c, room), [[8, 1]]);
});

test('members and seats carry the role (owner / admin / member) so the UI can tell them apart', async () => {
  const c = setup(); const { room } = await c.rooms.createRoom(c.users[0], { name: 'R' });
  await c.store.setRoomAdmin(room.id, 2, true);
  const o = c.connect(c.users[0]); await o.call('room:join', { roomId: room.public_id });
  const a = c.connect(c.users[1]); await a.call('room:join', { roomId: room.public_id });
  const m = c.connect(c.users[2]); const j = await m.call('room:join', { roomId: room.public_id });
  const role = (id) => j.members.find((x) => x.id === id).role;
  assert.equal(role('30001'), 'owner'); assert.equal(role('30002'), 'admin'); assert.equal(role('30003'), 'member');
  await a.call('seat:take', { index: 0 });
  const j2 = await m.call('room:join', { roomId: room.public_id });
  assert.equal(j2.seats[0].user.role, 'admin');
});

test('room video: only owner/admin control it, everybody receives the same state, joiners get the current one', async () => {
  const c = setup(); const { room } = await c.rooms.createRoom(c.users[0], { name: 'R' });
  const o = c.connect(c.users[0]); await o.call('room:join', { roomId: room.public_id });
  const m = c.connect(c.users[1]); await m.call('room:join', { roomId: room.public_id });
  const st = { on: true, list: [{ t: 'v', id: 'dQw4w9WgXcQ', title: 'T<b>' }], cur: 0, loop: false };
  const denied = await m.call('media:video:set', st); assert.equal(denied.ok, false); assert.equal(denied.error, 'forbidden');
  const ok = await o.call('media:video:set', st); assert.equal(ok.ok, true);
  const ev = c.events.filter((e) => e.evt === 'media:video'); assert.equal(ev.length, 1);
  assert.equal(ev[0].p.list[0].title, 'Tb'); assert.equal(ev[0].p.playing, true); assert.equal(ev[0].p.rev, 1);
  const late = c.connect(c.users[2]); const j = await late.call('room:join', { roomId: room.public_id });
  assert.equal(j.video.cur, 0); assert.equal(j.video.list[0].id, 'dQw4w9WgXcQ');
});

test('room video state is validated (bad ids / junk dropped, list capped)', () => {
  const md = createRoomMedia({ now: () => 1000 });
  const v = md.set('1', { on: true, list: [{ t: 'v', id: 'bad id!' }, { t: 'x', id: 'dQw4w9WgXcQ' }, { t: 'pl', id: 'PLabcdefghijk' }, null, 5], cur: 5, loop: 1 });
  assert.equal(v.list.length, 1); assert.equal(v.list[0].t, 'pl'); assert.equal(v.cur, -1); assert.equal(v.playing, false);
  const many = md.set('2', { on: true, list: Array.from({ length: 80 }, () => ({ t: 'v', id: 'dQw4w9WgXcQ' })), cur: 3 });
  assert.equal(many.list.length, 50);
});

test('video startedAt restarts only when the playing item changes (late joiners can seek)', () => {
  let t = 1000; const md = createRoomMedia({ now: () => t });
  const L = [{ t: 'v', id: 'dQw4w9WgXcQ' }, { t: 'v', id: 'aaaaaaaaaaa' }];
  const a = md.set('1', { on: true, list: L, cur: 0 }); assert.equal(a.startedAt, 1000);
  t = 5000; const b = md.set('1', { on: true, list: L, cur: 0 }); assert.equal(b.startedAt, 1000);  // same item: keep position
  t = 9000; const c = md.set('1', { on: true, list: L, cur: 1 }); assert.equal(c.startedAt, 9000);  // new item: restart
  const d = md.set('1', { on: false, list: L, cur: 1 }); assert.equal(d.playing, false); assert.equal(d.startedAt, 0);
});
