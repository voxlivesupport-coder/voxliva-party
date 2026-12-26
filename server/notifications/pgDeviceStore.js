'use strict';
const { getPool, withTx } = require('../db');
module.exports = {
  // Upsert by token: the token now belongs to this user. Keeps at most `max` devices per user (oldest evicted) in the same transaction.
  async upsert({ userId, token, platform, deviceId, appVersion, max }) {
    return withTx(async (c) => {
      await c.query(`INSERT INTO device_tokens(user_id,token,platform,device_id,app_version) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (token) DO UPDATE SET user_id=EXCLUDED.user_id, platform=EXCLUDED.platform, device_id=EXCLUDED.device_id, app_version=EXCLUDED.app_version, last_seen_at=now()`, [userId, token, platform, deviceId || null, appVersion || null]);
      await c.query(`DELETE FROM device_tokens WHERE user_id=$1 AND id NOT IN (SELECT id FROM device_tokens WHERE user_id=$1 ORDER BY last_seen_at DESC, id DESC LIMIT $2)`, [userId, max]);
    });
  },
  async remove(userId, token) { return (await getPool().query('DELETE FROM device_tokens WHERE user_id=$1 AND token=$2', [userId, token])).rowCount; },
  async removeAllForUser(userId) { return (await getPool().query('DELETE FROM device_tokens WHERE user_id=$1', [userId])).rowCount; },
  async list(userId) { return (await getPool().query('SELECT platform, device_id, app_version, created_at, last_seen_at FROM device_tokens WHERE user_id=$1 ORDER BY last_seen_at DESC', [userId])).rows; },
  // Only active (not banned) accounts receive pushes.
  async tokensFor(userId) { return (await getPool().query('SELECT d.token FROM device_tokens d JOIN users u ON u.id=d.user_id WHERE d.user_id=$1 AND u.banned=false', [userId])).rows.map((r) => r.token); },
  async removeTokens(tokens) { if (!tokens.length) return 0; return (await getPool().query('DELETE FROM device_tokens WHERE token = ANY($1::text[])', [tokens])).rowCount; },
  async recordDelivery({ userId, kind, sent, failed, invalid }) { await getPool().query('INSERT INTO notification_deliveries(user_id,kind,sent,failed,invalid) VALUES ($1,$2,$3,$4,$5)', [userId, kind, sent, failed, invalid]); }
};
