'use strict';
const test = require('node:test'); const assert = require('node:assert');
const { createSellerService } = require('../server/seller/sellerService');
const { buildPdf, reportLines, reportCsv } = require('../server/seller/simplePdf');

// In-memory store with real transaction semantics (serialised + rollback on throw).
function fakeStore() {
  let st = { users: [{ id: 1, public_id: '10000001', banned: false }, { id: 2, public_id: '10000002', banned: false }, { id: 3, public_id: '10000003', banned: true }], sellers: [], sl: [], rc: [], wallet: {}, wl: [], seq: 1 };
  let chain = Promise.resolve();
  const api = (s) => ({
    async findUserByPublicId(p) { return s.users.find((u) => u.public_id === p) || null; },
    async findSellerByUserIdForUpdate(id) { const x = s.sellers.find((q) => q.user_id === id); return x ? { ...x, user_public_id: s.users.find((u) => u.id === id).public_id } : null; },
    async getSeller(id) { const x = s.sellers.find((q) => q.id === id); return x ? { ...x, user_public_id: s.users.find((u) => u.id === x.user_id).public_id } : null; },
    async getSellerForUpdate(id) { return this.getSeller(id); },
    async sellerCodeExists(c) { return s.sellers.some((q) => q.seller_code.toLowerCase() === c.toLowerCase()); },
    async insertSeller({ userId, code, name, rate, whatsappNumber }) { const x = { id: s.seq++, user_id: userId, seller_code: code, display_name: name, whatsapp_number: whatsappNumber || null, is_official: false, status: 'active', balance: 0n, diamonds_per_100: rate, total_recharged_diamonds: 0n, total_recharge_count: 0n }; s.sellers.push(x); return { id: x.id }; },
    async configureSeller({ sellerId, code, name, rate, whatsappNumber }) { const x = s.sellers.find(q => q.id === sellerId); Object.assign(x,{seller_code:code,display_name:name,diamonds_per_100:rate,whatsapp_number:whatsappNumber||null,status:'active'}); return {id:sellerId}; },
    async setSellerStatus(id, v) { s.sellers.find((q) => q.id === id).status = v; },
    async setSellerRate(id, v) { s.sellers.find((q) => q.id === id).diamonds_per_100 = v; },
    async setWhatsApp(id, v) { s.sellers.find((q) => q.id === id).whatsapp_number = v; },
    async setOfficial(id, v) { s.sellers.find((q) => q.id === id).is_official = !!v; },
    async addSellerLedger({ sellerId, delta, kind }) { const x = s.sellers.find((q) => q.id === sellerId); const a = BigInt(x.balance) + BigInt(delta); if (a < 0n) throw new Error('neg'); x.balance = a; s.sl.push({ sellerId, delta, kind }); },
    async bumpSellerTotals(id, d) { const x = s.sellers.find((q) => q.id === id); x.total_recharged_diamonds += d; x.total_recharge_count += 1n; },
    async findRecharge(sid, k) { return s.rc.find((r) => r.seller_id === sid && r.idempotency_key === k) || null; },
    async insertRecharge(o) { const r = { id: s.seq++, seller_id: o.sellerId, target_user_id: o.targetUserId, amount_bdt: o.amountBdt, diamonds: o.diamonds, idempotency_key: o.idempotencyKey }; s.rc.push(r); return r; },
    async creditUser({ userId, diamonds }) { s.wallet[userId] = (s.wallet[userId] || 0n) + diamonds; s.wl.push({ userId, diamonds }); },
    async audit() {}
  });
  return {
    state: () => st,
    tx(fn) { const run = chain.then(async () => { const copy = { ...st, sellers: st.sellers.map((x) => ({ ...x })), sl: [...st.sl], rc: [...st.rc], wallet: { ...st.wallet }, wl: [...st.wl] }; const out = await fn(api(copy)); st = copy; return out; }); chain = run.catch(() => {}); return run; },
    async findSellerByUserId(id) { return api(st).findSellerByUserIdForUpdate(id); },
    async listPublicSellers() { return st.sellers.filter(x => x.status === 'active').map(x => ({ ...x, user_id: x.user_id, user_public_id: st.users.find(u => u.id === x.user_id).public_id, photo_url: null })); }
  };
}
const setup = async (init = 5000000) => { const store = fakeStore(); const svc = createSellerService({ store }); const s = await svc.createSeller({ adminId: 99, userPublicId: '10000001', name: 'Test Seller', sellerCode: 'S100', initialDiamonds: init }); return { store, svc, s }; };
const code = async (p) => { try { await p; } catch (e) { return e.code; } return null; };
const U = { id: 1 };

test('100 BDT = 1,000,000 diamonds, seller debited, user credited', async () => {
  const { store, svc } = await setup();
  const r = await svc.recharge({ user: U, targetPublicId: '10000002', amountBdt: 100, idempotencyKey: 'key-00000001' });
  assert.strictEqual(String(r.recharge.diamonds), '1000000'); assert.strictEqual(r.seller.balance, '4000000');
  assert.strictEqual(store.state().wallet[2], 1000000n);
});
test('rate is configurable per seller; 250 BDT at 100/1M = 2.5M', async () => {
  const { svc, s } = await setup(); const r = await svc.recharge({ user: U, targetPublicId: '10000002', amountBdt: 250, idempotencyKey: 'key-00000002' });
  assert.strictEqual(String(r.recharge.diamonds), '2500000');
  await svc.setRate({ adminId: 99, sellerId: s.id, diamondsPer100: 500000 });
  const r2 = await svc.recharge({ user: U, targetPublicId: '10000002', amountBdt: 100, idempotencyKey: 'key-00000003' }); assert.strictEqual(String(r2.recharge.diamonds), '500000');
});
test('insufficient seller balance rejected, nothing changes', async () => {
  const { store, svc } = await setup(500000);
  assert.strictEqual(await code(svc.recharge({ user: U, targetPublicId: '10000002', amountBdt: 100, idempotencyKey: 'key-00000004' })), 'insufficient_seller_balance');
  assert.strictEqual(store.state().sellers[0].balance, 500000n); assert.strictEqual(store.state().rc.length, 0); assert.strictEqual(store.state().wl.length, 0);
});
test('self recharge, banned, unknown, bad amount, non-seller rejected', async () => {
  const { svc } = await setup();
  assert.strictEqual(await code(svc.recharge({ user: U, targetPublicId: '10000003', amountBdt: 100, idempotencyKey: 'key-00000006' })), 'user_banned');
  assert.strictEqual(await code(svc.recharge({ user: U, targetPublicId: '19999999', amountBdt: 100, idempotencyKey: 'key-00000007' })), 'user_not_found');
  for (const bad of [0, -5, '1.5', 'abc', '1e3', '']) assert.strictEqual(await code(svc.recharge({ user: U, targetPublicId: '10000002', amountBdt: bad, idempotencyKey: 'key-00000008' })), 'invalid_amount');
  assert.strictEqual(await code(svc.recharge({ user: { id: 2 }, targetPublicId: '10000001', amountBdt: 100, idempotencyKey: 'key-00000009' })), 'not_seller');
});
test('same idempotency key never double-charges, even concurrently', async () => {
  const { store, svc } = await setup();
  const rs = await Promise.all(Array.from({ length: 8 }, () => svc.recharge({ user: U, targetPublicId: '10000002', amountBdt: 100, idempotencyKey: 'key-same-0001' })));
  assert.strictEqual(rs.filter((r) => !r.duplicate).length, 1); assert.strictEqual(store.state().wallet[2], 1000000n); assert.strictEqual(store.state().sellers[0].balance, 4000000n);
});
test('concurrent distinct recharges never overspend the seller balance', async () => {
  const { store, svc } = await setup(3000000);
  const rs = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => svc.recharge({ user: U, targetPublicId: '10000002', amountBdt: 100, idempotencyKey: 'key-conc-000' + i })));
  assert.strictEqual(rs.filter((r) => r.status === 'fulfilled').length, 3); assert.strictEqual(store.state().sellers[0].balance, 0n); assert.strictEqual(store.state().wallet[2], 3000000n);
});
test('suspended seller cannot recharge; admin deduct cannot go negative', async () => {
  const { svc, s } = await setup(1000000);
  assert.strictEqual(await code(svc.adjustBalance({ adminId: 99, sellerId: s.id, direction: 'deduct', amount: 2000000 })), 'insufficient_seller_balance');
  await svc.adjustBalance({ adminId: 99, sellerId: s.id, direction: 'add', amount: 1000000 });
  await svc.setStatus({ adminId: 99, sellerId: s.id, status: 'suspended' });
  assert.strictEqual(await code(svc.recharge({ user: U, targetPublicId: '10000002', amountBdt: 100, idempotencyKey: 'key-00000010' })), 'seller_suspended');
});
test('create validation: duplicate seller / code / bad id', async () => {
  const { svc } = await setup();
  assert.strictEqual(await code(svc.createSeller({ adminId: 99, userPublicId: '10000001', name: 'X Y' })), 'already_seller');
  assert.strictEqual(await code(svc.createSeller({ adminId: 99, userPublicId: '10000002', name: 'X Y', sellerCode: 'S100' })), 'code_taken');
  assert.strictEqual(await code(svc.createSeller({ adminId: 99, userPublicId: '123', name: 'X Y' })), 'invalid_user');
});
test('PDF/CSV report builders produce valid output and neutralise CSV formulas', () => {
  const report = { totals: { recharges: 1, total_bdt: '100', total_diamonds: '1000000' }, perUser: [{ user_public_id: '10000002', user_name: '=cmd()', recharges: 1, total_bdt: '100', total_diamonds: '1000000', last_at: new Date() }] };
  const seller = { sellerCode: 'S100', userPublicId: '10000001', diamondsPer100: '1000000' };
  const pdf = buildPdf({ title: 'T', lines: reportLines({ seller, report }) }); assert.ok(pdf.slice(0, 8).toString().startsWith('%PDF-1.4')); assert.ok(pdf.toString('latin1').includes('%%EOF'));
  assert.ok(reportCsv({ seller, report }).includes("\"'=cmd()\""));
});

test('routes: admin routes are admin-guarded, seller routes only auth-guarded, all wired', () => {
  const { mountSellerRoutes } = require('../server/routes/seller');
  const routes = [];
  const app = { get: (p, ...h) => routes.push(['GET', p, h.length]), post: (p, ...h) => routes.push(['POST', p, h.length]) };
  const limiting = { expressLimit: () => (q, s, n) => n(), createLimiter: () => ({}) };
  mountSellerRoutes(app, { authService: { authenticate: async () => ({}) }, limiting, hub: null, store: {} });
  const find = (m, p) => routes.find((r) => r[0] === m && r[1] === p);
  assert.ok(find('POST', '/api/seller/recharge')); assert.ok(find('GET', '/api/seller/report-file')); assert.ok(find('GET', '/api/admin/seller-center'));
  assert.ok(find('POST', '/api/admin/seller-center')[2] >= 4);          // auth + admin + limiter + handler
  assert.ok(find('POST', '/api/admin/seller-center/:id/adjust')[2] >= 4);
  assert.ok(find('POST', '/api/admin/seller-center/:id/whatsapp'));
  assert.ok(find('POST', '/api/admin/seller-center/:id/official'));
  assert.ok(find('GET', '/api/sellers/directory'));
  assert.ok(!routes.some((r) => /^\/api\/seller\/.*:/.test(r[1])));        // seller never selects an account via a URL parameter
});


test('seller directory: admin-managed WhatsApp, official ordering flag, and public seller data are stored', async () => {
  const { svc, s, store } = await setup();
  await svc.setWhatsApp({ adminId: 99, sellerId: s.id, whatsappNumber: '+919876543210' });
  await svc.setOfficial({ adminId: 99, sellerId: s.id, isOfficial: true });
  const list = await svc.publicDirectory();
  assert.equal(list.length, 1); assert.equal(list[0].whatsappNumber, '+919876543210'); assert.equal(list[0].isOfficial, true); assert.equal(list[0].userPublicId, '10000001');
  assert.equal(await code(svc.setWhatsApp({ adminId: 99, sellerId: s.id, whatsappNumber: 'not-a-number' })), 'invalid_whatsapp');
});
