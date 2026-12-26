'use strict';
// PostgreSQL persistence for DMs (table dm_messages, migration 001). UNVERIFIED in the build sandbox (no Postgres).
const { getPool } = require('../db');
const q = (t, p) => getPool().query(t, p);

module.exports = {
  async insertMessage(senderId, receiverId, body, media) {
    const m = media || {};
    return (await q('INSERT INTO dm_messages(sender_id, receiver_id, body, kind, media_url, duration_ms) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [senderId, receiverId, body, m.kind || 'text', m.mediaUrl || null, m.durationMs == null ? null : m.durationMs])).rows[0];
  },
  async listThread(a, b, { beforeId, limit }) {
    return (await q(`SELECT * FROM dm_messages WHERE ((sender_id=$1 AND receiver_id=$2) OR (sender_id=$2 AND receiver_id=$1))
      AND ($3::bigint IS NULL OR id < $3) AND id > COALESCE((SELECT max(cleared_id) FROM dm_clears c WHERE c.user_low=LEAST(sender_id,receiver_id) AND c.user_high=GREATEST(sender_id,receiver_id)),0) ORDER BY id DESC LIMIT $4`, [a, b, beforeId, limit])).rows;
  },
  async listConversations(userId, limit) {
    const r = await q(`SELECT DISTINCT ON (peer_id) peer_id, m.* FROM (
        SELECT *, CASE WHEN sender_id=$1 THEN receiver_id ELSE sender_id END AS peer_id FROM dm_messages WHERE (sender_id=$1 OR receiver_id=$1) AND id > COALESCE((SELECT max(cleared_id) FROM dm_clears c WHERE c.user_low=LEAST(sender_id,receiver_id) AND c.user_high=GREATEST(sender_id,receiver_id)),0)) m
      ORDER BY peer_id, id DESC`, [userId]);
    const last = r.rows.sort((x, y) => Number(y.id) - Number(x.id)).slice(0, limit);
    if (!last.length) return [];
    const peers = (await q('SELECT * FROM users WHERE id = ANY($1::bigint[]) AND NOT banned', [last.map((m) => m.peer_id)])).rows;
    const unread = (await q('SELECT sender_id, count(*)::int AS n FROM dm_messages WHERE receiver_id=$1 AND read_at IS NULL AND id > COALESCE((SELECT max(cleared_id) FROM dm_clears c WHERE c.user_low=LEAST(sender_id,receiver_id) AND c.user_high=GREATEST(sender_id,receiver_id)),0) GROUP BY sender_id', [userId])).rows;
    return last.map((m) => ({ peer: peers.find((p) => String(p.id) === String(m.peer_id)), last: m, unread: (unread.find((u) => String(u.sender_id) === String(m.peer_id)) || { n: 0 }).n })).filter((x) => x.peer);
  },
  async clearThread(me, other) {
    await q(`INSERT INTO dm_clears(user_low,user_high,cleared_id,cleared_by)
      SELECT LEAST($1::bigint,$2::bigint), GREATEST($1::bigint,$2::bigint), max(id), $1 FROM dm_messages
      WHERE (sender_id=$1 AND receiver_id=$2) OR (sender_id=$2 AND receiver_id=$1) HAVING max(id) IS NOT NULL
      ON CONFLICT DO NOTHING`, [me, other]);
  },
  async markRead(me, other) { return (await q('UPDATE dm_messages SET read_at=now() WHERE receiver_id=$1 AND sender_id=$2 AND read_at IS NULL', [me, other])).rowCount; },
  async unreadTotal(me) { return (await q('SELECT count(*)::int AS n FROM dm_messages WHERE receiver_id=$1 AND read_at IS NULL AND id > COALESCE((SELECT max(cleared_id) FROM dm_clears c WHERE c.user_low=LEAST(sender_id,receiver_id) AND c.user_high=GREATEST(sender_id,receiver_id)),0)', [me])).rows[0].n; }
};
