'use strict';
const db = require('../db');
const { WalletError } = require('../services/walletRules');
const q = (t, p) => db.getPool().query(t, p);
// gift EXP: 1 diamond gifted between the two partners since bonding = 1 EXP (both directions).
const SELECT = `SELECT c.*, a.public_id a_pid, a.display_name a_name, a.photo_url a_photo, b.public_id b_pid, b.display_name b_name, b.photo_url b_photo,
  CASE WHEN c.status='active' THEN COALESCE((SELECT sum(g.diamonds_spent) FROM gift_transactions g WHERE g.status='completed' AND g.created_at>=c.bonded_at
   AND ((g.sender_id=c.user_a AND g.receiver_id=c.user_b) OR (g.sender_id=c.user_b AND g.receiver_id=c.user_a))),0) ELSE 0 END gift_exp
  FROM cp_relations c JOIN users a ON a.id=c.user_a JOIN users b ON b.id=c.user_b`;
const row = (r) => r && ({ id: Number(r.id), userA: r.user_a, userB: r.user_b, status: r.status, fee: Number(r.fee), endedReason: r.ended_reason, bondedAt: r.bonded_at ? r.bonded_at.getTime() : null,
  micExp: Number(r.mic_exp), micSeconds: r.mic_seconds, expDay: r.exp_day, dayExp: r.day_exp, giftExp: Number(r.gift_exp || 0),
  a: { id: r.a_pid, name: r.a_name, photo: r.a_photo }, b: { id: r.b_pid, name: r.b_name, photo: r.b_photo } });
const COL = { status: 'status', bondedAt: 'bonded_at', endedAt: 'ended_at', endedReason: 'ended_reason', micExp: 'mic_exp', micSeconds: 'mic_seconds', expDay: 'exp_day', dayExp: 'day_exp' };

async function move(c, userId, delta, kind, key) {
  await c.query('INSERT INTO wallets(user_id) VALUES($1) ON CONFLICT DO NOTHING', [userId]);
  const bal = Number((await c.query('SELECT diamonds FROM wallets WHERE user_id=$1 FOR UPDATE', [userId])).rows[0].diamonds);
  if (bal + delta < 0) throw new WalletError('insufficient_funds', `You need ${(-delta).toLocaleString('en-US')} diamonds`, 409);
  await c.query('UPDATE wallets SET diamonds=$2,updated_at=now() WHERE user_id=$1', [userId, bal + delta]);
  await c.query("INSERT INTO wallet_ledger(user_id,currency,delta,balance_after,kind,ref_type,idempotency_key) VALUES($1,'diamonds',$2,$3,$4,'cp',$5)", [userId, delta, bal + delta, kind, key]);
}

module.exports = {
  async findUser(publicId) { return (await q('SELECT id FROM users WHERE public_id=$1 AND NOT banned', [publicId])).rows[0] || null; },
  async find(id) { return Number.isInteger(id) ? row((await q(SELECT + ' WHERE c.id=$1', [id])).rows[0]) : null; },
  async listOf(userId) { return (await q(SELECT + " WHERE (c.user_a=$1 OR c.user_b=$1) AND c.status IN ('pending','active') ORDER BY c.id", [userId])).rows.map(row); },
  async historyOf(userId) { return (await q(SELECT + ' WHERE c.user_a=$1 OR c.user_b=$1 ORDER BY c.id DESC LIMIT 20', [userId])).rows.map(row); },
  async pendingBefore(t) { return (await q(SELECT + " WHERE c.status='pending' AND c.invited_at<$1 LIMIT 100", [new Date(t)])).rows.map(row); },
  async activeAmong(ids) { return (await q(SELECT + " WHERE c.status='active' AND a.public_id=ANY($1) AND b.public_id=ANY($1)", [ids])).rows.map(row); },
  async togetherOnMic() {
    return (await q(`SELECT c.id,c.user_a,c.user_b FROM cp_relations c JOIN room_seats s ON s.user_id=c.user_a JOIN room_seats t ON t.user_id=c.user_b AND t.room_id=s.room_id
      JOIN rooms r ON r.id=s.room_id AND r.closed_at IS NULL WHERE c.status='active' GROUP BY c.id`)).rows.map((r) => ({ id: Number(r.id), userA: r.user_a, userB: r.user_b }));
  },
  // Both users are locked (lowest id first), so parallel invites cannot break the CP limit or double charge.
  async tx(userIds, fn) {
    return db.withTx(async (c) => {
      await c.query('SELECT id FROM users WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE', [userIds]);
      return fn({
        get: async (id) => row((await c.query(SELECT + ' WHERE c.id=$1', [id])).rows[0]),
        open: async (u) => (await c.query(SELECT + " WHERE (c.user_a=$1 OR c.user_b=$1) AND c.status IN ('pending','active')", [u])).rows.map(row),
        insert: async (r) => Number((await c.query('INSERT INTO cp_relations(user_a,user_b,fee) VALUES($1,$2,$3) RETURNING id', [r.userA, r.userB, r.fee])).rows[0].id),
        async update(id, patch) {
          const keys = Object.keys(patch);
          await c.query(`UPDATE cp_relations SET ${keys.map((k, i) => `${COL[k]}=$${i + 2}`).join(',')} WHERE id=$1`,
            [id, ...keys.map((k) => (k === 'bondedAt' || k === 'endedAt' ? new Date(patch[k]) : patch[k]))]);
        },
        debit: (u, n, kind, key) => move(c, u, -n, kind, key),
        credit: (u, n, kind, key) => move(c, u, n, kind, key),
        notify: (u, kind, title, body) => c.query('INSERT INTO user_notifications(user_id,kind,title,body) VALUES($1,$2,$3,$4)', [u, kind, title, body])
      });
    });
  }
};
