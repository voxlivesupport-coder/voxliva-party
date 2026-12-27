'use strict';
// Server-authoritative Teen Patti (3 chairs A/B/C, 20s betting, winner pays 2.9x). Cards, pots, bets and payouts live
// on the server; the round is persisted in game_state so a restart can settle or refund correctly.
// Hand evaluation ported from the old PingPong teenPattiServer.js (reviewed); wallet/persistence rewritten for Postgres.
const crypto = require('crypto');
const rules = require('../services/walletRules');
const { WalletError } = rules;

const CHIPS = [1000, 100000, 500000, 1000000, 5000000, 25000000];   // chip values in the game screen (5M and 25M added 2026-12-12)
const SIDES = ['A', 'B', 'C'];
const PAYOUT = 2.9, BET_MS = 20000, RESULT_MS = 4000;
const SUITS = [{ s: '♠', j: 0, red: false }, { s: '♥', j: 1, red: true }, { s: '♣', j: 2, red: false }, { s: '♦', j: 3, red: true }];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SUIT_RANK = { '♠': 4, '♥': 3, '♣': 2, '♦': 1 };
const defaultRng = { int: (n) => crypto.randomInt(0, n) };

function deal(rng = defaultRng) {
  const deck = [];
  for (let v = 2; v <= 14; v++) for (const s of SUITS) deck.push({ r: RANKS[v - 2], v, s: s.s, j: s.j, red: s.red });
  for (let i = deck.length - 1; i > 0; i--) { const j = rng.int(i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  return { A: deck.slice(0, 3), B: deck.slice(3, 6), C: deck.slice(6, 9) };
}
function evaluate(cards) {
  let c = [...cards].sort((a, b) => b.v - a.v);
  const flush = c.every((x) => x.j === c[0].j);
  let low = false, seq = c[0].v - c[1].v === 1 && c[1].v - c[2].v === 1;
  if (!seq && c[0].v === 14 && c[1].v === 3 && c[2].v === 2) { seq = true; low = true; c = [c[1], c[2], c[0]]; }
  let cat;
  if (c[0].v === c[1].v && c[1].v === c[2].v) cat = 6;
  else if (seq && flush) cat = 5; else if (flush) cat = 4; else if (seq) cat = 3;
  else if (c[0].v === c[1].v || c[1].v === c[2].v) { cat = 2; if (c[1].v === c[2].v) c = [c[1], c[2], c[0]]; }
  else cat = 1;
  return { cat, key: c.map((x) => (low && x.v === 14 ? 1 : x.v)), suits: c.map((x) => SUIT_RANK[x.s]), name: { 6: 'Trail', 5: 'Straight Flush', 4: 'Flush', 3: 'Straight', 2: 'Pair', 1: 'High Card' }[cat] };
}
function compare(a, b) { if (a.cat !== b.cat) return a.cat - b.cat; for (const f of ['key', 'suits']) for (let i = 0; i < 3; i++) { const d = a[f][i] - b[f][i]; if (d) return d; } return 0; }
function pickWinner(hands) { const ev = {}; for (const s of SIDES) ev[s] = evaluate(hands[s]); return { winner: SIDES.reduce((w, s) => (compare(ev[s], ev[w]) > 0 ? s : w), 'A'), handNames: Object.fromEntries(SIDES.map((s) => [s, ev[s].name])) }; }
const payoutFor = (amount) => Math.floor(amount * PAYOUT);

function createTeenPatti({ wallet, store, rng = defaultRng, now = Date.now, timers = { setTimeout, clearTimeout }, dealFn = deal, resolveUser = null, logger = console }) {
  const KEY = 'tp:round', HIST = 'tp:history';
  let round = null, emit = () => {}, timer = null, stopped = false;
  const lockKv = (t, key) => (t.lockKv ? t.lockKv(key) : t.getKv(key));
  const later = (fn, ms) => { if (stopped) return; timer = timers.setTimeout(() => { fn().catch((e) => { logger.error('[teenpatti]', e && e.message); later(resume, 1000); }); }, ms); if (timer && timer.unref) timer.unref(); };

  async function view(userId) {
    const r = (await (store.getKv ? store.getKv(KEY) : store.tx((t) => t.getKv(KEY)))) || round;
    if (!r) return { phase: 'idle' };
    round = r;
    const done = r.phase === 'result';
    const mine = (r.bets[userId] || { A: 0, B: 0, C: 0 });
    const hist = (await (store.getKv ? store.getKv(HIST) : store.tx((t) => t.getKv(HIST)))) || [];
    const balance = (await wallet.getBalance(userId)).diamonds;
    const hot = Object.entries(r.bets).map(([uid, b]) => ({ userId: Number(uid), bet: b.A + b.B + b.C })).sort((a, b) => b.bet - a.bet || a.userId - b.userId).slice(0, 3);
    const hotNamed = resolveUser ? await Promise.all(hot.map(async (h) => ({ ...h, user: await resolveUser(h.userId) }))) : hot;
    return { balance, roundId: r.id, phase: r.phase, endsAt: r.endsAt, serverNow: now(), pots: { ...r.pots }, myBets: mine, chips: CHIPS, payout: PAYOUT,
      cards: done ? r.hands : null, winner: done ? r.winner : null, handNames: done ? r.handNames : null, hot: hotNamed, history: hist.slice(-20) };
  }

  async function newRound() {
    const result = await store.tx(async (t) => {
      const current = await lockKv(t, KEY);
      if (current && (current.phase !== 'result' || now() < current.endsAt)) return { round: current, created: false };
      const meta = (await lockKv(t, 'tp:meta')) || { last: 0 }; meta.last += 1; await t.setKv('tp:meta', meta);
      const r = { id: meta.last, phase: 'betting', startedAt: now(), endsAt: now() + BET_MS, hands: dealFn(rng), bets: {}, pots: { A: 0, B: 0, C: 0 }, winner: null, handNames: null };
      await t.setKv(KEY, r); return { round: r, created: true };
    });
    round = result.round;
    if (result.created) emit('tp:round', { roundId: round.id, endsAt: round.endsAt, serverNow: now(), pots: round.pots });
    if (round.phase === 'betting') later(closeRound, Math.max(0, round.endsAt - now()));
    else if (round.phase === 'settling') later(() => settle(round), 0);
    else later(newRound, Math.max(0, round.endsAt - now()));
  }

  // Phase 1: freeze betting + pick winner (round row only, no wallets => no lock-order cycle with bets).
  async function closeRound() {
    const frozen = await store.tx(async (t) => {
      const cur = await lockKv(t, KEY); if (!cur || cur.phase !== 'betting' || now() < cur.endsAt) return cur;
      const { winner, handNames } = pickWinner(cur.hands); cur.phase = 'settling'; cur.winner = winner; cur.handNames = handNames; await t.setKv(KEY, cur); return cur;
    });
    if (!frozen || frozen.phase !== 'settling') return;
    await settle(frozen);
  }
  // Phase 2: pay winners exactly once (ledger key per user), then publish the result.
  async function settle(r) {
    const winners = Object.entries(r.bets).map(([uid, b]) => ({ userId: Number(uid), amount: b[r.winner] || 0 })).filter((w) => w.amount > 0);
    const done = await wallet.withWallets(winners.map((w) => w.userId), async ({ t, apply }) => {
      const cur = await lockKv(t, KEY);
      if (!cur || cur.id !== r.id || cur.phase !== 'settling') return null;
      for (const w of winners) {
        const key = `tp-win:${r.id}:${w.userId}`;
        if (!(await t.hasLedgerKey(w.userId, 'diamonds', key))) await apply({ userId: w.userId, currency: 'diamonds', delta: payoutFor(w.amount), kind: 'teenpatti_win', refType: 'tp_round', refId: String(r.id), idempotencyKey: key });
      }
      cur.phase = 'result'; cur.endsAt = now() + RESULT_MS; await t.setKv(KEY, cur);
      const hist = (await lockKv(t, HIST)) || []; hist.push({ roundId: cur.id, winner: cur.winner, handNames: cur.handNames, at: new Date(now()).toISOString() }); await t.setKv(HIST, hist.slice(-100));
      return cur;
    });
    if (!done) return;
    round = done;
    emit('tp:result', { roundId: done.id, winner: done.winner, cards: done.hands, handNames: done.handNames, pots: done.pots, endsAt: done.endsAt, winners: winners.map((w) => ({ userId: w.userId, payout: payoutFor(w.amount) })) });
    later(newRound, RESULT_MS);
  }

  async function resume() {
      const saved = await store.tx(async (t) => lockKv(t, KEY));
      if (!saved) return newRound();
      round = saved;
      if (saved.phase === 'betting') { if (now() >= saved.endsAt) return closeRound(); later(closeRound, Math.max(0, saved.endsAt - now())); return; }
      if (saved.phase === 'settling') return settle(saved);
      if (now() >= saved.endsAt) return newRound();
      later(newRound, Math.max(0, saved.endsAt - now()));
    }

  return {
    CHIPS, SIDES, PAYOUT,
    setEmitter(fn) { emit = fn; },
    view,
    async bet(userId, side, amount, idempotencyKey) {
      const key = rules.validateIdempotencyKey(idempotencyKey);
      if (!SIDES.includes(side) || !CHIPS.includes(Number(amount))) throw new WalletError('bad_bet', 'Invalid chair or chip');
      const amt = Number(amount), receivedAt = now();
      const cur = await wallet.withWallets([userId], async ({ t, apply }) => {
        const r = await lockKv(t, KEY);
        if (await t.hasLedgerKey(userId, 'diamonds', key)) return { ...r, _replayed: true };
        if (!r || r.phase !== 'betting' || receivedAt >= r.endsAt) throw new WalletError('betting_closed', 'Betting is closed', 409);
        await apply({ userId, currency: 'diamonds', delta: -amt, kind: 'teenpatti_bet', refType: 'tp_round', refId: String(r.id), idempotencyKey: key, meta: { side } });
        const mine = r.bets[userId] || (r.bets[userId] = { A: 0, B: 0, C: 0 }); mine[side] += amt; r.pots[side] += amt;
        await t.setKv(KEY, r); return r;
      });
      if (!cur._replayed) { round = cur; emit('tp:pots', { roundId: cur.id, pots: { ...cur.pots } }); }
      return view(userId);
    },
    // Start the loop; if a persisted round exists (restart/crash) it is settled first so no bet is lost.
    async start() { stopped = false; await resume(); },
    stop() { stopped = true; if (timer) timers.clearTimeout(timer); },
    _closeRound: closeRound, _round: () => round
  };
}
module.exports = { createTeenPatti, deal, evaluate, compare, pickWinner, payoutFor, CHIPS, SIDES, PAYOUT };
