'use strict';
// PostgreSQL store for Seller Center. UNVERIFIED against a real database in the build sandbox — run tests/integration on a real DB.
const { getPool, withTx } = require('../db');
const SEL = `SELECT s.*, u.public_id AS user_public_id FROM seller_accounts s JOIN users u ON u.id=s.user_id`;

function api(c) {
  const q = (sql, p) => c.query(sql, p);
  return {
    async findUserByPublicId(pid) { return (await q('SELECT id, public_id, display_name, banned FROM users WHERE public_id=$1', [pid])).rows[0] || null; },
    async findSellerByUserIdForUpdate(userId) { return (await q('SELECT s.*, u.public_id AS user_public_id FROM seller_accounts s JOIN users u ON u.id=s.user_id WHERE s.user_id=$1 FOR UPDATE OF s', [userId])).rows[0] || null; },
    async getSeller(id) { return (await q(SEL + ' WHERE s.id=$1', [id])).rows[0] || null; },
    async getSellerForUpdate(id) { return (await q('SELECT s.*, u.public_id AS user_public_id FROM seller_accounts s JOIN users u ON u.id=s.user_id WHERE s.id=$1 FOR UPDATE OF s', [id])).rows[0] || null; },
    async sellerCodeExists(code) { return (await q('SELECT 1 FROM seller_accounts WHERE lower(seller_code)=lower($1)', [code])).rowCount > 0; },
    async grantSellerPerks(userId, adminId) { return require('./sellerPerks').grant(c, userId, adminId); },
    async revokeSellerPerks(userId, adminId) { return require('./sellerPerks').revoke(c, userId, adminId); },
    // Removal: the account stops being a seller (status, code, WhatsApp, Official flag cleared); money history stays untouched.
    async removeSellerAccount(id) { await q(`UPDATE seller_accounts SET status='rejected', seller_code=NULL, whatsapp_number=NULL, is_official=false, updated_at=now() WHERE id=$1`, [id]); },
    async insertSeller({ userId, code, name, rate, whatsappNumber }) { return (await q(`INSERT INTO seller_accounts(user_id,status,commission_bps,seller_code,display_name,diamonds_per_100,whatsapp_number) VALUES ($1,'active',0,$2,$3,$4,$5) RETURNING id`, [userId, code, name, String(rate), whatsappNumber || null])).rows[0]; },
    async configureSeller({ sellerId, code, name, rate, whatsappNumber }) { await q(`UPDATE seller_accounts SET status='active', commission_bps=0, seller_code=$2, display_name=$3, diamonds_per_100=$4, whatsapp_number=$5, updated_at=now() WHERE id=$1`, [sellerId, code, name, String(rate), whatsappNumber || null]); return { id: sellerId }; },
    async setSellerStatus(id, status) { await q('UPDATE seller_accounts SET status=$2, updated_at=now() WHERE id=$1', [id, status]); },
    async setSellerRate(id, rate) { await q('UPDATE seller_accounts SET diamonds_per_100=$2, updated_at=now() WHERE id=$1', [id, String(rate)]); },
    async setWhatsApp(id, number) { await q('UPDATE seller_accounts SET whatsapp_number=$2, updated_at=now() WHERE id=$1', [id, number || null]); },
    async setOfficial(id, official) { await q('UPDATE seller_accounts SET is_official=$2, updated_at=now() WHERE id=$1', [id, !!official]); },
    // Seller row is already locked FOR UPDATE by the caller, so read-modify-write is safe.
    async addSellerLedger({ sellerId, delta, kind, refId, note, createdBy }) {
      const cur = BigInt((await q('SELECT balance FROM seller_accounts WHERE id=$1', [sellerId])).rows[0].balance);
      const after = cur + BigInt(delta);
      if (after < 0n) throw Object.assign(new Error('negative seller balance'), { code: 'insufficient_seller_balance', status: 409 });
      await q('UPDATE seller_accounts SET balance=$2, updated_at=now() WHERE id=$1', [sellerId, String(after)]);
      await q('INSERT INTO seller_ledger(seller_id,delta,balance_after,kind,ref_id,note,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)', [sellerId, String(delta), String(after), kind, refId || null, note || null, createdBy || null]);
    },
    async bumpSellerTotals(id, diamonds) { await q('UPDATE seller_accounts SET total_recharged_diamonds=total_recharged_diamonds+$2, total_recharge_count=total_recharge_count+1 WHERE id=$1', [id, String(diamonds)]); },
    async findRecharge(sellerId, key) { return (await q('SELECT r.*, u.public_id AS target_public_id FROM seller_recharges r JOIN users u ON u.id=r.target_user_id WHERE r.seller_id=$1 AND r.idempotency_key=$2', [sellerId, key])).rows[0] || null; },
    async insertRecharge({ sellerId, targetUserId, amountBdt, rate, diamonds, idempotencyKey }) {
      return (await q('INSERT INTO seller_recharges(seller_id,target_user_id,amount_bdt,diamonds_per_100,diamonds,idempotency_key) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [sellerId, targetUserId, String(amountBdt), String(rate), String(diamonds), idempotencyKey])).rows[0];
    },
    async creditUser({ userId, diamonds, refId, idempotencyKey, meta }) {
      await q('INSERT INTO wallets(user_id) VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
      const cur = BigInt((await q('SELECT diamonds FROM wallets WHERE user_id=$1 FOR UPDATE', [userId])).rows[0].diamonds);
      const after = cur + BigInt(diamonds);
      await q('UPDATE wallets SET diamonds=$2, updated_at=now() WHERE user_id=$1', [userId, String(after)]);
      await q(`INSERT INTO wallet_ledger(user_id,currency,delta,balance_after,kind,ref_type,ref_id,idempotency_key,meta) VALUES ($1,'diamonds',$2,$3,'seller_recharge','seller_recharge',$4,$5,$6::jsonb)`, [userId, String(diamonds), String(after), refId, idempotencyKey, JSON.stringify(meta || {})]);
    },
    async audit(actor, action, target, details) { await q('INSERT INTO audit_log(actor_id,action,target,details) VALUES ($1,$2,$3,$4::jsonb)', [actor, action, target == null ? null : String(target), JSON.stringify(details || {})]); }
  };
}
const rows = async (sql, p) => (await getPool().query(sql, p)).rows;
module.exports = {
  tx: (fn) => withTx((c) => fn(api(c))),
  async findSellerByUserId(userId) { return (await rows(SEL + ' WHERE s.user_id=$1', [userId]))[0] || null; },
  async getSellerById(id) { return (await rows(SEL + ' WHERE s.id=$1', [id]))[0] || null; },
  async listSellers() { return rows(SEL + ' WHERE s.seller_code IS NOT NULL ORDER BY s.is_official DESC, s.id DESC LIMIT 500'); },
  async listPublicSellers() { return rows(`SELECT s.id, s.seller_code, s.display_name, s.whatsapp_number, s.is_official, s.status, u.id AS user_id, u.public_id AS user_public_id, u.photo_url, u.hide_online_status FROM seller_accounts s JOIN users u ON u.id=s.user_id WHERE s.seller_code IS NOT NULL AND s.status='active' ORDER BY s.is_official DESC, s.id DESC LIMIT 200`); },
  async sellerLedger(sellerId, limit) { return rows('SELECT id, delta::text, balance_after::text, kind, ref_id, note, created_at FROM seller_ledger WHERE seller_id=$1 ORDER BY id DESC LIMIT $2', [sellerId, limit]); },
  async listRecharges(sellerId, limit, beforeId) {
    return rows(`SELECT r.id, u.public_id AS target_public_id, u.display_name AS target_name, r.amount_bdt::text, r.diamonds::text, r.diamonds_per_100::text, r.created_at FROM seller_recharges r JOIN users u ON u.id=r.target_user_id WHERE r.seller_id=$1 AND ($3::bigint IS NULL OR r.id < $3) ORDER BY r.id DESC LIMIT $2`, [sellerId, limit, beforeId || null]);
  },
  // Per-user totals (the PDF/CSV report) + grand total. from/to are ISO dates (optional).
  async rechargeReport(sellerId, { from, to } = {}) {
    const p = [sellerId, from || null, to || null];
    const where = 'r.seller_id=$1 AND ($2::timestamptz IS NULL OR r.created_at >= $2) AND ($3::timestamptz IS NULL OR r.created_at < $3)';
    const perUser = await rows(`SELECT u.public_id AS user_public_id, u.display_name AS user_name, count(*)::int AS recharges, sum(r.amount_bdt)::text AS total_bdt, sum(r.diamonds)::text AS total_diamonds, max(r.created_at) AS last_at FROM seller_recharges r JOIN users u ON u.id=r.target_user_id WHERE ${where} GROUP BY u.public_id, u.display_name ORDER BY sum(r.diamonds) DESC`, p);
    const tot = (await rows(`SELECT count(*)::int AS recharges, COALESCE(sum(r.amount_bdt),0)::text AS total_bdt, COALESCE(sum(r.diamonds),0)::text AS total_diamonds FROM seller_recharges r WHERE ${where}`, p))[0];
    const detail = await rows(`SELECT r.id, u.public_id AS target_public_id, r.amount_bdt::text, r.diamonds::text, r.created_at FROM seller_recharges r JOIN users u ON u.id=r.target_user_id WHERE ${where} ORDER BY r.id DESC LIMIT 5000`, p);
    return { perUser, totals: tot, detail };
  }
};
