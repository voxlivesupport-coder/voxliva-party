'use strict';
// Admin Panel modules in scope (users, DP ban, ID ban, rooms, gifting, wallet): routes run against a STUB database (no PostgreSQL here),
// so these tests prove authorization, validation, audit logging and hub synchronisation - NOT real SQL execution.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const calls = []; let rowsFor = () => ({ rows: [], rowCount: 0 });
const dbPath = require.resolve('../server/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { getPool: () => ({ query: async (sql, vals) => { calls.push({ sql: String(sql), vals }); return rowsFor(String(sql), vals); } }), withTx: async (fn) => fn({ query: async () => ({ rows: [], rowCount: 0 }) }) } };
const { mountAdminRoutes } = require('../server/routes/admin');
const { requireAdmin } = require('../server/middleware/auth');

function boot({ hub, wallet } = {}) {
  const routes = {};
  const reg = (method) => (p, ...chain) => { routes[method.toUpperCase() + ' ' + p] = chain; };
  const app = { get: reg('get'), post: reg('post') };
  const limiting = { createLimiter: () => ({}), expressLimit: () => (req, res, next) => next() };
  mountAdminRoutes(app, { authenticate: async () => ({}) }, limiting, hub, wallet);
  const run = async (key, { user = { id: 1, public_id: '10000001', role: 'admin' }, body = {}, params = {}, query = {} } = {}) => {
    const chain = routes[key]; assert.ok(chain, 'route exists: ' + key);
    const res = { code: 200, body: null, set() {}, status(n) { this.code = n; return this; }, json(v) { this.body = v; return this; } };
    const req = { user, body, params, query, headers: {} };
    // run every middleware except the real auth one (it needs a token); requireAdmin is the REAL server-side check
    for (const mw of chain.slice(1)) { let called = false; await mw(req, res, () => { called = true; }); if (!called) return res; }
    return res;
  };
  return { routes, run };
}

// The app installs a step-up service at boot (REQUIRE_ADMIN_TOTP=false by default => no code demanded). Same here; the guard itself fails closed when none is installed (tests/stepup.test.js).
require('../server/stepup/registry').install({ required: false, assertStepUp: async () => true });
test('every admin route is behind a named server-side permission check (ordinary users get 403, never data)', async () => {
  const a = boot();
  for (const [key, chain] of Object.entries(a.routes)) assert.ok(chain.some((m) => typeof m.permission === 'string' && m.permission), key + ' lacks a requirePermission guard');
  calls.length = 0;
  for (const key of ['GET /api/admin/users', 'GET /api/admin/wallet/:id', 'POST /api/admin/wallet/adjust', 'GET /api/admin/gift-transactions', 'POST /api/admin/rooms/:id/action', 'POST /api/admin/users/:id/action']) {
    const res = await a.run(key, { user: { id: 5, role: 'user' }, params: { id: '10000002' }, body: { userId: '10000002', currency: 'diamonds', delta: 5, reason: 'x' } });
    assert.equal(res.code, 403, key); assert.equal(res.body.error, 'forbidden');
  }
  assert.equal(calls.length, 0, 'no database access happened for a non-admin');
});

test('WALLET: adjustment goes through the wallet service with the admin id + reason, tells the user\'s devices once, replays do not', async () => {
  const seen = []; const pushed = [];
  const wallet = { adminAdjust: async (o) => { seen.push(o); return seen.length === 1 ? { replayed: false, balance: { diamonds: 500, beans: 0 } } : { replayed: true, balance: { diamonds: 500, beans: 0 } }; } };
  rowsFor = (sql) => (/FROM users WHERE public_id/.test(sql) ? { rows: [{ id: 42, public_id: '20000002' }], rowCount: 1 } : { rows: [], rowCount: 0 });
  const a = boot({ hub: { pushWallet: (id) => pushed.push(id) }, wallet });
  const body = { userId: '20000002', currency: 'diamonds', delta: 500, reason: 'manual top-up', idempotencyKey: 'adm-key-0001' };
  const r1 = await a.run('POST /api/admin/wallet/adjust', { body }); const r2 = await a.run('POST /api/admin/wallet/adjust', { body });
  assert.equal(r1.code, 200); assert.equal(r1.body.replayed, false); assert.equal(r2.body.replayed, true);
  assert.deepEqual(seen[0], { adminId: 1, userId: 42, currency: 'diamonds', delta: 500, reason: 'manual top-up', idempotencyKey: 'adm-key-0001' });
  assert.deepEqual(pushed, [42], 'wallet:changed pushed once, not for the replay');
  const bad = await a.run('POST /api/admin/wallet/adjust', { body: { ...body, userId: 'abc' } }); assert.equal(bad.code, 400); assert.equal(bad.body.error, 'invalid_user');
  rowsFor = () => ({ rows: [], rowCount: 0 });
  const none = await a.run('POST /api/admin/wallet/adjust', { body }); assert.equal(none.code, 404);
});

test('DP BAN / UNBAN: the live room is updated at once, and the action is audited', async () => {
  const updated = [];
  rowsFor = (sql) => {
    if (/SELECT id,public_id,role FROM users/.test(sql)) return { rows: [{ id: 7, public_id: '30000003', role: 'user' }], rowCount: 1 };
    if (/UPDATE users SET dp_banned/.test(sql)) return { rows: [{ public_id: '30000003', dp_banned: true }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  };
  const a = boot({ hub: { userUpdated: async (id) => { updated.push(id); return true; }, revalidateAll: async () => 0 } });
  calls.length = 0;
  const res = await a.run('POST /api/admin/users/:id/action', { params: { id: '30000003' }, body: { action: 'dp_ban', reason: 'policy' } });
  assert.equal(res.code, 200); assert.deepEqual(updated, [7]);
  const upd = calls.find((c) => /UPDATE users SET dp_banned/.test(c.sql)); assert.ok(/photo_url=CASE WHEN \$2 THEN '\/assets\/banned-avatar\.webp' WHEN photo_url='\/assets\/banned-avatar\.webp' OR photo_url IS NULL THEN '\/assets\/default-avatar\.webp' ELSE photo_url END/.test(upd.sql), 'DP ban shows the BANNED picture; unban restores the default cat icon; nothing else on the profile changes');
  assert.ok(calls.some((c) => /INSERT INTO audit_log/.test(c.sql) && c.vals[1] === 'user.dp_ban'), 'audit row written');
});

test('ID BAN / admin protection: admins and the acting admin cannot be moderated; ban drops live sockets without destroying refresh tokens', async () => {
  let revalidated = 0;
  rowsFor = (sql) => (/SELECT id,public_id,role FROM users/.test(sql) ? { rows: [{ id: 8, public_id: '40000004', role: 'user' }], rowCount: 1 } : /UPDATE users SET banned/.test(sql) ? { rows: [{ public_id: '40000004', banned: true }], rowCount: 1 } : { rows: [], rowCount: 1 });
  const a = boot({ hub: { revalidateAll: async () => { revalidated++; return 1; }, userUpdated: async () => true } });
  calls.length = 0;
  const ok = await a.run('POST /api/admin/users/:id/action', { params: { id: '40000004' }, body: { action: 'ban', reason: 'abuse' } });
  assert.equal(ok.code, 200); assert.equal(revalidated, 1);
  // 2026-12-14: no token revocation. authenticate()/refresh() refuse a banned account on every call (tests/repair-2026-12-14.test.js), so the ban is
  // immediate, and an unban restores a "Create ID" device account whose refresh token is its only credential.
  assert.equal(calls.some((c) => /UPDATE refresh_tokens/.test(c.sql)), false, 'ban must not destroy the refresh tokens');
  rowsFor = (sql) => (/SELECT id,public_id,role FROM users/.test(sql) ? { rows: [{ id: 9, public_id: '40000009', role: 'admin' }], rowCount: 1 } : { rows: [], rowCount: 0 });
  assert.equal((await a.run('POST /api/admin/users/:id/action', { params: { id: '40000009' }, body: { action: 'ban' } })).body.error, 'protected_admin');
  rowsFor = (sql) => (/SELECT id,public_id,role FROM users/.test(sql) ? { rows: [{ id: 1, public_id: '10000001', role: 'user' }], rowCount: 1 } : { rows: [], rowCount: 0 });
  assert.equal((await a.run('POST /api/admin/users/:id/action', { params: { id: '10000001' }, body: { action: 'ban' } })).body.error, 'self_action');
});

test('ROOMS: lock/unlock/close/reopen are audited; unknown actions and rooms are rejected; close goes through the live hub', async () => {
  const closed = [];
  rowsFor = (sql) => (/SELECT id,public_id FROM rooms/.test(sql) ? { rows: [{ id: 3, public_id: '555555' }], rowCount: 1 } : { rows: [{ public_id: '555555', is_locked: true, closed_at: null }], rowCount: 1 });
  const a = boot({ hub: { adminCloseRoom: async (id) => { closed.push(id); return true; } } });
  calls.length = 0;
  assert.equal((await a.run('POST /api/admin/rooms/:id/action', { params: { id: '555555' }, body: { action: 'lock' } })).code, 200);
  assert.ok(calls.some((c) => /UPDATE rooms SET is_locked=\$2/.test(c.sql) && c.vals[1] === true));
  await a.run('POST /api/admin/rooms/:id/action', { params: { id: '555555' }, body: { action: 'close' } }); assert.deepEqual(closed, ['555555']);
  assert.equal((await a.run('POST /api/admin/rooms/:id/action', { params: { id: '555555' }, body: { action: 'explode' } })).body.error, 'invalid_action');
  assert.ok(calls.filter((c) => /INSERT INTO audit_log/.test(c.sql)).length >= 2, 'each successful action has an audit row');
});

test('GIFTING: availability toggles are audited and never touch transaction history; history filters validate IDs', async () => {
  rowsFor = (sql) => (/UPDATE gifts_catalog SET active/.test(sql) ? { rows: [{ id: 'rose', name: 'Rose', active: false }], rowCount: 1 } : { rows: [], rowCount: 0 });
  const a = boot(); calls.length = 0;
  const r = await a.run('POST /api/admin/gifts/:id/action', { params: { id: 'rose' }, body: { action: 'disable', reason: 'retired' } });
  assert.equal(r.code, 200); assert.equal(r.body.gift.active, false);
  assert.ok(calls.some((c) => /INSERT INTO audit_log/.test(c.sql) && c.vals[1] === 'gift.disable'));
  assert.ok(!calls.some((c) => /gift_transactions/.test(c.sql) && /(UPDATE|DELETE)/.test(c.sql)), 'transaction history is never modified');
  assert.equal((await a.run('POST /api/admin/gifts/:id/action', { params: { id: 'rose' }, body: { action: 'delete' } })).body.error, 'invalid_action');
  assert.equal((await a.run('GET /api/admin/gift-transactions', { query: { sender: "1' OR '1'='1" } })).body.error, 'invalid_user');
  calls.length = 0; await a.run('GET /api/admin/gift-transactions', { query: { sender: '10000001', limit: '5' } });
  const q = calls[0]; assert.ok(/s\.public_id=\$1/.test(q.sql) && q.vals[0] === '10000001' && q.vals[1] === 5, 'filters are bound parameters, not string-built');
});

test('USERS: detail never exposes the internal numeric id; search keeps user input out of the SQL text', async () => {
  rowsFor = (sql) => (/FROM users WHERE public_id/.test(sql) ? { rows: [{ id: 99, public_id: '60000006', display_name: 'X', banned: false }], rowCount: 1 } : { rows: [{ n: 0 }], rowCount: 1 });
  const a = boot(); const r = await a.run('GET /api/admin/users/:id', { params: { id: '60000006' } });
  assert.equal(r.code, 200); assert.equal(r.body.user.id, undefined); assert.equal(r.body.user.public_id, '60000006');
  calls.length = 0; await a.run('GET /api/admin/users', { query: { q: "x'; DROP TABLE users;--" } });
  assert.ok(!/DROP TABLE/.test(calls[0].sql) && calls[0].vals[0].includes('drop table'), 'search text is a bound parameter');
});
