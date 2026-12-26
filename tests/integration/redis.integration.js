'use strict';
// REAL Redis integration test: executes the actual Lua scripts. Run against a disposable Redis:
//   REDIS_TEST_URL=redis://127.0.0.1:6379/15 npm run test:redis-integration
// Safety: refuses to run unless the URL's database index is 15 or the URL contains "test" (keys are prefixed vox:test:, and removed afterwards).
const assert = require('assert');
const url = process.env.REDIS_TEST_URL || '';
if (!url) { console.error('BLOCKED: set REDIS_TEST_URL (a disposable Redis).'); process.exit(2); }
if (!/\/15$|test/i.test(url)) { console.error('Refusing to run: REDIS_TEST_URL must end in /15 or contain "test"'); process.exit(2); }
const Redis = require('ioredis');
const { createRedisLimiterFactory } = require('../../server/infra/redisLimiter');
const { createLocks } = require('../../server/infra/redisLock');
const results = []; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function check(name, fn) { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' -> ' + (e && e.message)]); } }
(async () => {
  const a = new Redis(url), b = new Redis(url);   // two clients == two app instances
  const rl = (c, o) => createRedisLimiterFactory({ redis: c, prefix: 'vox:test:rl:' })(o);
  const lk = (c) => createLocks({ redis: c, prefix: 'vox:test:lock:' });
  await check('limiter: 200 concurrent hits from two instances admit exactly max', async () => {
    // same limiter name on both instances:
    const name = 'shared' + Date.now(); const x = rl(a, { windowMs: 5000, max: 25, name }), y = rl(b, { windowMs: 5000, max: 25, name });
    const out = await Promise.all(Array.from({ length: 200 }, (_, i) => (i % 2 ? x : y).hit('ip')));
    assert.strictEqual(out.filter((r) => r.allowed).length, 25);
  });
  await check('limiter: window slides (Redis clock) and retryAfter is sane', async () => {
    const l = rl(a, { windowMs: 600, max: 2, name: 'slide' + Date.now() });
    await l.hit('k'); await l.hit('k'); const d = await l.hit('k'); assert.strictEqual(d.allowed, false); assert.ok(d.retryAfterMs > 0 && d.retryAfterMs <= 600);
    await sleep(700); assert.strictEqual((await l.hit('k')).allowed, true);
  });
  await check('limiter: key expires (no unbounded growth)', async () => {
    const name = 'ttl' + Date.now(); const l = rl(a, { windowMs: 300, max: 1, name }); await l.hit('k'); await sleep(400);
    assert.strictEqual(await a.exists('vox:test:rl:' + name + ':300:1:k'), 0);
  });
  await check('lock: only one of 50 concurrent acquirers wins across two instances; owner-only release; fence increases', async () => {
    const A = lk(a), B = lk(b); const n = 'job' + Date.now();
    const got = (await Promise.all(Array.from({ length: 50 }, (_, i) => (i % 2 ? A : B).acquire(n, 3000)))).filter(Boolean); assert.strictEqual(got.length, 1);
    assert.strictEqual(await A.release({ ...got[0], token: 'forged' }), false); assert.strictEqual(await A.release(got[0]), true);
    const g2 = await B.acquire(n, 3000); assert.ok(g2.fence > got[0].fence); await B.release(g2);
  });
  await check('lock: TTL expiry hands the lock over; stale owner cannot release/extend', async () => {
    const A = lk(a), B = lk(b); const n = 'ttl' + Date.now(); const l1 = await A.acquire(n, 300); await sleep(400);
    const l2 = await B.acquire(n, 3000); assert.ok(l2); assert.strictEqual(await A.release(l1), false); assert.strictEqual(await A.extend(l1), false); await B.release(l2);
  });
  await check('leader: exactly one leader, failover after stop', async () => {
    const n = 'leader' + Date.now(); const mk = (c) => lk(c).createLeader({ name: n, ttlMs: 900 }); const L1 = mk(a), L2 = mk(b);
    await Promise.all([L1.tick(), L2.tick()]); assert.strictEqual([L1, L2].filter((x) => x.isLeader()).length, 1);
    const lead = L1.isLeader() ? L1 : L2, other = lead === L1 ? L2 : L1; await lead.stop(); await other.tick(); assert.ok(other.isLeader());
    await other.stop();
  });
  for (const [s, n] of results) console.log(s + '  ' + n);
  const keys = await a.keys('vox:test:*'); if (keys.length) await a.del(...keys);
  await a.quit(); await b.quit();
  const failed = results.filter(([s]) => s === 'FAIL').length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('BLOCKED/ERROR:', e.message); process.exit(2); });
