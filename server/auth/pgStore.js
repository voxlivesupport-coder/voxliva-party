'use strict';
// PostgreSQL persistence for auth. UNVERIFIED in the build sandbox (no Postgres available) — see tests/integration/.
const { getPool, withTx } = require('../db');
const config = require('../config');
const crypto = require('crypto');

const FIELD_BY_CONSTRAINT = { users_public_id_key: 'public_id', users_username_key: 'username', users_mobile_key: 'mobile', users_firebase_uid_key: 'firebase_uid', uq_users_email_ci: 'email' };
const wrapConflict = (e) => { if (e.code === '23505') { const err = new Error('conflict'); err.code = 'conflict'; err.field = FIELD_BY_CONSTRAINT[e.constraint] || 'unknown'; return err; } return e; };
// First-account-only welcome bonus. A person is recognised by the device id the app sends, plus the verified Google e-mail / phone number.
// Claims are never deleted (not even when the account is deleted), so a second ID on the same device/e-mail/phone gets 0.
const DEFAULT_AVATAR = '/assets/default-avatar.webp';
const claimKeys = (f) => {
  const k = [];
  if (f.deviceId && /^[A-Za-z0-9_-]{16,80}$/.test(String(f.deviceId))) k.push('device:' + crypto.createHash('sha256').update(String(f.deviceId)).digest('hex'));
  if (f.email) k.push('email:' + String(f.email).trim().toLowerCase());
  if (f.mobile) k.push('mobile:' + String(f.mobile).trim());
  return k;
};
const q = (text, params) => getPool().query(text, params);
const one = async (text, params) => (await q(text, params)).rows[0] || null;
async function promoteAllowlisted(row) {
  if (!row || row.role === 'admin' || !config.adminPublicIds.includes(row.public_id)) return row;
  const promoted = (await q("UPDATE users SET role='admin' WHERE id=$1 RETURNING *", [row.id])).rows;
  return promoted.length ? promoted[0] : row;
}

module.exports = {
  async createUser(f) {
    try {
      return await withTx(async (c) => {
        const r = await c.query(
          `INSERT INTO users(public_id, username, display_name, mobile, firebase_uid, password_hash, country_code, role, birthday, gender, email, photo_url)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
          [f.publicId, f.username || null, f.displayName, f.mobile || null, f.firebaseUid || null, f.passwordHash || null, f.countryCode || null, f.role || 'user', f.birthday || null, f.gender || null, f.email || null, f.photoUrl || DEFAULT_AVATAR]);
        // Welcome diamonds: only for the FIRST account of a device / e-mail / phone. Wallet + ledger row are in the SAME transaction as the account.
        const keys = claimKeys(f);
        let first = keys.length > 0;
        for (const key of keys) {
          const ins = await c.query('INSERT INTO signup_bonus_claims(claim_key, user_id) VALUES ($1,$2) ON CONFLICT (claim_key) DO NOTHING', [key, r.rows[0].id]);
          if (ins.rowCount !== 1) first = false;
        }
        const bonus = first ? config.signupDiamonds : 0;
        await c.query('INSERT INTO wallets(user_id, diamonds) VALUES ($1,$2)', [r.rows[0].id, bonus]);
        if (bonus > 0) await c.query(`INSERT INTO wallet_ledger(user_id,currency,delta,balance_after,kind,ref_type,idempotency_key,meta) VALUES ($1,'diamonds',$2,$2,'signup_bonus','signup',$3,'{}')`, [r.rows[0].id, bonus, 'signup:' + r.rows[0].id]);
        return r.rows[0];
      });
    } catch (e) { throw wrapConflict(e); }
  },
  // Explicit environment allowlist is the only bootstrap path for the first admin. It writes ONLY when a promotion is actually
  // needed (it used to UPDATE the user row on every authenticated request, which locked the row and slowed every call).
  async findById(id) { return promoteAllowlisted(await one('SELECT * FROM users WHERE id=$1', [id])); },
  async findByPublicId(id) { return promoteAllowlisted(await one('SELECT * FROM users WHERE public_id=$1', [id])); },
  findByUsername: (u) => one('SELECT * FROM users WHERE username=$1', [u]),
  findByMobile: (m) => one('SELECT * FROM users WHERE mobile=$1', [m]),
  findByFirebaseUid: (u) => one('SELECT * FROM users WHERE firebase_uid=$1', [u]),
  findByEmail: (email) => one('SELECT * FROM users WHERE lower(email)=lower($1)', [String(email || '').trim()]),
  async linkFirebase(userId, uid) {
    try { return await withTx(async (c) => { const row = (await c.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [userId])).rows[0]; if (!row) return null; if (row.firebase_uid && row.firebase_uid !== uid) { const e = new Error('conflict'); e.code = 'conflict'; e.field = 'firebase_uid'; throw e; } return (await c.query('UPDATE users SET firebase_uid=$2,updated_at=now() WHERE id=$1 RETURNING *', [userId, uid])).rows[0]; }); }
    catch (e) { throw wrapConflict(e); }
  },
  async logLogin(userId, provider, device) { await q('INSERT INTO audit_log(actor_id,action,target,details) SELECT id,$2,public_id,$3::jsonb FROM users WHERE id=$1', [userId, 'auth.login.' + String(provider || 'unknown'), JSON.stringify({ device: String(device || '').slice(0,120) })]); },

  async insertRefresh({ userId, tokenHash, device, expiresAt }) {
    return one('INSERT INTO refresh_tokens(user_id, token_hash, device, expires_at) VALUES ($1,$2,$3,$4) RETURNING id', [userId, tokenHash, device, expiresAt]);
  },
  findRefreshByHash: (h) => one('SELECT * FROM refresh_tokens WHERE token_hash=$1', [h]),
  // Atomic: true only for the caller that actually flipped it from active to revoked.
  async revokeRefresh(id) { return (await q('UPDATE refresh_tokens SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL', [id])).rowCount === 1; },
  async revokeSession(id) { await q('UPDATE refresh_tokens SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL', [id]); },
  async revokeAllForUser(userId) { await q('UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [userId]); },
  async isSessionActive(sid, userId) {
    const r = await q('SELECT 1 FROM refresh_tokens WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at > now()', [sid, userId]);
    return r.rowCount === 1;
  },
  async listSessions(userId) { return (await q('SELECT id, device, created_at, expires_at FROM refresh_tokens WHERE user_id=$1 AND revoked_at IS NULL AND expires_at > now() ORDER BY created_at DESC', [userId])).rows; },

  insertOtp: ({ mobile, codeHash, expiresAt }) => q('INSERT INTO otp_codes(mobile, code_hash, expires_at) VALUES ($1,$2,$3)', [mobile, codeHash, expiresAt]),
  latestOtp: (m) => one('SELECT * FROM otp_codes WHERE mobile=$1 ORDER BY id DESC LIMIT 1', [m]),
  async bumpOtpAttempts(id) { await q('UPDATE otp_codes SET attempts = attempts + 1 WHERE id=$1', [id]); },
  async consumeOtp(id) { return (await q('UPDATE otp_codes SET consumed_at=now() WHERE id=$1 AND consumed_at IS NULL', [id])).rowCount === 1; }
};
