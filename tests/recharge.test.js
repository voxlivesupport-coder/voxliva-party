'use strict';
// Manual UPI recharge. Runs against the in-memory wallet store (same contract as pgWalletStore) - proves the SERVICE rules (no credit without approval,
// duplicate UTR, concurrent approvals, separation of duties, private proofs, route permissions). It does NOT prove the SQL: see tests/integration.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');
const { createWalletService } = require('../server/services/walletService');
const { createRechargeService } = require('../server/recharge/rechargeService');
const { mountRechargeRoutes } = require('../server/recharge/routes');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const users = [1, 2, 3, 9].map((id) => ({ id, public_id: '1000000' + id, display_name: 'U' + id }));
const alice = { id: 1, role: 'user' }, bob = { id: 2, role: 'user' };
const fin = { id: 9, role: 'admin', admin_role: 'finance_admin' }, fin2 = { id: 3, role: 'admin', admin_role: 'finance_admin' };

function setup(cfg = {}) {
  const store = createMemoryWalletStore({ users });
  const wallet = createWalletService({ store });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vox-proof-'));
  const recharge = createRechargeService({ wallet, store, config: { proofDir: dir, ...cfg } });
  return { store, wallet, recharge, dir };
}
const bal = async (s, id) => (await s.wallet.getBalance(id)).diamonds;
const submit = (s, o = {}) => s.recharge.create(alice, { amountInr: 500, utr: '412345678901', ...o });

test('submitting a request + uploading proof credits NOTHING', async () => {
  const s = setup(); const { request } = await submit(s);
  assert.equal(request.status, 'pending');
  await s.recharge.attachProof(alice, request.ref, PNG);
  assert.equal(await bal(s, 1), 0);
  assert.deepEqual((await s.store.reconcileRecharges()).ok, true);
});

test('approval credits exactly the reviewer-entered diamonds once, writes ledger + audit, reconciles', async () => {
  const s = setup(); const { request } = await submit(s); await s.recharge.attachProof(alice, request.ref, PNG);
  const r = await s.recharge.approve(fin, request.ref, { diamonds: 5000 });
  assert.equal(r.replayed, false); assert.equal(await bal(s, 1), 5000);
  const st = s.store._state();
  assert.equal(st.ledger.filter((l) => l.kind === 'recharge').length, 1);
  assert.equal(st.audit.filter((a) => a.action === 'recharge.approve').length, 1);
  assert.equal((await s.recharge.reconcile()).ok, true);
});

test('20 concurrent approvals (two reviewers) credit the wallet exactly once', async () => {
  const s = setup(); const { request } = await submit(s); await s.recharge.attachProof(alice, request.ref, PNG);
  const res = await Promise.all(Array.from({ length: 20 }, (_, i) => s.recharge.approve(i % 2 ? fin : fin2, request.ref, { diamonds: 1000 })));
  assert.equal(res.filter((x) => !x.replayed).length, 1); assert.equal(await bal(s, 1), 1000);
  assert.equal(s.store._state().ledger.filter((l) => l.kind === 'recharge').length, 1);
});

test('concurrent approve + reject: one outcome wins, never both', async () => {
  const s = setup(); const { request } = await submit(s); await s.recharge.attachProof(alice, request.ref, PNG);
  const out = await Promise.allSettled([s.recharge.approve(fin, request.ref, { diamonds: 700 }), s.recharge.reject(fin2, request.ref, { reason: 'no match' })]);
  const ok = out.filter((o) => o.status === 'fulfilled' && !o.value.replayed);
  assert.equal(ok.length, 1);
  const final = await s.store.getRecharge(request.ref);
  assert.equal(await bal(s, 1), final.status === 'approved' ? 700 : 0);
});

test('duplicate UTR is refused across users (case/space-insensitive); a rejected UTR may be resubmitted', async () => {
  const s = setup(); const a = await submit(s, { utr: 'ab12 cd34 ef56' });
  await assert.rejects(s.recharge.create(bob, { amountInr: 100, utr: 'AB12CD34EF56' }), (e) => e.code === 'duplicate_utr' && e.status === 409);
  await s.recharge.reject(fin, a.request.ref, { reason: 'amount mismatch' });
  const again = await s.recharge.create(bob, { amountInr: 100, utr: 'AB12CD34EF56' });
  assert.equal(again.request.status, 'pending');
});

test('idempotent create: same key returns the same request, no second row', async () => {
  const s = setup(); const a = await submit(s, { idempotencyKey: 'idem-key-0001' }); const b = await submit(s, { idempotencyKey: 'idem-key-0001' });
  assert.equal(b.replayed, true); assert.equal(a.request.ref, b.request.ref); assert.equal(s.store._state().recharges.length, 1);
});

test('validation: amount, UTR format, pending cap', async () => {
  const s = setup({ maxPending: 2 });
  for (const amountInr of [0, -5, 1.5, 'x', 1e9]) await assert.rejects(submit(s, { amountInr }), (e) => e.code === 'bad_amount');
  for (const utr of ['', 'short', 'has space!!99999', '<script>1234567']) await assert.rejects(submit(s, { utr }), (e) => e.code === 'bad_utr');
  await submit(s, { utr: 'UTRAAAAAAAA1' }); await submit(s, { utr: 'UTRAAAAAAAA2' });
  await assert.rejects(submit(s, { utr: 'UTRAAAAAAAA3' }), (e) => e.code === 'too_many_pending' && e.status === 429);
});

test('proof required before approval (default); reviewer cannot approve own request; bad diamonds refused', async () => {
  const s = setup(); const { request } = await submit(s);
  await assert.rejects(s.recharge.approve(fin, request.ref, { diamonds: 10 }), (e) => e.code === 'proof_required');
  await s.recharge.attachProof(alice, request.ref, PNG);
  for (const diamonds of [undefined, 0, -1, 1.5, 'abc', 1e15]) await assert.rejects(s.recharge.approve(fin, request.ref, { diamonds }), (e) => e.code === 'bad_diamonds', String(diamonds));
  assert.equal(await bal(s, 1), 0);
  // separation of duties: the requester (even if staff) cannot review their own request
  const selfStaff = { id: 1, role: 'admin', admin_role: 'finance_admin' };
  await assert.rejects(s.recharge.approve(selfStaff, request.ref, { diamonds: 10 }), (e) => e.code === 'self_review' && e.status === 403);
  await assert.rejects(s.recharge.reject(selfStaff, request.ref, { reason: 'self' }), (e) => e.code === 'self_review');
});

test('configured rate (when the owner sets one) is used if the reviewer omits diamonds', async () => {
  const s = setup({ diamondsPerInr: 100 }); const { request } = await submit(s); await s.recharge.attachProof(alice, request.ref, PNG);
  await s.recharge.approve(fin, request.ref, {}); assert.equal(await bal(s, 1), 50000);
});

test('reject needs a reason, is final, and an approved request cannot be rejected or re-approved differently', async () => {
  const s = setup(); const a = await submit(s, { utr: 'UTRBBBBBBB01' }); const b = await submit(s, { utr: 'UTRBBBBBBB02' });
  await assert.rejects(s.recharge.reject(fin, a.request.ref, { reason: '' }), (e) => e.code === 'reason_required');
  await s.recharge.reject(fin, a.request.ref, { reason: 'not found in statement' });
  await assert.rejects(s.recharge.approve(fin, a.request.ref, { diamonds: 5 }), (e) => e.code === 'not_pending' || e.code === 'proof_required');
  assert.equal(await bal(s, 1), 0);
  await s.recharge.attachProof(alice, b.request.ref, PNG); await s.recharge.approve(fin, b.request.ref, { diamonds: 5 });
  await assert.rejects(s.recharge.reject(fin, b.request.ref, { reason: 'changed my mind' }), (e) => e.code === 'not_pending');
  assert.equal(await bal(s, 1), 5);
});

test('proof upload: magic-byte check, size cap, owner-only, pending-only, stored privately with random name', async () => {
  const s = setup({ proofMaxBytes: 100 }); const { request } = await submit(s);
  await assert.rejects(s.recharge.attachProof(alice, request.ref, Buffer.from('<svg onload=alert(1)></svg>....')), (e) => e.code === 'bad_type' && e.status === 415);
  await assert.rejects(s.recharge.attachProof(alice, request.ref, Buffer.concat([PNG, Buffer.alloc(200)])), (e) => e.code === 'too_large');
  await assert.rejects(s.recharge.attachProof(bob, request.ref, PNG), (e) => e.code === 'not_found');   // someone else's request looks nonexistent
  const r = await s.recharge.attachProof(alice, request.ref, PNG); assert.equal(r.request.hasProof, true);
  const files = fs.readdirSync(s.dir); assert.equal(files.length, 1); assert.match(files[0], /^[a-f0-9]{32}\.png$/);
  assert.equal(fs.statSync(path.join(s.dir, files[0])).mode & 0o077, 0, 'proof file is owner-only');
  await s.recharge.reject(fin, request.ref, { reason: 'bad proof' });
  await assert.rejects(s.recharge.attachProof(alice, request.ref, PNG), (e) => e.code === 'not_pending');
});

test('proof access: owner and staff only; other users and malformed refs get 404', async () => {
  const s = setup(); const { request } = await submit(s); await s.recharge.attachProof(alice, request.ref, PNG);
  assert.ok((await s.recharge.proofFor(alice, request.ref)).file.startsWith(s.dir));
  assert.ok((await s.recharge.proofFor(fin, request.ref, { staff: true })).file);
  await assert.rejects(s.recharge.proofFor(bob, request.ref), (e) => e.status === 404);
  await assert.rejects(s.recharge.proofFor(bob, request.ref, { staff: true }), (e) => e.status === 404, 'staff flag alone is not enough: viewer must be an admin');
  await assert.rejects(s.recharge.proofFor(alice, '../../etc/passwd'), (e) => e.status === 404);
});

test('reconcile flags a ledger credit with no approved request and an approved request with no credit', async () => {
  const s = setup(); const { request } = await submit(s); await s.recharge.attachProof(alice, request.ref, PNG); await s.recharge.approve(fin, request.ref, { diamonds: 50 });
  const st = s.store._state(); st.ledger.find((l) => l.kind === 'recharge').delta = 49;           // tamper
  let r = await s.recharge.reconcile(); assert.equal(r.ok, false); assert.equal(r.approvedWithoutCorrectCredit.length, 1);
  st.ledger.push({ id: 999, user_id: 2, currency: 'diamonds', delta: 5, kind: 'recharge', idempotency_key: 'recharge:777' });
  r = await s.recharge.reconcile(); assert.equal(r.creditsWithoutApproval.length, 1);
});

test('routes: every admin recharge route needs recharge.review; only finance/super admin have it; plain Admin, moderator, auditor do not', () => {
  const routes = {}; const reg = (m) => (p, ...c) => { routes[m + ' ' + p] = c; };
  const limiting = { createLimiter: () => ({}), expressLimit: () => (q, r, n) => n() };
  mountRechargeRoutes({ get: reg('GET'), post: reg('POST'), put: reg('PUT') }, { recharge: {}, express: { raw: () => (q, r, n) => n() } }, { authenticate: async () => ({}) }, limiting);
  const adminKeys = Object.keys(routes).filter((k) => k.includes('/api/admin/')); assert.equal(adminKeys.length, 5);
  for (const k of adminKeys) assert.ok(routes[k].some((m) => m.permission === 'recharge.review'), k);
  for (const k of Object.keys(routes).filter((k) => !k.includes('/api/admin/'))) assert.ok(routes[k].length >= 2, k + ' behind auth');
  const guard = routes[adminKeys[0]].find((m) => m.permission);
  const run = (user) => { let next = false, code = 200; guard({ user }, { status(n) { code = n; return this; }, json() {} }, () => { next = true; }); return { next, code }; };
  assert.equal(run({ id: 5, role: 'admin', admin_role: 'finance_admin' }).next, true);
  assert.equal(run({ id: 5, role: 'admin' }).next, true);                       // legacy admin = super admin
  for (const ar of ['admin', 'moderator', 'support_agent', 'game_manager', 'auditor']) assert.equal(run({ id: 5, role: 'admin', admin_role: ar }).code, 403, ar);
  assert.equal(run({ id: 5, role: 'user' }).code, 403);
});

test('migration 907 has live-UTR unique index, status CHECKs and no ledger mutation', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../database/migrations/907_recharge_requests.sql'), 'utf8');
  assert.match(sql, /uq_recharge_utr_live ON recharge_requests\(utr_norm\) WHERE status IN \('pending','approved'\)/);
  assert.match(sql, /CHECK \(status IN \('pending','approved','rejected'\)\)/);
  assert.match(sql, /CHECK \(status <> 'approved' OR diamonds IS NOT NULL\)/);
  assert.doesNotMatch(sql, /UPDATE wallet_ledger|DELETE FROM wallet_ledger/i);
});

test('config refuses to start when proofs would be publicly served', () => {
  const config = require('../server/config');
  const prev = [config.storage.dir, config.recharge.proofDir];
  config.recharge.proofDir = config.storage.dir + '/proofs';
  assert.ok(config.validate().fatal.some((m) => /RECHARGE_PROOF_DIR/.test(m)));
  [config.storage.dir, config.recharge.proofDir] = prev;
});
