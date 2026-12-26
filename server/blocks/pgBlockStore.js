'use strict';
// PostgreSQL persistence for user-level blocks (table user_blocks, migration 029).
const { getPool } = require('../db');
const q = (t, p) => getPool().query(t, p);
module.exports = {
  async block(blockerId, blockedId) { await q('INSERT INTO user_blocks(blocker_id, blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [blockerId, blockedId]); },
  async unblock(blockerId, blockedId) { return (await q('DELETE FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2', [blockerId, blockedId])).rowCount; },
  async isBlocked(blockerId, blockedId) { return (await q('SELECT 1 FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2', [blockerId, blockedId])).rowCount === 1; },
  async either(a, b) { return (await q('SELECT 1 FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1) LIMIT 1', [a, b])).rowCount === 1; },
  async list(blockerId, limit = 200) {
    return (await q('SELECT u.public_id, u.display_name, u.photo_url, b.created_at FROM user_blocks b JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=$1 ORDER BY b.created_at DESC LIMIT $2', [blockerId, limit])).rows;
  }
};
