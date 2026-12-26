'use strict';
// Minimal in-process Redis double that implements the three Lua scripts' documented semantics in JS (same algorithm, same keys/args).
// It proves the Node-side logic (arguments, key layout, fail modes, ownership rules, leader state machine). It does NOT execute the Lua:
// that requires a real Redis - see tests/integration/redis.integration.js.
const { SCRIPTS: RL } = require('../../server/infra/redisLimiter');
const { SCRIPTS: LK } = require('../../server/infra/redisLock');

function createFakeRedis({ now = Date.now } = {}) {
  const kv = new Map(); const zsets = new Map(); const counters = new Map(); const calls = []; let down = false;
  const expired = (e) => e && e.exp != null && e.exp <= now();
  const live = (k) => { const e = kv.get(k); if (expired(e)) { kv.delete(k); return null; } return e || null; };
  return {
    calls, setDown(v) { down = v; }, kv, zsets,
    async ping() { if (down) throw new Error('down'); return 'PONG'; },
    async del(k) { if (down) throw new Error('down'); return kv.delete(k) | zsets.delete(k); },
    async quit() {},
    async eval(script, nk, ...args) {
      if (down) throw new Error('ECONNREFUSED');
      calls.push({ script, nk, args });
      const keys = args.slice(0, nk), argv = args.slice(nk);
      if (script === RL.HIT) {
        const t = now(), win = +argv[0], max = +argv[1], record = argv[2] === '1', member = argv[3];
        let z = zsets.get(keys[0]); if (z && z.exp != null && z.exp <= t) { zsets.delete(keys[0]); z = null; }
        z = z || { items: [], exp: null }; zsets.set(keys[0], z);
        z.items = z.items.filter((i) => i.score > t - win);
        if (z.items.length >= max) { const oldest = Math.min(...z.items.map((i) => i.score)); return [0, win - (t - oldest)]; }
        if (record) { z.items.push({ score: t, member }); z.exp = t + win; }
        return [1, 0];
      }
      if (script === LK.ACQUIRE) { if (live(keys[0])) return 0; kv.set(keys[0], { v: argv[0], exp: now() + +argv[1] }); counters.set(keys[1], (counters.get(keys[1]) || 0) + 1); return counters.get(keys[1]); }
      if (script === LK.RELEASE) { const e = live(keys[0]); if (e && e.v === argv[0]) { kv.delete(keys[0]); return 1; } return 0; }
      if (script === LK.EXTEND) { const e = live(keys[0]); if (e && e.v === argv[0]) { e.exp = now() + +argv[1]; return 1; } return 0; }
      throw new Error('unknown script');
    }
  };
}
module.exports = { createFakeRedis };
