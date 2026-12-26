'use strict';
// Creates (or repairs) the Admin Panel login so the owner can check the panel at /admin.html.
//   Admin ID / password come from .env (ADMIN_SEED_ID, ADMIN_SEED_PASSWORD) and default to the owner's test login below.
//   Safe to run any number of times: it never deletes anything and never touches other users, wallets or rooms.
//   The password is stored ONLY as a scrypt hash. CHANGE THE DEFAULT PASSWORD before a public / Play Store launch.
const { hashPassword } = require('../server/auth/password');

const DEFAULT_ID = '25802580';
const DEFAULT_PASSWORD = 'voxlivateam@2580';

async function seedAdmin(pool, { id = DEFAULT_ID, password = DEFAULT_PASSWORD } = {}) {
  if (!/^\d{8}$/.test(id)) throw new Error('ADMIN_SEED_ID must be exactly 8 digits');
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) throw new Error('ADMIN_SEED_PASSWORD must be 8-128 characters');
  const hash = await hashPassword(password);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = (await client.query('SELECT id, role FROM users WHERE public_id=$1 FOR UPDATE', [id])).rows[0];
    let userId, created = false;
    if (found) {
      userId = found.id;
      await client.query("UPDATE users SET password_hash=$2, role='admin', banned=false, updated_at=now() WHERE id=$1", [userId, hash]);
    } else {
      const r = await client.query(
        "INSERT INTO users(public_id, username, display_name, role, password_hash) VALUES ($1, $2, 'VoxLiva Admin', 'admin', $3) RETURNING id",
        [id, 'admin' + id, hash]);
      userId = r.rows[0].id; created = true;
      await client.query('INSERT INTO wallets(user_id, diamonds) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING', [userId]);
    }
    await client.query('COMMIT');
    return { id, userId, created };
  } catch (e) { try { await client.query('ROLLBACK'); } catch (_) { /* ignore */ } throw e; } finally { client.release(); }
}
module.exports = { seedAdmin, DEFAULT_ID, DEFAULT_PASSWORD };

if (require.main === module) {
  require('dotenv').config();
  const db = require('../server/db');
  const id = String(process.env.ADMIN_SEED_ID || DEFAULT_ID).trim();
  const password = process.env.ADMIN_SEED_PASSWORD || DEFAULT_PASSWORD;
  // The default password is written in the source code, so it must never (re)open the admin panel on a live server.
  if (process.env.NODE_ENV === 'production' && password === DEFAULT_PASSWORD) {
    console.error('Admin seed skipped: set your own ADMIN_SEED_PASSWORD in .env (the default test password is refused when NODE_ENV=production).');
    process.exit(1);
  }
  seedAdmin(db.getPool(), { id, password }).then((r) => {
    console.log(`Admin ${r.created ? 'created' : 'updated'}: ID ${r.id}  (open /admin.html and sign in with this ID + your password)`);
    if (password === DEFAULT_PASSWORD) console.log('NOTE: this is the default TEST password - change ADMIN_SEED_PASSWORD in .env before going public.');
    return db.getPool().end();
  }).catch((e) => { console.error('Admin seed failed:', e.message); process.exit(1); });
}
