'use strict';
// Minimal HS256 JWT + opaque refresh tokens, using only node:crypto.
const crypto = require('crypto');
const b64u = (b) => Buffer.from(b).toString('base64url');

function sign(payload, secret, ttlSeconds, now = Date.now()) {
  if (!secret || secret.length < 32) throw new Error('JWT secret too short');
  const iat = Math.floor(now / 1000);
  const body = { ...payload, iat, exp: iat + ttlSeconds };
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const data = `${head}.${b64u(JSON.stringify(body))}`;
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

// Returns payload or null. Never throws on malformed input.
function verify(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (header.alg !== 'HS256' || header.typ !== 'JWT') return null; // blocks alg:none / alg confusion
    const expected = crypto.createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
    const given = Buffer.from(parts[2], 'base64url');
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (typeof payload.exp !== 'number' || payload.exp <= Math.floor(now / 1000)) return null;
    return payload;
  } catch (_) { return null; }
}

const newRefreshToken = () => crypto.randomBytes(32).toString('base64url');
const hashRefreshToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

module.exports = { sign, verify, newRefreshToken, hashRefreshToken };
