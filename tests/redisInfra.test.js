'use strict';
// Redis-backed limiter / locks / leader lease / client config / startup rules, against the in-process double (tests/helpers/fakeRedis.js).
// NOT proven here: the Lua scripts on a real Redis (tests/integration/redis.integration.js, BLOCKED without Redis).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFakeRedis } = require('./helpers/fakeRedis');
const { createRedisLimiterFactory } = require('../server/infra/redisLimiter');
const { createLocks } = require('../server/infra/redisLock');
const { createRedisClient, waitReady, redact } = require('../server/infra/redis');
const { expressLimit } = require('../server/middleware/rateLimit');
const silent = { log() {}, error() {}, warn() {} };
const mkClock = () => { let t = 1_000_000; return { now: () => t, adv: (ms) => { t += ms; } }; };

test('limiter: admits max, then denies with retryAfter; window slides; check() does not record; reset clears', async () => {
  const c = mkClock(); const r = createFakeRedis({ now: c.now });
  const lim = createRedisLimiterFactory({ redis: r, log: silent })({ windowMs: 1000, max: 3, name: 't' });
  for (let i = 0; i < 3; i++) { assert.equal((await lim.hit('k')).allowed, true); c.adv(10); }
  const d = await lim.hit('k'); assert.equal(d.allowed, false); assert.ok(d.retryAfterMs > 0 && d.retryAfterMs <= 1000);
  c.adv(1000); assert.equal((await lim.hit('k')).allowed, true);
  const lim2 = createRedisLimiterFactory({ redis: r, log: silent })({ windowMs: 1000, max: 1, name: 'c' });
  assert.equal((await lim2.check('x')).allowed, true); assert.equal((await lim2.check('x')).allowed, true); await lim2.hit('x');
  assert.equal((await lim2.check('x')).allowed, false); await lim2.reset('x'); assert.equal((await lim2.check('x')).allowed, true);
});
test('limiter: keys are namespaced per limiter+key (two limiters / two keys do not share counters)', async () => {
  const r = createFakeRedis(); const f = createRedisLimiterFactory({ redis: r, log: silent });
  const a = f({ windowMs: 1000, max: 1, name: 'a' }), b = f({ windowMs: 1000, max: 1, name: 'b' });
  await a.hit('u1'); assert.equal((await a.hit('u1')).allowed, false); assert.equal((await b.hit('u1')).allowed, true); assert.equal((await a.hit('u2')).allowed, true);
});
test('limiter: two "instances" sharing one Redis share the budget (200 concurrent hits, max 25 => exactly 25 admitted)', async () => {
  const r = createFakeRedis(); const mk = () => createRedisLimiterFactory({ redis: r, log: silent })({ windowMs: 60000, max: 25, name: 'shared' });
  const i1 = mk(), i2 = mk();
  const out = await Promise.all(Array.from({ length: 200 }, (_, i) => (i % 2 ? i1 : i2).hit('ip')));
  assert.equal(out.filter((x) => x.allowed).length, 25);
});
test('limiter fail modes: Redis down => closed denies (marked unavailable), open allows (marked degraded)', async () => {
  const r = createFakeRedis(); r.setDown(true);
  const closed = createRedisLimiterFactory({ redis: r, failMode: 'closed', log: silent })({ windowMs: 1000, max: 1 });
  const open = createRedisLimiterFactory({ redis: r, failMode: 'open', log: silent })({ windowMs: 1000, max: 1 });
  const c = await closed.hit('k'); assert.equal(c.allowed, false); assert.equal(c.unavailable, true);
  const o = await open.hit('k'); assert.equal(o.allowed, true); assert.equal(o.degraded, true);
});
test('expressLimit: works with async limiter; 429 when over, 503 (not pass-through) when Redis down in closed mode', async () => {
  const r = createFakeRedis(); const lim = createRedisLimiterFactory({ redis: r, log: silent })({ windowMs: 1000, max: 1 });
  const mw = expressLimit(lim, () => 'k'); const mkRes = () => ({ code: 200, h: {}, set(k, v) { this.h[k] = v; }, status(n) { this.code = n; return this; }, json(b) { this.body = b; return this; } });
  let passed = 0; const res1 = mkRes(); await mw({}, res1, () => passed++); assert.equal(passed, 1);
  const res2 = mkRes(); await mw({}, res2, () => passed++); assert.equal(res2.code, 429); assert.equal(passed, 1); assert.ok(res2.h['Retry-After']);
  r.setDown(true); const res3 = mkRes(); await expressLimit(createRedisLimiterFactory({ redis: r, log: silent })({ windowMs: 1000, max: 5 }), () => 'z')({}, res3, () => passed++);
  assert.equal(res3.code, 503); assert.equal(passed, 1);
  const sync = expressLimit({ hit: () => ({ allowed: true }) }); let ok = 0; await sync({ ip: '1' }, mkRes(), () => ok++); assert.equal(ok, 1, 'sync in-memory limiter still works');
});
test('auth service: brute-force lockout works with the async Redis limiter and is shared', async () => {
  const { createAuthService } = require('../server/auth/authService'); const { createMemoryStore } = require('./helpers/memoryStore');
  const r = createFakeRedis(); const f = createRedisLimiterFactory({ redis: r, failMode: 'closed', log: silent });
  const limiters = () => ({ loginFail: f({ windowMs: 900000, max: 5, name: 'loginFail' }), loginFailId: f({ windowMs: 900000, max: 40, name: 'loginFailId' }), otpSend: f({ windowMs: 3600000, max: 5, name: 'otp' }), register: f({ windowMs: 3600000, max: 10, name: 'reg' }) });
  const cfg = { jwtSecret: 'x'.repeat(48), accessTtl: 900, refreshTtlDays: 30, otpTtl: 300, otpMaxAttempts: 5 };
  const store = createMemoryStore(); const a = createAuthService({ store, config: cfg, limiters: limiters() }), b = createAuthService({ store, config: cfg, limiters: limiters() });
  await a.register({ username: 'alice', password: 'correct horse', displayName: 'A' }, '1.1.1.1');
  for (let i = 0; i < 3; i++) await assert.rejects(a.loginPassword({ identifier: 'alice', password: 'bad' + i, ip: '2.2.2.2' }, '2.2.2.2'), (e) => e.code === 'invalid_credentials');
  for (let i = 0; i < 2; i++) await assert.rejects(b.loginPassword({ identifier: 'alice', password: 'bad' + i }, '2.2.2.2'), (e) => e.code === 'invalid_credentials');
  await assert.rejects(a.loginPassword({ identifier: 'alice', password: 'correct horse' }, '2.2.2.2'), (e) => e.code === 'locked' && e.status === 429, 'attempts on instance B count against instance A');
  r.setDown(true);
  await assert.rejects(a.loginPassword({ identifier: 'alice', password: 'correct horse' }, '3.3.3.3'), (e) => e.code === 'locked', 'Redis down: login denied (closed), not allowed');
});

test('lock: 50 concurrent acquirers => exactly one holder; fence increases on each acquisition', async () => {
  const r = createFakeRedis(); const L = createLocks({ redis: r, log: silent });
  const got = (await Promise.all(Array.from({ length: 50 }, () => L.acquire('job', 5000)))).filter(Boolean); assert.equal(got.length, 1);
  assert.equal(await L.release(got[0]), true); const again = await L.acquire('job', 5000); assert.ok(again.fence > got[0].fence);
});
test('lock: only the owner can release/extend; expiry lets another take over; the stale owner cannot touch the new lock', async () => {
  const c = mkClock(); const r = createFakeRedis({ now: c.now }); const L = createLocks({ redis: r, log: silent });
  const a = await L.acquire('x', 1000); assert.equal(await L.release({ ...a, token: 'forged' }), false); assert.equal(await L.extend({ ...a, token: 'forged' }), false);
  c.adv(1500); const b = await L.acquire('x', 1000); assert.ok(b);
  assert.equal(await L.release(a), false, 'expired owner cannot delete the new owner\'s lock'); assert.equal(await L.extend(a), false); assert.equal(await L.extend(b), true);
  await assert.rejects(L.acquire('x', 5), /ttlMs/);
});
test('withLock: serialises critical sections, releases on error, throws lock_busy, fails closed when Redis is down', async () => {
  const r = createFakeRedis(); const L = createLocks({ redis: r, log: silent }); let inside = 0, max = 0, done = 0;
  await Promise.all(Array.from({ length: 8 }, () => L.withLock('cs', { ttlMs: 2000, waitMs: 3000, retryMs: 5 }, async () => { inside++; max = Math.max(max, inside); await new Promise((x) => setTimeout(x, 5)); inside--; done++; })));
  assert.equal(max, 1); assert.equal(done, 8);
  await assert.rejects(L.withLock('e', { ttlMs: 1000 }, async () => { throw new Error('boom'); }), /boom/); assert.ok(await L.acquire('e', 1000), 'released after error');
  const held = await L.acquire('busy', 5000); await assert.rejects(L.withLock('busy', { ttlMs: 1000, waitMs: 0 }, async () => {}), (e) => e.code === 'lock_busy'); await L.release(held);
  r.setDown(true); let ran = false; await assert.rejects(L.withLock('d', { ttlMs: 1000 }, async () => { ran = true; })); assert.equal(ran, false);
});
test('leader lease: exactly one of three instances leads; failover on stop; steps down when renewal is refused (no split brain)', async () => {
  const c = mkClock(); const r = createFakeRedis({ now: c.now }); const ev = [];
  const mk = (id) => createLocks({ redis: r, log: silent }).createLeader({ name: 'game-engines', ttlMs: 3000, onElected: () => ev.push('+' + id), onLost: () => ev.push('-' + id), setTimer: () => 0, clearTimer: () => {} });
  const A = mk('A'), B = mk('B'), C = mk('C');
  await Promise.all([A.tick(), B.tick(), C.tick()]);
  assert.equal([A, B, C].filter((x) => x.isLeader()).length, 1);
  const leader = [A, B, C].find((x) => x.isLeader()); const f1 = leader.fence();
  await leader.stop(); await Promise.all([A, B, C].filter((x) => x !== leader).map((x) => x.tick()));   // a stopped instance has shut down and no longer ticks
  const next = [A, B, C].find((x) => x.isLeader()); assert.ok(next && next !== leader); assert.ok(next.fence() > f1, 'fencing token grows');
  // lease stolen after expiry (simulated pause): the paused leader finds its renewal refused and steps down
  c.adv(10_000); const other = [A, B, C].find((x) => x !== next && x !== leader); await other.tick();   // `other` was never elected, so it is the one that takes the expired lease
  assert.equal(other.isLeader(), true); await next.tick(); assert.equal(next.isLeader(), false);
  assert.equal([A, B, C].filter((x) => x.isLeader()).length, 1);
  // Redis outage: the leader cannot renew => it must stop acting as leader
  r.setDown(true); await other.tick(); assert.equal(other.isLeader(), false);
});

test('client: bounded timeouts, no offline queue, backoff; URL credentials never logged', () => {
  let opts, url; class FakeIo { constructor(u, o) { url = u; opts = o; this.h = {}; } on(e, f) { this.h[e] = f; } }
  const logs = []; const cfg = { redisUrl: 'redis://user:s3cret@host:6379/0', redisCommandTimeoutMs: 700 };
  const cl = createRedisClient(cfg, { Redis: FakeIo, log: { log: (m) => logs.push(m), error: (...m) => logs.push(m.join(' ')) } });
  assert.equal(opts.commandTimeout, 700); assert.equal(opts.enableOfflineQueue, false); assert.equal(opts.maxRetriesPerRequest, 1);
  assert.ok(opts.retryStrategy(1) <= 5000 && opts.retryStrategy(50) === 5000);
  cl.h.error(new Error('connect failed redis://user:s3cret@host:6379/0')); cl.h.ready();
  assert.ok(!logs.join('\n').includes('s3cret')); assert.equal(redact('redis://u:p@h:1'), 'redis://***:***@h:1');
  assert.equal(createRedisClient({ redisUrl: '' }), null);
});
test('startup gate: waitReady resolves when PING works and rejects on timeout', async () => {
  const r = createFakeRedis(); assert.equal(await waitReady(r, 500), true); r.setDown(true); await assert.rejects(waitReady(r, 300), /not reachable/);
});
test('config: REQUIRE_REDIS without REDIS_URL is fatal; without REQUIRE_REDIS it only warns about single-instance mode', () => {
  const config = require('../server/config'); const prev = [config.requireRedis, config.redisUrl];
  config.requireRedis = true; config.redisUrl = ''; assert.ok(config.validate().fatal.some((m) => /REQUIRE_REDIS/.test(m)));
  config.requireRedis = false; const v = config.validate(); assert.ok(v.warn.some((m) => /single-instance/.test(m))); assert.ok(!v.fatal.some((m) => /REQUIRE_REDIS/.test(m)));
  [config.requireRedis, config.redisUrl] = prev;
});
