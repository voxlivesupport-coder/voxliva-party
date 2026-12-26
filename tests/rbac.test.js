'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../server/auth/permissions');
const { requireAdmin } = require('../server/middleware/auth');

const U = (role, admin_role) => ({ id: 7, role, admin_role });
const res = () => ({ code: 200, body: null, status(n) { this.code = n; return this; }, json(v) { this.body = v; return this; } });
const run = (mw, user) => { const r = res(); let ok = false; mw({ user }, r, () => { ok = true; }); return { ok, r }; };

test('legacy admin (admin_role NULL) is Super Admin: nothing changes for existing admins', () => {
  assert.equal(P.adminRoleOf(U('admin', null)), 'super_admin');
  for (const perm of ['wallet.adjust', 'staff.manage', 'users.moderate']) assert.ok(P.can(U('admin', null), perm));
});
test('ordinary users and unknown/forged admin roles have no permissions (fail closed)', () => {
  assert.equal(P.can(U('user', null), 'users.read'), false);
  assert.equal(P.can(U('user', 'super_admin'), 'wallet.adjust'), false);   // admin_role without role=admin is ignored
  assert.equal(P.can(U('admin', 'root'), 'users.read'), false);
  assert.equal(P.can(null, 'users.read'), false);
});
test('role matrix: money movement, moderation and staff management are separated', () => {
  assert.ok(P.can(U('admin', 'finance_admin'), 'wallet.adjust'));
  assert.equal(P.can(U('admin', 'finance_admin'), 'users.moderate'), false);
  assert.ok(P.can(U('admin', 'moderator'), 'users.moderate'));
  assert.equal(P.can(U('admin', 'moderator'), 'wallet.adjust'), false);
  assert.equal(P.can(U('admin', 'admin'), 'wallet.adjust'), false, 'plain Admin cannot move money');
  assert.equal(P.can(U('admin', 'admin'), 'staff.manage'), false, 'plain Admin cannot manage staff');
  assert.equal(P.can(U('admin', 'support_agent'), 'wallet.adjust'), false);
  assert.ok(P.can(U('admin', 'game_manager'), 'games.manage'));
  assert.equal(P.can(U('admin', 'game_manager'), 'wallet.adjust'), false);
});
test('auditor is strictly read-only: no *.manage, *.moderate, *.adjust, *.write permission', () => {
  for (const perm of P.PERMS.auditor) assert.ok(/\.read$/.test(perm), perm);
});
test('requirePermission: 401 without user, 403 without permission, next() with it', () => {
  const mw = P.requirePermission('wallet.adjust');
  assert.equal(run(mw, null).r.code, 401);
  assert.equal(run(mw, U('admin', 'moderator')).r.code, 403);
  assert.equal(run(mw, U('admin', 'finance_admin')).ok, true);
  assert.throws(() => P.requirePermission(''));
});
test('requireAdmin (not-yet-granular routes) admits only Super Admin / Admin, never limited staff roles', () => {
  assert.equal(run(requireAdmin, U('admin', null)).ok, true);
  assert.equal(run(requireAdmin, U('admin', 'admin')).ok, true);
  for (const r of ['finance_admin', 'moderator', 'support_agent', 'game_manager', 'auditor']) assert.equal(run(requireAdmin, U('admin', r)).r.code, 403, r);
  assert.equal(run(requireAdmin, U('user', null)).r.code, 403);
});
test('privilege escalation: only Super Admin assigns roles, never to self; unknown roles rejected', () => {
  const target = { id: 9 };
  assert.equal(P.checkRoleAssignment(U('admin', 'admin'), target, 'moderator').ok, false);
  assert.equal(P.checkRoleAssignment(U('admin', 'finance_admin'), target, 'super_admin').ok, false);
  assert.equal(P.checkRoleAssignment(U('admin', null), { id: 7 }, 'auditor').code, 'self_role_change');
  assert.equal(P.checkRoleAssignment(U('admin', null), target, 'god').code, 'invalid_role');
  assert.equal(P.checkRoleAssignment(U('admin', null), target, 'finance_admin').ok, true);
  assert.equal(P.checkRoleAssignment(U('admin', null), target, 'none').ok, true);
});
