'use strict';
const config = require('./config');
let pool = null;

function getPool() {
  if (pool) return pool;
  const { Pool } = require('pg'); // required lazily so tooling works without deps installed
  pool = new Pool({
    connectionString: config.databaseUrl,
    ssl: config.databaseSsl ? { rejectUnauthorized: true } : false,
    max: config.dbPoolMax || 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: config.dbConnectTimeoutMs || 10000,
    statement_timeout: config.dbStatementTimeoutMs || 30000,
    idle_in_transaction_session_timeout: config.dbIdleTxTimeoutMs || 60000
  });
  pool.on('error', (e) => console.error('[db] idle client error:', e.message));
  return pool;
}

// Runs fn(client) inside a transaction; retries on serialization/deadlock errors.
async function withTx(fn, { retries = 3 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const out = await fn(client);
      await client.query('COMMIT');
      return out;
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch (_) { /* ignore */ }
      if ((e.code === '40001' || e.code === '40P01') && attempt < retries) continue;
      throw e;
    } finally { client.release(); }
  }
}

async function close() { if (pool) { const p = pool; pool = null; await p.end(); } }
module.exports = { getPool, withTx, close };
