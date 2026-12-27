'use strict';

const FRAME_DEF_SQL = 'SELECT id, name, kind, asset_path, diamond_price, duration_days, is_active, fit_size, fit_cx, fit_cy, native_px, deleted_at FROM frames_catalog';
const frameDef = (r) => r && ({ id: r.id, name: r.name, kind: r.kind, asset: r.asset_path, price: Number(r.diamond_price), days: r.duration_days == null ? null : Number(r.duration_days), active: !!r.is_active && !r.deleted_at,
  fit: { size: Number(r.fit_size), cx: Number(r.fit_cx), cy: Number(r.fit_cy), native: Number(r.native_px) } });
// PostgreSQL wallet store. UNVERIFIED in the build sandbox (no Postgres) — run tests/integration on a real DB.
const { getPool, withTx } = require('../db');
const { vehicleOps } = require('../vehicles/pgVehicleStore');

function txApi(c) {
  return {
    ...vehicleOps(c),                      // vehicle purchase runs inside the same transaction as the Diamond debit
    async lockWallets(ids) {
      const sorted = [...new Set((ids || []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))]
        .sort((a, b) => a - b); // one ascending lock order for every wallet set
      if (!sorted.length) return {};

      // Insert missing rows in one ordered statement. This avoids N round trips and
      // gives concurrent new-wallet transactions the same ascending creation order.
      await c.query(`
        INSERT INTO wallets(user_id)
        SELECT id
        FROM unnest($1::bigint[]) WITH ORDINALITY AS u(id, ord)
        ORDER BY ord
        ON CONFLICT (user_id) DO NOTHING
      `, [sorted]);

      // Lock the whole set in one query. The join's ordinality is retained as an
      // explicit ascending row order, and FOR UPDATE locks in that result order.
      const r = await c.query(`
        SELECT w.user_id, w.diamonds, w.beans
        FROM unnest($1::bigint[]) WITH ORDINALITY AS u(id, ord)
        JOIN wallets w ON w.user_id = u.id
        ORDER BY u.ord
        FOR UPDATE OF w
      `, [sorted]);

      const out = {};
      for (const row of r.rows) out[Number(row.user_id)] = { diamonds: Number(row.diamonds), beans: Number(row.beans) };
      return out;
    },
    async hasLedgerKey(userId, currency, key) { return (await c.query('SELECT 1 FROM wallet_ledger WHERE user_id=$1 AND currency=$2 AND idempotency_key=$3', [userId, currency, key])).rowCount > 0; },
    async hasLedgerKeys(pairs, currency) {
      if (!pairs.length) return [];
      const users = pairs.map((p) => p.userId), keys = pairs.map((p) => p.key);
      const r = await c.query(`SELECT user_id::text AS user_id, idempotency_key FROM wallet_ledger
        WHERE currency=$3 AND (user_id,idempotency_key) IN (SELECT * FROM unnest($1::bigint[],$2::text[]))`, [users, keys, currency]);
      return r.rows.map((x) => `${x.user_id}:${x.idempotency_key}`);
    },
    async applyDelta(o) {
      if (o.currency !== 'diamonds' && o.currency !== 'beans') throw new Error('bad currency'); // column name is whitelisted
      await c.query(`UPDATE wallets SET ${o.currency}=$2, updated_at=now() WHERE user_id=$1`, [o.userId, o.balanceAfter]);
      await c.query(`INSERT INTO wallet_ledger(user_id,currency,delta,balance_after,kind,ref_type,ref_id,idempotency_key,meta) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [o.userId, o.currency, o.delta, o.balanceAfter, o.kind, o.refType || null, o.refId || null, o.idempotencyKey || null, JSON.stringify(o.meta || {})]);
    },
    async getGift(id) { const r = await c.query('SELECT id, diamond_cost, bean_reward, (active AND deleted_at IS NULL) AS active FROM gifts_catalog WHERE id=$1', [id]); return r.rows[0] || null; },
    async getUser(id) { const r = await c.query('SELECT id, banned FROM users WHERE id=$1', [id]); return r.rows[0] || null; },
    async findGiftTx(senderId, key) { const r = await c.query('SELECT id, diamonds_spent FROM gift_transactions WHERE sender_id=$1 AND idempotency_key=$2', [senderId, key]); return r.rows[0] || null; },
    async insertGiftTx(o) {
      const r = await c.query(`INSERT INTO gift_transactions(gift_id,sender_id,receiver_id,room_id,quantity,diamonds_spent,beans_awarded,idempotency_key)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [o.giftId, o.senderId, o.receiverId, o.roomId, o.quantity, o.diamondsSpent, o.beansAwarded, o.idempotencyKey]);
      return r.rows[0].id;
    },
    async addStats(userId, gifted, received) {
      await c.query(`INSERT INTO user_stats(user_id, gifted, received) VALUES ($1,$2,$3)
        ON CONFLICT (user_id) DO UPDATE SET gifted = user_stats.gifted + EXCLUDED.gifted, received = user_stats.received + EXCLUDED.received`, [userId, gifted, received]);
    },
    async insertRocketOpening(o) { await c.query('INSERT INTO rocket_openings(room_id,opening_no,user_id,price,idempotency_key) VALUES ($1,$2,$3,$4,$5)', [o.roomId, o.openingNo, o.userId, o.price, o.key]); },
    async getKv(key) { const r = await c.query('SELECT value FROM game_state WHERE key=$1 FOR UPDATE', [key]); return r.rows[0] ? r.rows[0].value : null; },
    async lockKv(key) {
      await c.query("INSERT INTO game_state(key,value) VALUES ($1,'null'::jsonb) ON CONFLICT (key) DO NOTHING", [key]);
      const r = await c.query('SELECT value FROM game_state WHERE key=$1 FOR UPDATE', [key]);
      return r.rows[0] ? r.rows[0].value : null;
    },
    async getLedgerEntry(userId, currency, key) {
      const r = await c.query('SELECT delta FROM wallet_ledger WHERE user_id=$1 AND currency=$2 AND idempotency_key=$3', [userId, currency, key]);
      return r.rows[0] ? { delta: Number(r.rows[0].delta) } : null;
    },
    async setKv(key, value) { await c.query(`INSERT INTO game_state(key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, [key, JSON.stringify(value)]); },
    async countLedger(userId, kind, sinceIso) { return Number((await c.query('SELECT count(*) AS n FROM wallet_ledger WHERE user_id=$1 AND kind=$2 AND created_at >= $3', [userId, kind, sinceIso])).rows[0].n); },
    async insertLuckyBag(o) {
      const r = await c.query('INSERT INTO lucky_bags(room_id,sender_id,amount,slots,claimed,refunded) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [o.roomId, o.senderId, o.amount, o.slots, o.claims.length, o.refunded]);
      for (const cl of o.claims) await c.query('INSERT INTO lucky_bag_claims(bag_id,user_id,amount) VALUES ($1,$2,$3)', [r.rows[0].id, cl.userId, cl.amount]);
      return r.rows[0].id;
    },
    // Frame definition from the admin-managed catalog (price/duration are ALWAYS read here, never taken from the client). any=true also returns inactive/archived frames (equip an owned frame).
    async getFrameDef(id, any) { const r = await c.query(FRAME_DEF_SQL + ' WHERE id=$1' + (any ? '' : ' AND is_active AND deleted_at IS NULL'), [String(id)]); return frameDef(r.rows[0]); },
    async getFrameExpiry(userId, frameId) { const r = await c.query('SELECT expires_at FROM user_frames WHERE user_id=$1 AND frame_id=$2 FOR UPDATE', [userId, frameId]); return r.rows[0] ? new Date(r.rows[0].expires_at).getTime() : 0; },
    async setFrameExpiry(userId, frameId, ms) { await c.query(`INSERT INTO user_frames(user_id,frame_id,expires_at) VALUES ($1,$2,to_timestamp($3/1000.0)) ON CONFLICT (user_id,frame_id) DO UPDATE SET expires_at=EXCLUDED.expires_at`, [userId, frameId, ms]); },
    async setEquippedFrame(userId, frameId) { await c.query('UPDATE users SET equipped_frame=$2 WHERE id=$1', [userId, frameId]); },
    async insertFramePurchase(o) { await c.query(`INSERT INTO frame_purchase_events(user_id,frame_id,price_diamonds,purchased_at,expires_at,idempotency_key) VALUES ($1,$2,$3,to_timestamp($4/1000.0),to_timestamp($5/1000.0),$6) ON CONFLICT (user_id,idempotency_key) DO NOTHING`, [o.userId,o.frameId,o.price,o.purchasedAt,o.expiresAt,o.idempotencyKey]); },
    // ---- manual UPI recharge (inside the wallet transaction) ----
    async getRechargeForUpdate(ref) { return (await c.query('SELECT * FROM recharge_requests WHERE public_ref=$1 FOR UPDATE', [ref])).rows[0] || null; },
    async decideRecharge(id, o) { return (await c.query(`UPDATE recharge_requests SET status=$2, diamonds=$3, reviewed_by=$4, reviewed_at=now(), decision_note=$5 WHERE id=$1 AND status='pending' RETURNING *`, [id, o.status, o.diamonds == null ? null : o.diamonds, o.reviewerId, o.note || null])).rows[0] || null; },
    async audit(actorId, action, target, details) { await c.query('INSERT INTO audit_log(actor_id,action,target,details) VALUES ($1,$2,$3,$4)', [actorId, action, target, JSON.stringify(details)]); }
  };
}

module.exports = {
  tx: (fn) => withTx((c) => fn(txApi(c))),
  async getBalance(userId) {
    // Read first: a balance read must not write. In production (2026-12-20) this INSERT waited on an uncommitted wallet row until statement timeout.
    const read = () => getPool().query('SELECT diamonds, beans FROM wallets WHERE user_id=$1', [userId]);
    let r = await read();
    if (!r.rows.length) {
      await getPool().query('INSERT INTO wallets(user_id) VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
      r = await read();
    }
    return { diamonds: Number(r.rows[0].diamonds), beans: Number(r.rows[0].beans) };
  },
  // Plain (non-locking) read of game state for screens/polls.
  async getKv(key) { const r = await getPool().query('SELECT value FROM game_state WHERE key=$1', [key]); return r.rows[0] ? r.rows[0].value : null; },
  async history(userId, { limit, beforeId }) {
    return (await getPool().query(`SELECT id, currency, delta, balance_after, kind, meta, created_at FROM wallet_ledger WHERE user_id=$1 AND ($2::bigint IS NULL OR id < $2) ORDER BY id DESC LIMIT $3`, [userId, beforeId, limit])).rows;
  },
  async getStats(userId) { const r = await getPool().query('SELECT gifted, received FROM user_stats WHERE user_id=$1', [userId]); return r.rows[0] ? { gifted: Number(r.rows[0].gifted), received: Number(r.rows[0].received) } : { gifted: 0, received: 0 }; },
  async fruitWheelLeaderboard(startMs, endMs) {
    const r = await getPool().query(`SELECT l.user_id AS "userId", u.public_id AS "publicId", u.display_name AS name, u.photo_url AS "photoUrl",
        SUM(-l.delta)::bigint AS "totalBet"
      FROM wallet_ledger l JOIN users u ON u.id=l.user_id
      WHERE l.kind='fruitwheel_bet' AND l.created_at >= to_timestamp($1/1000.0) AND l.created_at < to_timestamp($2/1000.0)
      GROUP BY l.user_id,u.public_id,u.display_name,u.photo_url ORDER BY SUM(-l.delta) DESC, l.user_id ASC LIMIT 100`, [startMs, endMs]);
    return r.rows.map((x) => ({ ...x, userId: Number(x.userId), totalBet: Number(x.totalBet) }));
  },
  // Name + profile photo of the given users (round winners popup). Read-only.
  async fruitWheelUserCards(ids) {
    if (!ids || !ids.length) return [];
    const r = await getPool().query('SELECT id, public_id, display_name, photo_url FROM users WHERE id = ANY($1::bigint[])', [ids]);
    return r.rows.map((x) => ({ id: Number(x.id), public_id: x.public_id, display_name: x.display_name, photo_url: x.photo_url || null }));
  },
  async fruitWheelRecords(userId, scope = 'mine', limit = 100) {
    const sql = scope === 'others'
      ? `SELECT l.id, l.user_id AS "userId", u.public_id AS "publicId", u.display_name AS name, l.kind, l.delta, l.ref_id AS "roundId", l.meta->>'food' AS food, l.created_at AS at
         FROM wallet_ledger l JOIN users u ON u.id=l.user_id WHERE l.kind IN ('fruitwheel_bet','fruitwheel_win','fruitwheel_refund') ORDER BY l.id DESC LIMIT $1`
      : `SELECT id, user_id AS "userId", kind, delta, balance_after AS "balanceAfter", ref_id AS "roundId", meta->>'food' AS food, created_at AS at
         FROM wallet_ledger WHERE user_id=$1 AND kind IN ('fruitwheel_bet','fruitwheel_win','fruitwheel_refund') ORDER BY id DESC LIMIT $2`;
    const r = scope === 'others' ? await getPool().query(sql, [limit]) : await getPool().query(sql, [userId, limit]);
    return r.rows.map((x) => ({ ...x, id: String(x.id), userId: Number(x.userId), delta: Number(x.delta), balanceAfter: Number(x.balanceAfter), food: x.food === null ? null : Number(x.food), roundId: String(x.roundId || ''), at: x.at }));
  },
  // ---- Lucky777 / Classic Slot (kinds slot777_bet / slot777_win; the grid + win live in the bet row's meta) ----
  async slot777Leaderboard(startMs, endMs) {
    const r = await getPool().query(`SELECT l.user_id AS "userId", u.public_id AS "publicId", u.display_name AS name, u.photo_url AS "photoUrl", SUM(l.delta)::bigint AS "totalWin"
      FROM wallet_ledger l JOIN users u ON u.id=l.user_id
      WHERE l.kind='slot777_win' AND l.created_at >= to_timestamp($1/1000.0) AND l.created_at < to_timestamp($2/1000.0)
      GROUP BY l.user_id,u.public_id,u.display_name,u.photo_url ORDER BY SUM(l.delta) DESC, l.user_id ASC LIMIT 100`, [startMs, endMs]);
    return r.rows.map((x) => ({ ...x, userId: Number(x.userId), totalWin: Number(x.totalWin) }));
  },
  async slot777Records(userId, limit = 50) {
    const r = await getPool().query(`SELECT id, delta, balance_after, meta, created_at AS at FROM wallet_ledger WHERE user_id=$1 AND kind='slot777_bet' ORDER BY id DESC LIMIT $2`, [userId, limit]);
    return r.rows.map((x) => { const m = x.meta || {}; const bet = -Number(x.delta); const win = Number(m.win) || 0; const from = Number(x.balance_after) + bet; return { id: String(x.id), at: x.at, bet, win, from, to: from - bet + win, pat: m.pat || [] }; });
  },
  async slot777Stats(userId, dayStartMs) {
    const r = await getPool().query(`SELECT COALESCE(SUM(delta),0)::bigint AS total_won, COALESCE(SUM(CASE WHEN created_at >= to_timestamp($2/1000.0) THEN delta ELSE 0 END),0)::bigint AS today_won FROM wallet_ledger WHERE user_id=$1 AND kind='slot777_win'`, [userId, dayStartMs]);
    const x = r.rows[0] || {}; return { totalWon: Number(x.total_won) || 0, todayWon: Number(x.today_won) || 0 };
  },
  async slot777BetTotal() { const r = await getPool().query(`SELECT COALESCE(SUM(-delta),0)::bigint AS n FROM wallet_ledger WHERE kind='slot777_bet'`); return Number(r.rows[0].n) || 0; },
  async fruitWheelStats(userId) {
    const r = await getPool().query(`SELECT
      COALESCE(SUM(delta),0)::bigint AS total_won,
      COALESCE(SUM(CASE WHEN created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' THEN delta ELSE 0 END),0)::bigint AS today_won,
      COALESCE(SUM(CASE WHEN created_at >= now()-interval '7 days' THEN delta ELSE 0 END),0)::bigint AS week_won
      FROM wallet_ledger WHERE user_id=$1 AND kind='fruitwheel_win'`, [userId]);
    const x = r.rows[0] || {};
    return { totalWon: Number(x.total_won) || 0, todayWon: Number(x.today_won) || 0, weekWon: Number(x.week_won) || 0 };
  },
  async listFrames(userId) { const p=getPool(); await p.query('UPDATE users SET equipped_frame=NULL WHERE id=$1 AND equipped_frame IS NOT NULL AND NOT EXISTS (SELECT 1 FROM user_frames f WHERE f.user_id=$1 AND f.frame_id=users.equipped_frame AND f.expires_at>now())',[userId]); await p.query('DELETE FROM user_frames WHERE user_id=$1 AND expires_at<=now()',[userId]); const r = await p.query('SELECT f.frame_id, f.expires_at, (u.equipped_frame = f.frame_id) AS equipped FROM user_frames f JOIN users u ON u.id=f.user_id WHERE f.user_id=$1 AND f.expires_at > now()', [userId]); return r.rows.map((x) => ({ frameId: x.frame_id, expiresAt: x.expires_at, equipped: !!x.equipped })); },
  // Every user whose equipped frame is still valid on the SERVER clock. Public data (photo URLs are public); lets every client draw other users' frames.
  async activeFrames() { const r=await getPool().query(`SELECT u.public_id AS "publicId", u.photo_url AS "photoUrl", u.equipped_frame AS "frameId" FROM users u JOIN user_frames f ON f.user_id=u.id AND f.frame_id=u.equipped_frame AND f.expires_at>now() WHERE u.equipped_frame IS NOT NULL AND NOT COALESCE(u.banned,false) ORDER BY f.expires_at DESC LIMIT 1000`); return r.rows; },
  async profileFrame(publicId) { const r=await getPool().query(`SELECT f.frame_id AS "frameId", f.expires_at AS "expiresAt", (u.equipped_frame=f.frame_id AND f.expires_at>now()) AS equipped FROM users u LEFT JOIN user_frames f ON f.user_id=u.id AND f.expires_at>now() AND f.frame_id=u.equipped_frame WHERE u.public_id=$1`,[publicId]); const x=r.rows[0]; return x && x.frameId ? { frameId:x.frameId, expiresAt:x.expiresAt, equipped:!!x.equipped } : null; },
  async framePurchaseEvents(userId) { const r=await getPool().query(`SELECT frame_id AS "frameId", price_diamonds AS "priceDiamonds", purchased_at AS "purchasedAt", expires_at AS "expiresAt" FROM frame_purchase_events WHERE user_id=$1 ORDER BY purchased_at DESC LIMIT 20`,[userId]); return r.rows.map(x=>({ ...x, priceDiamonds:Number(x.priceDiamonds) })); },
  async luckyBagHistory(roomId, limit) { return (await getPool().query('SELECT b.id, b.amount, b.slots, b.claimed, b.refunded, b.created_at, u.public_id AS sender FROM lucky_bags b JOIN users u ON u.id=b.sender_id WHERE b.room_id=$1 ORDER BY b.created_at DESC LIMIT $2', [roomId, limit])).rows; },
  // Frame catalog for the shop (active only) or for rendering (all = also inactive/archived frames that someone may still wear).
  async listFrameCatalog({ all } = {}) { const r = await getPool().query(FRAME_DEF_SQL + (all ? '' : ' WHERE is_active AND deleted_at IS NULL') + ' ORDER BY created_at, id'); return r.rows.map(frameDef); },
  async listGifts() { return (await getPool().query('SELECT id, name, category, diamond_cost, bean_reward, is_custom, description, video_url, thumbnail_url, duration_ms, media_kind, svg_url FROM gifts_catalog WHERE active AND deleted_at IS NULL ORDER BY diamond_cost, id')).rows; },
  // One gift incl. its video (any state: a gift disabled a moment ago must still play for a transaction that was already charged).
  async giftInfo(id) { const r = await getPool().query('SELECT id, name, is_custom, video_url, thumbnail_url, duration_ms, media_kind, svg_url FROM gifts_catalog WHERE id=$1', [id]); return r.rows[0] || null; },
  // Completed gifts sent in a room (one row per receiver), newest first. Sender/receiver cards come from the users table, never from the client.
  async roomGifts(roomId, limit) {
    return (await getPool().query(`SELECT g.id::text AS id, g.gift_id, g.quantity, g.diamonds_spent, g.idempotency_key, g.created_at,
        s.public_id AS sender_public_id, s.display_name AS sender_name, s.photo_url AS sender_photo, s.level AS sender_level,
        r.public_id AS receiver_public_id, r.display_name AS receiver_name, r.photo_url AS receiver_photo, r.level AS receiver_level
      FROM gift_transactions g JOIN users s ON s.id=g.sender_id JOIN users r ON r.id=g.receiver_id
      WHERE g.room_id=$1 AND g.status='completed'
        AND NOT EXISTS (SELECT 1 FROM salary_periods sp WHERE sp.status='released' AND g.created_at>=sp.starts_at AND g.created_at<sp.ends_at) ORDER BY g.created_at DESC, g.id DESC LIMIT $2`, [roomId, limit])).rows;
  },
  // Per-gift contribution rows of the last 31 days (room contribution ranking: day / week / month). Newest first.
  // ---- manual UPI recharge (non-transactional reads / request creation) ----
  async createRecharge(o) {
    try {
      const r = await getPool().query(`INSERT INTO recharge_requests(public_ref,user_id,amount_inr,utr,utr_norm,idempotency_key) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [o.ref, o.userId, o.amountInr, o.utr, o.utrNorm, o.idempotencyKey || null]);
      return { row: r.rows[0], replayed: false };
    } catch (e) {
      if (e.code === '23505' && /uq_recharge_user_idem/.test(e.constraint || '')) { const x = await getPool().query('SELECT * FROM recharge_requests WHERE user_id=$1 AND idempotency_key=$2', [o.userId, o.idempotencyKey]); return { row: x.rows[0], replayed: true }; }
      if (e.code === '23505') { const err = new Error('duplicate_utr'); err.code = 'duplicate_utr'; throw err; }
      throw e;
    }
  },
  async countPendingRecharges(userId) { return Number((await getPool().query("SELECT count(*) n FROM recharge_requests WHERE user_id=$1 AND status='pending'", [userId])).rows[0].n); },
  async getRecharge(ref) { return (await getPool().query('SELECT * FROM recharge_requests WHERE public_ref=$1', [ref])).rows[0] || null; },
  async setRechargeProof(ref, userId, name) { return (await getPool().query("UPDATE recharge_requests SET proof_name=$3 WHERE public_ref=$1 AND user_id=$2 AND status='pending' RETURNING *", [ref, userId, name])).rows[0] || null; },
  async listRecharges({ userId = null, status = null, limit = 50, beforeId = null } = {}) {
    return (await getPool().query(`SELECT r.*, u.public_id AS user_public_id FROM recharge_requests r JOIN users u ON u.id=r.user_id WHERE ($1::bigint IS NULL OR r.user_id=$1) AND ($2::text IS NULL OR r.status=$2) AND ($3::bigint IS NULL OR r.id<$3) ORDER BY r.id DESC LIMIT $4`, [userId, status, beforeId, limit])).rows;
  },
  // Reconciliation: approved requests without exactly one matching ledger credit, and recharge credits without an approved request.
  async reconcileRecharges() {
    const a = await getPool().query(`SELECT r.public_ref, r.diamonds, l.delta AS ledger_delta FROM recharge_requests r LEFT JOIN wallet_ledger l ON l.user_id=r.user_id AND l.currency='diamonds' AND l.idempotency_key='recharge:'||r.id WHERE r.status='approved' AND (l.id IS NULL OR l.delta<>r.diamonds)`);
    const b = await getPool().query(`SELECT l.id AS ledger_id, l.user_id, l.delta FROM wallet_ledger l WHERE l.kind='recharge' AND NOT EXISTS (SELECT 1 FROM recharge_requests r WHERE r.status='approved' AND 'recharge:'||r.id=l.idempotency_key AND r.user_id=l.user_id)`);
    const t = await getPool().query(`SELECT COALESCE(sum(amount_inr),0)::bigint inr, COALESCE(sum(diamonds),0)::bigint diamonds, count(*)::int n FROM recharge_requests WHERE status='approved'`);
    return { approvedCount: t.rows[0].n, approvedInr: Number(t.rows[0].inr), approvedDiamonds: Number(t.rows[0].diamonds), approvedWithoutCorrectCredit: a.rows, creditsWithoutApproval: b.rows, ok: !a.rowCount && !b.rowCount };
  },
  // Room total of gifts whose salary week is not yet released. Rows are never deleted.
  async roomGiftTotal(roomId) {
    return Number((await getPool().query(`SELECT COALESCE(sum(g.diamonds_spent),0) AS n FROM gift_transactions g WHERE g.room_id=$1 AND g.status='completed' AND NOT EXISTS (SELECT 1 FROM salary_periods sp WHERE sp.status='released' AND g.created_at>=sp.starts_at AND g.created_at<sp.ends_at)`, [roomId])).rows[0].n);
  },
  // Per sender per day since the start of this month (or week, if it began earlier), so nothing is cut off before month end.
  async roomContrib(roomId, limit) {
    return (await getPool().query(`SELECT s.display_name AS sender_name, s.public_id AS sender_public_id, s.photo_url AS sender_photo, sum(g.diamonds_spent) AS diamonds_spent, max(g.created_at) AS created_at
      FROM gift_transactions g JOIN users s ON s.id=g.sender_id WHERE g.room_id=$1 AND g.status='completed'
      AND g.created_at >= LEAST(date_trunc('month', now() AT TIME ZONE $3), date_trunc('week', now() AT TIME ZONE $3)) AT TIME ZONE $3
      GROUP BY s.id, (g.created_at AT TIME ZONE $3)::date ORDER BY created_at DESC LIMIT $2`, [roomId, limit, process.env.RANKING_TIMEZONE || 'UTC'])).rows;
  },
  async giftHistory(userId, direction, limit) {
    const col = direction === 'sent' ? 'sender_id' : 'receiver_id';
    return (await getPool().query(`SELECT g.id, g.gift_id, g.quantity, g.diamonds_spent, g.beans_awarded, g.status, g.created_at, s.public_id AS sender, r.public_id AS receiver
      FROM gift_transactions g JOIN users s ON s.id=g.sender_id JOIN users r ON r.id=g.receiver_id WHERE g.${col}=$1 ORDER BY g.created_at DESC LIMIT $2`, [userId, limit])).rows;
  }
};
