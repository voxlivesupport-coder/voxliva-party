'use strict';
// Server-authoritative "Classic Slot 5 Lines" (Lucky777). Rules are copied 1:1 from the supplied game-777 HTML:
// 3 reels x 3 rows, 5 lines (3 rows + 2 diagonals), symbol weights/multipliers below, two leftmost cherries pay 2x line bet.
// The grid is drawn on the server with crypto randomness; bet and win are wallet-ledger entries in ONE transaction,
// so a user's winnings are added to the real Diamond balance and can never be forged by the client.
const crypto = require('crypto');
const rules = require('../services/walletRules');
const { WalletError } = rules;

const SYMBOLS = Object.freeze([
  { k: '7', m: 1000, w: 2 }, { k: 'BELL', m: 75, w: 8 }, { k: 'DIAMOND', m: 50, w: 4 }, { k: 'WATERMELON', m: 40, w: 14 },
  { k: 'GRAPES', m: 25, w: 18 }, { k: 'MANGO', m: 15, w: 24 }, { k: 'CHERRY', m: 6, w: 30 }
]);
const CHERRY = 6, TWO_CHERRY = 2, LINES_N = 5;
const BETS = Object.freeze([5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000]); // per line; total = x5
const LINES = Object.freeze([[[0, 0], [1, 0], [2, 0]], [[0, 1], [1, 1], [2, 1]], [[0, 2], [1, 2], [2, 2]], [[0, 0], [1, 1], [2, 2]], [[0, 2], [1, 1], [2, 0]]]);
const POOL_SEED = 1109287, POOL_RATE = 0.02;
const TOTAL_W = SYMBOLS.reduce((a, s) => a + s.w, 0);
const defaultRng = { float: () => crypto.randomInt(0, 2 ** 30) / 2 ** 30 };

function pickSymbol(rng = defaultRng) { let r = rng.float() * TOTAL_W; for (let i = 0; i < SYMBOLS.length; i++) { r -= SYMBOLS[i].w; if (r < 0) return i; } return CHERRY; }
function drawGrid(rng = defaultRng) { return [0, 1, 2].map(() => [pickSymbol(rng), pickSymbol(rng), pickSymbol(rng)]); }   // grid[reel][row]
function evaluate(g, lineBet) {
  const res = []; let sum = 0;
  LINES.forEach((ln, li) => {
    const s = ln.map(([x, y]) => g[x][y]); let mult = 0, name = '';
    if (s[0] === s[1] && s[1] === s[2]) { mult = SYMBOLS[s[0]].m; name = SYMBOLS[s[0]].k; }
    else if (s[0] === CHERRY && s[1] === CHERRY) { mult = TWO_CHERRY; name = 'CHERRY×2 + ANY'; }
    if (mult > 0) { const amt = Math.round(lineBet * mult); if (Number.isSafeInteger(amt) && amt > 0) { sum += amt; res.push({ li, cells: ln, amt, name, sym: s[0] }); } }
  });
  return { res, total: sum };
}
// Exact expected return per diamond bet (all 5 lines have the same distribution).
function expectedReturn() {
  const p = SYMBOLS.map((s) => s.w / TOTAL_W); let ev = 0;
  SYMBOLS.forEach((s, i) => { ev += p[i] ** 3 * s.m; });
  ev += p[CHERRY] ** 2 * (1 - p[CHERRY]) * TWO_CHERRY;
  return ev;
}
const utcStart = (ms) => { const d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };

function createSlot777({ wallet, store, rng = defaultRng, now = Date.now, logger = console }) {
  const LAST = (uid) => `slot777:last:${uid}`;
  let poolCache = { at: 0, v: POOL_SEED };

  let refreshing = null;
  async function pool() {
    if (now() - poolCache.at < 30000) return poolCache.v;
    if (!refreshing) refreshing = refreshPool().finally(() => { refreshing = null; });
    return poolCache.at ? poolCache.v : refreshing;   // serve the last total while it is recomputed
  }
  async function refreshPool() {
    let bets = 0; try { bets = typeof store.slot777BetTotal === 'function' ? await store.slot777BetTotal() : 0; } catch (e) { logger.error('[slot777] pool', e && e.message); }
    poolCache = { at: now(), v: POOL_SEED + Math.floor(bets * POOL_RATE) }; return poolCache.v;
  }
  async function me(userId) {
    try { const c = typeof store.fruitWheelUserCards === 'function' ? await store.fruitWheelUserCards([userId]) : []; const u = c[0] || {}; return { name: u.display_name || 'Player', photoUrl: u.photo_url || null, publicId: u.public_id || null }; } catch (e) { return { name: 'Player', photoUrl: null, publicId: null }; }
  }
  async function view(userId) {
    const [balance, stats, p, who] = await Promise.all([wallet.getBalance(userId), typeof store.slot777Stats === 'function' ? store.slot777Stats(userId, utcStart(now())) : { totalWon: 0, todayWon: 0 }, pool(), me(userId)]);
    return { balance: balance.diamonds, bets: BETS, lines: LINES_N, symbols: SYMBOLS.map((s) => ({ k: s.k, m: s.m })), twoCherry: TWO_CHERRY, pool: p, todayWon: stats.todayWon, totalWon: stats.totalWon, me: who, serverNow: now() };
  }
  async function spin(userId, lineBet, idempotencyKey) {
    const key = rules.validateIdempotencyKey(idempotencyKey);
    const lb = Number(lineBet);
    if (!BETS.includes(lb)) throw new WalletError('bad_bet', 'Invalid bet');
    const bet = lb * LINES_N;
    const out = await wallet.withWallets([userId], async ({ t, st, apply }) => {
      // Replay (same key): return the SAME stored outcome, never charge or pay twice.
      if (await t.hasLedgerKey(userId, 'diamonds', key)) {
        const last = await t.getKv(LAST(userId));
        if (last && last.key === key) return { ...last.result, replayed: true, balance: st[userId].diamonds };
        return { replayed: true, balance: st[userId].diamonds, grid: null };
      }
      if (st[userId].diamonds < bet) throw new WalletError('insufficient_balance', 'Not enough diamonds', 402);
      const grid = drawGrid(rng); const { res, total: win } = evaluate(grid, lb);
      await apply({ userId, currency: 'diamonds', delta: -bet, kind: 'slot777_bet', refType: 'slot777', refId: null, idempotencyKey: key, meta: { lineBet: lb, grid, win, pat: res.map((r) => ({ n: r.name, s: r.sym, a: r.amt })) } });
      if (win > 0) await apply({ userId, currency: 'diamonds', delta: win, kind: 'slot777_win', refType: 'slot777', refId: null, idempotencyKey: key + ':win', meta: { lineBet: lb } });
      const result = { grid, win, bet, lineBet: lb, lines: res, balance: st[userId].diamonds };
      await t.setKv(LAST(userId), { key, result });
      return { ...result, replayed: false };
    });
    poolCache.at = 0;
    return out;
  }
  function utcRange(period) { const s = utcStart(now()); return period === 'yesterday' ? { start: s - 86400000, end: s } : { start: s, end: s + 86400000 }; }
  async function leaderboard(userId, period = 'today') {
    const p = period === 'yesterday' ? 'yesterday' : 'today'; const r = utcRange(p);
    const rows = typeof store.slot777Leaderboard === 'function' ? await store.slot777Leaderboard(r.start, r.end) : [];
    const mine = rows.findIndex((x) => Number(x.userId) === Number(userId));
    const pub = (x, i) => ({ rank: i + 1, publicId: x.publicId, name: x.name, photoUrl: x.photoUrl || null, amount: Number(x.totalWin) || 0, me: Number(x.userId) === Number(userId) });
    return { period: p, rows: rows.slice(0, 15).map(pub), myRank: mine < 0 ? null : mine + 1, myAmount: mine < 0 ? 0 : Number(rows[mine].totalWin) || 0, resetsAt: r.end };
  }
  async function records(userId) {
    const rows = typeof store.slot777Records === 'function' ? await store.slot777Records(userId, 50) : [];
    return { entries: rows.map((x) => ({ id: String(x.id), t: new Date(x.at).getTime(), bet: x.bet, win: x.win, from: x.from, to: x.to, pat: x.pat || [] })) };
  }
  return { SYMBOLS, BETS, view, spin, leaderboard, records };
}
module.exports = { createSlot777, drawGrid, evaluate, pickSymbol, expectedReturn, SYMBOLS, BETS, LINES, LINES_N };
