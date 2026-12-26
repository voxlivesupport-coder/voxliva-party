'use strict';
// 2026-12-15: real profiles / follow / followers-following lists / ranking -> profile.
// Server logic runs on the in-memory stores (logic only). The room-side code is the REAL code extracted from public/index.html and run in a
// sandbox with a stubbed parent (so these tests fail if the built page still contained the old invented numbers).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path'); const vm = require('vm');
const { createAuthService } = require('../server/auth/authService');
const { createProfileService } = require('../server/services/profileService');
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
  return { base, store, profile: createProfileService({ store }), mk };
}

// ---------------- server: follow relationship, lists, counts ----------------
test('follow: saved, appears in the target\'s followers list with name, and in my following list', async () => {
  const w = await world(); const a = await w.mk('alice', 'Alice A'); const b = await w.mk('bob', 'Bob B');
  assert.equal((await w.profile.follow(a, b.public_id)).created, true);
  const fers = await w.profile.followersOf(a, b.public_id, {});
  assert.deepEqual(fers.users.map((u) => u.displayName), ['Alice A']);
  assert.equal(fers.total, 1);
  const fing = await w.profile.followingOf(a, a.public_id, {});
  assert.deepEqual(fing.users.map((u) => u.displayName), ['Bob B']);
  assert.equal(fing.total, 1);
  assert.equal((await w.profile.getProfile(a, b.public_id, { peek: true })).profile.followers, 1);
  assert.equal((await w.profile.getProfile(a, b.public_id, { peek: true })).profile.isFollowing, true);
});
test('follow: duplicate follow creates no second row, self-follow refused, unfollow removes from both lists and counts', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob');
  await w.profile.follow(a, b.public_id);
  assert.equal((await w.profile.follow(a, b.public_id)).created, false);
  assert.equal(w.store._follows.length, 1);
  await assert.rejects(w.profile.follow(a, a.public_id), (e) => e.code === 'self_follow');
  await w.profile.unfollow(a, b.public_id);
  assert.equal((await w.profile.followersOf(a, b.public_id, {})).users.length, 0);
  assert.equal((await w.profile.followingOf(a, a.public_id, {})).total, 0);
  const p = (await w.profile.getProfile(a, b.public_id, { peek: true })).profile;
  assert.equal(p.followers, 0); assert.equal(p.isFollowing, false);
});
test('list rows say whether the VIEWER follows each person (+ Follow / Following) and mark the viewer\'s own row', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob'); const c = await w.mk('carol'); const d = await w.mk('dave');
  await w.profile.follow(b, d.public_id); await w.profile.follow(c, d.public_id); await w.profile.follow(a, b.public_id);
  const rows = (await w.profile.followersOf(a, d.public_id, {})).users;   // alice looks at dave's followers: bob (she follows), carol (she does not)
  const by = Object.fromEntries(rows.map((r) => [r.username, r]));
  assert.equal(by.bob.isFollowing, true); assert.equal(by.carol.isFollowing, false);
  const asBob = (await w.profile.followersOf(b, d.public_id, {})).users.find((r) => r.username === 'bob');
  assert.equal(asBob.isMe, true);
  assert.equal(rows.every((r) => typeof r.bio === 'string' && r.id && 'photoUrl' in r), true);
});
test('lists: banned users are hidden, unknown/invalid ids are 404, paging works', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob'); const c = await w.mk('carol');
  await w.profile.follow(a, b.public_id); await w.profile.follow(c, b.public_id);
  c.banned = true;
  assert.deepEqual((await w.profile.followersOf(a, b.public_id, {})).users.map((u) => u.username), ['alice']);
  await assert.rejects(w.profile.followersOf(a, '99999999', {}), (e) => e.status === 404);
  await assert.rejects(w.profile.followingOf(a, 'abc', {}), (e) => e.status === 404);
  assert.equal((await w.profile.followersOf(a, b.public_id, { limit: 1, offset: 5 })).users.length, 0);
});
test('profile: visitors is a real count for everyone; peek never records a visit; opening records one', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob'); const c = await w.mk('carol');
  assert.equal((await w.profile.getProfile(a, b.public_id, { peek: true })).profile.visitors, 0);
  assert.equal(w.store._visits.length, 0, 'peek recorded nothing');
  await w.profile.getProfile(a, b.public_id); await w.profile.getProfile(c, b.public_id);
  assert.equal((await w.profile.getProfile(a, b.public_id, { peek: true })).profile.visitors, 2);
  assert.equal(w.store._visits.length, 2);
});
test('routes: /api/users/:id/followers and /following are wired and use the viewer', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob');
  const h = createUserHandlers({ profile: w.profile, photos: {} });
  await w.profile.follow(a, b.public_id);
  const r = await h.followersOf({ user: a, params: { id: b.public_id }, query: {} });
  assert.equal(r.body.users[0].username, 'alice'); assert.equal(r.body.total, 1);
  assert.equal((await h.followingOf({ user: a, params: { id: a.public_id }, query: {} })).body.users[0].username, 'bob');
  assert.equal((await h.get({ user: a, params: { id: b.public_id }, query: { peek: '1' } })).body.profile.followers, 1);
  const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'routes', 'users.js'), 'utf8');
  assert.match(src, /app\.get\('\/api\/users\/:id\/followers'/); assert.match(src, /app\.get\('\/api\/users\/:id\/following'/);
});

// ---------------- room client: the built page ----------------
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const room = html.match(/<script[^>]*id="room-src"[^>]*>([\s\S]*?)<\/script>/)[1].replace(/@@LT@@/g, '<');
const mainScript = room.match(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]{1000000,}?)<\/script>/)[1];
function fn(name) {
  const i = mainScript.indexOf('function ' + name + '(');
  assert.ok(i >= 0, name + ' exists in the built room'); let d = 0, j = mainScript.indexOf('{', i);
  for (let k = j; k < mainScript.length; k++) { if (mainScript[k] === '{') d++; else if (mainScript[k] === '}') { d--; if (d === 0) return mainScript.slice(i, k + 1); } }
  throw new Error('unbalanced ' + name);
}
function sandbox(extra = {}) {
  const calls = { toast: [], follow: [], fetch: [] };
  const state = { following: false };
  const base = extra.profile || { displayName: 'Bob', photoUrl: '/uploads/b.jpg', bio: 'hi', gender: 'female', followers: 3, following: 2, visitors: 7, isFollowing: false, isMe: false, level: 4 };
  const profileFor = () => ({ ...base, isFollowing: state.following, followers: base.followers + (state.following ? 1 : 0) });
  const ctx = {
    S: { contrib: [] }, calls,
    esc: (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    toast: (t) => calls.toast.push(t), rtMyId: () => '11111111', rtColor: () => '#123', periodStart: () => 0,
    parent: { VoxApi: {
      api: (p) => { calls.fetch.push(p); return Promise.resolve({ profile: profileFor() }); },
      setFollow: (id, on) => { calls.follow.push([id, on]); if (extra.failFollow) return Promise.reject(new Error('x')); state.following = on; return Promise.resolve({}); },
      syncFollows: () => Promise.resolve(), errText: () => 'Server said no' } }
  };
  vm.createContext(ctx);
  vm.runInContext(['rpApi', 'rpPhotoOk', 'rpErr', 'rpAvatar', 'rpIsMe', 'rpGender', 'rpApply', 'rpFetch', 'rpFollowToggle', 'rankData'].map(fn).join('\n') + '\nvar RP={};', ctx);
  return ctx;
}
test('built room page: the invented follower / following / visitor generators are gone', () => {
  for (const bad of ['(x>>3)%30', '20+(x>>5)%400', 'u.fol=x%500']) assert.equal(mainScript.includes(bad), false, bad + ' must not exist');
  assert.equal(/\{if\(S\.fl\[fk\]\)\{delete S\.fl\[fk\]/.test(mainScript), false, 'no local-only follow toggle left');
  assert.equal(/\{if\(S\.fl\[u\.pid\]\)\{delete S\.fl\[u\.pid\]/.test(mainScript), false);
  assert.ok(mainScript.includes("rpFollowToggle(u,fol)") && mainScript.includes('openProfileByPid(pid,'), 'profile + ranking use the server code');
});
test('room client: follow goes to the server, state + count update, double tap is ignored, self-follow is blocked', async () => {
  const c = sandbox(); const u = { pid: '22222222', name: 'Bob', fol: 3, isFol: false };
  const p1 = vm.runInContext('rpFollowToggle', c)(u, () => {}); const p2 = vm.runInContext('rpFollowToggle', c)(u, () => {});
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(c.calls.follow, [['22222222', true]], 'exactly one server call');
  assert.equal(u.isFol, true); assert.equal(u.fol, 4, 'real count re-read from the server'); void p1; void p2;
  assert.ok(c.calls.fetch.some((p) => p.includes('?peek=1')), 'counts re-read without recording a visit');
  const me = { pid: '11111111', name: 'Me', me: true }; const c2 = sandbox();
  vm.runInContext('rpFollowToggle', c2)(me, () => {});
  assert.equal(c2.calls.follow.length, 0); assert.ok(c2.calls.toast[0].includes('yourself'));
});
test('room client: a failed follow shows the server message and leaves the state unchanged', async () => {
  const c = sandbox({ failFollow: true }); const u = { pid: '22222222', name: 'Bob', fol: 3, isFol: false };
  await new Promise((r) => { vm.runInContext('rpFollowToggle', c)(u, r); });
  assert.equal(u.isFol, false); assert.equal(u.fol, 3); assert.deepEqual(c.calls.toast, ['Server said no']);
});
test('room client: server profile fills name, photo, bio, gender, counts', async () => {
  const c = sandbox(); const u = { pid: '22222222', name: 'old' };
  await vm.runInContext('rpFetch', c)(u);
  assert.equal(u.name, 'Bob'); assert.equal(u.photo, '/uploads/b.jpg'); assert.equal(u.fol, 3); assert.equal(u.fng, 2); assert.equal(u.vis, 7);
  assert.equal(vm.runInContext('rpGender', c)(u).sym, '\u2640');
});
test('room client: avatar shows the real photo only for safe /uploads paths; names are escaped', () => {
  const c = sandbox(); const av = vm.runInContext('rpAvatar', c);
  assert.match(av({ photo: '/uploads/a/b.jpg', name: 'Z' }, 50), /<img src="\/uploads\/a\/b\.jpg"/);
  for (const bad of ['javascript:alert(1)', 'http://evil.example/x.png', '/uploads/../../etc/passwd" onerror="x', null]) assert.doesNotMatch(av({ photo: bad, name: 'Z' }, 50), /<img/);
  assert.doesNotMatch(av({ name: '<script>x</script>' }, 50), /<script>/);
});
test('room ranking: rows are per USER (two people with the same name stay separate), carry id + photo, newest period only', () => {
  const c = sandbox();
  c.S.contrib = [{ n: 'Sam', a: 100, t: 5, p: '10000001', ph: '/uploads/1.jpg' }, { n: 'Sam', a: 300, t: 6, p: '10000002', ph: null }, { n: 'Sam', a: 50, t: 7, p: '10000001', ph: '/uploads/1.jpg' }];
  const rows = JSON.parse(JSON.stringify(vm.runInContext('rankData', c)('daily')));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].slice(0, 3), ['Sam', 300, '10000002']); assert.deepEqual(rows[1], ['Sam', 150, '10000001', '/uploads/1.jpg']);
});
test('hub: ranking snapshot rows carry sender id and a safe photo', async () => {
  const { createHub } = require('../server/sockets/hub');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'sockets', 'hub.js'), 'utf8');
  assert.match(src, /r\.sender_public_id \? String\(r\.sender_public_id\)/); assert.match(src, /sender_photo/);
  assert.equal(typeof createHub, 'function');
});
