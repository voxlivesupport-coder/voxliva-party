'use strict';
// Server-authoritative game/reward logic. All randomness comes from crypto (never from the client),
// every payout goes through the wallet ledger inside one atomic transaction.
const crypto = require('crypto');
const rules = require('../services/walletRules');
const { WalletError } = rules;

// ---- Values taken from VoxLiva-Clean-Fixed.html (embedded room) ----
const RED_PACKET = { min: 20, max: 120 };                                    // 20 + floor(rand*101)
const RACE = { bet: 10, payouts: [[0.95, 70], [0.8, 20], [0.5, 10]] };       // r>.95 ->70, >.8 ->20, >.5 ->10, else 0. EV = .05*70+.15*20+.30*10 = 9.5 on a bet of 10 (95% return). The old table (150/50/20) returned 21 = 210%.
const LUCKY_COINS = [60000, 150000, 210000, 300000];
const LUCKY_USERS = [10, 20, 30, 50];
const ROCKET = { target: 2000000, tiers: [10000, 20000, 30000] };
const ROCKET_PRICES = Object.freeze([5000000, 20000000]);
const FRAMES = Object.freeze({ golden_fire_swirl: { name: 'Golden Fire Swirl', days: 15, price: 500000, asset: '/assets/golden_fire_swirl_frame.svga' } });
const DAY_MS = 86400000;
const PERMANENT_MS = Date.UTC(9999, 11, 31);   // user_frames.expires_at sentinel for a frame that never expires
// A frame definition: from the admin-managed catalog (PostgreSQL) when the store has one, otherwise the built-in constant (unit tests / memory store).
const builtin = (id) => (FRAMES[id] ? { id, name: FRAMES[id].name, kind: 'svga', asset: FRAMES[id].asset, price: FRAMES[id].price, days: FRAMES[id].days, active: true, fit: { size: 2.22, cx: 0.5, cy: 0.479, native: 413 } } : null);
const defOf = async (t, id, any) => (typeof t.getFrameDef === 'function' ? t.getFrameDef(String(id), any) : builtin(id));

const defaultRng = { int: (n) => crypto.randomInt(0, n), float: () => crypto.randomInt(0, 2 ** 30) / 2 ** 30 };
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const startOfUtcDay = (ms) => utcDay(ms) + 'T00:00:00.000Z';

// Expected return per diamond bet (diagnostic; HTML table gives 2.1 = 210%, see docs/GAMES.md).
function racingExpectedReturn(payouts = RACE.payouts, bet = RACE.bet) {
  const edges = [1, ...payouts.map((p) => p[0]), 0]; let ev = 0;
  payouts.forEach((p, i) => { ev += (edges[i] - p[0]) * p[1]; });
  return ev / bet;
}
function raceWin(r, payouts = RACE.payouts) { for (const [above, win] of payouts) if (r > above) return win; return 0; }

// Port of lbShares(): random weights, each >=1, remainder to the largest share so the total is exact.
function luckyShares(amount, n, rng) {
  const w = []; let s = 0;
  for (let i = 0; i < n; i++) { const x = 0.25 + rng.float() * 1.5; w.push(x); s += x; }
  const out = []; let t = 0;
  for (let i = 0; i < n; i++) { const v = Math.max(1, Math.floor(amount * w[i] / s)); out.push(v); t += v; }
  let mi = 0; for (let i = 1; i < n; i++) if (out[i] > out[mi]) mi = i;
  out[mi] += amount - t; return out;
}
function shuffle(arr, rng) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = rng.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function createGameService({ wallet, store, rng = defaultRng, now = Date.now, config = {} }) {
  const raceCfg = { bet: RACE.bet, payouts: config.racingPayouts || RACE.payouts, dailyCap: config.racingDailyCap || 50 };

  return {
    constants: { RED_PACKET, RACE: raceCfg, LUCKY_COINS, LUCKY_USERS, ROCKET, FRAMES },

    // Once per UTC day per user. The ledger idempotency key makes a double claim impossible even under races.
    async claimRedPacket(userId) {
      const key = `redpacket:${utcDay(now())}`;
      return wallet.withWallets([userId], async ({ t, st, apply }) => {
        if (await t.hasLedgerKey(userId, 'diamonds', key)) throw new WalletError('already_claimed', 'Come back tomorrow for the next red packet', 409);
        const amount = RED_PACKET.min + rng.int(RED_PACKET.max - RED_PACKET.min + 1);
        await apply({ userId, currency: 'diamonds', delta: amount, kind: 'red_packet', idempotencyKey: key });
        return { amount, balance: { ...st[userId] } };
      });
    },

    // Level Up Racing: bet debited, result drawn on the server, win credited, one transaction.
    async playRace(userId, idempotencyKey) {
      const key = rules.validateIdempotencyKey(idempotencyKey);
      return wallet.withWallets([userId], async ({ t, st, apply }) => {
        if (await t.hasLedgerKey(userId, 'diamonds', key)) return { replayed: true, balance: { ...st[userId] } };
        const plays = await t.countLedger(userId, 'race_bet', startOfUtcDay(now()));
        if (plays >= raceCfg.dailyCap) throw new WalletError('daily_limit', 'Daily race limit reached', 429);
        await apply({ userId, currency: 'diamonds', delta: -raceCfg.bet, kind: 'race_bet', idempotencyKey: key });
        const win = raceWin(rng.float(), raceCfg.payouts);
        if (win > 0) await apply({ userId, currency: 'diamonds', delta: win, kind: 'race_win', idempotencyKey: key + ':win' });
        return { replayed: false, win, balance: { ...st[userId] } };
      });
    },

    // Lucky Bag: sender pays `amount`; up to n seated users each receive a server-computed share; unused shares are refunded.
    async sendLuckyBag({ senderId, roomId, seatedUserIds, amount, users, idempotencyKey }) {
      const key = rules.validateIdempotencyKey(idempotencyKey);
      if (!LUCKY_COINS.includes(amount)) throw new WalletError('bad_amount', 'Unsupported lucky bag amount');
      if (!LUCKY_USERS.includes(users)) throw new WalletError('bad_users', 'Unsupported number of users');
      const pool = [...new Set(seatedUserIds.map(Number))].filter((id) => id !== Number(senderId));
      if (!pool.length) throw new WalletError('no_receivers', 'No one else is in the room yet', 409);
      const picked = shuffle(pool, rng).slice(0, users);
      const shares = luckyShares(amount, users, rng);
      const claims = picked.map((userId, i) => ({ userId, amount: shares[i] }));
      const used = claims.reduce((a, c) => a + c.amount, 0); const refund = amount - used;
      return wallet.withWallets([senderId, ...picked], async ({ t, st, apply }) => {
        if (await t.hasLedgerKey(senderId, 'diamonds', key)) return { replayed: true, balance: { ...st[senderId] } };
        await apply({ userId: senderId, currency: 'diamonds', delta: -amount, kind: 'lucky_bag_sent', idempotencyKey: key, meta: { users } });
        for (const c of claims) {
          const receiveKey = 'lucky-bag-receive:' + crypto.createHash('sha256').update(key + ':' + c.userId).digest('hex').slice(0, 40);
          await apply({ userId: c.userId, currency: 'diamonds', delta: c.amount, kind: 'lucky_bag_received', idempotencyKey: receiveKey, meta: { from: senderId } });
        }
        if (refund > 0) await apply({ userId: senderId, currency: 'diamonds', delta: refund, kind: 'lucky_bag_refund', idempotencyKey: key + ':refund' });
        const bagId = await t.insertLuckyBag({ roomId, senderId, amount, slots: users, claims, refunded: refund });
        return { replayed: false, bagId, claims, refunded: refund, balance: { ...st[senderId] } };
      });
    },

    // Rocket: hook for wallet.sendGift (same transaction). Fills the room's bar; each full bar queues ONE reward event.
    rocketHook({ roomId, presentUserIds }) {
      return async ({ t, totalDiamonds }) => {
        const k = `rocket:${roomId}`; const cur = (await t.getKv(k)) || { bar: 0, due: [] };
        const n = cur.bar + totalDiamonds; const launches = Math.floor(n / ROCKET.target); cur.bar = n % ROCKET.target;
        const members = [...new Set(presentUserIds.map(Number))];
        for (let i = 0; i < launches && members.length; i++) {
          cur.due.push({ id: `rk${now().toString(36)}${crypto.randomBytes(4).toString('hex')}`, winnerId: members[rng.int(members.length)], amount: ROCKET.tiers[rng.int(ROCKET.tiers.length)] });
        }
        await t.setKv(k, cur);
        return { rocketBar: cur.bar, rocketTarget: ROCKET.target, launches: cur.due.length };
      };
    },
    // Current rocket bar of a room (read-only; used for the join snapshot).
    async rocketState(roomId) {
      const cur = await store.tx(async (t) => (await t.getKv(`rocket:${roomId}`)) || { bar: 0, due: [] });
      return { bar: cur.bar, target: ROCKET.target };
    },
    // Pays queued rocket rewards exactly once (ledger key per event). Safe to call repeatedly / after a crash.
    async payRockets(roomId) {
      const peek = await store.tx(async (t) => (await t.getKv(`rocket:${roomId}`)) || { bar: 0, due: [] });
      if (!peek.due.length) return [];
      return wallet.withWallets([...new Set(peek.due.map((e) => e.winnerId))], async ({ t, apply }) => {
        const cur = (await t.getKv(`rocket:${roomId}`)) || { bar: 0, due: [] }; const paid = [];
        for (const ev of cur.due) {
          if (!(await t.hasLedgerKey(ev.winnerId, 'diamonds', ev.id))) await apply({ userId: ev.winnerId, currency: 'diamonds', delta: ev.amount, kind: 'rocket_reward', idempotencyKey: ev.id });
          paid.push(ev);
        }
        cur.due = []; await t.setKv(`rocket:${roomId}`, cur); return paid;
      });
    },

    // Paid rocket opening, counted per room. Only the two agreed prices exist; further openings are refused.
    async rocketPrice(roomId) {
      const cur = await store.tx(async (t) => (await t.getKv(`rocketopen:${roomId}`)) || { list: [] });
      return { openingNo: cur.list.length + 1, price: ROCKET_PRICES[cur.list.length] || null };
    },
    async openRocket({ userId, roomId, presentUserIds, idempotencyKey }) {
      const key = 'rocket-open:' + rules.validateIdempotencyKey(idempotencyKey);
      return wallet.withWallets([userId], async ({ t, st, apply }) => {
        if (await t.hasLedgerKey(userId, 'diamonds', key)) return { replayed: true, balance: { ...st[userId] } };
        const k = `rocketopen:${roomId}`; const opened = (await t.getKv(k)) || { list: [] };
        const openingNo = opened.list.length + 1, price = ROCKET_PRICES[openingNo - 1];
        if (!price) throw new WalletError('rocket_price_not_set', 'No price is set for more openings in this room', 409);
        await apply({ userId, currency: 'diamonds', delta: -price, kind: 'rocket_open', idempotencyKey: key, meta: { roomId, openingNo } });
        if (typeof t.insertRocketOpening === 'function') await t.insertRocketOpening({ roomId, openingNo, userId, price, key });   // unique(room, no): a race rolls the whole payment back
        opened.list.push({ userId, price, at: now() }); await t.setKv(k, opened);
        // Existing launch rule: a random person present receives a random reward tier.
        const members = [...new Set(presentUserIds.map(Number))];
        const bar = (await t.getKv(`rocket:${roomId}`)) || { bar: 0, due: [] };
        bar.due.push({ id: `rko-${roomId}-${openingNo}`, winnerId: members[rng.int(members.length)], amount: ROCKET.tiers[rng.int(ROCKET.tiers.length)] });
        await t.setKv(`rocket:${roomId}`, bar);
        return { replayed: false, openingNo, price, balance: { ...st[userId] } };
      });
    },

    // Frame store
    async buyFrame(userId, frameId, idempotencyKey) {
      const key = rules.validateIdempotencyKey(idempotencyKey);
      return wallet.withWallets([userId], async ({ t, st, apply }) => {          // wallet row lock = concurrent buys of the same frame are serialised
        if (await t.hasLedgerKey(userId, 'diamonds', key)) return { replayed: true, balance: { ...st[userId] } };
        const f = await defOf(t, frameId, false);                                  // price + duration come from the server catalog; inactive/archived frames cannot be bought
        if (!f) throw new WalletError('frame_not_found', 'Unknown frame', 404);
        const cur = await t.getFrameExpiry(userId, frameId);
        if (f.days == null && cur > now()) throw new WalletError('already_owned', 'You already own this permanent frame', 409);   // a permanent frame is never bought twice
        await apply({ userId, currency: 'diamonds', delta: -f.price, kind: 'store_purchase', idempotencyKey: key, meta: { frameId } });
        const base = Math.max(cur, now()); const exp = f.days == null ? PERMANENT_MS : base + f.days * DAY_MS;
        await t.setFrameExpiry(userId, frameId, exp);
        if (typeof t.insertFramePurchase === 'function') await t.insertFramePurchase({ userId, frameId, price: f.price, purchasedAt: now(), expiresAt: exp, idempotencyKey: key });
        return { replayed: false, expiresAt: new Date(exp).toISOString(), balance: { ...st[userId] } };
      });
    },
    async equipFrame(userId, frameId) {
      return store.tx(async (t) => {
        if (frameId !== null) {
          if (!(await defOf(t, frameId, true))) throw new WalletError('frame_not_found', 'Unknown frame', 404);
          if ((await t.getFrameExpiry(userId, frameId)) <= now()) throw new WalletError('frame_not_owned', 'You do not own this frame (or it expired)', 403);
        }
        await t.setEquippedFrame(userId, frameId); return { equipped: frameId };
      });
    },
    listFrames: (userId) => store.listFrames(userId),
    // Public list of currently valid equipped frames (server time is the source of truth); unknown frame ids are never returned.
    async activeFrames() {
      const rows = await store.activeFrames(now());
      const cat = typeof store.listFrameCatalog === 'function' ? new Map((await store.listFrameCatalog({ all: true })).map((f) => [f.id, f])) : null;
      return rows.map((x) => { const f = cat ? cat.get(x.frameId) : builtin(x.frameId); return f ? { publicId: x.publicId, photoUrl: x.photoUrl || null, frameId: x.frameId, asset: f.asset, kind: f.kind, fit: f.fit } : null; }).filter(Boolean);
    },
    // Shop catalog: active frames only (an inactive / archived frame is invisible to ordinary users).
    async frameCatalog() {
      const list = typeof store.listFrameCatalog === 'function' ? await store.listFrameCatalog({ all: false }) : Object.keys(FRAMES).map(builtin);
      return list.map((f) => ({ id: f.id, name: f.name, kind: f.kind, days: f.days, permanent: f.days == null, price: f.price, asset: f.asset, fit: f.fit }));
    },
    // Frames the user owns that are no longer on sale (inactive / archived) still need their art to render in My Items.
    async frameArt(ids) {
      const cat = typeof store.listFrameCatalog === 'function' ? new Map((await store.listFrameCatalog({ all: true })).map((f) => [f.id, f])) : null;
      return ids.map((id) => (cat ? cat.get(id) : builtin(id))).filter(Boolean).map((f) => ({ id: f.id, name: f.name, kind: f.kind, asset: f.asset, fit: f.fit }));
    },
    luckyBagHistory: (roomId, limit = 30) => store.luckyBagHistory(roomId, Math.min(Math.max(parseInt(limit, 10) || 30, 1), 50))
  };
}
module.exports = { createGameService, luckyShares, raceWin, racingExpectedReturn, RED_PACKET, RACE, LUCKY_COINS, LUCKY_USERS, ROCKET, FRAMES };
