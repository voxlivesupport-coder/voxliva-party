'use strict';
// Granular admin RBAC. users.role stays 'user' | 'admin' (legacy); users.admin_role (migration 906) refines what an admin may do.
// Backward compatible: an admin with admin_role NULL is a Super Admin (this is how all pre-existing admins and ADMIN_PUBLIC_IDS promotions behave).
const ROLES = Object.freeze(['super_admin', 'admin', 'finance_admin', 'moderator', 'support_agent', 'game_manager', 'auditor']);

const READ = ['stats.read', 'users.read', 'rooms.read', 'sellers.read', 'families.read', 'sbip.read', 'sip.read', 'tags.read', 'notices.read', 'gifts.read', 'wallet.read', 'audit.read', 'vehicles.read', 'assets.read', 'salary.read'];
const PERMS = Object.freeze({
  super_admin: ['*'],
  // Full operations, but NOT staff management and NOT money movement.
  admin: [...READ, 'users.moderate', 'rooms.moderate', 'sellers.manage', 'families.manage', 'sbip.manage', 'sip.manage', 'tags.manage', 'notices.manage', 'gifts.manage', 'games.manage', 'vehicles.manage', 'assets.manage', 'salary.manage', 'legacy.admin'],   // NOT salary.release / finance.write / wallet.adjust / recharge.review: money movement stays with Finance Admin and Super Admin
  finance_admin: ['stats.read', 'users.read', 'wallet.read', 'wallet.adjust', 'finance.write', 'recharge.review', 'sellers.read', 'gifts.read', 'audit.read', 'salary.read', 'salary.manage', 'salary.release'],
  moderator: ['users.read', 'users.moderate', 'rooms.read', 'rooms.moderate', 'notices.read'],
  support_agent: ['users.read', 'wallet.read', 'rooms.read', 'gifts.read', 'notices.read'],
  game_manager: ['stats.read', 'games.manage', 'rooms.read', 'gifts.read'],
  auditor: [...READ]   // strictly read-only
});

// Rank used for escalation checks: nobody may grant or alter a role at or above their own, except Super Admin (who alone manages staff).
const RANK = Object.freeze({ super_admin: 100, admin: 80, finance_admin: 60, moderator: 40, game_manager: 40, support_agent: 20, auditor: 10 });

function adminRoleOf(user) {
  if (!user || user.role !== 'admin') return null;
  const r = user.admin_role;
  if (r == null || r === '') return 'super_admin';          // legacy admin
  return ROLES.includes(r) ? r : null;                      // unknown value: no access (fail closed)
}
function can(user, perm) {
  const role = adminRoleOf(user);
  if (!role) return false;
  if (perm === 'admin.access') return true;   // any valid admin role may open the console and read its own identity
  const list = PERMS[role];
  return list.includes('*') || list.includes(perm);
}
// Legacy requireAdmin gate: only full-access roles may reach not-yet-granular admin routes (fail closed for limited staff roles).
function hasLegacyAdminAccess(user) { const r = adminRoleOf(user); return r === 'super_admin' || r === 'admin'; }

function requirePermission(perm) {
  if (typeof perm !== 'string' || !perm) throw new Error('requirePermission needs a permission name');
  const mw = (req, res, next) => {
    if (!req.user) return res.status(401).json({ success: false, error: 'unauthorized', message: 'Unauthorized' });
    if (!can(req.user, perm)) return res.status(403).json({ success: false, error: 'forbidden', message: 'Missing permission: ' + perm });
    next();
  };
  mw.permission = perm;   // introspectable so tests can prove every admin route is permission-gated
  return mw;
}
// Module guard for route families that mix reads and writes: GET/HEAD need <module>.read, everything else <module>.manage.
function requireModule(module) {
  const readPerm = module + '.read', writePerm = module + '.manage';
  const mw = (req, res, next) => {
    if (!req.user) return res.status(401).json({ success: false, error: 'unauthorized', message: 'Unauthorized' });
    const need = (req.method === 'GET' || req.method === 'HEAD') ? readPerm : writePerm;
    if (!can(req.user, need)) return res.status(403).json({ success: false, error: 'forbidden', message: 'Missing permission: ' + need });
    next();
  };
  mw.permission = writePerm; mw.readPermission = readPerm;
  return mw;
}
// Staff-management rule. Only a Super Admin may assign/remove roles; never on oneself; 'none' demotes to a normal user.
function checkRoleAssignment(actor, target, newRole) {
  if (adminRoleOf(actor) !== 'super_admin') return { ok: false, code: 'forbidden', message: 'Only a Super Admin can manage staff roles' };
  if (target.id === actor.id) return { ok: false, code: 'self_role_change', message: 'You cannot change your own role' };
  if (newRole !== 'none' && !ROLES.includes(newRole)) return { ok: false, code: 'invalid_role', message: 'Unknown role' };
  return { ok: true };
}
module.exports = { ROLES, PERMS, RANK, adminRoleOf, can, hasLegacyAdminAccess, requirePermission, requireModule, checkRoleAssignment };
