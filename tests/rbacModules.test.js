'use strict';
// Positive AND negative authorization for the seller, vehicle, SVG, salary and custom-gift admin modules, against the REAL route tables + real guards.
const test = require('node:test');
const assert = require('node:assert/strict');
const dbPath = require.resolve('../server/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { getPool: () => ({ query: async () => ({ rows: [] }) }), withTx: async (f) => f({ query: async () => ({ rows: [] }) }) } };
const { mountSellerRoutes } = require('../server/routes/seller');
const { mountVehicleRoutes } = require('../server/routes/vehicles');
const { mountSvgAssetRoutes } = require('../server/routes/svgAssets');
const { mountSalaryRoutes } = require('../server/salary/routes');
const { mountCustomGiftRoutes } = require('../server/routes/customGifts');

const routes = [];
const rec = (m) => (path, ...h) => routes.push({ m, path, h: h.flat() });
const app = { get: rec('GET'), post: rec('POST'), put: rec('PUT'), delete: rec('DELETE'), patch: rec('PATCH') };
const noop = (q, r, n) => n();
const limiting = { expressLimit: () => noop, createLimiter: () => ({}) };
const express = { raw: () => noop, json: () => noop };
const authService = { authenticate: async () => ({}) };
const tryMount = (f) => { try { f(); } catch (e) { assert.fail('mount failed: ' + e.message); } };
tryMount(() => mountSellerRoutes(app, { authService, limiting, hub: null, store: {} }));
tryMount(() => mountVehicleRoutes(app, { authService, limiting, express, wallet: {}, assets: {}, store: {}, vehicles: {} }));
tryMount(() => mountSvgAssetRoutes(app, { authService, limiting, hub: null, express, store: {}, assets: {} }));
tryMount(() => mountSalaryRoutes(app, { salary: {}, authService, limiting }));
tryMount(() => mountCustomGiftRoutes(app, { authService, limiting, hub: null, photos: {}, express, dir: '/tmp/x' }));
const adminRoutes = routes.filter((r) => r.path.startsWith('/api/admin/'));

const U = (admin_role) => ({ id: 5, role: 'admin', admin_role });
const ROLE_USERS = { legacy: U(null), super_admin: U('super_admin'), admin: U('admin'), finance_admin: U('finance_admin'), moderator: U('moderator'), support_agent: U('support_agent'), game_manager: U('game_manager'), auditor: U('auditor'), user: { id: 6, role: 'user' } };
// Runs every guard in the route's chain exactly as Express would (auth itself is the token check and is out of scope here).
function allowed(route, user) {
  for (const mw of route.h.filter((m) => typeof m.permission === 'string')) {
    let ok = false; mw({ user, method: route.m }, { status() { return this; }, json() {} }, () => { ok = true; });
    if (!ok) return false;
  }
  return true;
}
const find = (m, frag) => { const r = adminRoutes.find((x) => x.m === m && x.path.includes(frag)); assert.ok(r, m + ' ' + frag); return r; };

test('all five modules mounted and EVERY admin route has a permission guard', () => {
  assert.equal(adminRoutes.length, 45, 'expected 45 admin routes across the five modules');
  for (const r of adminRoutes) assert.ok(r.h.some((m) => typeof m.permission === 'string'), r.m + ' ' + r.path);
});
test('nobody without an admin role passes any module route; moderator never does', () => {
  for (const r of adminRoutes) { assert.equal(allowed(r, ROLE_USERS.user), false, r.path); assert.equal(allowed(r, ROLE_USERS.moderator), false, r.m + ' ' + r.path); }
});
test('legacy admin and super_admin keep full access to every module route (no regression)', () => {
  for (const r of adminRoutes) { assert.equal(allowed(r, ROLE_USERS.legacy), true, r.path); assert.equal(allowed(r, ROLE_USERS.super_admin), true, r.path); }
});
test('plain Admin: all module reads/writes EXCEPT money movement (seller balance adjust, salary release)', () => {
  const a = ROLE_USERS.admin;
  for (const r of adminRoutes) { const money = /seller-center\/:id\/adjust|salary\/periods\/:id\/release/.test(r.path); assert.equal(allowed(r, a), !money, r.m + ' ' + r.path); }
});
test('finance_admin: seller adjust + salary release allowed; vehicle/SVG/custom-gift writes denied', () => {
  const f = ROLE_USERS.finance_admin;
  assert.equal(allowed(find('POST', 'seller-center/:id/adjust'), f), true);
  assert.equal(allowed(find('POST', 'salary/periods/:id/release'), f), true);
  assert.equal(allowed(find('GET', '/api/admin/salary/periods'), f), true);
  assert.equal(allowed(find('POST', 'seller-center/:id/rate'), f), false, 'rate change is sellers.manage, not finance');
  assert.equal(allowed(find('POST', '/api/admin/vehicles/upload'), f), false);
  assert.equal(allowed(find('POST', '/api/admin/frames/upload'), f), false);
  assert.equal(allowed(find('POST', '/api/admin/custom-gifts'), f), false);
});
test('auditor: GET only. every write across all modules is denied', () => {
  const a = ROLE_USERS.auditor;
  for (const r of adminRoutes) { const read = r.m === 'GET'; if (!read) assert.equal(allowed(r, a), false, r.m + ' ' + r.path); }
  assert.equal(allowed(find('GET', '/api/admin/vehicles'), a), true);
  assert.equal(allowed(find('GET', '/api/admin/frames'), a), true);
  assert.equal(allowed(find('GET', '/api/admin/seller-center'), a), true);
});
test('support_agent / game_manager: no writes anywhere in these modules', () => {
  for (const role of ['support_agent', 'game_manager']) for (const r of adminRoutes) if (r.m !== 'GET') assert.equal(allowed(r, ROLE_USERS[role]), false, role + ' ' + r.m + ' ' + r.path);
});
test('the SVGA frame upload that lives in the vehicles router is guarded by assets.manage, not vehicles.manage', () => {
  const r = find('POST', '/api/admin/frames/upload-svga');
  assert.ok(r.h.some((m) => m.permission === 'assets.manage'));
});
