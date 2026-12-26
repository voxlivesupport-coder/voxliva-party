'use strict';
// In-memory implementation of the auth store contract, for unit tests only.
function createMemoryStore(now = Date.now) {
  let uid = 0, rid = 0, oid = 0;
  const users = [], refresh = [], otps = [];
  const conflict = (field) => { const e = new Error('conflict'); e.code = 'conflict'; e.field = field; return e; };
  return {
    _users: users, _refresh: refresh, _otps: otps,
    async createUser(f) {
      for (const [k, col] of [['publicId', 'public_id'], ['username', 'username'], ['mobile', 'mobile'], ['firebaseUid', 'firebase_uid'], ['email', 'email']]) {
        if (f[k] && users.some((u) => col === 'email' ? String(u[col] || '').toLowerCase() === String(f[k]).toLowerCase() : u[col] === f[k])) throw conflict(col);
      }
      const u = { id: ++uid, public_id: f.publicId, username: f.username || null, display_name: f.displayName, mobile: f.mobile || null, firebase_uid: f.firebaseUid || null, email: f.email || null, password_hash: f.passwordHash || null, country_code: f.countryCode || null, birthday: f.birthday || null, gender: f.gender || null, role: f.role || 'user', banned: false, level: 1, photo_url: null, bio: '', created_at: new Date(now()) };
      users.push(u); return u;
    },
    async findById(id) { return users.find((u) => String(u.id) === String(id)) || null; },
    async findByPublicId(id) { return users.find((u) => u.public_id === id) || null; },
    async findByUsername(n) { return users.find((u) => u.username === n) || null; },
    async findByMobile(m) { return users.find((u) => u.mobile === m) || null; },
    async findByFirebaseUid(x) { return users.find((u) => u.firebase_uid === x) || null; },
    async findByEmail(x) { return users.find((u) => String(u.email || '').toLowerCase() === String(x || '').toLowerCase()) || null; },
    async linkFirebase(id, x) { const u = users.find((q) => q.id === id); if (!u) return null; if (u.firebase_uid && u.firebase_uid !== x) throw conflict('firebase_uid'); if (users.some((q) => q.id !== id && q.firebase_uid === x)) throw conflict('firebase_uid'); u.firebase_uid = x; return u; },
    async logLogin(id, provider, device) { const u = users.find((q) => q.id === id); if (u) { u.last_login_provider = provider; u.last_login_device = device; } },
    async insertRefresh({ userId, tokenHash, device, expiresAt }) { const r = { id: ++rid, user_id: userId, token_hash: tokenHash, device, expires_at: expiresAt, revoked_at: null, created_at: new Date(now()) }; refresh.push(r); return { id: r.id }; },
    async findRefreshByHash(h) { return refresh.find((r) => r.token_hash === h) || null; },
    async revokeRefresh(id) { const r = refresh.find((x) => x.id === id); if (!r || r.revoked_at) return false; r.revoked_at = new Date(now()); return true; },
    async revokeSession(id) { const r = refresh.find((x) => String(x.id) === String(id)); if (r && !r.revoked_at) r.revoked_at = new Date(now()); },
    async revokeAllForUser(userId) { refresh.filter((r) => r.user_id === userId && !r.revoked_at).forEach((r) => { r.revoked_at = new Date(now()); }); },
    async isSessionActive(sid, userId) { const r = refresh.find((x) => String(x.id) === String(sid)); return !!r && String(r.user_id) === String(userId) && !r.revoked_at && new Date(r.expires_at).getTime() > now(); },
    async listSessions(userId) { return refresh.filter((r) => r.user_id === userId && !r.revoked_at); },
    async insertOtp({ mobile, codeHash, expiresAt }) { otps.push({ id: ++oid, mobile, code_hash: codeHash, attempts: 0, expires_at: expiresAt, consumed_at: null, created_at: new Date(now()) }); },
    async latestOtp(m) { return [...otps].reverse().find((o) => o.mobile === m) || null; },
    async bumpOtpAttempts(id) { otps.find((o) => o.id === id).attempts++; },
    async consumeOtp(id) { const o = otps.find((x) => x.id === id); if (o.consumed_at) return false; o.consumed_at = new Date(now()); return true; }
  };
}
module.exports = { createMemoryStore };
