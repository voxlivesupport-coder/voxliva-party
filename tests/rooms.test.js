'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoomService } = require('../server/services/roomService');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');

const mk = (id, role = 'user') => ({ id, public_id: '1000' + id, display_name: 'U' + id, photo_url: null, level: 1, role });
function setup() {
  const users = [mk(1), mk(2), mk(3), mk(9, 'admin')];
  const store = createMemoryRoomStore(users);
  return { users, store, svc: createRoomService({ store }) };
}
const code = (c) => (e) => e.code === c;

test('create room: one open room per owner, 8 numbered seats + owner top seat, seat 0 open, 1-7 locked, top seat never locked', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: '  My <b>Room' });
  assert.equal(room.name, 'My bRoom');
  assert.equal(room.public_id, users[0].public_id);
  await assert.rejects(svc.createRoom(users[0], { name: 'again' }), code('room_exists'));
  const snap = await svc.snapshot(room.public_id);
  assert.equal(snap.seats.length, 9);
  assert.deepEqual(snap.seats.map((s) => s.locked), [false, true, true, true, true, true, true, true, false]);
});
test('empty/oversized name rejected / truncated', async () => {
  const { svc, users } = setup();
  await assert.rejects(svc.createRoom(users[0], { name: '   ' }), code('validation_error'));
  const { room } = await svc.createRoom(users[0], { name: 'x'.repeat(100) });
  assert.equal(room.name.length, 30);
});
test('seat take: open ok, locked refused for members, owner may use locked, taken refused, moving frees old seat', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'R' });
  await assert.rejects(svc.takeSeat(users[1], room, 8), code('owner_seat_only'));   // top seat: owner only
  await svc.setSeatLocked(users[0], room, 1, false);
  await svc.takeSeat(users[1], room, 1);
  await svc.takeSeat(users[2], room, 0);               // seat No.1 is a normal seat for everyone
  await assert.rejects(svc.setSeatLocked(users[0], room, 8, true), code('owner_seat_only'));
  await assert.rejects(svc.takeSeat(users[2], room, 3), code('seat_locked'));
  await svc.takeSeat(users[0], room, 3);               // owner can use a locked seat
  await svc.takeSeat(users[0], room, 4);               // moving
  const seats = (await svc.snapshot(room.public_id)).seats;
  assert.equal(seats[3].user_id, null); assert.equal(seats[4].user_id, 1);
  await assert.rejects(svc.takeSeat(users[1], room, 9), code('bad_seat'));
  await assert.rejects(svc.takeSeat(users[1], room, '1.5'), code('bad_seat'));
});
test('only owner/admin/site-admin can lock/mute/kick; locking kicks occupant', async () => {
  const { svc, users, store } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'R' });
  await svc.takeSeat(users[0], room, 0);
  await assert.rejects(svc.setSeatLocked(users[2], room, 0, true), code('forbidden'));
  await assert.rejects(svc.setSeatMuted(users[2], room, 0, true), code('forbidden'));
  await assert.rejects(svc.kickFromSeat(users[2], room, 0), code('forbidden'));
  const r = await svc.setSeatLocked(users[0], room, 0, true);
  assert.equal(r.kickedUserId, 1);
  await svc.setSeatLocked(users[3], room, 0, false);   // site admin
  await svc.setAdmin(users[0], room, 2, true);
  assert.equal(await svc.roleOf(room, users[1]), 'admin');
});
test('admin management: only owner assigns; admin cannot ban owner or another admin; owner can', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'R' });   // owner id 1
  await assert.rejects(svc.setAdmin(users[1], room, 3, true), code('forbidden'));
  await assert.rejects(svc.setAdmin(users[0], room, 1, true), code('bad_target'));
  await svc.setAdmin(users[0], room, 2, true);
  await svc.setAdmin(users[0], room, 3, true);
  await assert.rejects(svc.banUser(users[1], room, 1), code('forbidden'));   // admin -> owner
  await assert.rejects(svc.banUser(users[1], room, 3), code('forbidden'));   // admin -> admin
  await svc.banUser(users[0], room, 3);                                      // owner -> admin ok
  assert.equal(await svc.isBanned(room, 3), true);
  assert.equal(await svc.isBanned(room, 2), false);
});
test('chat: sanitised, empty rejected, history ordered and paged', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'R' });
  await assert.rejects(svc.postMessage(users[0], room, '  <> '), code('validation_error'));
  for (let i = 0; i < 5; i++) await svc.postMessage(users[1], room, 'm' + i);
  const all = await svc.history(room, { limit: 3 });
  assert.deepEqual(all.map((m) => m.body), ['m2', 'm3', 'm4']);
  const older = await svc.history(room, { beforeId: all[0].id, limit: 10 });
  assert.deepEqual(older.map((m) => m.body), ['m0', 'm1']);
});
test('closed room cannot be loaded; only owner/site admin can close', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'R' });
  await assert.rejects(svc.closeRoom(users[1], room.public_id), code('forbidden'));
  await svc.closeRoom(users[0], room.public_id);
  await assert.rejects(svc.load(room.public_id), code('room_not_found'));
  await svc.createRoom(users[0], { name: 'new' }); // owner may open a new one
});
test('theme whitelist enforced on update', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'R' });
  await assert.rejects(svc.updateRoom(users[0], room.public_id, { theme: '<script>' }), code('validation_error'));
  const r = await svc.updateRoom(users[0], room.public_id, { theme: 'moon' });
  assert.equal(r.room.theme, 'moon');
});

test('room list item exposes announcement, owner card and live online count (no internal ids)', () => {
  const { roomListItem } = require('../server/routes/rooms');
  const row = { id: 7, owner_id: 3, public_id: '123456', name: 'Chill', announcement: 'Welcome!', photo_url: null, badge: '18', theme: 'castle', owner_public_id: '48151623', owner_name: 'Mira', owner_photo: null, seated: 2, password_hash: 'x' };
  const dto = roomListItem(row, { 123456: 5, '123456': 5 });
  assert.deepEqual(dto, { id: '123456', name: 'Chill', announcement: 'Welcome!', photoUrl: null, badge: '18', theme: 'castle', owner: { id: '48151623', displayName: 'Mira', photoUrl: null }, online: 5, seated: 2 });
  assert.equal(roomListItem({ ...row, announcement: null }, {}).announcement, '');
  assert.equal(roomListItem(row, undefined).online, 0);
});

test('closing a room is an OWNER power: neither a room admin nor a member can close it', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'R' });
  await svc.setAdmin(users[0], room, users[1].id, true);
  await assert.rejects(svc.closeRoom(users[2], room.public_id), code('forbidden'));
  await assert.rejects(svc.closeRoom(users[1], room.public_id), code('forbidden')); // owner power never moves to an admin
  await svc.closeRoom(users[0], room.public_id);
  await assert.rejects(svc.load(room.public_id), code('room_not_found'));
});

test('room lock uses a four-digit PIN, only owner bypasses, admins are not exempt, owner-only changes', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'Private' });
  await svc.setAdmin(users[0], room, users[1].id, true);
  await assert.rejects(svc.setRoomLock(users[1], room.public_id, true, '1234'), code('forbidden'));
  await assert.rejects(svc.setRoomLock(users[0], room.public_id, true, '12ab'), code('bad_room_pin'));
  await svc.setRoomLock(users[0], room.public_id, true, '4826');
  const locked = await svc.load(room.public_id);
  assert.equal(await svc.canEnter(users[0], locked), true);
  await assert.rejects(svc.canEnter(users[1], locked), code('room_locked'));
  await assert.rejects(svc.canEnter(users[1], locked, '1111'), code('room_locked'));
  assert.equal(await svc.canEnter(users[1], locked, '4826'), true);
  await svc.setRoomLock(users[0], room.public_id, false);
  assert.equal(await svc.canEnter(users[1], await svc.load(room.public_id)), true);
});

test('kick is temporary for one hour; block is permanent until owner unblocks', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'Moderation' });
  const kicked = await svc.kickUser(users[0], room, users[1].id);
  assert.equal(kicked.kicked, true);
  assert.ok(Date.parse(kicked.kickedUntil) - Date.now() > 59 * 60 * 1000);
  await assert.rejects(svc.canEnter(users[1], room), code('room_kicked'));
  await svc.banUser(users[0], room, users[2].id);
  await assert.rejects(svc.canEnter(users[2], room), code('room_blocked'));
  await svc.unblockUser(users[0], room, users[2].id);
  assert.equal(await svc.canEnter(users[2], room), true);
});

test('concurrent seat requests for one open seat have exactly one winner (in-memory unit test)', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'Concurrent' });
  const results = await Promise.allSettled([svc.takeSeat(users[1], room, 0), svc.takeSeat(users[2], room, 0)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected' && r.reason.code === 'seat_taken').length, 1);
  const seats = (await svc.snapshot(room.public_id)).seats;
  assert.equal(seats.filter((s) => s.user_id !== null).length, 1);
});


test('God of Power: persistent global grant acts as room moderator, bypasses room PIN and can remove the room owner', async () => {
  const { svc, users, store } = setup();
  const gods = new Set([2]);
  store.isGodOfPower = async (id) => gods.has(id);
  const { room } = await svc.createRoom(users[0], { name: 'Private' });
  await svc.setRoomLock(users[0], room.public_id, true, '2468');
  assert.equal(await svc.canEnter(users[1], room, ''), true);
  assert.equal(await svc.roleOf(room, users[1]), 'god');
  await svc.takeSeat(users[1], room, 8);
  const kicked = await svc.kickUser(users[1], room, users[0].id);
  assert.equal(kicked.kicked, true);
});

test('God of Power anti-kick: ordinary room moderators cannot kick or remove a God seat', async () => {
  const { svc, users, store } = setup();
  const gods = new Set([3]);
  store.isGodOfPower = async (id) => gods.has(id);
  const { room } = await svc.createRoom(users[0], { name: 'R' });
  await svc.setAdmin(users[0], room, users[1].id, true);
  await svc.setSeatLocked(users[0], room, 0, false);
  await svc.takeSeat(users[2], room, 0);
  await assert.rejects(svc.kickUser(users[1], room, users[2].id), code('god_protected'));
});
