'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoomService } = require('../server/services/roomService');
const { createHub } = require('../server/sockets/hub');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');

const mk = (id, role = 'user') => ({ id, public_id: '2000' + id, display_name: 'U' + id, photo_url: null, level: 1, role });

function setup() {
  const users = [mk(1), mk(2), mk(3)];
  const store = createMemoryRoomStore(users);
  const rooms = createRoomService({ store });
  const events = []; const timers = []; let sid = 0;
  const io = { to: (k) => ({ emit: (evt, p) => events.push({ k, evt, p }) }) };
  const fakeTimers = { setTimeout: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; }, clearTimeout: (t) => { if (t) t.cleared = true; } };
  const hub = createHub({ rooms, store, io, graceMs: 15000, rosterDelayMs: 0, timers: fakeTimers, findUserByPublicId: async (pid) => users.find((u) => u.public_id === pid) || null });
  const connect = (user) => {
    const handlers = {}; const own = [];
    const s = { id: 's' + (++sid), data: { user, roomId: null }, rooms: new Set(), emitted: [],
      join(k) { this.rooms.add(k); }, leave(k) { this.rooms.delete(k); }, on(e, f) { handlers[e] = f; },
      emit(e, p) { this.emitted.push({ e, p }); }, disconnect() {}, _h: handlers };
    hub.onConnection(s);
    s.call = (evt, payload) => new Promise((res) => handlers[evt](payload, res));
    return s;
  };
  return { users, store, rooms, hub, events, timers, connect };
}
async function ownerRoom(ctx) { const { room } = await ctx.rooms.createRoom(ctx.users[0], { name: 'R' }); return room; }
const evts = (ctx, name) => ctx.events.filter((e) => e.evt === name);

test('join returns snapshot, announces first join only; unknown room refused', async () => {
  const c = setup(); const room = await ownerRoom(c);
  const a = c.connect(c.users[1]);
  const r = await a.call('room:join', { roomId: room.public_id });
  assert.equal(r.ok, true); assert.equal(r.seats.length, 9); assert.equal(r.room.ownerId, '20001'); assert.equal(r.room.role, 'member');
  assert.equal(evts(c, 'room:member-joined').length, 1);
  const a2 = c.connect(c.users[1]); await a2.call('room:join', { roomId: room.public_id });   // second tab
  assert.equal(evts(c, 'room:member-joined').length, 1);
  assert.equal(c.hub.onlineCount(room.public_id), 1);
  const bad = await a.call('room:join', { roomId: '999999' });
  assert.equal(bad.ok, false); assert.equal(bad.error, 'room_not_found');
});
test('seat/chat actions require joining first', async () => {
  const c = setup(); await ownerRoom(c);
  const a = c.connect(c.users[1]);
  for (const [evt, p] of [['seat:take', { index: 0 }], ['chat:send', { text: 'hi' }], ['seat:leave', {}]]) {
    const r = await a.call(evt, p); assert.equal(r.ok, false); assert.equal(r.error, 'not_in_room');
  }
});
test('take seat broadcasts; locked seat refused for member', async () => {
  const c = setup(); const room = await ownerRoom(c);
  const a = c.connect(c.users[1]); await a.call('room:join', { roomId: room.public_id });
  const denied = await a.call('seat:take', { index: 8 }); assert.equal(denied.ok, false); assert.equal(denied.error, 'owner_seat_only'); // top seat = owner only
  await c.rooms.setSeatLocked(c.users[0], room, 1, false);
  assert.equal((await a.call('seat:take', { index: 1 })).ok, true);
  assert.equal(evts(c, 'seats:sync').length, 1);
  const r = await a.call('seat:take', { index: 2 }); assert.equal(r.ok, false); assert.equal(r.error, 'seat_locked');
  const holder = await c.hub.seatHolder(room, '20002'); assert.equal(holder.index, 1);
});
test('reconnect within grace keeps seat and cancels removal timer', async () => {
  const c = setup(); const room = await ownerRoom(c);
  const a = c.connect(c.users[1]); await a.call('room:join', { roomId: room.public_id }); await c.rooms.setSeatLocked(c.users[0], room, 1, false); await a.call('seat:take', { index: 1 });
  a._h.disconnect();                                     // network drop
  assert.equal(c.timers.length, 1); assert.equal(c.timers[0].ms, 15000);
  const b = c.connect(c.users[1]); const r = await b.call('room:join', { roomId: room.public_id });
  assert.equal(c.timers[0].cleared, true);
  assert.equal(r.seats[1].user.id, '20002');             // seat preserved
  assert.equal(evts(c, 'room:member-joined').length, 1); // no join noise
  assert.equal(evts(c, 'room:member-left').length, 0);
});
test('grace expiry frees seat and announces leave', async () => {
  const c = setup(); const room = await ownerRoom(c);
  const a = c.connect(c.users[1]); await a.call('room:join', { roomId: room.public_id }); await c.rooms.setSeatLocked(c.users[0], room, 1, false); await a.call('seat:take', { index: 1 });
  a._h.disconnect(); await c.timers[0].fn();
  assert.equal(c.hub.onlineCount(room.public_id), 0);
  assert.equal((await c.store.getSeats(room.id))[1].user_id, null);
  assert.equal(evts(c, 'room:member-left')[0].p.reason, 'disconnected');
});
test('second device keeps presence when first disconnects', async () => {
  const c = setup(); const room = await ownerRoom(c);
  const a = c.connect(c.users[1]); const a2 = c.connect(c.users[1]);
  await a.call('room:join', { roomId: room.public_id }); await a2.call('room:join', { roomId: room.public_id });
  a._h.disconnect(); assert.equal(c.timers.length, 0); assert.equal(c.hub.isPresent(room.public_id, 2), true);
});
test('chat: broadcast with server-side identity, persisted, rate limited after 5 per 3s', async () => {
  const c = setup(); const room = await ownerRoom(c);
  const a = c.connect(c.users[1]); await a.call('room:join', { roomId: room.public_id });
  const ok = await a.call('chat:send', { text: 'hello', from: { id: 'spoofed' } });
  assert.equal(ok.ok, true);
  const m = evts(c, 'chat:message')[0].p; assert.equal(m.from.id, '20002'); assert.equal(m.text, 'hello');
  for (let i = 0; i < 4; i++) assert.equal((await a.call('chat:send', { text: 'x' + i })).ok, true);
  const lim = await a.call('chat:send', { text: 'too many' }); assert.equal(lim.ok, false); assert.equal(lim.error, 'rate_limited');
  const b = c.connect(c.users[2]); const j = await b.call('room:join', { roomId: room.public_id });
  assert.equal(j.history.length, 5);
});
test('kick: only mod; target banned, loses seat, cannot rejoin', async () => {
  const c = setup(); const room = await ownerRoom(c);
  const own = c.connect(c.users[0]); const m = c.connect(c.users[1]); const t = c.connect(c.users[2]);
  for (const s of [own, m, t]) await s.call('room:join', { roomId: room.public_id });
  await t.call('seat:take', { index: 0 });
  const denied = await m.call('room:kick', { userId: '20003' }); assert.equal(denied.ok, false); assert.equal(denied.error, 'forbidden');
  const ok = await own.call('room:kick', { userId: '20003' }); assert.equal(ok.ok, true);
  assert.equal(t.emitted.some((x) => x.e === 'room:kicked'), true);
  assert.equal((await c.store.getSeats(room.id))[1].user_id, null);
  const re = await t.call('room:join', { roomId: room.public_id }); assert.equal(re.ok, false); assert.equal(re.error, 'room_kicked');
  assert.equal((await own.call('room:kick', { userId: 'nope' })).error, 'not_found');
});
test('switching rooms leaves the previous room and its seat', async () => {
  const c = setup(); const r1 = await ownerRoom(c);
  const { room: r2 } = await c.rooms.createRoom(c.users[2], { name: 'R2' });
  const a = c.connect(c.users[1]); await a.call('room:join', { roomId: r1.public_id }); await a.call('seat:take', { index: 0 });
  await a.call('room:join', { roomId: r2.public_id });
  assert.equal(c.hub.isPresent(r1.public_id, 2), false); assert.equal(c.hub.isPresent(r2.public_id, 2), true);
  assert.equal((await c.store.getSeats(r1.id))[0].user_id, null);
});
test('close room: only owner; everyone removed and notified', async () => {
  const c = setup(); const room = await ownerRoom(c);
  const own = c.connect(c.users[0]); const m = c.connect(c.users[1]);
  await own.call('room:join', { roomId: room.public_id }); await m.call('room:join', { roomId: room.public_id });
  assert.equal((await m.call('room:close', {})).error, 'forbidden');
  assert.equal((await own.call('room:close', {})).ok, true);
  assert.equal(evts(c, 'room:closed').length, 1); assert.equal(c.hub.onlineCount(room.public_id), 0);
});
test('revalidateAll disconnects sockets whose session is no longer valid', async () => {
  const c = setup(); const room = await ownerRoom(c);
  const auth = { authenticate: async (t) => { if (t === 'bad') throw new Error('x'); return {}; } };
  const hub = createHub({ rooms: c.rooms, store: c.store, authService: auth, findUserByPublicId: async () => null });
  const good = { id: 'g', data: { user: c.users[1], token: 'ok' }, on() {}, emit() {}, disconnect() { this.gone = true; } };
  const bad = { id: 'b', data: { user: c.users[2], token: 'bad' }, on() {}, emit(e) { this.e = e; }, disconnect() { this.gone = true; } };
  hub.onConnection(good); hub.onConnection(bad);
  assert.equal(await hub.revalidateAll(), 1); assert.equal(bad.gone, true); assert.equal(bad.e, 'auth:expired'); assert.equal(good.gone, undefined);
});

test('room:join snapshot carries the owner card (name/photo) so guests can render the host', async () => {
  const { roomDto } = require('../server/sockets/hub');
  const dto = roomDto({ public_id: '123456', name: 'R', announcement: '', photo_url: null, badge: '18', theme: 'castle', owner_public_id: '48151623', owner_name: 'Mira', owner_photo: '/uploads/x.jpg' }, 'member');
  assert.deepEqual(dto.owner, { id: '48151623', displayName: 'Mira', photoUrl: '/uploads/x.jpg' });
  assert.equal(dto.role, 'member');
  assert.equal(roomDto({ public_id: '1', name: 'n' }, 'owner').owner, undefined);
});

test('room admin assignment is owner-only, persists server role and broadcasts updated member role', async () => {
  const c = setup(); const room = await ownerRoom(c);
  const owner = c.connect(c.users[0]), member = c.connect(c.users[1]);
  await owner.call('room:join', { roomId: room.public_id });
  await member.call('room:join', { roomId: room.public_id });
  const denied = await member.call('room:admin:set', { userId: c.users[2].public_id, admin: true });
  assert.equal(denied.ok, false); assert.equal(denied.error, 'forbidden');
  const promoted = await owner.call('room:admin:set', { userId: c.users[1].public_id, admin: true });
  assert.equal(promoted.ok, true); assert.equal(promoted.admin, true);
  assert.equal(await c.store.isRoomAdmin(room.id, c.users[1].id), true);
  const update = evts(c, 'member:updated').at(-1);
  assert.equal(update.p.user.id, c.users[1].public_id); assert.equal(update.p.user.role, 'admin');
  const demoted = await owner.call('room:admin:set', { userId: c.users[1].public_id, admin: false });
  assert.equal(demoted.ok, true); assert.equal(await c.store.isRoomAdmin(room.id, c.users[1].id), false);
});
