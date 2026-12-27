'use strict';
// Greedy Food Wheel acceptance + load test on a REAL, DISPOSABLE PostgreSQL database (name must contain test or verify).
//   GREEDY_TEST_DATABASE_URL=postgres://... npm run test:greedy-pg        (add DB_POOL_MAX=3 to test pool saturation)
// "--memory" only checks this script itself against the in-memory store; those numbers say nothing about PostgreSQL.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const memory = process.argv.includes('--memory');
const url = process.env.GREEDY_TEST_DATABASE_URL || '';
if (!memory) {
  let name = ''; try { name = new URL(url).pathname.slice(1); } catch (_) {}
  if (!/(test|verify)/i.test(name)) { console.error('Refusing: set GREEDY_TEST_DATABASE_URL to a disposable database whose name contains test or verify.'); process.exit(2); }
  process.env.DATABASE_URL = url;
}
const { createFruitWheel } = require('../server/games/fruitWheel');
const { createWalletService } = require('../server/services/walletService');

(async () => {
  let store, db, users, queries = 0; const USERS = 100, SEED = 1e12, run = crypto.randomBytes(4).toString('hex');
  if (memory) {
    users = Array.from({ length: USERS }, (_, i) => i + 1);
    store = require('../tests/helpers/memoryWalletStore').createMemoryWalletStore({ users: users.map((id) => ({ id, public_id: 'V' + id })) });
  } else {
    db = require('../server/db'); await require('./migrate').migrate(db.getPool());
    await db.getPool().query('DELETE FROM game_state WHERE key LIKE $1', ['fruitwheel:%']);   // disposable database only
    await db.getPool().query("SELECT setval(pg_get_serial_sequence('wallet_ledger','id'), GREATEST((SELECT COALESCE(max(id),1) FROM wallet_ledger),1))");
    users = [];
    for (let i = 0; i < USERS; i++) users.push(Number((await db.getPool().query('INSERT INTO users(public_id,display_name) VALUES ($1,$2) RETURNING id', [`t${run}${i}`, 'Load ' + i])).rows[0].id));
    const pg = require('pg'); const q = pg.Client.prototype.query; pg.Client.prototype.query = function (...a) { queries++; return q.apply(this, a); };
    store = require('../server/wallet/pgWalletStore');
  }
  const wallet = createWalletService({ store });
  for (const u of users) await wallet.withWallets([u], ({ apply }) => apply({ userId: u, currency: 'diamonds', delta: SEED, kind: 'test_seed', idempotencyKey: `seed-${run}-${u}` }));
  // Round numbers restart at 1, so use users created in this run only (ledger keys are per user).
  let offset = 0; const due = [];
  const fw = createFruitWheel({ wallet, store, now: () => Date.now() + offset, timers: { setTimeout: (f) => { due.push(f); return {}; }, clearTimeout() {} } });
  const flush = async (phase) => { due.pop()(); for (let i = 0; i < 600; i++) { if (fw._round().phase === phase) return; await new Promise((r) => setTimeout(r, 50)); } throw new Error('round did not reach ' + phase); };
  const report = []; let accepted = 0;
  await fw.start();
  // Duplicate requests must settle once even when 20 concurrent callers arrive together.
  const round0 = fw._round();
  const duplicateKey = `duplicate-${run}`;
  const duplicateOut = await Promise.allSettled(Array.from({ length: 20 }, () => fw.bet(users[0], 0, 1000000, duplicateKey)));
  const duplicateFulfilled = duplicateOut.filter((r) => r.status === 'fulfilled').length;
  const duplicateLedger = await db.getPool().query("SELECT count(*)::int AS n FROM wallet_ledger WHERE kind='fruitwheel_bet' AND idempotency_key=$1", [duplicateKey]);
  if (duplicateFulfilled !== 20 || duplicateLedger.rows[0].n !== 1) throw new Error(`duplicate request mismatch: callers=${duplicateFulfilled}, ledger=${duplicateLedger.rows[0].n}`);
  accepted += 1;
  await fw.leave(users[0], `leave-${run}`, round0.id);
  const afterLeave = await store.getBalance(users[0]);
  if (afterLeave.diamonds !== SEED - 1000000 + 1000000) throw new Error('leave refund did not restore the duplicate bet');

  for (const n of [10, 25, 50, 100]) {
    const round = fw._round(); offset += Math.max(0, round.endsAt - (Date.now() + offset) - 10000);   // final 10 seconds
    const loop = monitorEventLoopDelay({ resolution: 10 }); loop.enable(); const cpu = process.cpuUsage(), q0 = queries, lat = []; let failed = 0, errors = 0;
    let last = Date.now(), drift = 0; const beat = setInterval(() => { drift = Math.max(drift, Date.now() - last - 100); last = Date.now(); }, 100);
    const t0 = Date.now();
    await Promise.all(Array.from({ length: n }, async (_, i) => {
      const bets = [0, 1, 5, 7].map((food) => ({ food, chip: 10000000, idempotencyKey: `l-${run}-${n}-${i}-${food}` })); const s = Date.now();
      try { const v = await fw.betMany(users[i % USERS], bets, round.id); failed += v.rejected.length; accepted += 4 - v.rejected.length; } catch (e) { errors++; if (errors < 3) console.error(e.message); }
      lat.push(Date.now() - s);
    }));
    clearInterval(beat); loop.disable(); lat.sort((a, b) => a - b); const c = process.cpuUsage(cpu), p = (x) => lat[Math.min(lat.length - 1, Math.floor(lat.length * x))];
    const poolState = db.getPool();
    report.push({ requests: n, wallMs: Date.now() - t0, p50: p(0.5), p95: p(0.95), p99: p(0.99), queries: queries - q0,
      poolTotal: poolState.totalCount, poolIdle: poolState.idleCount, poolWaiting: poolState.waitingCount,
      rejectedChips: failed, erroredRequests: errors, loopP99ms: Math.round(loop.percentile(99) / 1e6), timerLateMaxMs: drift, cpuMs: Math.round((c.user + c.system) / 1000), rssMB: Math.round(process.memoryUsage().rss / 1e6) });
    offset += 12000; await flush('result'); offset += 12000; await flush('betting');   // settle, then wait through the result phase
  }
  console.table(report);
  // Failure injection: a transaction that dies after the debits must leave no trace.
  const before = (await store.getBalance(users[0])).diamonds; const real = store.tx;
  store.tx = (fn) => real((t) => fn({ ...t, setKv: async () => { throw new Error('injected failure'); } }));
  await assert.rejects(fw.bet(users[0], 0, 1000, `fail-${run}`), /injected/); store.tx = real;
  assert.equal((await store.getBalance(users[0])).diamonds, before, 'rollback');
  // Wallet integrity.
  let ledger;
  if (memory) ledger = store._state().ledger.filter((l) => users.includes(l.user_id));
  else ledger = (await db.getPool().query('SELECT user_id::int AS user_id, delta::float8 AS delta, kind, idempotency_key FROM wallet_ledger WHERE user_id = ANY($1::bigint[])', [users])).rows;
  for (const u of users) { const bal = (await store.getBalance(u)).diamonds; assert.equal(bal, ledger.filter((l) => l.user_id === u).reduce((a, l) => a + Number(l.delta), 0), 'ledger != balance'); assert.ok(bal >= 0); }
  assert.equal(new Set(ledger.map((l) => l.user_id + ':' + l.idempotency_key)).size, ledger.length, 'duplicate ledger key');
  assert.equal(ledger.filter((l) => l.kind === 'fruitwheel_bet').length, accepted, 'one debit per accepted chip');
  console.log(`PASS (${memory ? 'MEMORY self-check, not PostgreSQL' : 'PostgreSQL'}): ${accepted} chips, balances match ledger, no duplicate keys, rollback clean`);
  if (db) await db.close();
})().catch(async (e) => { console.error('FAIL:', e.stack || e.message); process.exit(1); });
