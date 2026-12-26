'use strict';
// Applies database/migrations/*.sql in filename order; each runs in a transaction and is recorded.
const fs = require('fs');
const path = require('path');
const config = require('../server/config');

const LOCK_KEY = 727274; // arbitrary constant: only one process migrates at a time

async function migrate(pool) {
  const lock = await pool.connect();
  try {
    await lock.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    return await migrateLocked(pool);
  } finally {
    try { await lock.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]); } catch (_) { /* connection closing releases it */ }
    lock.release();
  }
}

async function migrateLocked(pool) {
  const dir = path.join(__dirname, '..', 'database', 'migrations');
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const done = new Set((await pool.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql') && !f.endsWith('.down.sql')).sort();
  const applied = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL statement_timeout = 0');   // the server pool has a statement timeout; a migration must be allowed to finish
      await client.query(fs.readFileSync(path.join(dir, f), 'utf8'));
      await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
      await client.query('COMMIT');
      applied.push(f);
    } catch (e) {
      await client.query('ROLLBACK');
      throw new Error(`Migration ${f} failed: ${e.message}`);
    } finally { client.release(); }
  }
  return applied;
}
module.exports = { migrate };

if (require.main === module) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: config.databaseUrl, ssl: config.databaseSsl ? { rejectUnauthorized: true } : false });
  migrate(pool).then((a) => { console.log(a.length ? 'Applied: ' + a.join(', ') : 'Database up to date'); return pool.end(); })
    .catch((e) => { console.error(e.message); process.exit(1); });
}
