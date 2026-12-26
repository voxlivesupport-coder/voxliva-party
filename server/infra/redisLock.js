'use strict';
// Distributed lock + leader lease on Redis (single-node SET NX PX with a random owner token; NOT Redlock - one Redis, documented).
// - acquire: SET key token NX PX ttl; also returns a monotonically increasing FENCING token so a stale leader's writes can be rejected downstream.
// - release / extend: only if we still own the token (compare-and-act in Lua, atomic).
const crypto = require('crypto');

const ACQUIRE = `
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then return redis.call('INCR', KEYS[2]) end
return 0`;
const RELEASE = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`;
const EXTEND = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('PEXPIRE', KEYS[1], ARGV[2]) end return 0`;
const SCRIPTS = Object.freeze({ ACQUIRE, RELEASE, EXTEND });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function createLocks({ redis, prefix = 'vox:lock:', log = console }) {
  if (!redis) throw new Error('createLocks needs a redis client');
  const key = (n) => prefix + n;
  async function acquire(name, ttlMs, token = crypto.randomBytes(16).toString('hex')) {
    if (!(ttlMs >= 100)) throw new Error('ttlMs must be >= 100');
    const fence = Number(await redis.eval(ACQUIRE, 2, key(name), key(name) + ':fence', token, String(ttlMs)));
    return fence > 0 ? { name, token, fence, ttlMs } : null;
  }
  const release = async (lock) => Number(await redis.eval(RELEASE, 1, key(lock.name), lock.token)) === 1;
  const extend = async (lock, ttlMs = lock.ttlMs) => Number(await redis.eval(EXTEND, 1, key(lock.name), lock.token, String(ttlMs))) === 1;

  // Runs fn while holding the lock. Retries until waitMs elapses. If Redis errors, the lock is treated as NOT acquired (fail closed): fn does not run.
  async function withLock(name, { ttlMs = 10000, waitMs = 0, retryMs = 50 } = {}, fn) {
    const end = Date.now() + waitMs; let lock = null;
    for (;;) {
      lock = await acquire(name, ttlMs);   // a Redis error propagates: fail closed
      if (lock || Date.now() >= end) break;
      await sleep(retryMs + Math.floor(Math.random() * retryMs));
    }
    if (!lock) { const e = new Error('lock_busy'); e.code = 'lock_busy'; throw e; }
    try { return await fn(lock); }
    finally { try { await release(lock); } catch (e) { log.error('[lock] release failed (will expire by TTL):', e.message); } }
  }

  // Leader lease: exactly one instance holds `name` at a time. Renews every ttl/3; if a renewal fails or is refused the instance steps down immediately.
  function createLeader({ name, ttlMs = 15000, onElected = () => {}, onLost = () => {}, setTimer = setInterval, clearTimer = clearInterval }) {
    let lock = null, timer = null, busy = false;
    const tick = async () => {
      if (busy) return; busy = true;
      try {
        if (lock) {
          let ok = false; try { ok = await extend(lock, ttlMs); } catch (_) { ok = false; }
          if (!ok) { const was = lock; lock = null; try { await onLost(was); } catch (_) {} }
        } else {
          let l = null; try { l = await acquire(name, ttlMs); } catch (_) { l = null; }
          if (l) { lock = l; try { await onElected(l); } catch (e) { log.error('[leader] onElected failed:', e.message); } }
        }
      } finally { busy = false; }
    };
    return {
      start() { if (timer) return; tick(); timer = setTimer(tick, Math.max(100, Math.floor(ttlMs / 3))); if (timer && timer.unref) timer.unref(); },
      async stop() { if (timer) { clearTimer(timer); timer = null; } if (lock) { const l = lock; lock = null; try { await release(l); } catch (_) {} try { await onLost(l); } catch (_) {} } },
      isLeader: () => !!lock, fence: () => (lock ? lock.fence : null), tick
    };
  }
  return { acquire, release, extend, withLock, createLeader };
}
module.exports = { createLocks, SCRIPTS };
