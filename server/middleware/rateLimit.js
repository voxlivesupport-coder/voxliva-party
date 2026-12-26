'use strict';
// In-memory sliding-window limiter (single process). The Redis-backed, multi-instance variant is server/infra/redisLimiter.js, selected in app.js when REDIS_URL is set.
// sweep:false = no private timer (use for MANY short-lived limiters, e.g. one per user: the owner prunes them with isIdle()).
function createLimiter({ windowMs, max, now = Date.now, sweep = true }) {
  const hits = new Map();
  const timer = sweep ? setInterval(() => { const t = now(); for (const [k, v] of hits) { if (!v.length || t - v[v.length - 1] > windowMs) hits.delete(k); } }, Math.max(windowMs, 1000)) : null;
  if (timer && timer.unref) timer.unref();
  return {
    // True when every recorded hit has expired (the limiter holds no state worth keeping).
    isIdle() { const t = now(); for (const v of hits.values()) { if (v.length && t - v[v.length - 1] <= windowMs) return false; } return true; },
    // Records an attempt. Returns { allowed, retryAfterMs }.
    hit(key) {
      const t = now();
      const arr = (hits.get(key) || []).filter((x) => t - x < windowMs);
      if (arr.length >= max) { hits.set(key, arr); return { allowed: false, retryAfterMs: windowMs - (t - arr[0]) }; }
      arr.push(t); hits.set(key, arr);
      return { allowed: true, retryAfterMs: 0 };
    },
    // Peek without recording (for lockouts that only count failures).
    check(key) {
      const t = now();
      const arr = (hits.get(key) || []).filter((x) => t - x < windowMs);
      return arr.length >= max ? { allowed: false, retryAfterMs: windowMs - (t - arr[0]) } : { allowed: true, retryAfterMs: 0 };
    },
    reset(key) { hits.delete(key); },
    stop() { if (timer) clearInterval(timer); }
  };
}

// Works with the sync in-memory limiter AND the async Redis limiter (await handles both). An unavailable Redis in 'closed' mode answers 503, never lets the call through.
function expressLimit(limiter, keyFn) {
  return async (req, res, next) => {
    let r;
    try { r = await limiter.hit(keyFn ? keyFn(req) : req.ip); }
    catch (_) { return res.status(503).json({ success: false, error: 'rate_limit_unavailable' }); }
    if (r.allowed) return next();
    if (r.unavailable) { res.set('Retry-After', '1'); return res.status(503).json({ success: false, error: 'rate_limit_unavailable' }); }
    res.set('Retry-After', String(Math.ceil(r.retryAfterMs / 1000)));
    return res.status(429).json({ success: false, error: 'rate_limited', retryAfterSeconds: Math.ceil(r.retryAfterMs / 1000) });
  };
}
module.exports = { createLimiter, expressLimit };
