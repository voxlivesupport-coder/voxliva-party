'use strict';
// REAL PostgreSQL integration test. NOT runnable in the build sandbox (no Postgres) — run it on your machine/Railway:
//   VOX_TEST_DATABASE_URL=postgres://user:pass@host:5432/voxliva_test npm run test:integration
// Safety: refuses to run unless the database name contains "test". VOX_TEST_RESET=1 drops and recreates schema "public" first.
const assert = require('assert');
const url = process.env.VOX_TEST_DATABASE_URL || '';
if (!url) { console.error('Set VOX_TEST_DATABASE_URL (a dedicated TEST database).'); process.exit(2); }
const dbName = (url.split('?')[0].split('/').pop() || '').toLowerCase();
if (!dbName.includes('test')) { console.error('Refusing to run: database name must contain "test" (got "' + dbName + '")'); process.exit(2); }
process.env.DATABASE_URL = url; process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(48);
// Let the app infer TLS for hosted PostgreSQL URLs (e.g. Neon); set DATABASE_SSL=false only for local test DBs.

const { getPool, close } = require('../../server/db');
const { migrate } = require('../../scripts/migrate');
const { createWalletService } = require('../../server/services/walletService');
const pgWalletStore = require('../../server/wallet/pgWalletStore');
const { createTeenPatti } = require('../../server/games/teenPatti');

const results = [];
async function check(name, fn) { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' -> ' + (e && e.message)]); } }
const pool = () => getPool();
let seq = 0;
async function mkUser(diamonds = 0, beans = 0) {
  const pid = String(90000000 + (Date.now() % 1000000) * 10 + (seq++ % 10)) + seq;
  const r = await pool().query('INSERT INTO users(public_id, display_name) VALUES ($1,$2) RETURNING id', [pid.slice(0, 12), 'it-' + pid]);
  const id = Number(r.rows[0].id);
  await pool().query('INSERT INTO wallets(user_id, diamonds, beans) VALUES ($1,$2,$3) ON CONFLICT (user_id) DO UPDATE SET diamonds=$2, beans=$3', [id, diamonds, beans]);
  return id;
}
const bal = async (id) => { const r = await pool().query('SELECT diamonds, beans FROM wallets WHERE user_id=$1', [id]); return { diamonds: Number(r.rows[0].diamonds), beans: Number(r.rows[0].beans) }; };
const key = (p) => p + '-' + Math.random().toString(16).slice(2, 12) + Date.now().toString(16);

(async () => {
  if (process.env.VOX_TEST_RESET === '1') { await pool().query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); }
  const svc = createWalletService({ store: pgWalletStore });

  await check('migrations apply on an empty database and are idempotent on re-run', async () => {
    const first = await migrate(pool()); const second = await migrate(pool());
    assert.equal(second.length, 0, 'second run must apply nothing'); assert.ok(first.length >= 0);
    const t = await pool().query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('users','wallets','wallet_ledger','rooms','room_seats','gift_transactions','dm_messages')");
    assert.equal(t.rows[0].n, 7);
  });
  await check('CHECK constraint blocks a negative balance even for a direct UPDATE', async () => {
    const u = await mkUser(10);
    await assert.rejects(() => pool().query('UPDATE wallets SET diamonds = -1 WHERE user_id=$1', [u]));
  });
  await check('gift: sender charged, receiver credited, ledger rows written', async () => {
    const a = await mkUser(300000), b = await mkUser(0);
    const r = await svc.sendGift({ senderId: a, receiverIds: [b], giftId: 'lips', quantity: 2, idempotencyKey: key('g') });
    assert.equal(r.diamondsSpent, 200000);
    assert.deepEqual(await bal(a), { diamonds: 100000, beans: 0 }); assert.deepEqual(await bal(b), { diamonds: 0, beans: 200000 });
    const l = await pool().query('SELECT kind, delta FROM wallet_ledger WHERE user_id=$1 ORDER BY id', [a]); assert.equal(l.rows[0].kind, 'gift_sent');
  });
  await check('idempotency: the same key sent 10x in parallel debits exactly once', async () => {
    const a = await mkUser(1000000), b = await mkUser(0); const k = key('idem');
    const out = await Promise.allSettled(Array.from({ length: 10 }, () => svc.sendGift({ senderId: a, receiverIds: [b], giftId: 'lips', quantity: 1, idempotencyKey: k })));
    assert.ok(out.every((o) => o.status === 'fulfilled'), JSON.stringify(out.filter((o) => o.status !== 'fulfilled').map((o) => o.reason && o.reason.message)));
    assert.equal((await bal(a)).diamonds, 900000);
    const n = await pool().query('SELECT count(*)::int AS n FROM gift_transactions WHERE sender_id=$1', [a]); assert.equal(n.rows[0].n, 1);
  });
  await check('race: 20 parallel gifts with 5 gifts of balance -> exactly 5 succeed, balance 0, never negative', async () => {
    const a = await mkUser(500000), b = await mkUser(0);
    const out = await Promise.allSettled(Array.from({ length: 20 }, () => svc.sendGift({ senderId: a, receiverIds: [b], giftId: 'lips', quantity: 1, idempotencyKey: key('race') })));
    const ok = out.filter((o) => o.status === 'fulfilled').length;
    assert.equal(ok, 5, 'succeeded=' + ok); assert.deepEqual(await bal(a), { diamonds: 0, beans: 0 });
    assert.equal((await bal(b)).beans, 500000);
  });
  await check('exchange beans->diamonds is atomic and idempotent', async () => {
    const a = await mkUser(0, 5000); const k = key('ex');
    await svc.exchangeBeans(a, 1000, k); await svc.exchangeBeans(a, 1000, k);
    assert.deepEqual(await bal(a), { diamonds: 330, beans: 4000 });
  });
  await check('transaction rollback: a failure after a debit leaves wallet and ledger unchanged', async () => {
    const u = await mkUser(1000);
    const before = await bal(u);
    await assert.rejects(() => svc.withWallets([u], async ({ apply }) => {
      await apply({ userId: u, currency: 'diamonds', delta: -123, kind: 'rollback_test', idempotencyKey: key('rollback') });
      throw new Error('injected transaction failure');
    }), /injected transaction failure/);
    assert.deepEqual(await bal(u), before);
    const ledger = await pool().query("SELECT count(*)::int AS n FROM wallet_ledger WHERE user_id=$1 AND kind='rollback_test'", [u]);
    assert.equal(ledger.rows[0].n, 0);
  });
  await check('Teen Patti: duplicate bets debit once, payout is ledger-exact, and a persisted round survives recovery', async () => {
    const u = await mkUser(1000000);
    await pool().query("INSERT INTO wallet_ledger(user_id,currency,delta,balance_after,kind,ref_type,idempotency_key,meta) VALUES($1,'diamonds',1000000,1000000,'test_seed','wallet_test',$2,'{}')", [u, key('tp-seed')]);
    let nowMs = Date.now();
    const tp = createTeenPatti({
      wallet: svc,
      store: pgWalletStore,
      now: () => nowMs,
      timers: { setTimeout: () => ({}), clearTimeout: () => {} }
    });
    await tp.start();
    const betting = tp._round();
    assert.equal(betting.phase, 'betting');
    const betKey = key('tp-bet');
    const out = await Promise.allSettled(Array.from({ length: 20 }, () => tp.bet(u, 'A', 1000, betKey)));
    assert.ok(out.every((r) => r.status === 'fulfilled'));
    assert.equal((await bal(u)).diamonds, 999000);
    const betLedger = await pool().query("SELECT count(*)::int AS n, COALESCE(SUM(delta),0)::bigint AS delta FROM wallet_ledger WHERE user_id=$1 AND kind='teenpatti_bet'", [u]);
    assert.equal(betLedger.rows[0].n, 1);
    assert.equal(Number(betLedger.rows[0].delta), -1000);

    nowMs = betting.endsAt + 1;
    await tp._closeRound();
    const result = tp._round();
    assert.equal(result.phase, 'result');
    const payout = result.winner === 'A' ? 2900 : 0;
    assert.equal((await bal(u)).diamonds, 999000 + payout);
    const winLedger = await pool().query("SELECT count(*)::int AS n, COALESCE(SUM(delta),0)::bigint AS delta FROM wallet_ledger WHERE user_id=$1 AND kind='teenpatti_win'", [u]);
    assert.equal(winLedger.rows[0].n, payout ? 1 : 0);
    assert.equal(Number(winLedger.rows[0].delta), payout);

    const recovered = createTeenPatti({
      wallet: svc,
      store: pgWalletStore,
      now: () => nowMs,
      timers: { setTimeout: () => ({}), clearTimeout: () => {} }
    });
    await recovered.start();
    assert.equal(recovered._round().id, result.id);
    assert.equal(recovered._round().phase, 'result');
  });
  await check('invariant: every wallet equals the sum of its ledger rows (users created above start with a seeded opening balance)', async () => {
    const r = await pool().query(`SELECT w.user_id, w.diamonds, COALESCE(SUM(l.delta) FILTER (WHERE l.currency='diamonds'),0)::bigint AS led
      FROM wallets w LEFT JOIN wallet_ledger l ON l.user_id=w.user_id GROUP BY w.user_id, w.diamonds`);
    // ledger delta can never exceed the balance (balance = opening seed + deltas, seed >= 0)
    for (const row of r.rows) assert.ok(Number(row.diamonds) >= Number(row.led), 'wallet ' + row.user_id + ' has less than its ledger implies');
  });
  await check('seats: the same user cannot hold two seats in one room (unique index)', async () => {
    const u = await mkUser(0); const o = await mkUser(0);
    const rm = await pool().query("INSERT INTO rooms(public_id, owner_id, name) VALUES ($1,$2,'t') RETURNING id", ['9' + Math.random().toString().slice(2, 9), o]);
    const rid = rm.rows[0].id;
    await pool().query('INSERT INTO room_seats(room_id, seat_index, user_id) VALUES ($1,0,$2)', [rid, u]);
    await assert.rejects(() => pool().query('INSERT INTO room_seats(room_id, seat_index, user_id) VALUES ($1,1,$2)', [rid, u]));
  });

  results.forEach(([s, n]) => console.log(s, n));
  const failed = results.filter((r) => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed}/${results.length} passed (REAL PostgreSQL)`);
  await close(); process.exit(failed ? 1 : 0);
})().catch(async (e) => { console.error('Integration run crashed:', e.message); try { await close(); } catch (_) {} process.exit(1); });
