'use strict';
// Seller Center business rules. All money math uses BigInt; the store runs everything in ONE database transaction.
const fail = (code, message, status = 400) => Object.assign(new Error(message), { code, message, status });
const DEFAULT_PER_100 = 1000000n;                 // 100 BDT = 1,000,000 Diamonds (admin can change per seller)
const MAX_DIAMONDS = 1000000000000n;              // 1e12 safety ceiling per operation
const MAX_BDT = 10000000n;
const PUBLIC_ID = /^\d{8}$/;
const KEY = /^[A-Za-z0-9_.:-]{8,80}$/;
const bn = (s) => s; // messages are English

function posInt(v, code, msg, max) {
  const s = String(v == null ? '' : v).trim();
  if (!/^\d{1,15}$/.test(s)) throw fail(code, msg);
  const n = BigInt(s);
  if (n < 1n || (max && n > max)) throw fail(code, msg);
  return n;
}
const clean = (v, max = 120) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);

function createSellerService({ store, notify = async () => {}, sip = null }) {
  const mine = async (user) => {
    const s = await store.findSellerByUserId(user.id);
    if (!s) throw fail('not_seller', 'You are not a seller.', 403);
    return s;
  };
  const view = (s) => ({ id: s.id, sellerCode: s.seller_code, name: s.display_name, status: s.status, balance: String(s.balance), diamondsPer100: String(s.diamonds_per_100), totalRechargedDiamonds: String(s.total_recharged_diamonds), totalRecharges: String(s.total_recharge_count), userPublicId: s.user_public_id, whatsappNumber: s.whatsapp_number || null, isOfficial: !!s.is_official });

  return {
    view,
    // ---------- admin ----------
    async createSeller({ adminId, userPublicId, name, sellerCode, whatsappNumber = '', initialDiamonds = 0, diamondsPer100 = DEFAULT_PER_100 }) {
      if (!PUBLIC_ID.test(String(userPublicId))) throw fail('invalid_user', 'User ID must be 8 digits.');
      const nm = clean(name, 60); if (nm.length < 2) throw fail('invalid_name', 'Enter the seller name.');
      const code = clean(sellerCode, 20) || ('SLR' + String(userPublicId)); if (!/^[A-Za-z0-9_-]{3,20}$/.test(code)) throw fail('invalid_code', 'Seller ID must be 3-20 characters (letters, numbers, - or _).');
      const init = BigInt(initialDiamonds || 0); if (init < 0n || init > MAX_DIAMONDS) throw fail('invalid_amount', 'Invalid diamond amount.');
      const rate = posInt(diamondsPer100, 'invalid_rate', 'Invalid rate.', MAX_DIAMONDS);
      const wa = clean(whatsappNumber, 20).replace(/[\s()-]/g, '');
      if (wa && !/^\+?[1-9]\d{7,14}$/.test(wa)) throw fail('invalid_whatsapp', 'Enter the WhatsApp number in international format.');
      return store.tx(async (t) => {
        const user = await t.findUserByPublicId(String(userPublicId));
        if (!user) throw fail('user_not_found', 'This user ID was not found.', 404);
        const existing = await t.findSellerByUserIdForUpdate(user.id);
        if (existing && existing.seller_code) throw fail('already_seller', 'This user is already a seller.', 409);
        if (await t.sellerCodeExists(code)) throw fail('code_taken', 'This seller ID is already taken.', 409);
        const s = existing ? await t.configureSeller({ sellerId: existing.id, code, name: nm, rate, whatsappNumber: wa }) : await t.insertSeller({ userId: user.id, code, name: nm, rate, whatsappNumber: wa });
        if (init > 0n) await t.addSellerLedger({ sellerId: s.id, delta: init, kind: 'initial', note: 'Initial balance', createdBy: adminId });
        if (t.grantSellerPerks) await t.grantSellerPerks(user.id, adminId);   // Seller Treasure frame (equipped) + seller tag, automatically
        await t.audit(adminId, 'seller.center.create', s.id, { userPublicId, code, initial: String(init), rate: String(rate) });
        return view(await t.getSeller(s.id));
      });
    },
    async adjustBalance({ adminId, sellerId, direction, amount, note }) {
      if (direction !== 'add' && direction !== 'deduct') throw fail('invalid_action', 'Invalid action.');
      const amt = posInt(amount, 'invalid_amount', 'Invalid diamond amount.', MAX_DIAMONDS);
      return store.tx(async (t) => {
        const s = await t.getSellerForUpdate(sellerId); if (!s) throw fail('not_found', 'Seller not found.', 404);
        const delta = direction === 'add' ? amt : -amt;
        if (BigInt(s.balance) + delta < 0n) throw fail('insufficient_seller_balance', 'Seller balance is too low - that many diamonds cannot be deducted.', 409);
        await t.addSellerLedger({ sellerId: s.id, delta, kind: direction === 'add' ? 'admin_add' : 'admin_deduct', note: clean(note, 200), createdBy: adminId });
        await t.audit(adminId, 'seller.center.' + direction, s.id, { amount: String(amt) });
        return view(await t.getSeller(s.id));
      });
    },
    async setStatus({ adminId, sellerId, status }) {
      if (status !== 'active' && status !== 'suspended') throw fail('invalid_action', 'Invalid status.');
      return store.tx(async (t) => {
        const s = await t.getSellerForUpdate(sellerId); if (!s) throw fail('not_found', 'Seller not found.', 404);
        await t.setSellerStatus(s.id, status); await t.audit(adminId, 'seller.center.' + status, s.id, {});
        return view(await t.getSeller(s.id));
      });
    },
    // Remove a seller completely: frame, tag and the seller setup go; the diamond ledger stays as history. A seller still holding diamonds cannot be removed (deduct first).
    async removeSeller({ adminId, sellerId }) {
      return store.tx(async (t) => {
        const s = await t.getSellerForUpdate(sellerId); if (!s) throw fail('not_found', 'Seller not found.', 404);
        if (!s.seller_code) throw fail('not_seller', 'This user is not a seller now.', 409);
        if (BigInt(s.balance) > 0n) throw fail('seller_has_balance', 'The seller still holds diamonds - deduct the balance to 0 first, then remove.', 409);
        await t.removeSellerAccount(s.id);
        if (t.revokeSellerPerks) await t.revokeSellerPerks(s.user_id, adminId);
        await t.audit(adminId, 'seller.center.remove', s.id, { userPublicId: s.user_public_id, code: s.seller_code });
        return { removed: true, sellerId: s.id, userPublicId: s.user_public_id };
      });
    },
    async setWhatsApp({ adminId, sellerId, whatsappNumber }) {
      const phone = clean(whatsappNumber, 20).replace(/[\s()-]/g, '');
      if (phone && !/^\+?[1-9]\d{7,14}$/.test(phone)) throw fail('invalid_whatsapp', 'Enter the WhatsApp number in international format.');
      return store.tx(async (t) => { const s = await t.getSellerForUpdate(sellerId); if (!s) throw fail('not_found', 'Seller not found.', 404); await t.setWhatsApp(s.id, phone); await t.audit(adminId, 'seller.center.whatsapp', s.id, { configured: !!phone }); return view(await t.getSeller(s.id)); });
    },
    async publicDirectory() { return (await store.listPublicSellers()).map((s) => ({ id: s.id, userInternalId: s.user_id, sellerCode: s.seller_code, name: s.display_name, userPublicId: s.user_public_id, photoUrl: s.photo_url || null, hideOnlineStatus: !!s.hide_online_status, whatsappNumber: s.whatsapp_number || null, isOfficial: !!s.is_official })); },
    async setOfficial({ adminId, sellerId, isOfficial }) { return store.tx(async (t) => { const s = await t.getSellerForUpdate(sellerId); if (!s) throw fail('not_found', 'Seller not found.', 404); await t.setOfficial(s.id, !!isOfficial); await t.audit(adminId, 'seller.center.official', s.id, { isOfficial: !!isOfficial }); return view(await t.getSeller(s.id)); }); },
    async setRate({ adminId, sellerId, diamondsPer100 }) {
      const rate = posInt(diamondsPer100, 'invalid_rate', 'Invalid rate.', MAX_DIAMONDS);
      return store.tx(async (t) => {
        const s = await t.getSellerForUpdate(sellerId); if (!s) throw fail('not_found', 'Seller not found.', 404);
        await t.setSellerRate(s.id, rate); await t.audit(adminId, 'seller.center.rate', s.id, { rate: String(rate) });
        return view(await t.getSeller(s.id));
      });
    },
    async adminList() { return (await store.listSellers()).map(view); },
    async adminLedger(sellerId, limit) { return store.sellerLedger(sellerId, Math.min(Number(limit) || 100, 500)); },
    async adminReport(sellerId, range) { return store.rechargeReport(sellerId, range || {}); },

    // ---------- seller ----------
    async me(user) { const s = await mine(user); return { seller: view(s), recent: await store.listRecharges(s.id, 20) }; },
    async history(user, { limit, beforeId } = {}) { const s = await mine(user); return { recharges: await store.listRecharges(s.id, Math.min(Number(limit) || 50, 200), beforeId) }; },
    async report(user, range) { const s = await mine(user); return { seller: view(s), ...(await store.rechargeReport(s.id, range || {})) }; },
    async recharge({ user, targetPublicId, amountBdt, idempotencyKey }) {
      if (!KEY.test(String(idempotencyKey || ''))) throw fail('invalid_key', 'Invalid request key.');
      if (!PUBLIC_ID.test(String(targetPublicId))) throw fail('invalid_user', 'User ID must be 8 digits.');
      const bdt = posInt(amountBdt, 'invalid_amount', 'Invalid amount (enter a whole number).', MAX_BDT);
      const out = await store.tx(async (t) => {
        const s0 = await t.findSellerByUserIdForUpdate(user.id);
        if (!s0) throw fail('not_seller', 'You are not a seller.', 403);
        const dup = await t.findRecharge(s0.id, idempotencyKey);
        if (dup) return { duplicate: true, recharge: dup, seller: view(s0) };
        if (s0.status !== 'active') throw fail('seller_suspended', 'Your seller account is not active.', 403);
        const target = await t.findUserByPublicId(String(targetPublicId));
        if (!target) throw fail('user_not_found', 'This user ID was not found.', 404);
        if (target.banned) throw fail('user_banned', 'This user is banned.', 403);
        const rate = BigInt(s0.diamonds_per_100);
        const num = bdt * rate;
        if (num % 100n !== 0n) throw fail('rate_not_divisible', 'This amount does not give a whole number of diamonds - change the amount.');
        const diamonds = num / 100n;
        if (diamonds < 1n || diamonds > MAX_DIAMONDS) throw fail('invalid_amount', 'Invalid diamond amount.');
        if (BigInt(s0.balance) < diamonds) throw fail('insufficient_seller_balance', 'Your seller balance does not have enough diamonds.', 409);
        const rec = await t.insertRecharge({ sellerId: s0.id, targetUserId: target.id, amountBdt: bdt, rate, diamonds, idempotencyKey });
        await t.addSellerLedger({ sellerId: s0.id, delta: -diamonds, kind: 'recharge', refId: String(rec.id), note: 'to ' + target.public_id, createdBy: user.id });
        await t.creditUser({ userId: target.id, diamonds, refId: String(rec.id), idempotencyKey: 'sellerrc:' + s0.id + ':' + idempotencyKey, meta: { sellerId: s0.id, sellerCode: s0.seller_code, amountBdt: String(bdt) } });
        await t.bumpSellerTotals(s0.id, diamonds);
        return { duplicate: false, recharge: { ...rec, target_public_id: target.public_id }, seller: view(await t.getSeller(s0.id)), targetUserId: target.id };
      });
      if (!out.duplicate) {
        if (sip && typeof sip.recordRecharge === 'function') { try { await sip.recordRecharge({ userId: out.targetUserId, sourceType: 'seller', sourceId: String(out.recharge.id), diamonds: String(out.recharge.diamonds), amountUnits: String(out.recharge.amount_bdt) }); } catch (e) { console.error('[sip] seller recharge reconciliation pending:', e.message); } }
        try { await notify(out.targetUserId, { type: 'seller_recharge', diamonds: String(out.recharge.diamonds), amountBdt: String(bdt) }); } catch (_) { /* DB is already committed; notification is best-effort */ }
      }
      return { duplicate: out.duplicate, recharge: out.recharge, seller: out.seller };
    }
  };
}
module.exports = { createSellerService, DEFAULT_PER_100 };
