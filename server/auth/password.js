'use strict';
// scrypt password hashing (no native deps; works on Termux/ARM64). Format: scrypt$N$r$p$salt$hash
const crypto = require('crypto');
const N = 16384, R = 8, P = 1, KEYLEN = 32;

function scrypt(pw, salt, n, r, p) {
  return new Promise((res, rej) => crypto.scrypt(pw, salt, KEYLEN, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));
}
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(pw), salt, N, R, P);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}
async function verifyPassword(pw, stored) {
  if (typeof stored !== 'string') return false;
  const [alg, n, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !hash) return false;
  try {
    const key = await scrypt(String(pw), Buffer.from(salt, 'base64url'), +n, +r, +p);
    const want = Buffer.from(hash, 'base64url');
    return key.length === want.length && crypto.timingSafeEqual(key, want);
  } catch (_) { return false; }
}
module.exports = { hashPassword, verifyPassword };
