'use strict';
// Server-authoritative Fruit Wheel engine. Keeps its own state keys and ledger kinds; existing Greedy Baby data is untouched.
// 8 foods with multipliers [5,5,5,5,10,15,25,45] (Mango sits in the old Fish place and Fish in the old Mango place); chips match the supplied HTML; 30s betting; the winning food is drawn with
// probability proportional to 1/multiplier (=> ~97.2% return); win = chip total on that food x multiplier;
// leaving during betting refunds open chips. The winner is drawn on the server, bets/payouts are ledger transactions.
const crypto = require('crypto');
const rules = require('../services/walletRules');
const { WalletError } = rules;

const FOODS = Object.freeze([['🍎', 'Apple', 5], ['🥭', 'Mango', 5], ['🍓', 'Strawberry', 5], ['🍋', 'Lemon', 5], ['🐟', 'Fish', 10], ['🍔', 'Burger', 15], ['🍕', 'Pizza', 25], ['🍗', 'Chicken', 45]]);
const CHIPS = [1000, 5000, 10000, 50000, 100000, 500000, 1000000, 5000000, 10000000];
const BET_MS = 30000, RESULT_MS = 12000;
// Taps made before the countdown hit zero may still be on the way: accept them this long after endsAt, then draw the winner.
const LATE_MS = 1500;
const WEIGHT_SUM = FOODS.reduce((s, f) => s + 1 / f[2], 0);
const defaultRng = { float: () => crypto.randomInt(0, 2 ** 30) / 2 ** 30 };

// MIX rounds (rare): the wheel does not stop on one food but on a whole group. Result codes 8 = Fruit Mix, 9 = Pizza Mix.
// Every user's payout in a mix round is the SUM over the group's four foods of (chips on that food x its multiplier).
// "Fruit" button = one chip on each of the four fruits, "Pizza" button = one chip on each of fish, burger, pizza, chicken.
const MIXES = Object.freeze([
  Object.freeze({ key: 'fruit', name: 'Fruit Mix', foods: Object.freeze([0, 1, 2, 3]) }),
  Object.freeze({ key: 'pizza', name: 'Pizza Mix', foods: Object.freeze([4, 5, 6, 7]) })
]);
// Chance per round (tunable). With these values every kind of bet keeps a house edge (see mixReturns()).
const MIX_CHANCE = Object.freeze({ fruit: 0.004, pizza: 0.0005 });
const MIX_TOTAL = MIX_CHANCE.fruit + MIX_CHANCE.pizza;
const winnerFoods = (w) => (w >= FOODS.length ? MIXES[w - FOODS.length].foods : [w]);

// u in [0,1): the top slice is the two mixes, everything below is the normal draw (weights 1/multiplier) scaled to fit.
function pickFood(rng = defaultRng) {
  const u = rng.float();
  if (u >= 1 - MIX_CHANCE.pizza) return FOODS.length + 1;
  if (u >= 1 - MIX_TOTAL) return FOODS.length;
  let r = (u / (1 - MIX_TOTAL)) * WEIGHT_SUM; for (let i = 0; i < FOODS.length; i++) { r -= 1 / FOODS[i][2]; if (r < 0) return i; } return 0;
}
const expectedReturn = () => 1 / WEIGHT_SUM;   // normal rounds only, before the mix rounds are added
// Return per Diamond staked, including the mix rounds: one food, the Fruit button (4 fruits) and the Pizza button (4 foods).
function mixReturns() {
  const base = (1 - MIX_TOTAL) / WEIGHT_SUM; const out = { single: {} };
  FOODS.forEach((f, i) => { const g = i < 4 ? 'fruit' : 'pizza'; out.single[f[1]] = base + MIX_CHANCE[g] * f[2]; });
  MIXES.forEach((m) => { out[m.key + 'Button'] = base + MIX_CHANCE[m.key] * m.foods.reduce((a, i) => a + FOODS[i][2], 0) / m.foods.length; });
  return out;
}
const zero = () => FOODS.map(() => 0);

function createFruitWheel({ wallet, store, rng = defaultRng, now = Date.now, timers = { setTimeout, clearTimeout }, pickFn = pickFood, logger = console }) {
  const KEY = 'fruitwheel:round', HIST = 'fruitwheel:history', META = 'fruitwheel:meta';
  let round = null, emit = () => {}, timer = null, stopped = false;
  const lockKv = (t, key) => (t.lockKv ? t.lockKv(key) : t.getKv(key));
  const later = (fn, ms) => { if (stopped) return; timer = timers.setTimeout(() => { fn().catch((e) => { logger.error('[fruitwheel]', e && e.message); later(resume, 1000); }); }, ms); if (timer && timer.unref) timer.unref(); };
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const refundIdentity = (action, roundId, userId, requestKey) => {
    const digest = crypto.createHash('sha256').update(requestKey).digest('hex').slice(0, 24);
    return `fruitwheel-${action}:${roundId}:${userId}:${digest}`;
  };
  const readRefund = async (t, userId, ledgerKey) => {
    if (!t.getLedgerEntry) throw new Error('Wallet store must support ledger lookups for idempotent refunds');
    return t.getLedgerEntry(userId, 'diamonds', ledgerKey);
  };

  // Reads never take the round row lock (betting and settlement own it). Concurrent polls share one read.
  const readKv = (k) => (store.getKv ? store.getKv(k) : store.tx((t) => t.getKv(k)));
  let shared = null;
  const snapshot = () => shared || (shared = Promise.all([readKv(KEY), readKv(HIST)]).finally(() => { shared = null; }));
  // Win totals only change at settlement, so they are computed once per user per round phase, not on every poll.
  const statsCache = new Map();
  async function statsFor(userId, tag) {
    const hit = statsCache.get(userId); if (hit && hit.tag === tag) return hit.v;
    const v = typeof store.fruitWheelStats === 'function' ? await store.fruitWheelStats(userId) : { totalWon: 0, todayWon: 0, weekWon: 0 };
    if (statsCache.size > 5000) statsCache.clear(); statsCache.set(userId, { tag, v }); return v;
  }
  async function view(userId) {
    const [saved, savedHist] = await snapshot();
    const r = saved || round;
    if (!r) return { phase: 'idle' };
    const done = r.phase === 'result';
    const hist = savedHist || [];
    const [balance, stats] = await Promise.all([wallet.getBalance(userId), statsFor(userId, r.id + ':' + r.phase)]);
    return { roundId: r.id, phase: r.phase, endsAt: r.endsAt, serverNow: now(), foods: FOODS.map((f) => ({ emoji: f[0], name: f[1], multiplier: f[2] })), mixes: MIXES.map((m) => ({ key: m.key, name: m.name, foods: m.foods.slice() })), chips: CHIPS,
      myBets: r.bets[userId] || zero(), myBetEntries: (r.betEntries && r.betEntries[userId]) || [], winner: done ? r.winner : null, multiplier: done && r.winner < FOODS.length ? FOODS[r.winner][2] : null, mix: done && r.winner >= FOODS.length ? MIXES[r.winner - FOODS.length].key : null,
      // Round winners popup: only the real top 3 (no internal user ids); isMe lets the client highlight the viewer's own row.
      top3: done ? (r.top3 || []).map(({ userId: uid, ...pub }) => ({ ...pub, isMe: Number(uid) === Number(userId) })) : [], winnerCount: done ? (r.winnerCount || 0) : 0,
      history: hist.slice(-12).reverse(), balance: balance.diamonds, stats };
  }
  function utcRange(period) {
    const d = new Date(now()); const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    return period === 'yesterday' ? { start: start - 86400000, end: start } : { start, end: start + 86400000 };
  }
  async function leaderboard(userId, period = 'today') {
    const p = period === 'yesterday' ? 'yesterday' : 'today'; const range = utcRange(p);
    const rows = typeof store.fruitWheelLeaderboard === 'function' ? await store.fruitWheelLeaderboard(range.start, range.end) : [];
    const mine = rows.findIndex((x) => Number(x.userId) === Number(userId));
    return { period: p, rows: rows.slice(0, 100).map(({ userId, ...publicRow }) => publicRow), myRank: mine < 0 ? null : mine + 1, myTotal: mine < 0 ? 0 : Number(rows[mine].totalBet) || 0 };
  }
  async function records(userId, scope = 'mine') {
    if (typeof store.fruitWheelRecords !== 'function') return { scope, entries: [] };
    const LIMIT = 1000;
    const entries = await store.fruitWheelRecords(userId, scope === 'others' ? 'others' : 'mine', LIMIT);
    const rounds = scope === 'others' ? [] : await groupRounds(entries, entries.length >= LIMIT);
    return { scope: scope === 'others' ? 'others' : 'mine', rounds, entries: entries.slice(0, 100).map(({ userId: _internalUserId, id: _ledgerId, balanceAfter: _balance, ...publicEntry }) => publicEntry) };
  }
  // One record card per round: chips per food, winning food, win amount and balance before -> after. Entries arrive newest first.
  async function groupRounds(entries, truncated) {
    const hist = await store.tx(async (t) => (await t.getKv(HIST)) || []);
    const winnerOf = new Map(hist.map((h) => [String(h.roundId), h.winner]));
    const map = new Map();
    for (const e of entries.slice().reverse()) {
      const id = String(e.roundId);
      let g = map.get(id);
      if (!g) { g = { roundId: id, at: e.at, bets: zero(), win: 0, before: Number(e.balanceAfter) - Number(e.delta), net: 0 }; map.set(id, g); }
      const d = Number(e.delta) || 0; g.net += d;
      if (e.kind === 'fruitwheel_win') g.win += d;
      else if (e.food !== null && e.food !== undefined) g.bets[Number(e.food)] -= d;
      if (e.kind === 'fruitwheel_refund') g.refunded = (g.refunded || 0) + d;
    }
    const list = [...map.values()];
    if (truncated) list.shift(); // the oldest round may be cut off
    return list.reverse().slice(0, 30).map(({ net, ...g }) => ({ ...g, after: g.before + net, winner: winnerOf.has(g.roundId) ? winnerOf.get(g.roundId) : null }));
  }
  async function newRound() {
    const result = await store.tx(async (t) => {
      const current = await lockKv(t, KEY);
      if (current && (current.phase !== 'result' || now() < current.endsAt)) return { round: current, created: false };
      const meta = (await lockKv(t, META)) || { last: 0 }; meta.last += 1; await t.setKv(META, meta);
      const r = { id: meta.last, phase: 'betting', endsAt: now() + BET_MS, bets: {}, betEntries: {}, winner: null };
      await t.setKv(KEY, r); return { round: r, created: true };
    });
    round = result.round;
    if (result.created) emit('fruitwheel:round', { roundId: round.id, endsAt: round.endsAt, serverNow: now() });
    if (round.phase === 'betting') later(closeRound, Math.max(0, round.endsAt + LATE_MS - now()));
    else if (round.phase === 'settling') { const active = round; later(() => settle(active), 0); }
    else later(newRound, Math.max(0, round.endsAt - now()));
  }
  async function closeRound() {
    const frozen = await store.tx(async (t) => {
      const cur = await lockKv(t, KEY); if (!cur) return null;
      if (cur.phase === 'settling') return cur;
      if (cur.phase !== 'betting' || now() < cur.endsAt + LATE_MS) return null;
      cur.phase = 'settling'; cur.winner = pickFn(rng); await t.setKv(KEY, cur); return cur;
    });
    if (!frozen || frozen.phase !== 'settling') return;
    await settle(frozen);
  }
  // Top 3 eligible winners of the round (highest payout first; equal payouts: lower user id first). Name and photo come from the
  // users table. A failed lookup never blocks settlement: the real payout is kept and the name falls back to "Player".
  async function topWinners(winners) {
    const ranked = winners.slice().sort((a, b) => b.payout - a.payout || a.userId - b.userId).slice(0, 3);
    if (!ranked.length) return [];
    let cards = [];
    try { cards = typeof store.fruitWheelUserCards === 'function' ? await store.fruitWheelUserCards(ranked.map((w) => w.userId)) : []; } catch (e) { logger.error('[fruitwheel] winner cards', e && e.message); }
    const byId = new Map(cards.map((c) => [Number(c.id), c]));
    return ranked.map((w, i) => { const c = byId.get(w.userId) || {}; return { rank: i + 1, userId: w.userId, publicId: c.public_id || null, name: c.display_name || 'Player', photoUrl: c.photo_url || null, payout: w.payout }; });
  }
  async function settle(r) {
    const hit = winnerFoods(r.winner); const isMix = r.winner >= FOODS.length;
    const mult = isMix ? null : FOODS[r.winner][2]; const mixKey = isMix ? MIXES[r.winner - FOODS.length].key : null;
    // normal round: chips on the winning food x its multiplier; mix round: the same for all four foods of the group, added together
    const winners = Object.entries(r.bets).map(([uid, b]) => ({ userId: Number(uid), payout: hit.reduce((a, f) => a + b[f] * FOODS[f][2], 0) })).filter((w) => w.payout > 0);
    const top3 = await topWinners(winners);
    const done = await wallet.withWallets(winners.map((w) => w.userId), async ({ t, apply }) => {
      const cur = await lockKv(t, KEY);
      if (!cur || cur.id !== r.id || cur.phase !== 'settling') return null;
      for (const w of winners) {
        const key = `fruitwheel-win:${r.id}:${w.userId}`;
        if (!(await t.hasLedgerKey(w.userId, 'diamonds', key))) await apply({ userId: w.userId, currency: 'diamonds', delta: w.payout, kind: 'fruitwheel_win', refType: 'fruitwheel_round', refId: String(r.id), idempotencyKey: key });
      }
      cur.phase = 'result'; cur.endsAt = now() + RESULT_MS; cur.completedAt = now(); cur.top3 = top3; cur.winnerCount = winners.length; await t.setKv(KEY, cur);
      const hist = (await lockKv(t, HIST)) || []; hist.push({ roundId: cur.id, winner: cur.winner, multiplier: mult, mix: mixKey, completedAt: cur.completedAt }); await t.setKv(HIST, hist.slice(-500));
      return cur;
    });
    if (!done) return;
    round = done;
    emit('fruitwheel:result', { roundId: done.id, winner: done.winner, multiplier: mult, mix: mixKey, endsAt: done.endsAt, winners: winners.map((w) => ({ userId: w.userId, payout: w.payout })) });
    later(newRound, RESULT_MS);
  }

  // GROUP COMMIT: every bet request that is waiting is committed in ONE transaction. The round row is read and written once per
  // batch (not once per request), bets never queue on each other for the row lock, and betting uses a single pool connection.
  // Each chip still gets its own debit + ledger row with a unique idempotency key.
  const MAX_JOBS = 50, MAX_CHIPS_PER_TX = 100;
  const queue = []; let draining = false;
  function place(userId, items, roundId) {
    const receivedAt = now();   // the deadline is judged on ARRIVAL, so time spent waiting for the database never matters
    return new Promise((resolve, reject) => { queue.push({ userId, items, roundId, receivedAt, resolve, reject }); drain(); });
  }
  async function drain() {
    if (draining) return; draining = true;
    await null;
    while (queue.length) {
      let count = 0, chips = 0;
      while (count < queue.length && count < MAX_JOBS && (!count || chips + queue[count].items.length <= MAX_CHIPS_PER_TX)) chips += queue[count++].items.length;
      const jobs = queue.splice(0, count);
      try { await commit(jobs); }
      catch (e) {
        // Nothing was written (rolled back). Commit one by one so a single bad request cannot fail everybody else.
        if (jobs.length === 1) jobs[0].reject(e);
        else for (const j of jobs) { try { await commit([j]); } catch (err) { j.reject(err); } }
      }
    }
    draining = false;
  }
  async function commit(jobs) {
    const closed = () => new WalletError('betting_closed', 'Betting is closed', 409);
    let results;
    const cur = await wallet.withWallets(jobs.map((j) => j.userId), async ({ t, apply }) => {
      const r = await lockKv(t, KEY); results = jobs.map(() => ({ rejected: [], chips: [] }));   // reset if the transaction is retried
      const candidateKeys = [];
      for (const job of jobs) for (const it of job.items) {
        const key = it && it.idempotencyKey;
        if (typeof key === 'string' && /^[A-Za-z0-9_\-:.]{8,80}$/.test(key)) candidateKeys.push({ userId: job.userId, key });
      }
      const replayed = new Set(await t.hasLedgerKeys(candidateKeys, 'diamonds'));
      let placed = 0;
      for (let n = 0; n < jobs.length; n++) {
        const { userId, items, roundId, receivedAt } = jobs[n];
        for (const it of items) {
          try {
            const key = rules.validateIdempotencyKey(it && it.idempotencyKey);
            const idx = Number(it.food), amt = Number(it.chip);
            if (!Number.isInteger(idx) || idx < 0 || idx >= FOODS.length || !CHIPS.includes(amt)) throw new WalletError('bad_bet', 'Invalid food or chip');
            const tag = `${userId}:${key}`;
            if (replayed.has(tag)) continue;   // a retry of an accepted chip stays accepted
            if (!r || r.phase !== 'betting' || receivedAt >= r.endsAt || (roundId && Number(roundId) !== r.id)) throw closed();
            await apply({ userId, currency: 'diamonds', delta: -amt, kind: 'fruitwheel_bet', refType: 'fruitwheel_round', refId: String(r.id), idempotencyKey: key, meta: { food: idx } });
            replayed.add(tag);
            const mine = r.bets[userId] || (r.bets[userId] = zero()); mine[idx] += amt;
            const entries = r.betEntries || (r.betEntries = {}); const grp = typeof it.grp === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(it.grp) ? it.grp : null;   // chips of one Fruit/Pizza tap share a group id so Undo takes them back together
            (entries[userId] || (entries[userId] = [])).push(grp ? { food: idx, amount: amt, idempotencyKey: key, grp } : { food: idx, amount: amt, idempotencyKey: key });
            placed++; results[n].chips.push({ food: idx, amount: amt });
          } catch (e) { if (!(e instanceof WalletError)) throw e; results[n].rejected.push({ idempotencyKey: it && it.idempotencyKey, error: e }); }
        }
      }
      if (!placed) return null;
      await t.setKv(KEY, r); return r;
    });
    if (cur) round = cur;
    jobs.forEach((j, n) => { if (cur && results[n].chips.length) announceBets(j.userId, cur.id, results[n].chips); j.resolve(results[n].rejected); });
  }
  // Live table: every accepted chip is shown to everybody watching the game (avatar + name of the bettor on that food).
  const cardCache = new Map();
  async function bettorCard(userId) {
    const hit = cardCache.get(userId); if (hit && hit.at > now() - 300000) return hit.v;
    let v = { pid: null, name: 'Player', photo: null };
    try { const [c] = typeof store.fruitWheelUserCards === 'function' ? await store.fruitWheelUserCards([userId]) : []; if (c) v = { pid: c.public_id || null, name: c.display_name || 'Player', photo: c.photo_url || null }; } catch (e) { logger.error('[fruitwheel] bettor card', e && e.message); }
    if (cardCache.size > 2000) cardCache.clear(); cardCache.set(userId, { at: now(), v }); return v;
  }
  async function announceBets(userId, roundId, chips) {
    try { const c = await bettorCard(userId); emit('fruitwheel:bets', { roundId, by: c.pid, name: c.name, photo: c.photo, chips }); } catch (e) { logger.error('[fruitwheel] announce', e && e.message); }
  }

  // Continue the loop from whatever is persisted (server start, or after a failed transition).
  async function resume() {
    const saved = await store.tx(async (t) => lockKv(t, KEY));
    if (!saved) return newRound();
    round = saved;
    if (saved.phase === 'betting') { if (now() >= saved.endsAt + LATE_MS) return closeRound(); later(closeRound, Math.max(0, saved.endsAt + LATE_MS - now())); return; }
    if (saved.phase === 'settling') return settle(saved);
    later(newRound, Math.max(0, saved.endsAt - now()));
  }

  return {
    FOODS, CHIPS,
    setEmitter(fn) { emit = fn; },
    view, leaderboard, records,
    async bet(userId, food, chip, idempotencyKey) {
      const [bad] = await place(userId, [{ food, chip, idempotencyKey }]);
      if (bad) throw bad.error;
      return view(userId);
    },
    // Several quick taps in one request. Each chip is debited on its own; the ones that fail are listed in "rejected".
    async betMany(userId, items, roundId) {
      if (!Array.isArray(items) || !items.length || items.length > 30) throw new WalletError('bad_bet', 'Invalid bet list');
      const rejected = (await place(userId, items, roundId)).map((x) => ({ idempotencyKey: x.idempotencyKey, message: x.error.message }));
      return { ...(await view(userId)), rejected };
    },
    // Undo the most recent bet using an idempotent server-side refund.
    async undo(userId, idempotencyKey, roundId) {
      const targetRound = Number(roundId);
      if (!Number.isSafeInteger(targetRound) || targetRound < 1) throw new WalletError('bad_round', 'Invalid round', 400);
      const requestKey = rules.validateIdempotencyKey(idempotencyKey);
      const out = await wallet.withWallets([userId], async ({ t, apply }) => {
        const r = await lockKv(t, KEY);
        const ledgerKey = refundIdentity('undo', targetRound, userId, requestKey);
        const previous = await readRefund(t, userId, ledgerKey);
        if (previous) return { refunded: Math.max(0, previous.delta) };
        if (!r || Number(r.id) !== targetRound || r.phase !== 'betting' || now() >= r.endsAt) throw new WalletError('betting_closed', 'Betting is closed', 409);
        const ops = r.undoRequests || (r.undoRequests = {});
        const digest = ledgerKey.slice(ledgerKey.lastIndexOf(':') + 1);
        const userOps = ops[userId] || (ops[userId] = {});
        if (Object.prototype.hasOwnProperty.call(userOps, digest)) return { refunded: userOps[digest] };
        const entries = r.betEntries || {}; const mine = entries[userId] || [];
        const last = mine.pop(); const popped = last ? [last] : [];
        if (last && last.grp) while (mine.length && mine[mine.length - 1].grp === last.grp) popped.push(mine.pop());
        const back = popped.reduce((a, e) => a + Number(e.amount), 0);
        if (back) await apply({ userId, currency: 'diamonds', delta: back, kind: 'fruitwheel_refund', refType: 'fruitwheel_round', refId: String(r.id), idempotencyKey: ledgerKey });
        userOps[digest] = back;
        const bets = r.bets[userId] || zero(); popped.forEach((e) => { bets[e.food] = Math.max(0, Number(bets[e.food]) - Number(e.amount)); });
        if (!sum(bets)) delete r.bets[userId]; else r.bets[userId] = bets;
        if (!mine.length) delete entries[userId]; else entries[userId] = mine;
        r.betEntries = entries; await t.setKv(KEY, r); round = r;
        return { refunded: back };
      });
      return { ...out, ...(await view(userId)) };
    },
    // Leaving during betting refunds all of the user's open chips.
    async leave(userId, idempotencyKey, roundId) {
      const targetRound = Number(roundId);
      if (!Number.isSafeInteger(targetRound) || targetRound < 1) throw new WalletError('bad_round', 'Invalid round', 400);
      const requestKey = rules.validateIdempotencyKey(idempotencyKey);
      const out = await wallet.withWallets([userId], async ({ t, apply }) => {
        const r = await lockKv(t, KEY);
        const ledgerKey = refundIdentity('refund', targetRound, userId, requestKey);
        const previous = await readRefund(t, userId, ledgerKey);
        if (previous) return { refunded: Math.max(0, previous.delta) };
        if (!r || Number(r.id) !== targetRound || r.phase !== 'betting' || now() >= r.endsAt) throw new WalletError('betting_closed', 'Betting is closed', 409);
        const ops = r.leaveRequests || (r.leaveRequests = {});
        const digest = ledgerKey.slice(ledgerKey.lastIndexOf(':') + 1);
        const userOps = ops[userId] || (ops[userId] = {});
        if (Object.prototype.hasOwnProperty.call(userOps, digest)) return { refunded: userOps[digest] };
        const mine = r.bets[userId]; const total = mine ? sum(mine) : 0;
        if (total) await apply({ userId, currency: 'diamonds', delta: total, kind: 'fruitwheel_refund', refType: 'fruitwheel_round', refId: String(r.id), idempotencyKey: ledgerKey });
        userOps[digest] = total;
        if (total) { delete r.bets[userId]; if (r.betEntries) delete r.betEntries[userId]; }
        await t.setKv(KEY, r); round = r; return { refunded: total };
      });
      return out;
    },
    async start() { stopped = false; await resume(); },
    stop() { stopped = true; if (timer) timers.clearTimeout(timer); },
    _closeRound: closeRound, _round: () => round
  };
}
module.exports = { createFruitWheel, pickFood, expectedReturn, mixReturns, MIXES, MIX_CHANCE, winnerFoods, FOODS, CHIPS };
