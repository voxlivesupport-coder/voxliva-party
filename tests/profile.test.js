'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createAuthService } = require('../server/auth/authService');
const { createProfileService, escapeLike } = require('../server/services/profileService');
const { createPhotoService, detectImageType } = require('../server/services/photoService');
const { createUserHandlers } = require('../server/routes/users');
const { createMemoryStore } = require('./helpers/memoryStore');
const { createMemoryProfileStore } = require('./helpers/memoryProfileStore');

async function world() {
  let t = 1_700_000_000_000;
  const base = createMemoryStore(() => t);
  const store = createMemoryProfileStore(base, () => t);
  const cfg = { jwtSecret: 'q'.repeat(48), accessTtl: 900, refreshTtlDays: 30, otpTtl: 300, otpMaxAttempts: 5, storage: { driver: 'local', dir: fs.mkdtempSync(path.join(os.tmpdir(), 'vx-')), maxBytes: 1024 * 1024 } };
  const auth = createAuthService({ store: base, config: cfg, now: () => t });
  const mk = async (n, dn) => { await auth.register({ username: n, password: 'password123', displayName: dn || n }, 'ip' + n); return base._users.find((u) => u.username === n); };
  const profile = createProfileService({ store });
  const photos = createPhotoService({ config: cfg, store });
  return { base, store, profile, photos, mk, h: createUserHandlers({ profile, photos }), cfg, advance: (ms) => { t += ms; } };
}
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 2)]);

test('get profile: public fields only, counts, visit recorded once per hour', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob');
  const r = await w.profile.getProfile(a, b.public_id);
  assert.equal(r.profile.username, 'bob'); assert.equal(r.profile.isMe, false);
  assert.equal('mobile' in r.profile, false); assert.equal(JSON.stringify(r).includes('password'), false);
  await w.profile.getProfile(a, b.public_id);
  assert.equal(w.store._visits.length, 1);
  w.advance(3600001); await w.profile.getProfile(a, b.public_id);
  assert.equal(w.store._visits.length, 2);
  await w.profile.getProfile(b, b.public_id); // viewing self: no visit
  assert.equal(w.store._visits.length, 2);
});

test('get profile: bad id / unknown / banned => 404', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob');
  await assert.rejects(w.profile.getProfile(a, 'abc'), (e) => e.status === 404);
  await assert.rejects(w.profile.getProfile(a, '12345678'), (e) => e.status === 404);
  b.banned = true; await assert.rejects(w.profile.getProfile(a, b.public_id), (e) => e.status === 404);
});

test('follow / unfollow / counts / lists; no self-follow; idempotent', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob');
  assert.equal((await w.profile.follow(a, b.public_id)).created, true);
  assert.equal((await w.profile.follow(a, b.public_id)).created, false);
  await assert.rejects(w.profile.follow(a, a.public_id), (e) => e.code === 'self_follow');
  const p = (await w.profile.getProfile(a, b.public_id)).profile;
  assert.deepEqual([p.followers, p.isFollowing], [1, true]);
  assert.equal((await w.profile.listFollowing(a, {})).users[0].username, 'bob');
  assert.equal((await w.profile.listFollowers(b, {})).users[0].username, 'alice');
  assert.equal((await w.profile.unfollow(a, b.public_id)).removed, true);
  assert.equal((await w.profile.listFollowing(a, {})).users.length, 0);
});

test('visitors list shows who visited me', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob');
  await w.profile.getProfile(a, b.public_id);
  const v = await w.profile.listVisitors(b, {});
  assert.equal(v.visitors.length, 1); assert.equal(v.visitors[0].username, 'alice');
});

test('update profile: validation, whitelist, username conflict', async () => {
  const w = await world(); const a = await w.mk('alice'); await w.mk('bob');
  const r = await w.profile.updateMe(a, { displayName: '  New <b>Name  ', bio: 'hi', country: 'bd' });
  assert.equal(r.user.displayName, 'New bName'); assert.equal(r.user.country, 'BD');
  const g = await w.profile.updateMe(a, { gender: 'female' }); assert.equal(g.user.gender, 'female');
  await assert.rejects(w.profile.updateMe(a, { gender: 'unknown' }), (e) => e.code === 'validation_error');
  await assert.rejects(w.profile.updateMe(a, { username: 'bob' }), (e) => e.code === 'conflict' && e.status === 409);
  await assert.rejects(w.profile.updateMe(a, { bio: 'x'.repeat(501) }), (e) => e.code === 'validation_error');
  await assert.rejects(w.profile.updateMe(a, {}), (e) => e.code === 'validation_error');
  await w.profile.updateMe(a, { role: 'admin', banned: false }).catch(() => {});
  assert.equal(a.role, 'user'); // role cannot be set via profile update
});

test('search: by exact id, username prefix, display name; excludes banned; escapes wildcards', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bobby', 'Bob Marley'); const c = await w.mk('carol');
  assert.equal((await w.profile.search(a, { q: b.public_id, type: 'users' })).users[0].username, 'bobby');
  assert.equal((await w.profile.search(a, { q: 'bob', type: 'users' })).users.length, 1);
  assert.equal((await w.profile.search(a, { q: 'BOB M', type: 'users' })).users.length, 1);
  c.banned = true; assert.equal((await w.profile.search(a, { q: 'carol', type: 'users' })).users.length, 0);
  assert.equal((await w.profile.search(a, { q: '%', type: 'users' })).users.length, 0);
  assert.equal(escapeLike('a%b_c\\'), 'a\\%b\\_c\\\\');
  await assert.rejects(w.profile.search(a, { q: '' }), (e) => e.code === 'validation_error');
  await assert.rejects(w.profile.search(a, { q: 'x'.repeat(41) }), (e) => e.code === 'validation_error');
  w.store._rooms.push({ public_id: '1001', name: 'Party Room', photo_url: null, badge: '18' });
  assert.equal((await w.profile.search(a, { q: 'party', type: 'rooms' })).rooms[0].id, '1001');
  assert.equal((await w.profile.search(a, { q: '1001', type: 'rooms' })).rooms.length, 1);
  // rooms are found by HOST id too, and the result names the owner (the HTML keys rooms by host id)
  w.store._rooms.push({ public_id: '2002', name: 'Bob Den', photo_url: null, badge: '18', owner_public_id: b.public_id, owner_name: 'Bob Marley', owner_photo: null });
  const byHost = (await w.profile.search(a, { q: b.public_id, type: 'rooms' })).rooms;
  assert.equal(byHost.length, 1); assert.equal(byHost[0].owner.id, b.public_id); assert.equal(byHost[0].owner.displayName, 'Bob Marley');
});

test('photo: magic-byte detection', () => {
  assert.equal(detectImageType(JPEG).ext, 'jpg'); assert.equal(detectImageType(PNG).ext, 'png');
  assert.equal(detectImageType(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)])).ext, 'webp');
  assert.equal(detectImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>')), null);
  assert.equal(detectImageType(Buffer.from('GIF89a......')).ext, 'gif');   // animated profile pictures are allowed (an <img> never runs script)
  assert.equal(detectImageType(Buffer.from('GIF87a......')).mime, 'image/gif');
  assert.equal(detectImageType(Buffer.alloc(3)), null);
});

test('photo: saves file, updates profile, replaces old file, rejects bad/oversize', async () => {
  const w = await world(); const a = await w.mk('alice');
  const r1 = await w.h.photo({ user: a, body: JPEG });
  assert.match(r1.body.photoUrl, /^\/uploads\/[0-9a-f]{32}\.jpg$/);
  assert.ok(fs.existsSync(path.join(w.photos.dir, path.basename(r1.body.photoUrl))));
  const r2 = await w.h.photo({ user: a, body: PNG });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(fs.existsSync(path.join(w.photos.dir, path.basename(r1.body.photoUrl))), false); // old removed
  assert.equal(a.photo_url, r2.body.photoUrl);
  await assert.rejects(w.h.photo({ user: a, body: Buffer.from('<html>not an image at all</html>') }), (e) => e.status === 415);
  await assert.rejects(w.h.photo({ user: a, body: Buffer.concat([JPEG, Buffer.alloc(2 * 1024 * 1024)]) }), (e) => e.status === 413);
  await assert.rejects(w.h.photo({ user: a, body: {} }), (e) => e.code === 'empty_upload');
});

test('handlers: unauthenticated user object is required (no anonymous profile writes)', async () => {
  const w = await world();
  await assert.rejects(w.h.updateMe({ user: undefined, body: { bio: 'x' } }));
});

test('profiles expose the real distinct-visitor COUNT to everyone (the visitor LIST stays private to the owner)', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob'); const c = await w.mk('carol');
  await w.profile.getProfile(b, a.public_id); await w.profile.getProfile(b, a.public_id); await w.profile.getProfile(c, a.public_id);
  const mine = (await w.profile.getProfile(a, a.public_id)).profile;
  assert.equal(mine.visitors, 2);
  const theirs = (await w.profile.getProfile(b, a.public_id)).profile;
  // 2026-12-15: the count is a real database number shown on every profile (it replaces the invented hash-based number); only the owner can list visitors.
  assert.equal(theirs.visitors, 2);
  assert.equal(mine.followers, 0);
});
