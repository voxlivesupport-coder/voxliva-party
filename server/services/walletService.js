'use strict';
// Server-authoritative wallet + gifts. All persistence through an injected store whose tx(fn) is atomic
// and serializes access to wallet rows (Postgres: SELECT ... FOR UPDATE; tests: async mutex).
const rules = require('./walletRules');
const { WalletError } = rules;

function createWalletService({ store }) {
  const apply = async (t, st, o) => {
    const idempotencyKey = rules.validateIdempotencyKey(o && o.idempotencyKey);
    const cur = st[o.userId][o.currency];
    if (cur === undefined) throw new WalletError('bad_currency', 'Unknown currency');
    const next = cur + o.delta;
    if (next < 0) throw new WalletError('insufficient_balance', 'Insufficient balance', 402);
    await t.applyDelta({ ...o, idempotencyKey, balanceAfter: next });
    st[o.userId][o.currency] = next;
  };

  return {
    getBalance: (userId) => store.getBalance(userId),
    history: (userId, q = {}) => store.history(userId, { limit: Math.min(Math.max(parseInt(q.limit, 10) || 50, 1), 100), beforeId: q.beforeId ? Number(q.beforeId) : null }),
    listGifts: () => store.listGifts(),
    giftInfo: (id) => (typeof store.giftInfo === 'function' ? store.giftInfo(String(id)) : null),
    getStats: (userId) => store.getStats(userId),

    // Generic atomic section for game features: wallets locked, `apply` enforces balance rules + ledger.
    withWallets: (userIds, fn) => store.tx(async (t) => { const st = await t.lockWallets(userIds); return fn({ t, st, apply: (o) => apply(t, st, o) }); }),

    // 7-day sign-in (rewards are paid in DIAMONDS). One claim per UTC day, rewards from the HTML table. The wallet row lock serialises concurrent taps.
    async checkinState(userId, now = Date.now()) {
      const cur = (await store.tx((t) => t.getKv('checkin:' + userId))) || { streak: 0, lastDay: null };
      const today = rules.utcDay(now);
      return { streak: cur.streak, lastDay: cur.lastDay, today, canClaim: cur.streak < 7 && cur.lastDay !== today, rewards: [...rules.CHECKIN_REWARDS] };
    },
    async dailyCheckin(userId, now = Date.now()) {
      const day = rules.utcDay(now);
      return store.tx(async (t) => {
        const st = await t.lockWallets([userId]);
        const cur = (await t.getKv('checkin:' + userId)) || { streak: 0, lastDay: null };
        if (cur.streak >= 7) throw new WalletError('checkin_complete', 'All signed in', 409);
        if (cur.lastDay === day) throw new WalletError('already_checked_in', 'Come back tomorrow', 409);
        const reward = rules.CHECKIN_REWARDS[cur.streak];
        if (reward > 0) await apply(t, st, { userId, currency: 'diamonds', delta: reward, kind: 'daily_checkin', refType: 'checkin', refId: String(cur.streak + 1), idempotencyKey: `checkin:${userId}:${day}`, meta: { day: cur.streak + 1 } });
        await t.setKv('checkin:' + userId, { streak: cur.streak + 1, lastDay: day });
        return { streak: cur.streak + 1, lastDay: day, reward, balance: { ...st[userId] } };
      });
    },

    // Beans -> Diamonds. Replaying the same idempotencyKey returns the original outcome without a second charge.
    async exchangeBeans(userId, beans, idempotencyKey) {
      const key = rules.validateIdempotencyKey(idempotencyKey);
      const ex = rules.exchangeFor(beans);
      return store.tx(async (t) => {
        const st = await t.lockWallets([userId]);
        if (await t.hasLedgerKey(userId, 'beans', key)) return { replayed: true, balance: { ...st[userId] } };
        await apply(t, st, { userId, currency: 'beans', delta: -ex.beans, kind: 'exchange_out', idempotencyKey: key, meta: { diamonds: ex.diamonds } });
        await apply(t, st, { userId, currency: 'diamonds', delta: ex.diamonds, kind: 'exchange_in', idempotencyKey: key, meta: { beans: ex.beans } });
        return { replayed: false, balance: { ...st[userId] } };
      });
    },

    // One atomic charge for 1..n receivers. Sender pays diamonds, each receiver earns beans.
    async sendGift({ senderId, receiverIds, giftId, quantity, roomId = null, idempotencyKey, hooks = [] }) {
      const key = rules.validateIdempotencyKey(idempotencyKey);
      const qty = rules.validateQuantity(quantity);
      const targets = [...new Set(receiverIds.map(Number))];
      if (!targets.length) throw new WalletError('no_receivers', 'No one to send the gift to');
      if (targets.length > 8) throw new WalletError('too_many_receivers', 'Too many receivers');
      return store.tx(async (t) => {
        const gift = await t.getGift(giftId);
        if (!gift || !gift.active) throw new WalletError('gift_not_found', 'Gift not available', 404);
        for (const id of targets) { const u = await t.getUser(id); if (!u || u.banned) throw new WalletError('receiver_invalid', 'Receiver not available', 404); }
        const st = await t.lockWallets([senderId, ...targets]);
        const rk = (id) => `${key}#${id}`;
        // Replay = the sender's diamonds ledger already holds this key. (Not decided by the receiver list: an "everyone" gift retried
        // after the seats changed has a different receiver set but is still the SAME gift and must never be charged twice.)
        if (await t.hasLedgerKey(senderId, 'diamonds', key)) return { replayed: true, senderBalance: { ...st[senderId] } };
        // The price shown in the UI (price x qty) is charged ONCE; with several receivers it is split between them.
        const total = rules.giftTotal(gift.diamond_cost, qty);
        const beanTotal = Number(gift.bean_reward) > 0 ? rules.giftTotal(gift.bean_reward, qty) : 0;
        const dShares = rules.splitEvenly(total, targets.length); const bShares = rules.splitEvenly(beanTotal, targets.length);
        await apply(t, st, { userId: senderId, currency: 'diamonds', delta: -total, kind: 'gift_sent', refType: 'gift', refId: giftId, idempotencyKey: key, meta: { receivers: targets.length, quantity: qty } });
        const txIds = []; const shares = [];
        for (let i = 0; i < targets.length; i++) {
          const id = targets[i];
          const txId = await t.insertGiftTx({ giftId, senderId, receiverId: id, roomId, quantity: qty, diamondsSpent: dShares[i], beansAwarded: bShares[i], idempotencyKey: rk(id) });
          txIds.push(txId); shares.push({ userId: id, diamonds: dShares[i] });
          if (bShares[i] > 0) await apply(t, st, { userId: id, currency: 'beans', delta: bShares[i], kind: 'gift_received', refType: 'gift_tx', refId: String(txId), idempotencyKey: `gift-receive:${txId}` });
          await t.addStats(id, 0, dShares[i]);
        }
        await t.addStats(senderId, total, 0);
        // Hooks (rocket bar, ...) run inside the SAME transaction so a failure rolls back the gift too.
        const extra = [];
        for (const hook of hooks) extra.push(await hook({ t, st, apply: (o) => apply(t, st, o), totalDiamonds: total, receiverIds: targets, senderId, roomId }));
        return { replayed: false, transactionIds: txIds, diamondsSpent: total, shares, senderBalance: { ...st[senderId] }, extra };
      });
    },

    // Completed gifts of a room (newest first) - lets a late joiner / reconnecting client rebuild the gift lines from the database.
    async roomContrib(roomId, limit = 2000) { return typeof store.roomContrib === 'function' ? store.roomContrib(roomId, Math.min(Math.max(parseInt(limit, 10) || 2000, 1), 5000)) : []; },
    async roomGiftTotal(roomId) { return typeof store.roomGiftTotal === 'function' ? store.roomGiftTotal(roomId) : undefined; },
    async roomGifts(roomId, limit = 60) { return typeof store.roomGifts === 'function' ? store.roomGifts(roomId, Math.min(Math.max(parseInt(limit, 10) || 60, 1), 200)) : []; },

    async giftHistory(userId, { direction = 'received', limit = 30 } = {}) {
      return store.giftHistory(userId, direction === 'sent' ? 'sent' : 'received', Math.min(Math.max(parseInt(limit, 10) || 30, 1), 100));
    },

    // Admin credit/debit with mandatory reason and audit record.
    // An optional idempotencyKey makes a double submit (double click, retry after a timeout) apply exactly once.
    async adminAdjust({ adminId, userId, currency, delta, reason, idempotencyKey }) {
      if (!['diamonds', 'beans'].includes(currency)) throw new WalletError('bad_currency', 'Unknown currency');
      if (!reason || String(reason).trim().length < 3) throw new WalletError('reason_required', 'Reason is required');
      const d = Number(delta);
      if (!Number.isSafeInteger(d) || d === 0 || Math.abs(d) > 1e12) throw new WalletError('bad_amount', 'Delta must be a non-zero integer');
      const key = rules.validateIdempotencyKey(idempotencyKey);
      return store.tx(async (t) => {
        const st = await t.lockWallets([userId]);
        if (await t.hasLedgerKey(userId, currency, key)) return { replayed: true, balance: { ...st[userId] } };
        await apply(t, st, { userId, currency, delta: d, kind: 'admin_adjust', idempotencyKey: key || undefined, meta: { adminId, reason: String(reason).slice(0, 200) } });
        await t.audit(adminId, 'wallet.adjust', String(userId), { currency, delta: d, reason: String(reason).slice(0, 200) });
        return { replayed: false, balance: { ...st[userId] } };
      });
    }
  };
}
module.exports = { createWalletService };
