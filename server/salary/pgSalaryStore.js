'use strict';
const db = require('../db');
const config = require('../config');
const q = (t, p) => db.getPool().query(t, p);
const PERIOD = 'SELECT * FROM salary_periods';
const toPeriod = (r) => r && ({ id: Number(r.id), startsAt: r.starts_at.getTime(), endsAt: r.ends_at.getTime(), status: r.status, hostsTotal: r.hosts_total, hostsEligible: r.hosts_eligible });
const toPayout = (r) => ({ id: Number(r.id), periodId: Number(r.period_id), userId: r.user_id, publicId: r.public_id, name: r.display_name, total: Number(r.total), tier: r.tier,
  target: Number(r.target), salary: Number(r.salary), status: r.status, txnId: r.txn_id, error: r.error, paidAt: r.paid_at });

module.exports = {
  async getSettings() { const r = (await q('SELECT * FROM salary_settings WHERE id=1')).rows[0]; return { closeDow: r.close_dow, closeMinute: r.close_minute, tzOffset: r.tz_offset }; },
  async saveSettings(s) { await q('UPDATE salary_settings SET close_dow=$1,close_minute=$2,tz_offset=$3 WHERE id=1', [s.closeDow, s.closeMinute, s.tzOffset]); },
  async getTiers() { return (await q('SELECT * FROM salary_tiers ORDER BY tier')).rows.map((r) => ({ tier: r.tier, target: Number(r.target), salary: r.salary == null ? null : Number(r.salary) })); },
  async latestPeriod() { return toPeriod((await q(PERIOD + ' ORDER BY starts_at DESC LIMIT 1')).rows[0]); },
  async insertPeriod(a, b) {
    await q('INSERT INTO salary_periods(starts_at,ends_at) VALUES($1,$2) ON CONFLICT (starts_at) DO NOTHING', [new Date(a), new Date(b)]);
    return toPeriod((await q(PERIOD + ' WHERE starts_at=$1', [new Date(a)])).rows[0]);
  },
  async getPeriod(id) { return toPeriod((await q(PERIOD + ' WHERE id=$1', [id])).rows[0]); },
  async listPeriods() { return (await q(PERIOD + ' ORDER BY starts_at DESC LIMIT 200')).rows.map(toPeriod); },
  // Registered host = a user who owns a room. Only completed gifts received inside a room count.
  async hostTotals(a, b, userId) {
    const r = await q(`SELECT u.id, u.public_id, u.display_name, COALESCE(sum(g.diamonds_spent),0)::bigint total FROM users u
      LEFT JOIN gift_transactions g ON g.receiver_id=u.id AND g.status='completed' AND g.room_id IS NOT NULL AND g.created_at>=$1 AND g.created_at<$2
      WHERE NOT u.banned AND EXISTS(SELECT 1 FROM rooms r WHERE r.owner_id=u.id) AND ($3::bigint IS NULL OR u.id=$3) GROUP BY u.id`, [new Date(a), new Date(b), userId || null]);
    return r.rows.map((x) => ({ userId: x.id, publicId: x.public_id, name: x.display_name, total: Number(x.total) }));
  },
  async saveCalculation(periodId, hosts, rows) {
    await db.withTx(async (c) => {
      const p = (await c.query('SELECT status FROM salary_periods WHERE id=$1 FOR UPDATE', [periodId])).rows[0];
      if (p.status !== 'open' && p.status !== 'calculated') return;
      // A release interrupted part-way leaves paid rows in a 'calculated' week: those are payment history.
      if ((await c.query("SELECT 1 FROM salary_payouts WHERE period_id=$1 AND status='paid' LIMIT 1", [periodId])).rowCount) return;
      await c.query('DELETE FROM salary_payouts WHERE period_id=$1', [periodId]);
      await c.query('DELETE FROM salary_weekly_totals WHERE period_id=$1', [periodId]);
      for (const h of hosts) await c.query('INSERT INTO salary_weekly_totals VALUES($1,$2,$3)', [periodId, h.userId, h.total]);
      for (const x of rows) await c.query('INSERT INTO salary_payouts(period_id,user_id,total,tier,target,salary,txn_id) VALUES($1,$2,$3,$4,$5,$6,$7)', [periodId, x.userId, x.total, x.tier, x.target, x.salary, x.txnId]);
      // "Salary detected" notice, one per user and week; it becomes unread again only if the text changes.
      for (const x of rows) {
        const meta = JSON.stringify({ periodId: Number(periodId), salary: x.salary });
        const u = await c.query("UPDATE user_notifications SET read_at=CASE WHEN body=$3 THEN read_at ELSE NULL END, body=$3, meta=$4::jsonb WHERE user_id=$1 AND kind='weekly_salary_detected' AND meta->>'periodId'=$2", [x.userId, String(periodId), x.notice, meta]);
        if (!u.rowCount) await c.query("INSERT INTO user_notifications(user_id,kind,title,body,meta) VALUES($1,'weekly_salary_detected','Weekly salary detected',$2,$3::jsonb)", [x.userId, x.notice, meta]);
      }
      await c.query("UPDATE salary_periods SET status='calculated',hosts_total=$2,hosts_eligible=$3,calculated_at=now() WHERE id=$1", [periodId, hosts.length, rows.length]);
    });
  },
  async listPayouts({ periodId, userId, q: text, tier, status }) {
    const r = await q(`SELECT p.*,u.public_id,u.display_name FROM salary_payouts p JOIN users u ON u.id=p.user_id
      WHERE ($1::bigint IS NULL OR p.period_id=$1) AND ($2::bigint IS NULL OR p.user_id=$2) AND ($3::text IS NULL OR u.public_id=$3 OR u.display_name ILIKE '%'||$3||'%')
      AND ($4::int IS NULL OR p.tier=$4) AND ($5::text IS NULL OR p.status=$5) ORDER BY p.period_id DESC, p.salary DESC, p.id LIMIT 5000`,
      [periodId || null, userId || null, text || null, tier || null, status || null]);
    return r.rows.map(toPayout);
  },
  // Wallet credit, ledger, notification, inbox message and "paid" mark commit together or not at all.
  async payOne(id, { actorId, message }) {
    await db.withTx(async (c) => {
      // Same lock order as saveCalculation (week first), so a payment and a recalculation cannot interleave.
      await c.query('SELECT 1 FROM salary_periods WHERE id=(SELECT period_id FROM salary_payouts WHERE id=$1) FOR UPDATE', [id]);
      const p = (await c.query('SELECT * FROM salary_payouts WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!p || p.status === 'paid') return;
      await c.query('INSERT INTO wallets(user_id) VALUES($1) ON CONFLICT DO NOTHING', [p.user_id]);
      const bal = (await c.query('UPDATE wallets SET diamonds=diamonds+$2,updated_at=now() WHERE user_id=$1 RETURNING diamonds', [p.user_id, p.salary])).rows[0].diamonds;
      const meta = JSON.stringify({ periodId: Number(p.period_id), tier: p.tier, target: Number(p.target), salary: Number(p.salary), txnId: p.txn_id });
      await c.query(`INSERT INTO wallet_ledger(user_id,currency,delta,balance_after,kind,ref_type,ref_id,idempotency_key,meta)
        VALUES($1,'diamonds',$2,$3,'WEEKLY_HOST_SALARY','salary_period',$4,$5,$6::jsonb)`, [p.user_id, p.salary, bal, String(p.period_id), 'salary:' + p.period_id, meta]);
      await c.query("INSERT INTO user_notifications(user_id,kind,title,body,meta) VALUES($1,'weekly_salary','Weekly salary released',$2,$3::jsonb)", [p.user_id, message, meta]);
      const support = config.supportPublicId ? (await c.query('SELECT id FROM users WHERE public_id=$1', [config.supportPublicId])).rows[0] : null;
      const sender = support ? support.id : actorId;
      if (String(sender) !== String(p.user_id)) await c.query('INSERT INTO dm_messages(sender_id,receiver_id,body) VALUES($1,$2,$3)', [sender, p.user_id, message]);
      await c.query("UPDATE salary_payouts SET status='paid',error=NULL,paid_at=now() WHERE id=$1", [id]);
    });
  },
  async failPayout(id, error) { await q("UPDATE salary_payouts SET status='failed',error=$2 WHERE id=$1 AND status<>'paid'", [id, error]); },
  async setStatus(id, status) { await q("UPDATE salary_periods SET status=$2,released_at=CASE WHEN $2='released' THEN now() ELSE released_at END WHERE id=$1 AND status<>'released'", [id, status]); },
  async saveReport(id, pdf, complete) { await q('INSERT INTO salary_reports(period_id,pdf,complete) VALUES($1,$2,$3) ON CONFLICT (period_id) DO UPDATE SET pdf=$2,complete=$3,created_at=now()', [id, pdf, complete]); },
  async getReport(id) { const r = (await q('SELECT pdf FROM salary_reports WHERE period_id=$1', [id])).rows[0]; return r ? r.pdf : null; },
  async audit(actor, action, target, details) { await q('INSERT INTO audit_log(actor_id,action,target,details) VALUES($1,$2,$3,$4::jsonb)', [actor, action, String(target), JSON.stringify(details)]); }
};
