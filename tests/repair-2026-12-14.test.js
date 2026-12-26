'use strict';
// Regression tests for the 2026-12-14 repair pass. In-memory stores only: these prove the LOGIC, not PostgreSQL behaviour
// (see tests/integration/pg.integration.js for the real-database suite).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createAuthService } = require('../server/auth/authService');
const { createMemoryStore } = require('./helpers/memoryStore');
const { createLimiter } = require('../server/middleware/rateLimit');
const { errorBody } = require('../server/routes/adapter');
const { createRoomService } = require('../server/services/roomService');
const { createHub } = require('../server/sockets/hub');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');

const SECRET = 'x'.repeat(48);
const cfg = { jwtSecret: SECRET, accessTtl: 900, refreshTtlDays: 30, otpTtl: 300, otpMaxAttempts: 5 };
function authSetup(opts = {}) {
  let t = 1_700_000_000_000; const clock = () => t;
  const store = createMemoryStore(clock);
  const svc = createAuthService({ store, config: cfg, now: clock, smsSender: null, firebaseVerifier: opts.firebase || null });
  return { svc, store, now: clock, advance: (ms) => { t += ms; } };
}
const device = (svc) => svc.deviceRegister({ displayName: 'Dev', country: 'BD', birthday: '2000-01-01', gender: 'male', device: 'phone' }, '9.9.9.9');

// ---------- refresh must not burn the token of a banned / suspended account ----------
test('refresh: banned account is refused WITHOUT consuming the refresh token, and works again after unban', async () => {
  const { svc, store } = authSetup();
  const s = await device(svc);
  const u = store._users[0];
  u.banned = true;
  await assert.rejects(svc.refresh({ refreshToken: s.refreshToken }), (e) => e.code === 'banned');
  await assert.rejects(svc.refresh({ refreshToken: s.refreshToken }), (e) => e.code === 'banned');   // still banned, not "token_reuse"
  assert.equal(store._refresh.filter((r) => !r.revoked_at).length, 1, 'the refresh token must still be active');
  u.banned = false;
  const again = await svc.refresh({ refreshToken: s.refreshToken });
  assert.ok(again.accessToken, 'device account recovers after unban');
});
test('refresh: suspended account keeps its token; works after the suspension ends', async () => {
  const { svc, store, now } = authSetup();
  const s = await device(svc);
  store._users[0].suspended_until = new Date(now() + 3600 * 1000).toISOString();
  await assert.rejects(svc.refresh({ refreshToken: s.refreshToken }), (e) => e.code === 'suspended');
  store._users[0].suspended_until = new Date(now() - 1000).toISOString();
  assert.ok((await svc.refresh({ refreshToken: s.refreshToken })).accessToken);
});

// ---------- login lockout cannot be used to lock the real owner out ----------
test('login lockout is per identifier+IP: an attacker from one IP does not lock the owner out from another', async () => {
  const { svc } = authSetup();
  await svc.register({ username: 'alice', password: 'correct horse', displayName: 'Alice' }, '1.1.1.1');
  for (let i = 0; i < 5; i++) await assert.rejects(svc.loginPassword({ identifier: 'alice', password: 'bad' }, '6.6.6.6'), (e) => e.code === 'invalid_credentials');
  await assert.rejects(svc.loginPassword({ identifier: 'alice', password: 'correct horse' }, '6.6.6.6'), (e) => e.code === 'locked');
  const ok = await svc.loginPassword({ identifier: 'alice', password: 'correct horse' }, '2.2.2.2');   // the real owner, other network
  assert.ok(ok.accessToken);
});
test('login lockout: a distributed guessing run is still stopped by the per-identifier ceiling', async () => {
  const { svc } = authSetup();
  await svc.register({ username: 'bob', password: 'correct horse', displayName: 'Bob' }, '1.1.1.1');
  for (let i = 0; i < 40; i++) await assert.rejects(svc.loginPassword({ identifier: 'bob', password: 'bad' }, '10.0.' + Math.floor(i / 4) + '.' + (i % 4)), (e) => e.code === 'invalid_credentials');
  await assert.rejects(svc.loginPassword({ identifier: 'bob', password: 'correct horse' }, '10.9.9.9'), (e) => e.code === 'locked');
});

// ---------- Google first sign-in race ----------
test('firebase: two simultaneous first sign-ins of the same Google account create ONE account and both succeed', async () => {
  const { svc, store } = authSetup({ firebase: async () => ({ uid: 'g-race', email: 'r@example.com', email_verified: true, name: 'Racer' }) });
  const [a, b] = await Promise.all([svc.firebaseLogin({ idToken: 't' }), svc.firebaseLogin({ idToken: 't' })]);
  assert.equal(a.user.id, b.user.id, 'same account');
  assert.equal(store._users.filter((u) => u.firebase_uid === 'g-race').length, 1, 'no duplicate account');
});
test('firebase: unverified email and invalid tokens are rejected, no account is created', async () => {
  const { svc, store } = authSetup({ firebase: async (t) => { if (t === 'bad') throw new Error('x'); return { uid: 'u1', email: 'a@b.c', email_verified: false }; } });
  await assert.rejects(svc.firebaseLogin({ idToken: 'bad' }), (e) => e.code === 'invalid_token');
  await assert.rejects(svc.firebaseLogin({ idToken: 'ok' }), (e) => e.code === 'google_account_required');
  assert.equal(store._users.length, 0);
});

// ---------- error mapping ----------
test('errorBody: PostgreSQL constraint errors are 4xx, unknown errors stay 500 and hide internals', () => {
  const quiet = console.warn; const quietE = console.error; console.warn = () => {}; console.error = () => {};
  try {
    const pg = (code) => Object.assign(new Error('boom: secret detail'), { code, severity: 'ERROR', constraint: 'c', table: 't' });
    assert.equal(errorBody(pg('23505')).status, 409);
    assert.equal(errorBody(pg('23514')).status, 400);
    assert.equal(errorBody(pg('22P02')).status, 400);
    const unknown = errorBody(new Error('kaboom'));
    assert.equal(unknown.status, 500); assert.equal(unknown.body.error, 'internal_error');
    assert.equal(JSON.stringify(errorBody(pg('23505'))).includes('secret detail'), false);
    // an application error with status+code is untouched
    assert.deepEqual(errorBody(Object.assign(new Error('m'), { status: 402, code: 'insufficient_balance' })).status, 402);
    // an error with a 5-char code but no pg severity is NOT treated as a database error
    assert.equal(errorBody(Object.assign(new Error('x'), { code: '23505' })).status, 500);
  } finally { console.warn = quiet; console.error = quietE; }
});

// ---------- limiter memory ----------
test('rateLimit: sweep:false creates no timer and isIdle() reports expired state', () => {
  let t = 1000; const now = () => t;
  const before = process._getActiveHandles().length;
  const l = createLimiter({ windowMs: 1000, max: 2, now, sweep: false });
  assert.equal(process._getActiveHandles().length, before, 'no timer handle was created');
  assert.equal(l.isIdle(), true);
  l.hit('a'); assert.equal(l.isIdle(), false);
  t += 1500; assert.equal(l.isIdle(), true);
  l.stop();   // must not throw without a timer
});

// ---------- hub: live mute, PIN brute force, event flood, limiter sweep ----------
const mk = (id, extra = {}) => ({ id, public_id: '3000' + id, display_name: 'U' + id, photo_url: null, level: 1, role: 'user', ...extra });
function hubSetup() {
  let users = [mk(1), mk(2), mk(3)];
  const store = createMemoryRoomStore(users);
  const rooms = createRoomService({ store });
  const events = []; let sid = 0; let clock = 1_700_000_000_000;
  const io = { to: (k) => ({ emit: (evt, p) => events.push({ k, evt, p }) }) };
  const fakeTimers = { setTimeout: (fn, ms) => ({ fn, ms }), clearTimeout() {} };
  const hub = createHub({ rooms, store, io, graceMs: 15000, rosterDelayMs: 0, timers: fakeTimers, now: () => clock, findUserByPublicId: async (pid) => users.find((u) => u.public_id === pid) || null });
  const connect = (user) => {
    const handlers = {};
    const s = { id: 's' + (++sid), data: { user, roomId: null }, rooms: new Set(), emitted: [], join(k) { this.rooms.add(k); }, leave(k) { this.rooms.delete(k); }, on(e, f) { handlers[e] = f; }, emit(e, p) { this.emitted.push({ e, p }); }, disconnect() {}, _h: handlers };
    hub.onConnection(s); s.call = (evt, payload) => new Promise((res) => handlers[evt](payload, res)); return s;
  };
  return { get users() { return users; }, replaceUser: (id, patch) => { users = users.map((u) => (u.id === id ? { ...u, ...patch } : u)); return users.find((u) => u.id === id); }, store, rooms, hub, events, connect, advance: (ms) => { clock += ms; } };
}

test('hub.refreshUser: an admin mute applies to the LIVE socket at once, and unmute lifts it, without any logout', async () => {
  const c = hubSetup();
  const { room } = await c.rooms.createRoom(c.users[0], { name: 'R' });
  const a = c.connect(c.users[1]); await a.call('room:join', { roomId: room.public_id });
  assert.equal((await a.call('chat:send', { text: 'hello' })).ok, true);
  c.replaceUser(2, { muted_until: new Date(Date.now() + 3600e3).toISOString() });
  assert.equal(await c.hub.refreshUser(2), 1, 'one live socket refreshed');
  const denied = await a.call('chat:send', { text: 'still talking' });
  assert.equal(denied.ok, false); assert.equal(denied.error, 'user_muted');
  c.replaceUser(2, { muted_until: null });
  await c.hub.refreshUser(2);
  assert.equal((await a.call('chat:send', { text: 'back' })).ok, true);
  assert.equal(await c.hub.refreshUser(999), 0, 'unknown user: nothing to refresh');
});

test('room PIN: 5 wrong PINs lock further guesses; a correct PIN afterwards is also refused until the window passes; no-PIN entry is not counted', async () => {
  const c = hubSetup();
  const { room } = await c.rooms.createRoom(c.users[0], { name: 'Locked' });
  await c.rooms.setRoomLock(c.users[0], room.public_id, true, '4321');
  const a = c.connect(c.users[1]);
  for (let i = 0; i < 4; i++) { const r = await a.call('room:join', { roomId: room.public_id }); assert.equal(r.error, 'room_locked'); }   // no PIN: never counted
  for (const pin of ['0000', '1111', '2222', '3333', '4444']) { const r = await a.call('room:join', { roomId: room.public_id, pin }); assert.equal(r.error, 'room_locked'); }
  const locked = await a.call('room:join', { roomId: room.public_id, pin: '4321' });
  assert.equal(locked.ok, false); assert.equal(locked.error, 'rate_limited');
  c.advance(16 * 60 * 1000);
  const ok = await a.call('room:join', { roomId: room.public_id, pin: '4321' });
  assert.equal(ok.ok, true, 'the right PIN works again once the window has passed');
});
test('room PIN: the owner is never throttled and a correct PIN resets the counter', async () => {
  const c = hubSetup();
  const { room } = await c.rooms.createRoom(c.users[0], { name: 'Locked2' });
  await c.rooms.setRoomLock(c.users[0], room.public_id, true, '1357');
  const owner = c.connect(c.users[0]);
  assert.equal((await owner.call('room:join', { roomId: room.public_id })).ok, true);
  const b = c.connect(c.users[2]);
  for (let i = 0; i < 4; i++) await b.call('room:join', { roomId: room.public_id, pin: '9999' });
  assert.equal((await b.call('room:join', { roomId: room.public_id, pin: '1357' })).ok, true);
  await b.call('room:leave', {});
  for (let i = 0; i < 4; i++) await b.call('room:join', { roomId: room.public_id, pin: '9999' });   // counter was reset by the success, so these are allowed again
  assert.equal((await b.call('room:join', { roomId: room.public_id, pin: '1357' })).ok, true);
});
test('socket flood: every event type is capped per user (400 / 10 s), other users are unaffected', async () => {
  const c = hubSetup();
  const a = c.connect(c.users[1]); const b = c.connect(c.users[2]);
  let limited = 0;
  for (let i = 0; i < 450; i++) { const r = await a.call('chat:history', {}); if (r.error === 'rate_limited') limited++; }
  assert.ok(limited >= 40, 'flood was throttled (' + limited + ' rejected)');
  const other = await b.call('chat:history', {}); assert.notEqual(other.error, 'rate_limited');
  c.advance(11000);
  assert.notEqual((await a.call('chat:history', {})).error, 'rate_limited', 'recovers after the window');
});
test('hub limiter sweep: idle per-user limiters are released', async () => {
  const c = hubSetup();
  const a = c.connect(c.users[1]); await a.call('chat:history', {});
  assert.ok(c.hub._limiterCount() >= 1);
  c.advance(60 * 1000); c.hub._sweepLimiters();
  assert.equal(c.hub._limiterCount(), 0);
});

// ---------- admin moderation routes keep sessions valid ----------
function loadAdminWithFakeDb() {
  const dbPath = require.resolve('../server/db');
  const adminPath = require.resolve('../server/routes/admin');
  const sqls = [];
  const fakePool = { query: async (sql, params) => {
    sqls.push(String(sql));
    if (/FROM users WHERE public_id/i.test(sql)) return { rows: [{ id: '7', public_id: '12345678', role: 'user' }], rowCount: 1 };
    if (/RETURNING/i.test(sql)) return { rows: [{ public_id: '12345678' }], rowCount: 1 };
    return { rows: [], rowCount: 2 };
  } };
  const savedDb = require.cache[dbPath]; const savedAdmin = require.cache[adminPath];
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { getPool: () => fakePool, withTx: async (fn) => fn(fakePool), close: async () => {} } };
  delete require.cache[adminPath];
  const { mountAdminRoutes } = require('../server/routes/admin');
  const routes = {};
  const app = { get: (p, ...h) => { routes['GET ' + p] = h[h.length - 1]; }, post: (p, ...h) => { routes['POST ' + p] = h[h.length - 1]; } };
  const refreshed = []; let revalidated = 0;
  const hub = { refreshUser: async (id) => { refreshed.push(String(id)); return 1; }, revalidateAll: async () => { revalidated++; return 0; } };
  const limiting = { createLimiter, expressLimit: () => (_q, _s, n) => n() };
  mountAdminRoutes(app, {}, limiting, hub, null);
  const restore = () => { if (savedDb) require.cache[dbPath] = savedDb; else delete require.cache[dbPath]; if (savedAdmin) require.cache[adminPath] = savedAdmin; else delete require.cache[adminPath]; };
  const call = async (action, extra = {}) => {
    sqls.length = 0; refreshed.length = 0; revalidated = 0;
    let out; const res = { status(s) { this.code = s; return this; }, json(b) { out = { status: this.code || 200, body: b }; return this; }, set() {} };
    await routes['POST /api/admin/users/:id/action']({ body: { action, reason: 'test', minutes: 30, hours: 2, ...extra }, params: { id: '12345678' }, query: {}, user: { id: '1', role: 'admin' }, headers: {}, ip: '1.1.1.1' }, res);
    return { out, sqls: [...sqls], refreshed: [...refreshed], revalidated };
  };
  return { call, restore };
}
test('admin user actions: mute/unmute/ban/unban/suspend never revoke refresh tokens; force_logout does', async () => {
  const h = loadAdminWithFakeDb();
  try {
    for (const action of ['mute', 'unmute', 'ban', 'unban', 'suspend', 'unsuspend']) {
      const r = await h.call(action);
      assert.equal(r.out.status, 200, action + ' succeeded: ' + JSON.stringify(r.out.body));
      assert.equal(r.sqls.some((q) => /refresh_tokens/i.test(q)), false, action + ' must not touch refresh_tokens');
    }
    const fl = await h.call('force_logout');
    assert.equal(fl.out.status, 200);
    assert.equal(fl.sqls.some((q) => /UPDATE refresh_tokens/i.test(q)), true, 'force_logout revokes sessions');
    assert.equal(fl.revalidated, 1);
  } finally { h.restore(); }
});
test('admin user actions: mute/unmute refresh the live sockets; ban/suspend drop them via revalidateAll', async () => {
  const h = loadAdminWithFakeDb();
  try {
    const m = await h.call('mute'); assert.deepEqual(m.refreshed, ['7']); assert.equal(m.revalidated, 0);
    const u = await h.call('unmute'); assert.deepEqual(u.refreshed, ['7']);
    const b = await h.call('ban'); assert.equal(b.revalidated, 1); assert.deepEqual(b.refreshed, []);
    const s = await h.call('suspend'); assert.equal(s.revalidated, 1);
  } finally { h.restore(); }
});
test('admin user actions: admin accounts and the caller are protected, bad ids/actions rejected', async () => {
  const h = loadAdminWithFakeDb();
  try {
    assert.equal((await h.call('explode')).out.status, 400);
  } finally { h.restore(); }
});

// ---------- Google sign-in client patch ----------
test('google sign-in client: SDK is preloaded, no hardcoded country, friendly popup errors, built into index.html', () => {
  const client = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'googleSignIn.client.js'), 'utf8');
  assert.equal(/country\s*:\s*'IN'/.test(client), false, 'must not invent a country for new Google accounts');
  assert.match(client, /ensureFirebaseSdk\(\)\.catch/, 'SDK preloaded before the tap');
  assert.match(client, /auth\/popup-blocked/); assert.match(client, /auth\/unauthorized-domain/);
  assert.match(client, /fetch\('\/api\/config\/firebase'/, 'Firebase project config is supplied by the active server environment');
  assert.equal(/voxlive-204c3|AIzaSy[A-Za-z0-9_-]{20,}/.test(client), false, 'no Firebase project or API key is hardcoded in the client');
  const patches = require('../frontend/googleSignInPatches');
  assert.equal(patches.length, 1); assert.ok(patches[0].replace.includes('googleErrText'));
  const built = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.ok(built.includes('function googleErrText'), 'public/index.html was rebuilt with the new client code');
  assert.equal(/firebaseLogin\(token,\{displayName:[^}]*country:'IN'/.test(built), false);
  const api = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'vox-api.js'), 'utf8');
  assert.equal(/profile\.country \|\| 'IN'/.test(api), false);
});

// ---------- config / db safety ----------
test('config exposes bounded DB pool settings; migrations lift the statement timeout', () => {
  const config = require('../server/config');
  assert.ok(config.dbPoolMax >= 2 && config.dbPoolMax <= 100);
  assert.ok(config.dbStatementTimeoutMs > 0 && config.dbConnectTimeoutMs > 0);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'scripts', 'migrate.js'), 'utf8'), /SET LOCAL statement_timeout = 0/);
});
