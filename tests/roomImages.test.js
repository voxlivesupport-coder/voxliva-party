'use strict';
// 2026-12-02: the room wallpaper picture and the picture room icon are stored on the server (they must survive leaving / rejoining the room).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoomService } = require('../server/services/roomService');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');
const { createRoomHandlers } = require('../server/routes/rooms');

const mk = (id, role = 'user') => ({ id, public_id: '1000' + id, display_name: 'U' + id, photo_url: null, level: 1, sip_level: 1, role });
const setup = () => { const users = [mk(1), mk(2)]; const store = createMemoryRoomStore(users); return { users, svc: createRoomService({ store }) }; };
const URL1 = '/uploads/' + 'a'.repeat(32) + '.jpg';
const URL2 = '/uploads/' + 'b'.repeat(32) + '.png';

test('a wallpaper picture saved on the server stays in the room after everybody leaves and rejoins', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'R' });
  await svc.updateRoom(users[0], room.public_id, { theme: URL1 });
  const again = (await svc.snapshot(room.public_id)).room;
  assert.equal(again.theme, URL1);
  await svc.updateRoom(users[0], room.public_id, { theme: 'moon' }); // choosing a preset later replaces it, and only then
  assert.equal((await svc.snapshot(room.public_id)).room.theme, 'moon');
});
test('a picture room icon (badge) is accepted only as a server upload path', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'R' });
  await svc.updateRoom(users[0], room.public_id, { badge: URL2 });
  assert.equal((await svc.snapshot(room.public_id)).room.badge, URL2);
  await svc.updateRoom(users[0], room.public_id, { badge: '⭐' });
  assert.equal((await svc.snapshot(room.public_id)).room.badge, '⭐');
  await svc.updateRoom(users[0], room.public_id, { badge: 'data:image/png;base64,AAAA' }); // a raw data URL is cut to 4 chars, never stored as a picture
  assert.ok((await svc.snapshot(room.public_id)).room.badge.length <= 4);
});
test('arbitrary / external URLs and path tricks are refused as a theme', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'R' });
  for (const bad of ['http://evil.example/x.jpg', '/uploads/../../etc/passwd', '/uploads/zz.jpg', 'javascript:alert(1)', 'data:image/png;base64,AAAA'])
    await assert.rejects(svc.updateRoom(users[0], room.public_id, { theme: bad }), (e) => e.name === 'ValidationError' || e.field === 'theme');
});
test('only the owner / admins can change the wallpaper', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'R' });
  await assert.rejects(svc.updateRoom(users[1], room.public_id, { theme: URL1 }), (e) => e.code === 'forbidden');
});
test('upload route: ?kind=wallpaper writes the picture into the room theme, ?kind=badge into the badge, default into the cover photo', async () => {
  const { svc, users } = setup();
  const { room } = await svc.createRoom(users[0], { name: 'R' });
  const photos = { saveImage: async () => ({ photoUrl: URL1 }) };
  const h = createRoomHandlers({ rooms: svc, hub: null, photos });
  const w = await h.photo({ user: users[0], body: Buffer.from('x'), query: { kind: 'wallpaper' }, params: { id: room.public_id } });
  assert.equal(w.body.room.theme, URL1);
  const b = await h.photo({ user: users[0], body: Buffer.from('x'), query: { kind: 'badge' }, params: { id: room.public_id } });
  assert.equal(b.body.room.badge, URL1);
  const c = await h.photo({ user: users[0], body: Buffer.from('x'), query: {}, params: { id: room.public_id } });
  assert.equal(c.body.room.photoUrl, URL1);
});

test('only SVIP can use an uploaded picture as room theme; built-in pictures are open to everyone', async () => {
  const { createRoomService } = require('../server/services/roomService');
  const store = { findByPublicId: async () => ({}), updateRoom: async (_id, p) => p, getRole: async () => 'owner', isThemeBanned: async () => false };
  const svc = createRoomService({ store });
  await assert.rejects(svc.requirePhotoTheme({ id: 7, sip_level: 0 }), (e) => e.code === 'svip_required');
  await svc.requirePhotoTheme({ id: 7, sip_level: 1 });
});
