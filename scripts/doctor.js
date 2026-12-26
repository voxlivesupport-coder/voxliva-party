'use strict';
// `npm run doctor` — checks the real database and runs the REAL Create-ID / Create-Room / profile-photo SQL inside a
// transaction that is ALWAYS rolled back (nothing is saved). Prints PASS/FAIL per step with the exact reason.
// Safe to run any time. It applies missing migrations first (same as server start) unless you pass --no-migrate.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../server/config');

const results = [];
const step = async (name, fn) => {
  try { const note = await fn(); results.push(true); console.log('PASS  ' + name + (note ? ' — ' + note : '')); }
  catch (e) { results.push(false); console.log('FAIL  ' + name + ' -> ' + (e.code ? e.code + ': ' : '') + e.message); }
};

(async () => {
  console.log('VoxLiva doctor (nothing is saved)\n');
  await step('Node version >= 20', async () => { if (Number(process.versions.node.split('.')[0]) < 20) throw new Error('Node ' + process.version + ' is too old'); return process.version; });
  await step('.env: JWT_SECRET (>= 32 chars) and DATABASE_URL', async () => {
    if (!config.jwtSecret || config.jwtSecret.length < 32) throw new Error('JWT_SECRET missing/short — run: node scripts/gen-secret.js and put it in .env');
    if (!config.databaseUrl) throw new Error('DATABASE_URL is empty in .env');
  });
  await step('password hashing (scrypt) works on this device', async () => { await require('../server/auth/password').hashPassword('doctor-test'); });
  await step('upload folder is writable (profile + room photos)', async () => {
    const dir = path.resolve(config.storage.dir); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, '.doctor-' + crypto.randomBytes(4).toString('hex')); fs.writeFileSync(f, 'x'); fs.unlinkSync(f); return dir;
  });

  let pool = null;
  await step('database connection', async () => {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: config.databaseUrl, ssl: config.databaseSsl ? { rejectUnauthorized: true } : false, max: 2 });
    const r = await pool.query('SELECT current_database() AS db, version() AS v');
    return r.rows[0].db + ' / ' + r.rows[0].v.split(',')[0];
  });
  if (!pool) { console.log('\nCannot continue without a database. Check DATABASE_URL (and DATABASE_SSL=true for Neon/Supabase/Railway).'); process.exit(1); }

  if (!process.argv.includes('--no-migrate')) {
    await step('database migrations', async () => {
      const applied = await require('./migrate').migrate(pool);
      return applied.length ? 'applied now: ' + applied.join(', ') : 'already up to date';
    });
  }

  await step('users table has every column Create ID needs', async () => {
    const need = ['public_id', 'username', 'display_name', 'mobile', 'firebase_uid', 'password_hash', 'country_code', 'role', 'birthday', 'gender', 'photo_url', 'dp_banned', 'suspended_until'];
    const have = new Set((await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name='users'")).rows.map((r) => r.column_name));
    const miss = need.filter((c) => !have.has(c)); if (miss.length) throw new Error('missing columns: ' + miss.join(', '));
  });

  // Dry runs: exactly the statements used by pgStore.createUser, pgRoomStore.createRoom and pgProfileStore.updateProfile.
  const dry = async (fn) => { const c = await pool.connect(); try { await c.query('BEGIN'); const note = await fn(c); return note; } finally { try { await c.query('ROLLBACK'); } catch (_) { /* ignore */ } c.release(); } };
  let userId = null;
  const marker = 'doctor' + crypto.randomBytes(4).toString('hex');
  await step('CREATE ID (user + wallet + welcome-diamond ledger row)', () => dry(async (c) => {
    const r = await c.query(`INSERT INTO users(public_id, username, display_name, mobile, firebase_uid, password_hash, country_code, role, birthday, gender) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      ['9' + String(crypto.randomInt(1000000, 9999999)), marker, 'Doctor', null, null, 'x', 'BD', 'user', '1996-01-01', 'male']);
    const bonus = config.signupDiamonds;
    await c.query('INSERT INTO wallets(user_id, diamonds) VALUES ($1,$2)', [r.rows[0].id, bonus]);
    await c.query(`INSERT INTO wallet_ledger(user_id,currency,delta,balance_after,kind,ref_type,idempotency_key,meta) VALUES ($1,'diamonds',$2,$2,'signup_bonus','signup',$3,'{}')`, [r.rows[0].id, bonus, 'signup:' + r.rows[0].id]);
    await c.query(`INSERT INTO refresh_tokens(user_id, token_hash, device, expires_at) VALUES ($1,$2,$3, now() + interval '1 day') RETURNING id`, [r.rows[0].id, marker, 'doctor']);
    userId = r.rows[0].id;
  }));
  await step('CREATE ROOM (room + 9 seats incl. owner top seat)', () => dry(async (c) => {
    const u = (await c.query(`INSERT INTO users(public_id, username, display_name, role) VALUES ($1,$2,'Doctor','user') RETURNING id`, ['8' + String(crypto.randomInt(1000000, 9999999)), marker + 'r'])).rows[0];
    const r = (await c.query('INSERT INTO rooms(public_id, owner_id, name, announcement) VALUES ($1,$2,$3,$4) RETURNING *', [String(crypto.randomInt(100000, 1000000)), u.id, 'Doctor room', ''])).rows[0];
    for (let i = 0; i < 9; i++) await c.query('INSERT INTO room_seats(room_id, seat_index, locked) VALUES ($1,$2,$3)', [r.id, i, i > 0 && i < 8]);
  }));
  await step('PROFILE PHOTO (saving photo_url on the user)', () => dry(async (c) => {
    const u = (await c.query(`INSERT INTO users(public_id, username, display_name, role) VALUES ($1,$2,'Doctor','user') RETURNING id`, ['7' + String(crypto.randomInt(1000000, 9999999)), marker + 'p'])).rows[0];
    await c.query('UPDATE users SET photo_url=$2, updated_at=now() WHERE id=$1 RETURNING *', [u.id, '/uploads/' + '0'.repeat(32) + '.jpg']);
  }));

  await step('FRUIT WHEEL winners popup (name + photo lookup)', async () => {
    await pool.query('SELECT id, public_id, display_name, photo_url FROM users WHERE id = ANY($1::bigint[])', [[1, 2, 3]]);
  });

  await pool.end();
  const bad = results.filter((x) => !x).length;
  console.log('\n' + (bad ? bad + ' check(s) FAILED. Copy the FAIL lines above and send them.' : 'All checks passed. Create ID, Create Room and profile photo SQL work on this database.'));
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('doctor crashed:', e.message); process.exit(1); });
