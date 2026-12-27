'use strict';
// Authentication logic. All persistence goes through an injected `store` (PgStore in production,
// MemoryStore in tests) so the flows below are unit-testable without a database.
const crypto = require('crypto');
const tokens = require('./tokens');
const pw = require('./password');
const v = require('./validate');
const { createLimiter } = require('../middleware/rateLimit');

class AuthError extends Error {
  constructor(code, message, status = 401, extra = {}) { super(message); this.code = code; this.status = status; Object.assign(this, extra); }
}

const publicUser = (u) => u && ({
  id: u.public_id, username: u.username, displayName: u.display_name, country: u.country_code,
  photoUrl: u.photo_url, backgroundUrl: u.profile_bg_url || null, bio: u.bio, gender: u.gender || null, level: u.level, role: u.role, createdAt: u.created_at
});

function createAuthService({ store, config, smsSender = null, firebaseVerifier = null, now = Date.now, limiters = null }) {
  const L = limiters || {
    loginFail: createLimiter({ windowMs: 15 * 60 * 1000, max: 5, now }),   // per identifier + client IP (an attacker cannot lock the real owner out from another IP)
    loginFailId: createLimiter({ windowMs: 15 * 60 * 1000, max: 40, now }), // per identifier only: high ceiling that still stops a distributed guessing run
    otpSend: createLimiter({ windowMs: 60 * 60 * 1000, max: 5, now }),     // per mobile
    register: createLimiter({ windowMs: Number(config.registerWindowMs) || 60 * 60 * 1000, max: Number(config.registerMaxPerWindow) || 10, now }) // per IP; higher default avoids carrier-NAT false positives
  };
  const DUMMY_HASH = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'; // equalises timing for unknown users

  // Throws when the account may not start a session. refresh() calls this BEFORE it consumes the old refresh token: a "Create ID" device
  // account has no other credential, so burning its token on a refused refresh would lock the owner out for good (even after an unban).
  function assertCanLogin(user) {
    if (user.banned) throw new AuthError('banned', 'Account is banned', 403);
    if (user.suspended_until && new Date(user.suspended_until).getTime() > now()) throw new AuthError('suspended', 'Account is temporarily suspended', 403);
  }

  async function issueSession(user, device) {
    assertCanLogin(user);
    const refreshToken = tokens.newRefreshToken();
    const expiresAt = new Date(now() + config.refreshTtlDays * 86400000);
    const row = await store.insertRefresh({ userId: user.id, tokenHash: tokens.hashRefreshToken(refreshToken), device: String(device || '').slice(0, 120), expiresAt });
    const accessToken = tokens.sign({ sub: String(user.id), sid: String(row.id), role: user.role }, config.jwtSecret, config.accessTtl, now());
    return { user: publicUser(user), accessToken, refreshToken, expiresIn: config.accessTtl };
  }

  async function newPublicId(createFn) {
    for (let i = 0; i < 8; i++) {
      const id = String(crypto.randomInt(10000000, 100000000));
      try { return await createFn(id); } catch (e) { if (!(e.code === 'conflict' && e.field === 'public_id')) throw e; }
    }
    throw new AuthError('id_exhausted', 'Could not allocate user ID', 503);
  }

  async function createAccount(fields) {
    try {
      return await newPublicId((publicId) => store.createUser({ ...fields, publicId }));
    } catch (e) {
      if (e.code === 'conflict') throw new AuthError('conflict', `${e.field} already in use`, 409, { field: e.field });
      throw e;
    }
  }

  return {
    publicUser,

    async register({ username, password, displayName, country, device, deviceId }, ip) {
      const r = await L.register.hit(ip || 'unknown');
      if (!r.allowed) throw new AuthError('rate_limited', 'Too many registrations', 429, { retryAfterMs: r.retryAfterMs });
      const fields = { username: v.username(username), displayName: v.displayName(displayName || username), countryCode: v.country(country), passwordHash: await pw.hashPassword(v.password(password)), role: 'user', deviceId };
      const user = await createAccount(fields);
      return issueSession(user, device);
    },

    // "Create ID" flow of the VoxLiva UI (name only). The account's credential is the device's refresh token; the random
    // password is never revealed, so the account can later be secured by binding Phone/Google (see docs/AUTH-DECISIONS.md).
    async deviceRegister({ displayName, country, birthday, gender, device, deviceId }, ip) {
      if (config.allowDeviceAccounts === false) throw new AuthError('disabled', 'Device accounts are disabled', 403);
      const r = await L.register.hit(ip || 'unknown');
      if (!r.allowed) throw new AuthError('rate_limited', 'Too many registrations', 429, { retryAfterMs: r.retryAfterMs });
      const fields = { username: 'u' + crypto.randomBytes(7).toString('hex'), displayName: v.displayName(displayName), countryCode: v.country(country || 'IN'), birthday: (birthday == null || birthday === '') ? null : v.birthday(birthday, { now: now() }), gender: v.gender(gender), passwordHash: await pw.hashPassword(crypto.randomBytes(32).toString('base64url')), role: 'user', deviceId };
      const user = await createAccount(fields);
      return issueSession(user, device);
    },

    async loginPassword({ identifier, password, device }, ip) {
      const id = String(identifier || '').trim().toLowerCase();
      if (!id || typeof password !== 'string' || password.length > 128) throw new AuthError('invalid_credentials', 'Invalid credentials');
      const failKey = id + '|' + String(ip || 'unknown');
      const lock = await L.loginFail.check(failKey); const lockId = await L.loginFailId.check(id);
      if (!lock.allowed || !lockId.allowed) { const w = !lock.allowed ? lock : lockId; throw new AuthError('locked', 'Too many failed attempts. Try later.', 429, { retryAfterMs: w.retryAfterMs }); }
      const user = /^\d{8}$/.test(id) ? await store.findByPublicId(id) : await store.findByUsername(id);
      const ok = await pw.verifyPassword(password, user && user.password_hash ? user.password_hash : DUMMY_HASH);
      if (!user || !user.password_hash || !ok) { await L.loginFail.hit(failKey); await L.loginFailId.hit(id); throw new AuthError('invalid_credentials', 'Invalid credentials'); }
      await L.loginFail.reset(failKey);
      return issueSession(user, device);
    },

    async requestOtp({ mobile }) {
      const m = v.mobile(mobile);
      if (!smsSender) throw new AuthError('otp_disabled', 'OTP login is not configured', 503);
      const lim = await L.otpSend.hit(m);
      if (!lim.allowed) throw new AuthError('rate_limited', 'Too many OTP requests', 429, { retryAfterMs: lim.retryAfterMs });
      const last = await store.latestOtp(m);
      if (last && now() - new Date(last.created_at).getTime() < 60000) throw new AuthError('cooldown', 'Wait before requesting another code', 429, { retryAfterMs: 60000 - (now() - new Date(last.created_at).getTime()) });
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      await store.insertOtp({ mobile: m, codeHash: hashOtp(m, code), expiresAt: new Date(now() + config.otpTtl * 1000) });
      await smsSender.send(m, `Your VoxLiva code is ${code}. It expires in ${Math.round(config.otpTtl / 60)} minutes.`);
      return { sent: true, expiresIn: config.otpTtl };
    },

    async verifyOtp({ mobile, code, displayName, country, device, deviceId }) {
      const m = v.mobile(mobile); const c = v.otpCode(code);
      const rec = await store.latestOtp(m);
      if (!rec || rec.consumed_at || new Date(rec.expires_at).getTime() <= now()) throw new AuthError('otp_invalid', 'Code expired or invalid');
      if (rec.attempts >= config.otpMaxAttempts) throw new AuthError('otp_locked', 'Too many wrong codes. Request a new one.', 429);
      const a = Buffer.from(hashOtp(m, c)); const b = Buffer.from(rec.code_hash);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) { await store.bumpOtpAttempts(rec.id); throw new AuthError('otp_invalid', 'Code expired or invalid'); }
      if (!(await store.consumeOtp(rec.id))) throw new AuthError('otp_invalid', 'Code expired or invalid'); // atomic: second concurrent use fails
      let user = await store.findByMobile(m);
      if (!user) user = await createAccount({ mobile: m, displayName: v.displayName(displayName || 'User ' + m.slice(-4)), countryCode: v.country(country), role: 'user', deviceId });
      return issueSession(user, device);
    },

    async firebaseLogin({ idToken, displayName, country, device, deviceId }) {
      if (!firebaseVerifier) throw new AuthError('firebase_disabled', 'Firebase login is not configured', 503);
      let claims;
      try { claims = await firebaseVerifier(String(idToken || '')); } catch (e) { console.error('[firebase] token rejected:', e.code || '', e.message);
        if (e.code === 'google_account_required') throw new AuthError('google_account_required', 'Please sign in with a Google account');
        if (e.code === 'auth/id-token-expired') throw new AuthError('token_expired', 'Google sign-in expired. Please sign in again');
        throw new AuthError('invalid_token', 'Invalid Firebase token');
      }
      if (!claims || !claims.uid) throw new AuthError('invalid_token', 'Invalid Firebase token');
      // Only a verified email may be stored, matched or used for linking. Without one the account is found or created by Firebase UID alone.
      let email = claims.email_verified === true ? String(claims.email || '').trim().toLowerCase() : '';
      if (!email || email.length > 320) email = null;
      let user = await store.findByFirebaseUid(claims.uid);
      // An account without a stored email (created while unverified) claims nothing, so it must stay reachable by its own UID.
      if (user && user.email && email && typeof store.findByEmail === 'function') {
        const emailOwner = await store.findByEmail(email);
        if (emailOwner && String(emailOwner.id) !== String(user.id)) throw new AuthError('google_account_conflict', 'This email is already linked to another VoxLiva account', 409);
      }
      if (!user && email && typeof store.findByEmail === 'function') {
        const emailUser = await store.findByEmail(email);
        if (emailUser) {
          if (emailUser.firebase_uid && emailUser.firebase_uid !== claims.uid) throw new AuthError('google_account_conflict', 'This email is already linked to another Google account', 409);
          try { user = await store.linkFirebase(emailUser.id, claims.uid); }
          catch (e) {
            if (e && e.code === 'conflict' && e.field === 'firebase_uid') {
              const byUid = await store.findByFirebaseUid(claims.uid);
              if (byUid && String(byUid.id) === String(emailUser.id)) user = byUid;
            }
            if (!user) throw new AuthError('google_account_conflict', 'This email is already linked to another Google account', 409);
          }
          if (!user) user = await store.findByFirebaseUid(claims.uid);
        }
      }
      if (!user) {
        try { user = await createAccount({ firebaseUid: claims.uid, email, displayName: v.displayName(displayName || claims.name || 'User'), countryCode: v.country(country), role: 'user', deviceId }); }
        catch (e) {
          // Simultaneous first login: resolve only to the account with this exact Firebase UID or (if verified) email.
          if (e && e.code === 'conflict' && (e.field === 'firebase_uid' || e.field === 'email')) {
            user = await store.findByFirebaseUid(claims.uid);
            if (!user && email && typeof store.findByEmail === 'function') {
              const byEmail = await store.findByEmail(email);
              if (byEmail && !byEmail.firebase_uid) user = await store.linkFirebase(byEmail.id, claims.uid);
              else if (byEmail && byEmail.firebase_uid === claims.uid) user = byEmail;
            }
          }
          if (!user) throw e;
        }
      }
      assertCanLogin(user);
      if (typeof store.logLogin === 'function') await store.logLogin(user.id, 'google', device);
      return issueSession(user, device);
    },

    // Rotating refresh tokens with reuse detection.
    async refresh({ refreshToken, device }) {
      if (typeof refreshToken !== 'string' || refreshToken.length > 200) throw new AuthError('invalid_token', 'Invalid refresh token');
      const row = await store.findRefreshByHash(tokens.hashRefreshToken(refreshToken));
      if (!row) throw new AuthError('invalid_token', 'Invalid refresh token');
      if (row.revoked_at) { await store.revokeAllForUser(row.user_id); throw new AuthError('token_reuse', 'Session revoked', 401); }
      if (new Date(row.expires_at).getTime() <= now()) throw new AuthError('expired', 'Session expired');
      const user = await store.findById(row.user_id);
      if (!user) throw new AuthError('invalid_token', 'Invalid refresh token');
      assertCanLogin(user); // banned / suspended: refuse WITHOUT consuming the refresh token
      if (!(await store.revokeRefresh(row.id))) { await store.revokeAllForUser(row.user_id); throw new AuthError('token_reuse', 'Session revoked', 401); } // lost the race = reuse
      return issueSession(user, device || row.device);
    },

    // Used by HTTP + socket middleware for every authenticated call.
    async authenticate(accessToken) {
      const p = tokens.verify(accessToken, config.jwtSecret, now());
      if (!p || !p.sub || !p.sid) throw new AuthError('unauthorized', 'Unauthorized');
      if (!(await store.isSessionActive(p.sid, p.sub))) throw new AuthError('unauthorized', 'Session ended');
      const user = await store.findById(p.sub);
      if (!user || user.banned || (user.suspended_until && new Date(user.suspended_until).getTime() > now())) throw new AuthError('unauthorized', 'Unauthorized');
      return { user, sessionId: p.sid };
    },

    async logout(sessionId) { await store.revokeSession(sessionId); return { success: true }; },
    async logoutAll(userId) { await store.revokeAllForUser(userId); return { success: true }; },
    async listSessions(userId) { return store.listSessions(userId); }
  };

  function hashOtp(m, c) { return crypto.createHmac('sha256', config.jwtSecret).update(`${m}:${c}`).digest('hex'); }
}

module.exports = { createAuthService, AuthError, publicUser };
