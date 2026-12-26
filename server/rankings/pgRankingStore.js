'use strict';
const { getPool } = require('../db');

// type -> [entity id expr, join, select columns]. Only completed gifts count.
const AGG = {
  honor: { key: 'g.sender_id', join: 'JOIN users u ON u.id = g.sender_id', cols: 'u.public_id AS id, u.display_name AS name, u.photo_url AS photo, u.level AS level' },
  charm: { key: 'g.receiver_id', join: 'JOIN users u ON u.id = g.receiver_id', cols: 'u.public_id AS id, u.display_name AS name, u.photo_url AS photo, u.level AS level' },
  room: { key: 'g.room_id', join: 'JOIN rooms u ON u.id = g.room_id', cols: 'u.public_id AS id, u.name AS name, u.photo_url AS photo, 1 AS level' }
};
const where = (t) => `g.status = 'completed' AND g.created_at >= $1 AND g.created_at < $2 ${t === 'room' ? 'AND g.room_id IS NOT NULL' : ''}`;

module.exports = {
  async rankTop({ type, from, to, limit }) {
    const a = AGG[type];
    const sql = `SELECT ${a.cols}, SUM(g.diamonds_spent)::bigint AS amount
      FROM gift_transactions g ${a.join} WHERE ${where(type)}
      GROUP BY u.id ORDER BY amount DESC, u.id ASC LIMIT $3`;
    return (await getPool().query(sql, [from, to, limit])).rows;
  },
  // Rank of the caller (honor/charm) or of the caller's room (room). userId = internal users.id
  async rankMe({ type, from, to, userId }) {
    const a = AGG[type];
    const self = type === 'room' ? '(SELECT id FROM rooms WHERE owner_id = $3 AND closed_at IS NULL ORDER BY id DESC LIMIT 1)' : '$3::bigint';
    const sql = `WITH agg AS (SELECT ${a.key} AS k, SUM(g.diamonds_spent)::bigint AS amount FROM gift_transactions g WHERE ${where(type)} GROUP BY ${a.key})
      SELECT amount, (SELECT COUNT(*) FROM agg b WHERE b.amount > agg.amount) + 1 AS rank FROM agg WHERE k = ${self}`;
    return (await getPool().query(sql, [from, to, userId])).rows[0] || null;
  }
};
