'use strict';
// RFC 6238 TOTP (HMAC-SHA1, 6 digits, 30 s) + RFC 4648 base32, using only node:crypto.
const crypto = require('crypto');
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) { let bits = '', out = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return out; }
function base32Decode(str) { const s = String(str).replace(/=+$/, '').replace(/\s/g, '').toUpperCase(); let bits = ''; for (const c of s) { const v = B32.indexOf(c); if (v < 0) throw new Error('bad base32'); bits += v.toString(2).padStart(5, '0'); } const bytes = []; for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(bytes); }
const newSecret = () => base32Encode(crypto.randomBytes(20));
function hotp(secretBuf, counter, digits = 6) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', secretBuf).update(c).digest(); const o = h[h.length - 1] & 0xf;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** digits).padStart(digits, '0');
}
const stepOf = (ms, period = 30) => Math.floor(ms / 1000 / period);
const code = (secretB32, ms = Date.now()) => hotp(base32Decode(secretB32), stepOf(ms));
// Returns the matched time step (so the caller can reject re-use of the same step) or null. Accepts +-1 step of clock drift. Constant-time compare.
function verify(secretB32, input, ms = Date.now(), window = 1) {
  const s = String(input == null ? '' : input).trim(); if (!/^\d{6}$/.test(s)) return null;
  const key = base32Decode(secretB32); const cur = stepOf(ms); let hit = null;
  for (let d = -window; d <= window; d++) { const exp = hotp(key, cur + d); if (crypto.timingSafeEqual(Buffer.from(exp), Buffer.from(s)) && hit === null) hit = cur + d; }
  return hit;
}
const otpauthUri = (secret, account, issuer = 'VoxLiva') => `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

// Secrets are encrypted at rest (AES-256-GCM) with a server key from the environment; the database alone cannot yield a usable TOTP seed.
function sealer(keyHex) {
  if (!/^[0-9a-fA-F]{64}$/.test(keyHex || '')) throw new Error('TOTP_ENC_KEY must be 64 hex chars (32 bytes)');
  const key = Buffer.from(keyHex, 'hex');
  return {
    seal(plain) { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key, iv); const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]); return 'v1.' + [iv, c.getAuthTag(), ct].map((b) => b.toString('base64url')).join('.'); },
    open(blob) { const [v, iv, tag, ct] = String(blob).split('.'); if (v !== 'v1' || !ct) throw new Error('bad blob'); const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url')); d.setAuthTag(Buffer.from(tag, 'base64url')); return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8'); }
  };
}
module.exports = { base32Encode, base32Decode, newSecret, hotp, code, verify, otpauthUri, sealer, stepOf };
