'use strict';
const db = require('../db');
const { wrap } = require('../routes/adapter');
const { requireAuth, requirePermission } = require('../middleware/auth');
const fail = (message, status = 400, code = 'special_id') => Object.assign(new Error(message), { status, code });

async function assign(publicId, number, actor) {
  if (!/^\d{1,12}$/.test(number) || number.length === 8) throw fail('Use 1 to 12 digits (not 8: ordinary IDs are 8 digits)');
  await db.withTx(async (c) => {
    const u = (await c.query('SELECT id FROM users WHERE public_id=$1 FOR UPDATE', [publicId])).rows[0];
    if (!u) throw fail('User not found', 404);
    await c.query('UPDATE special_ids SET active=FALSE WHERE user_id=$1 AND active', [u.id]);
    // The insert only succeeds for a new number, or re-activates a number this same user already had.
    const r = await c.query(`INSERT INTO special_ids(number,user_id,assigned_by) VALUES($1,$2,$3)
      ON CONFLICT (number) DO UPDATE SET active=TRUE, assigned_by=$3, assigned_at=now() WHERE special_ids.user_id=$2 RETURNING number`, [number, u.id, actor]);
    if (!r.rowCount) throw fail('This number was already given to another user', 409);
    await c.query('INSERT INTO audit_log(actor_id,action,target,details) VALUES($1,$2,$3,$4::jsonb)', [actor, 'special_id_assign', publicId, JSON.stringify({ number })]);
  });
}

function mountSpecialIdRoutes(app, { authService, limiting }) {
  const auth = requireAuth(authService), admin = [auth, requirePermission('users.moderate')];
  const lim = limiting.expressLimit(limiting.createLimiter({ windowMs: 60000, max: 120 }), (req) => 'sid' + req.user.id);
  const body = (fn) => wrap(async (c) => ({ body: await fn(c) }));
  app.get('/api/special-ids', auth, lim, body(async (c) => {
    const ids = String(c.query.ids || '').split(',').filter((x) => /^\d{8}$/.test(x)).slice(0, 20);
    const r = await db.getPool().query('SELECT u.public_id, s.number FROM special_ids s JOIN users u ON u.id=s.user_id WHERE s.active AND u.public_id = ANY($1)', [ids]);
    return { ids: Object.fromEntries(r.rows.map((x) => [x.public_id, x.number])) };
  }));
  const list = async () => ({ items: (await db.getPool().query('SELECT s.number, s.active, u.public_id, u.display_name FROM special_ids s LEFT JOIN users u ON u.id=s.user_id ORDER BY s.assigned_at DESC LIMIT 200')).rows });
  app.get('/api/admin/special-ids', admin, body(list));
  app.post('/api/admin/special-ids', admin, lim, body(async (c) => { await assign(String((c.body || {}).userId || '').trim(), String((c.body || {}).number || '').trim(), c.user.id); return list(); }));
  app.post('/api/admin/special-ids/remove', admin, lim, body(async (c) => { await db.getPool().query('UPDATE special_ids SET active=FALSE WHERE number=$1', [String((c.body || {}).number || '')]); return list(); }));
}
module.exports = { mountSpecialIdRoutes, assign };
