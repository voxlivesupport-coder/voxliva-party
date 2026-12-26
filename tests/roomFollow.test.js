'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthService } = require('../server/auth/authService');
const { createProfileService } = require('../server/services/profileService');
const { createUserHandlers } = require('../server/routes/users');
const { createMemoryStore } = require('./helpers/memoryStore');
const { createMemoryProfileStore } = require('./helpers/memoryProfileStore');
const fs = require('node:fs');
const path = require('node:path');
const builtHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const roomHtml = builtHtml.match(/<script[^>]*id="room-src"[^>]*>([\s\S]*?)<\/script>/)[1].replace(/@@LT@@/g, '<');
const roomMainScript = roomHtml.match(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]{1000000,}?)<\/script>/)[1];

async function world() {
  let t = 1_700_000_000_000;
  const base = createMemoryStore(() => t);
  const store = createMemoryProfileStore(base, () => t);
  const cfg = { jwtSecret: 'q'.repeat(48), accessTtl: 900, refreshTtlDays: 30, otpTtl: 300, otpMaxAttempts: 5 };
  const auth = createAuthService({ store: base, config: cfg, now: () => t });
  const mk = async (n) => { await auth.register({ username: n, password: 'password123', displayName: n }, 'ip' + n); return base._users.find((u) => u.username === n); };
  const profile = createProfileService({ store });
  const addRoom = (owner, id, name, closed = null) => store._rooms.push({ id: store._rooms.length + 1, public_id: id, owner_id: owner.id, owner_public_id: owner.public_id, owner_name: owner.display_name, owner_photo: null, name, photo_url: null, badge: '18', closed_at: closed });
  return { store, profile, mk, addRoom, h: createUserHandlers({ profile, photos: {} }) };
}

test('follow / list / unfollow a room, idempotent', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bobby');
  w.addRoom(b, '123456', "Bob's room");
  assert.equal((await w.profile.followRoom(a, '123456')).created, true);
  assert.equal((await w.profile.followRoom(a, '123456')).created, false);
  const list = await w.profile.listFollowedRooms(a, {});
  assert.equal(list.rooms.length, 1);
  assert.equal(list.rooms[0].id, '123456');
  assert.equal(list.rooms[0].owner.id, b.public_id);
  assert.equal((await w.profile.unfollowRoom(a, '123456')).removed, true);
  assert.equal((await w.profile.unfollowRoom(a, '123456')).removed, false);
  assert.equal((await w.profile.listFollowedRooms(a, {})).rooms.length, 0);
});

test('cannot follow own room, missing room, closed room or malformed id', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bobby');
  w.addRoom(a, '111111', 'mine'); w.addRoom(b, '222222', 'closed', new Date());
  await assert.rejects(() => w.profile.followRoom(a, '111111'), (e) => e.code === 'self_follow');
  await assert.rejects(() => w.profile.followRoom(a, '999999'), (e) => e.status === 404);
  await assert.rejects(() => w.profile.followRoom(a, '222222'), (e) => e.status === 404);
  await assert.rejects(() => w.profile.followRoom(a, "1'; DROP"), (e) => e.status === 404);
});

test('a closed room disappears from the followed list; follows are per user', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bobby'); const c = await w.mk('carol');
  w.addRoom(c, '333333', 'carol room');
  await w.profile.followRoom(a, '333333'); await w.profile.followRoom(b, '333333');
  assert.equal((await w.profile.listFollowedRooms(b, {})).rooms.length, 1);
  w.store._rooms[0].closed_at = new Date();
  assert.equal((await w.profile.listFollowedRooms(a, {})).rooms.length, 0);
});

test('handlers expose follow, unfollow and list', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bobby');
  w.addRoom(b, '444444', 'r');
  assert.equal((await w.h.followRoom({ user: a, params: { id: '444444' } })).body.following, true);
  assert.equal((await w.h.followingRooms({ user: a, query: {} })).body.rooms.length, 1);
  assert.equal((await w.h.unfollowRoom({ user: a, params: { id: '444444' } })).body.following, false);
});

test('profile regression: CP panel uses the room profile identity (no undefined seat variable)', () => {
  assert.ok(roomMainScript.includes('if(cpUi()&&!rpIsMe(u))'), 'CP card checks the profile user, including self profiles');
  assert.equal(roomMainScript.includes('if(cpUi()&&!s.user.me)'), false, 'opening a profile must not reference an out-of-scope seat variable');
});

test('seat quick card: Follow is shown beside the ID before the profile/chat actions', () => {
  const idAt = roomMainScript.indexOf('pcFolN');
  const followAt = roomMainScript.indexOf('id="pcFol"', idAt);
  const actionsAt = roomMainScript.indexOf("data-ac=\"pf\"", idAt);
  assert.ok(idAt >= 0 && followAt > idAt, 'seat card contains the follower count and direct Follow control');
  assert.ok(actionsAt < 0 || followAt < actionsAt, 'Follow is placed before the Profile action');
  assert.ok(roomMainScript.includes("$('#pcFol').onclick=function(){rpFollowToggle(u,function(){profileCard(i);});}"), 'seat Follow button uses the real server endpoint');
});

test('full profile: Follow control is placed beside the profile badges, not clipped at the bottom', () => {
  const badgesAt = roomMainScript.indexOf('id="pfBadges"');
  const followAt = roomMainScript.indexOf('id="pfFollow"', badgesAt);
  assert.ok(badgesAt >= 0 && followAt > badgesAt && followAt - badgesAt < 700, 'Follow appears in the upper profile section');
  assert.equal(roomMainScript.indexOf('id="pfFollow"', followAt + 1), -1, 'only one Follow control exists');
});
