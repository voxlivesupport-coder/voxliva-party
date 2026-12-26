'use strict';
const test = require('node:test'); const assert = require('node:assert');
const perks = require('../server/seller/sellerPerks');
const { createSellerService } = require('../server/seller/sellerService');

// Tiny pg-like client: records statements and answers the frame-exists lookup.
function fakeClient({ frameExists = true, hadFrame = true } = {}) {
  const log = [];
  return { log, async query(sql, p) { log.push({ sql: sql.replace(/\s+/g, ' ').trim(), p }); if (/FROM frames_catalog/.test(sql)) return { rows: frameExists ? [{ id: 'seller_treasure', name: 'Seller Treasure' }] : [] }; if (/^DELETE FROM user_frames/.test(sql.trim())) return { rowCount: hadFrame ? 1 : 0, rows: [] }; return { rows: [], rowCount: 1 }; } };
}
const has = (c, re) => c.log.some((x) => re.test(x.sql));

test('grant: permanent seller frame is owned and equipped, seller tag added', async () => {
  const c = fakeClient(); const r = await perks.grant(c, 7, 99);
  assert.deepEqual(r, { frame: true, tag: true });
  assert.ok(has(c, /INSERT INTO user_frames/)); assert.ok(has(c, /UPDATE users SET equipped_frame=\$2/)); assert.ok(has(c, /INSERT INTO user_tags.*'seller'/));
  assert.equal(c.log.find((x) => /INSERT INTO user_frames/.test(x.sql)).p[2], Date.UTC(9999, 11, 31));
});
test('grant: a missing catalog frame never blocks the seller tag', async () => {
  const c = fakeClient({ frameExists: false }); const r = await perks.grant(c, 7, 99);
  assert.deepEqual(r, { frame: false, tag: true }); assert.ok(!has(c, /INSERT INTO user_frames/)); assert.ok(has(c, /INSERT INTO user_tags/));
});
test('revoke: frame deleted, unequipped, tag deleted', async () => {
  const c = fakeClient(); const r = await perks.revoke(c, 7, 99);
  assert.deepEqual(r, { frame: true, tag: true });
  assert.ok(has(c, /DELETE FROM user_frames/)); assert.ok(has(c, /SET equipped_frame=NULL WHERE id=\$1 AND equipped_frame=\$2/)); assert.ok(has(c, /DELETE FROM user_tags.*'seller'/));
});

function store() {
  const st = { seller: null, calls: [] };
  const api = {
    async findUserByPublicId(p) { return p === '10000001' ? { id: 1, public_id: p } : null; },
    async findSellerByUserIdForUpdate() { return st.seller && st.seller.seller_code ? { ...st.seller, user_public_id: '10000001' } : null; },
    async sellerCodeExists() { return false; },
    async insertSeller({ userId, code, name }) { st.seller = { id: 5, user_id: userId, seller_code: code, display_name: name, balance: 0n, status: 'active', diamonds_per_100: 1000000n }; return { id: 5 }; },
    async configureSeller() { return { id: 5 }; },
    async addSellerLedger({ delta }) { st.seller.balance += BigInt(delta); },
    async getSeller() { return st.seller && { ...st.seller, user_public_id: '10000001' }; },
    async getSellerForUpdate() { return api.getSeller(); },
    async grantSellerPerks(u, a) { st.calls.push(['grant', u, a]); },
    async revokeSellerPerks(u, a) { st.calls.push(['revoke', u, a]); },
    async removeSellerAccount() { st.seller.seller_code = null; st.seller.status = 'rejected'; },
    async audit() {}
  };
  return { st, tx: (fn) => fn(api) };
}
const code = async (p) => { try { await p; } catch (e) { return e.code; } return null; };

test('creating a seller grants the perks automatically; removing takes them away', async () => {
  const s = store(); const svc = createSellerService({ store: s });
  await svc.createSeller({ adminId: 99, userPublicId: '10000001', name: 'Seller One', sellerCode: 'S100', initialDiamonds: 0 });
  assert.deepEqual(s.st.calls, [['grant', 1, 99]]);
  const out = await svc.removeSeller({ adminId: 99, sellerId: 5 });
  assert.equal(out.removed, true); assert.deepEqual(s.st.calls[1], ['revoke', 1, 99]); assert.equal(s.st.seller.seller_code, null);
});
test('a seller that still holds diamonds cannot be removed', async () => {
  const s = store(); const svc = createSellerService({ store: s });
  await svc.createSeller({ adminId: 99, userPublicId: '10000001', name: 'Seller One', sellerCode: 'S100', initialDiamonds: 1000 });
  assert.equal(await code(svc.removeSeller({ adminId: 99, sellerId: 5 })), 'seller_has_balance');
  assert.equal(s.st.calls.filter((c) => c[0] === 'revoke').length, 0);
});
