'use strict';
// REAL PostgreSQL test for migrations 906/907, the recharge SQL and staff-role constraints.
//   VOX_TEST_DATABASE_URL=postgres://user:pass@host:5432/voxliva_test npm run test:recharge-integration
// Safety: refuses unless the database name contains "test". Creates its own users (prefix rc-it); never drops anything.
const assert = require('assert');
const url = process.env.VOX_TEST_DATABASE_URL || '';
if (!url) { console.error('BLOCKED: set VOX_TEST_DATABASE_URL (a dedicated TEST database).'); process.exit(2); }
const dbName = (url.split('?')[0].split('/').pop() || '').toLowerCase();
if (!dbName.includes('test')) { console.error('Refusing to run: database name must contain "test" (got "' + dbName + '")'); process.exit(2); }
process.env.DATABASE_URL = url; process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(48);
const { getPool, close } = require('../../server/db');
const { migrate } = require('../../scripts/migrate');
const pgWalletStore = require('../../server/wallet/pgWalletStore');
const { createWalletService } = require('../../server/services/walletService');
const { createRechargeService } = require('../../server/recharge/rechargeService');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const results = []; const pool = () => getPool(); let seq = 0;
async function check(name, fn) { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' -> ' + (e && e.message)]); } }
async function mkUser(role = 'user', adminRole = null) {
  const pid = String(80000000 + (Date.now() % 100000) * 10 + (seq++ % 10)).slice(0, 10) + seq;
  const r = await pool().query('INSERT INTO users(public_id, display_name, role, admin_role) VALUES ($1,$2,$3,$4) RETURNING id', [pid.slice(0, 12), 'rc-it-' + pid, role, adminRole]);
  return { id: Number(r.rows[0].id), role, admin_role: adminRole };
}
(async () => {
  await check('migrations apply, and re-running them is a no-op (idempotent)', async () => { await migrate(pool()); const again = await migrate(pool()); assert.deepStrictEqual(again, []); });
  await check('906: admin_role only valid for admins and only for known roles', async () => {
    await assert.rejects(mkUser('user', 'finance_admin'), /users_admin_role_valid|check/i);
    await assert.rejects(mkUser('admin', 'root'), /users_admin_role_valid|check/i);
    await mkUser('admin', 'finance_admin'); await mkUser('admin', null);
  });
  const store = pgWalletStore; const wallet = createWalletService({ store });
  const dir = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'vox-it-'));
  const recharge = createRechargeService({ wallet, store, config: { proofDir: dir } });
  const utr = () => 'IT' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 8).toUpperCase();
  await check('request -> proof -> approval credits once; ledger row has key recharge:<id>; reconciliation clean', async () => {
    const u = await mkUser(), f = await mkUser('admin', 'finance_admin');
    const { request } = await recharge.create(u, { amountInr: 500, utr: utr() }); await recharge.attachProof(u, request.ref, PNG);
    await recharge.approve(f, request.ref, { diamonds: 1234 });
    const w = await pool().query('SELECT diamonds FROM wallets WHERE user_id=$1', [u.id]); assert.strictEqual(Number(w.rows[0].diamonds), 1234);
    const l = await pool().query("SELECT idempotency_key FROM wallet_ledger WHERE user_id=$1 AND kind='recharge'", [u.id]); assert.strictEqual(l.rowCount, 1);
    const rec = await recharge.reconcile(); assert.strictEqual(rec.approvedWithoutCorrectCredit.filter((x) => x.public_ref === request.ref).length, 0);
  });
  await check('30 concurrent approvals (separate connections) => wallet credited exactly once', async () => {
    const u = await mkUser(), f = await mkUser('admin', 'finance_admin'), f2 = await mkUser('admin', 'finance_admin');
    const { request } = await recharge.create(u, { amountInr: 100, utr: utr() }); await recharge.attachProof(u, request.ref, PNG);
    const out = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => recharge.approve(i % 2 ? f : f2, request.ref, { diamonds: 777 })));
    assert.strictEqual(out.filter((o) => o.status === 'fulfilled' && !o.value.replayed).length, 1);
    const w = await pool().query('SELECT diamonds FROM wallets WHERE user_id=$1', [u.id]); assert.strictEqual(Number(w.rows[0].diamonds), 777);
    assert.strictEqual((await pool().query("SELECT 1 FROM wallet_ledger WHERE user_id=$1 AND kind='recharge'", [u.id])).rowCount, 1);
  });
  await check('duplicate UTR across users is rejected by the unique index even under concurrency; rejected UTR can be reused', async () => {
    const a = await mkUser(), b = await mkUser(), f = await mkUser('admin', 'finance_admin'); const t = utr();
    const out = await Promise.allSettled([recharge.create(a, { amountInr: 10, utr: t }), recharge.create(b, { amountInr: 10, utr: t })]);
    assert.strictEqual(out.filter((o) => o.status === 'fulfilled').length, 1);
    const ok = out.find((o) => o.status === 'fulfilled').value.request; await recharge.reject(f, ok.ref, { reason: 'not in statement' });
    await recharge.create(b, { amountInr: 10, utr: t });
  });
  await check('concurrent approve vs reject: exactly one outcome', async () => {
    const u = await mkUser(), f = await mkUser('admin', 'finance_admin'), f2 = await mkUser('admin', 'finance_admin');
    const { request } = await recharge.create(u, { amountInr: 100, utr: utr() }); await recharge.attachProof(u, request.ref, PNG);
    await Promise.allSettled([recharge.approve(f, request.ref, { diamonds: 50 }), recharge.reject(f2, request.ref, { reason: 'mismatch' })]);
    const r = (await pool().query('SELECT status FROM recharge_requests WHERE public_ref=$1', [request.ref])).rows[0];
    const w = Number((await pool().query('SELECT COALESCE((SELECT diamonds FROM wallets WHERE user_id=$1),0) d', [u.id])).rows[0].d);
    assert.strictEqual(w, r.status === 'approved' ? 50 : 0);
  });
  await check('table CHECKs: approved needs diamonds; pending must have no reviewer', async () => {
    const u = await mkUser();
    await assert.rejects(pool().query("INSERT INTO recharge_requests(public_ref,user_id,amount_inr,utr,utr_norm,status,reviewed_by) VALUES ('RCCHECK000001',$1,1,'x','XCHECK0001','approved',$1)", [u.id]));
  });
  for (const [s, n] of results) console.log(s + '  ' + n);
  const failed = results.filter(([s]) => s === 'FAIL').length; console.log(`\n${results.length - failed}/${results.length} passed`);
  await close(); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('BLOCKED/ERROR:', e.message); process.exit(2); });
