'use strict';
// Gifts a user received, for the profile page (read only; the ledger is never changed here).
async function receivedGifts(pool, publicId) {
  const u = (await pool.query('SELECT id FROM users WHERE public_id=$1', [String(publicId)])).rows[0];
  if (!u) return null;
  const items = (await pool.query(`SELECT t.gift_id, g.name, g.thumbnail_url, t.quantity, t.diamonds_spent, t.created_at, s.public_id AS sender_id, s.display_name AS sender_name
    FROM gift_transactions t JOIN gifts_catalog g ON g.id=t.gift_id JOIN users s ON s.id=t.sender_id WHERE t.receiver_id=$1 AND t.status='completed' ORDER BY t.created_at DESC LIMIT 50`, [u.id])).rows;
  const totals = (await pool.query(`SELECT COALESCE(SUM(quantity),0) AS count, COALESCE(SUM(diamonds_spent),0) AS diamonds FROM gift_transactions WHERE receiver_id=$1 AND status='completed'`, [u.id])).rows[0];
  return { totalCount: Number(totals.count), totalDiamonds: Number(totals.diamonds), items: items.map((r) => ({ giftId: r.gift_id, name: r.name, thumbnailUrl: r.thumbnail_url, quantity: r.quantity, diamonds: Number(r.diamonds_spent), senderId: r.sender_id, senderName: r.sender_name, receivedAt: r.created_at })) };
}
module.exports = { receivedGifts };
