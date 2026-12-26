'use strict';
// Finalises closed daily / weekly / monthly periods from gift_transactions (the single source, so nothing is counted twice).
// Restart-safe: it always continues from the last archived period end, so missed periods are filled in; the first run covers all old history.
const db = require('../db');
const UNIT = { daily: 'day', weekly: 'week', monthly: 'month' };
const GRACE = '5 minutes';   // lets gifts that began just before midnight commit first

async function finalizeNext(type, zone) {
  return db.withTx(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('ranking-archive'))");
    const u = UNIT[type];
    const p = (await c.query(`WITH s AS (SELECT COALESCE((SELECT max(period_end) FROM ranking_archive WHERE period_type=$1),
          (SELECT date_trunc('${u}', min(created_at) AT TIME ZONE $2) AT TIME ZONE $2 FROM gift_transactions)) AS a)
      SELECT a, (date_trunc('${u}', a AT TIME ZONE $2) + interval '1 ${u}') AT TIME ZONE $2 AS b FROM s WHERE a IS NOT NULL`, [type, zone])).rows[0];
    if (!p || !(await c.query(`SELECT $1::timestamptz < now() - interval '${GRACE}' AS done`, [p.b])).rows[0].done) return false;
    const id = (await c.query('INSERT INTO ranking_archive(period_type,period_start,period_end,timezone) VALUES($1,$2,$3,$4) RETURNING id', [type, p.a, p.b, zone])).rows[0].id;
    for (const [board, col] of [['honor', 'sender_id'], ['charm', 'receiver_id'], ['room', 'room_id']]) {
      await c.query(`INSERT INTO ranking_archive_rows(archive_id,board,entity_id,amount,rank)
        SELECT $1::bigint,$2::text,${col},sum(diamonds_spent),rank() OVER (ORDER BY sum(diamonds_spent) DESC) FROM gift_transactions
        WHERE status='completed' AND ${col} IS NOT NULL AND created_at >= $3 AND created_at < $4 GROUP BY ${col}`, [id, board, p.a, p.b]);
    }
    return true;
  });
}

async function runArchive(zone) {
  for (const type of Object.keys(UNIT)) { let n = 0; while (n < 2000 && await finalizeNext(type, zone)) n++; }
}
function startArchiver(zone) {
  let busy = false;
  const run = () => { if (busy) return; busy = true; runArchive(zone).catch((e) => console.error('[ranking-archive]', e.message)).then(() => { busy = false; }); };
  run(); setInterval(run, 60000).unref();
}
async function listArchive(type) {
  const r = await db.getPool().query(`SELECT a.period_start, a.period_end, a.timezone, r.board, r.rank, r.amount, COALESCE(u.public_id, m.public_id) AS id, COALESCE(u.display_name, m.name) AS name
    FROM (SELECT * FROM ranking_archive WHERE period_type=$1 ORDER BY period_start DESC LIMIT 12) a
    JOIN ranking_archive_rows r ON r.archive_id=a.id AND r.rank<=10
    LEFT JOIN users u ON r.board<>'room' AND u.id=r.entity_id LEFT JOIN rooms m ON r.board='room' AND m.id=r.entity_id
    ORDER BY a.period_start DESC, r.board, r.rank`, [type]);
  return { rows: r.rows };
}
module.exports = { startArchiver, runArchive, listArchive };
