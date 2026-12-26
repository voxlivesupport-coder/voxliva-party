'use strict';
const { getPool } = require('../db');
module.exports = {
  async get(userId) { return (await getPool().query('SELECT secret_enc, enabled, last_step FROM admin_totp WHERE user_id=$1', [userId])).rows[0] || null; },
  async putPending(userId, enc) { await getPool().query(`INSERT INTO admin_totp(user_id,secret_enc,enabled,last_step) VALUES ($1,$2,false,0) ON CONFLICT (user_id) DO UPDATE SET secret_enc=EXCLUDED.secret_enc, last_step=0 WHERE admin_totp.enabled=false`, [userId, enc]); },
  async enable(userId, step) { return (await getPool().query('UPDATE admin_totp SET enabled=true, last_step=$2, enabled_at=now() WHERE user_id=$1 AND enabled=false RETURNING 1', [userId, step])).rowCount === 1; },
  // Atomic replay guard: succeeds for exactly one caller per time step.
  async consumeStep(userId, step) { return (await getPool().query('UPDATE admin_totp SET last_step=$2 WHERE user_id=$1 AND enabled=true AND last_step < $2 RETURNING 1', [userId, step])).rowCount === 1; },
  async remove(userId) { return (await getPool().query('DELETE FROM admin_totp WHERE user_id=$1', [userId])).rowCount; }
};
