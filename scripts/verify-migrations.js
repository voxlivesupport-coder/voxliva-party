'use strict';
// Destructive-safety guard: this script is only for a NEW, EMPTY, dedicated verification database.
const { Pool } = require('pg');
const { migrate } = require('./migrate');
const url = process.env.VOX_MIGRATION_VERIFY_DATABASE_URL || '';
if (!url) { console.error('Set VOX_MIGRATION_VERIFY_DATABASE_URL to a dedicated empty database.'); process.exit(2); }
let dbName = '';
try { dbName = new URL(url).pathname.replace(/^\//, '').split('?')[0]; } catch (_) {}
if (!/(test|verify)/i.test(dbName)) { console.error('Refusing: database name must contain test or verify.'); process.exit(2); }
const pool = new Pool({ connectionString: url, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined });
(async () => {
  try {
    const existing = await pool.query("SELECT to_regclass('public.users') AS users, to_regclass('public.schema_migrations') AS migrations");
    if (existing.rows[0].users || existing.rows[0].migrations) throw new Error('Database is not empty; use a newly created disposable database.');
    const first = await migrate(pool);
    const second = await migrate(pool);
    if (!first.length || second.length) throw new Error(`Migration replay check failed: first=${first.length}, second=${second.length}`);
    const required = ['users','wallets','wallet_ledger','rooms','room_seats','refresh_tokens','audit_log'];
    const tables = await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='public'");
    const tableSet = new Set(tables.rows.map((r) => r.tablename));
    const missing = required.filter((t) => !tableSet.has(t));
    if (missing.length) throw new Error('Missing required tables: ' + missing.join(', '));
    const constraints = await pool.query("SELECT count(*)::int AS n FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace");
    const indexes = await pool.query("SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname='public'");
    const trigger = await pool.query("SELECT 1 FROM pg_trigger WHERE tgname='trg_wallet_ledger_immutable' AND NOT tgisinternal");
    const emailIndex = await pool.query("SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='uq_users_email_ci'");
    if (!constraints.rows[0].n || !indexes.rows[0].n || !trigger.rowCount || !emailIndex.rowCount) throw new Error('Required FK/index/trigger checks failed.');
    console.log(JSON.stringify({ status: 'VERIFIED', firstRunApplied: first.length, secondRunApplied: second.length, foreignKeys: constraints.rows[0].n, indexes: indexes.rows[0].n, requiredTables: required }, null, 2));
  } catch (e) { console.error('MIGRATION_VERIFY_FAILED:', e.message); process.exitCode = 1; }
  finally { await pool.end(); }
})();
