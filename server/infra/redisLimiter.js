'use strict';
// Distributed sliding-window rate limiter. One sorted set per key, evaluated ATOMICALLY in Lua using Redis' own clock (TIME), so concurrent instances and
// clock skew between app servers cannot over-admit. Same hit/check/reset contract as the in-memory limiter, but async.
const crypto = require('crypto');

const HIT = `
local t = redis.call('TIME'); local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local win = tonumber(ARGV[1]); local max = tonumber(ARGV[2]); local record = ARGV[3] == '1'; local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, now - win)
local n = redis.call('ZCARD', KEYS[1])
if n >= max then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  return {0, win - (now - tonumber(oldest[2]))}
end
if record then redis.call('ZADD', KEYS[1], now, member); redis.call('PEXPIRE', KEYS[1], win) end
return {1, 0}`;
const SCRIPTS = Object.freeze({ HIT });

// failMode: 'closed' (deny when Redis is unavailable: auth, money) or 'open' (allow: low-risk flood control).
function createRedisLimiterFactory({ redis, prefix = 'vox:rl:', failMode = 'closed', log = console } = {}) {
  if (!redis) throw new Error('createRedisLimiterFactory needs a redis client');
  return function createLimiter({ windowMs, max, name = 'default', failMode: fm = failMode }) {
    const k = (key) => `${prefix}${name}:${windowMs}:${max}:${key}`;
    const run = async (key, record) => {
      try {
        const res = await redis.eval(HIT, 1, k(key), String(windowMs), String(max), record ? '1' : '0', crypto.randomBytes(8).toString('hex'));
        return Number(res[0]) === 1 ? { allowed: true, retryAfterMs: 0 } : { allowed: false, retryAfterMs: Math.max(1, Number(res[1])) };
      } catch (e) {
        log.error('[ratelimit] redis unavailable (' + fm + '):', e && e.message);
        return fm === 'open' ? { allowed: true, retryAfterMs: 0, degraded: true } : { allowed: false, retryAfterMs: 1000, unavailable: true };
      }
    };
    return {
      hit: (key) => run(key, true),
      check: (key) => run(key, false),
      async reset(key) { try { await redis.del(k(key)); } catch (_) { /* best effort */ } },
      isIdle: () => true, stop() {}
    };
  };
}
module.exports = { createRedisLimiterFactory, SCRIPTS };
