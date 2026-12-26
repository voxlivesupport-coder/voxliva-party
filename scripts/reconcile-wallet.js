'use strict';
// Read-only reconciliation: every current wallet balance must equal the sum of its immutable ledger deltas.
const db = require('../server/db');
async function main() {
  const pool = db.getPool();
  try {
    const r = await pool.query(`
      WITH ledger AS (
        SELECT user_id,
          COALESCE(SUM(delta) FILTER (WHERE currency='diamonds'),0)::numeric AS diamonds,
          COALESCE(SUM(delta) FILTER (WHERE currency='beans'),0)::numeric AS beans
        FROM wallet_ledger GROUP BY user_id
      )
      SELECT COALESCE(w.user_id,l.user_id) AS user_id,
        COALESCE(w.diamonds,0)::numeric AS wallet_diamonds,
        COALESCE(w.beans,0)::numeric AS wallet_beans,
        COALESCE(l.diamonds,0) AS ledger_diamonds,
        COALESCE(l.beans,0) AS ledger_beans
      FROM wallets w FULL OUTER JOIN ledger l ON l.user_id=w.user_id
      WHERE COALESCE(w.diamonds,0)::numeric <> COALESCE(l.diamonds,0)
         OR COALESCE(w.beans,0)::numeric <> COALESCE(l.beans,0)
      ORDER BY COALESCE(w.user_id,l.user_id)`);
    if (!r.rowCount) {
      console.log('WALLET_RECONCILIATION_OK: 0 mismatches');
      process.exitCode = 0;
    } else {
      console.error(`WALLET_RECONCILIATION_FAILED: ${r.rowCount} mismatch(es)`);
      for (const x of r.rows) console.error(JSON.stringify({
        userId: String(x.user_id),
        diamonds: { wallet: String(x.wallet_diamonds), ledger: String(x.ledger_diamonds) },
        beans: { wallet: String(x.wallet_beans), ledger: String(x.ledger_beans) }
      }));
      process.exitCode = 2;
    }
  } finally { await db.close(); }
}
main().catch(async (e) => { console.error('WALLET_RECONCILIATION_ERROR:', e.message); process.exitCode = 1; await db.close().catch(() => {}); });
