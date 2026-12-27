'use strict';
// In-memory wallet store with the same contract as pgWalletStore. tx() is serialized (like row locks) and rolls back on error.
function createMemoryWalletStore({ users = [], gifts = [] } = {}) {
  let st = { wallets: new Map(), ledger: [], giftTx: [], audit: [], seq: 1, stats: new Map(), kv: new Map(), frames: new Map(), equipped: new Map(), bags: [], recharges: [] };
  st.users = new Map(users.map((u) => [u.id, u]));   // full user objects: roomGifts joins sender/receiver cards from them
  st.gifts = new Map(gifts.map((g) => [g.id, g]));
  let chain = Promise.resolve();
  const clone = () => ({ stats: new Map([...st.stats].map(([k, v]) => [k, { ...v }])), kv: new Map([...st.kv].map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])), frames: new Map(st.frames), equipped: new Map(st.equipped), bags: st.bags.map((b) => ({ ...b })), wallets: new Map([...st.wallets].map(([k, v]) => [k, { ...v }])), ledger: st.ledger.map((x) => ({ ...x })), giftTx: st.giftTx.map((x) => ({ ...x })), audit: [...st.audit], seq: st.seq, users: st.users, gifts: st.gifts, recharges: st.recharges.map((x) => ({ ...x })) });
  const api = () => ({
    async lockWallets(ids) { const out = {}; for (const id of [...new Set(ids.map(Number))].sort((a, b) => a - b)) { if (!st.wallets.has(id)) st.wallets.set(id, { diamonds: 0, beans: 0 }); const w = st.wallets.get(id); out[id] = { diamonds: w.diamonds, beans: w.beans }; } return out; },
    async hasLedgerKey(u, c, k) { return st.ledger.some((l) => l.user_id === u && l.currency === c && l.idempotency_key === k); },
    async hasLedgerKeys(pairs, c) { return pairs.filter((p) => st.ledger.some((l) => l.user_id === p.userId && l.currency === c && l.idempotency_key === p.key)).map((p) => `${p.userId}:${p.key}`); },
    async getLedgerEntry(u, c, k) { const l = st.ledger.find((x) => x.user_id === u && x.currency === c && x.idempotency_key === k); return l ? { delta: l.delta } : null; },
    async applyDelta(o) { st.wallets.get(o.userId)[o.currency] = o.balanceAfter; st.ledger.push({ id: st.seq++, user_id: o.userId, currency: o.currency, delta: o.delta, balance_after: o.balanceAfter, kind: o.kind, ref_id: o.refId || null, idempotency_key: o.idempotencyKey || null, meta: o.meta || {}, created_at: new Date() }); },
    async getGift(id) { return st.gifts.get(id) || null; },
    async getUser(id) { return st.users.get(id) || null; },
    async findGiftTx(s, k) { return st.giftTx.find((g) => g.sender_id === s && g.idempotency_key === k) || null; },
    async insertGiftTx(o) { const id = 'gtx' + st.seq++; st.giftTx.push({ id, gift_id: o.giftId, sender_id: o.senderId, receiver_id: o.receiverId, room_id: o.roomId, quantity: o.quantity, diamonds_spent: o.diamondsSpent, beans_awarded: o.beansAwarded, idempotency_key: o.idempotencyKey, created_at: new Date() }); return id; },
    async addStats(u, g, r) { const o = st.stats.get(u) || { gifted: 0, received: 0 }; st.stats.set(u, { gifted: o.gifted + g, received: o.received + r }); },
    async getKv(k) { return st.kv.has(k) ? JSON.parse(JSON.stringify(st.kv.get(k))) : null; },
    async lockKv(k) { return st.kv.has(k) ? JSON.parse(JSON.stringify(st.kv.get(k))) : null; },
    async setKv(k, v) { st.kv.set(k, JSON.parse(JSON.stringify(v))); },
    async countLedger(u, kind, sinceIso) { return st.ledger.filter((l) => l.user_id === u && l.kind === kind && l.created_at >= new Date(sinceIso)).length; },
    async insertLuckyBag(o) { const id = 'bag' + st.seq++; st.bags.push({ id, ...o }); return id; },
    async getFrameExpiry(u, f) { return st.frames.get(u + ':' + f) || 0; },
    async setFrameExpiry(u, f, ms) { st.frames.set(u + ':' + f, ms); },
    async setEquippedFrame(u, f) { st.equipped.set(u, f); },
    async getRechargeForUpdate(ref) { const r = st.recharges.find((x) => x.public_ref === ref); return r ? { ...r } : null; },
    async decideRecharge(id, o) { const r = st.recharges.find((x) => x.id === id && x.status === 'pending'); if (!r) return null; Object.assign(r, { status: o.status, diamonds: o.diamonds == null ? null : o.diamonds, reviewed_by: o.reviewerId, reviewed_at: new Date(), decision_note: o.note || null }); return { ...r }; },
    async audit(a, action, target, details) { st.audit.push({ actor_id: a, action, target, details }); }
  });
  return {
    _state: () => st,
    seed(userId, w) { st.wallets.set(userId, { diamonds: 0, beans: 0, ...w }); },
    tx(fn) {
      const run = chain.then(async () => { const snap = clone(); try { return await fn(api()); } catch (e) { st = snap; throw e; } });
      chain = run.catch(() => {}); return run;
    },
    async createRecharge(o) {
      if (o.idempotencyKey) { const ex = st.recharges.find((x) => x.user_id === o.userId && x.idempotency_key === o.idempotencyKey); if (ex) return { row: { ...ex }, replayed: true }; }
      if (st.recharges.some((x) => x.utr_norm === o.utrNorm && ['pending', 'approved'].includes(x.status))) { const e = new Error('duplicate_utr'); e.code = 'duplicate_utr'; throw e; }
      const row = { id: st.seq++, public_ref: o.ref, user_id: o.userId, amount_inr: o.amountInr, utr: o.utr, utr_norm: o.utrNorm, proof_name: null, status: 'pending', diamonds: null, reviewed_by: null, reviewed_at: null, decision_note: null, idempotency_key: o.idempotencyKey || null, created_at: new Date() };
      st.recharges.push(row); return { row: { ...row }, replayed: false };
    },
    async countPendingRecharges(u) { return st.recharges.filter((x) => x.user_id === u && x.status === 'pending').length; },
    async getRecharge(ref) { const r = st.recharges.find((x) => x.public_ref === ref); return r ? { ...r } : null; },
    async setRechargeProof(ref, u, name) { const r = st.recharges.find((x) => x.public_ref === ref && x.user_id === u && x.status === 'pending'); if (!r) return null; r.proof_name = name; return { ...r }; },
    async listRecharges({ userId = null, status = null, limit = 50 } = {}) { return st.recharges.filter((x) => (userId == null || x.user_id === userId) && (!status || x.status === status)).sort((a, b) => b.id - a.id).slice(0, limit).map((x) => ({ ...x, user_public_id: String((st.users.get(x.user_id) || {}).public_id || x.user_id) })); },
    async reconcileRecharges() {
      const bad = []; const orphan = [];
      for (const r of st.recharges.filter((x) => x.status === 'approved')) { const l = st.ledger.find((x) => x.user_id === r.user_id && x.currency === 'diamonds' && x.idempotency_key === 'recharge:' + r.id); if (!l || l.delta !== r.diamonds) bad.push({ public_ref: r.public_ref, diamonds: r.diamonds, ledger_delta: l ? l.delta : null }); }
      for (const l of st.ledger.filter((x) => x.kind === 'recharge')) if (!st.recharges.some((r) => r.status === 'approved' && 'recharge:' + r.id === l.idempotency_key && r.user_id === l.user_id)) orphan.push({ ledger_id: l.id, user_id: l.user_id, delta: l.delta });
      return { approvedWithoutCorrectCredit: bad, creditsWithoutApproval: orphan, ok: !bad.length && !orphan.length };
    },
    async getBalance(u) { const w = st.wallets.get(u) || { diamonds: 0, beans: 0 }; return { ...w }; },
    async history(u, { limit, beforeId }) { return st.ledger.filter((l) => l.user_id === u && (!beforeId || l.id < beforeId)).sort((a, b) => b.id - a.id).slice(0, limit); },
    async getStats(u) { return { ...(st.stats.get(u) || { gifted: 0, received: 0 }) }; },
    async fruitWheelLeaderboard(startMs, endMs) {
      const totals = new Map();
      for (const l of st.ledger) if (l.kind === 'fruitwheel_bet' && l.created_at >= new Date(startMs) && l.created_at < new Date(endMs)) totals.set(l.user_id, (totals.get(l.user_id) || 0) - l.delta);
      return [...totals].map(([userId, totalBet]) => { const u = st.users.get(userId) || {}; return { userId, publicId: u.public_id || String(userId), name: u.display_name || 'Player', photoUrl: u.photo_url || null, totalBet }; }).sort((a,b) => b.totalBet-a.totalBet).slice(0,100);
    },
    async fruitWheelUserCards(ids) { return (ids || []).map((id) => st.users.get(id)).filter(Boolean).map((u) => ({ id: u.id, public_id: u.public_id, display_name: u.display_name, photo_url: u.photo_url || null })); },
    async fruitWheelRecords(userId, scope = 'mine', limit = 100) {
      return st.ledger.filter((l) => ['fruitwheel_bet','fruitwheel_win','fruitwheel_refund'].includes(l.kind) && (scope === 'others' || l.user_id === userId)).sort((a,b) => b.id-a.id).slice(0,limit).map((l) => { const u = st.users.get(l.user_id) || {}; return { id: String(l.id), userId: l.user_id, publicId: u.public_id || String(l.user_id), name: u.display_name || 'Player', kind: l.kind, delta: l.delta, balanceAfter: l.balance_after, roundId: String(l.ref_id || ''), food: l.meta && Number.isInteger(l.meta.food) ? l.meta.food : null, at: l.created_at }; });
    },
    async slot777Leaderboard(startMs, endMs) {
      const totals = new Map();
      for (const l of st.ledger) if (l.kind === 'slot777_win' && l.created_at >= new Date(startMs) && l.created_at < new Date(endMs)) totals.set(l.user_id, (totals.get(l.user_id) || 0) + l.delta);
      return [...totals].map(([userId, totalWin]) => { const u = st.users.get(userId) || {}; return { userId, publicId: u.public_id || String(userId), name: u.display_name || 'Player', photoUrl: u.photo_url || null, totalWin }; }).sort((a, b) => b.totalWin - a.totalWin || a.userId - b.userId).slice(0, 100);
    },
    async slot777Records(userId, limit = 50) {
      return st.ledger.filter((l) => l.user_id === userId && l.kind === 'slot777_bet').sort((a, b) => b.id - a.id).slice(0, limit).map((l) => { const bet = -l.delta, win = Number(l.meta.win) || 0, from = l.balance_after + bet; return { id: String(l.id), at: l.created_at, bet, win, from, to: from - bet + win, pat: l.meta.pat || [] }; });
    },
    async slot777Stats(userId, dayStartMs) {
      const w = st.ledger.filter((l) => l.user_id === userId && l.kind === 'slot777_win');
      return { totalWon: w.reduce((n, l) => n + l.delta, 0), todayWon: w.filter((l) => l.created_at >= new Date(dayStartMs)).reduce((n, l) => n + l.delta, 0) };
    },
    async slot777BetTotal() { return st.ledger.filter((l) => l.kind === 'slot777_bet').reduce((n, l) => n - l.delta, 0); },
    async fruitWheelStats(userId) {
      const wins = st.ledger.filter((l) => l.user_id === userId && l.kind === 'fruitwheel_win');
      const today = new Date(); today.setUTCHours(0,0,0,0);
      return { totalWon: wins.reduce((n,l)=>n+l.delta,0), todayWon: wins.filter(l=>l.created_at>=today).reduce((n,l)=>n+l.delta,0), weekWon: wins.filter(l=>l.created_at>=new Date(Date.now()-7*86400000)).reduce((n,l)=>n+l.delta,0) };
    },
    async activeFrames(nowMs = Date.now()) { return [...st.equipped].filter(([u, f]) => f && (st.frames.get(u + ':' + f) || 0) > nowMs).map(([u, f]) => ({ publicId: String(u), photoUrl: null, frameId: f })); },
    async listFrames(u) { return [...st.frames].filter(([k]) => k.startsWith(u + ':')).map(([k, v]) => ({ frameId: k.split(':')[1], expiresAt: new Date(v), equipped: st.equipped.get(u) === k.split(':')[1] })); },
    async luckyBagHistory(roomId, limit) { return st.bags.filter((b) => b.roomId === roomId).slice(-limit).reverse(); },
    async listGifts() { return [...st.gifts.values()].filter((g) => g.active && !g.deleted_at); },
    async giftInfo(id) { return st.gifts.get(id) || null; },
    async roomGifts(roomId, limit) {
      const card = (id, p) => { const x = st.users.get(id) || {}; return { [p + '_public_id']: x.public_id, [p + '_name']: x.display_name, [p + '_photo']: x.photo_url || null, [p + '_level']: x.level }; };
      return st.giftTx.filter((g) => g.room_id === roomId).slice(-limit).reverse().map((g) => ({ id: g.id, gift_id: g.gift_id, quantity: g.quantity, diamonds_spent: g.diamonds_spent, idempotency_key: g.idempotency_key, created_at: g.created_at, ...card(g.sender_id, 'sender'), ...card(g.receiver_id, 'receiver') }));
    },
    async roomContrib(roomId, limit) {
      return st.giftTx.filter((g) => g.room_id === roomId).slice(-limit).reverse().map((g) => { const x = st.users.get(g.sender_id) || {}; return { sender_name: x.display_name, sender_public_id: x.public_id, sender_photo: x.photo_url || null, diamonds_spent: g.diamonds_spent, created_at: g.created_at }; });
    },
    async giftHistory(u, dir, limit) { const k = dir === 'sent' ? 'sender_id' : 'receiver_id'; return st.giftTx.filter((g) => g[k] === u).slice(-limit).reverse(); }
  };
}
module.exports = { createMemoryWalletStore };
