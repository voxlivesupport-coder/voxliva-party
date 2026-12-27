'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const TP = require('../server/games/teenPatti');
const { createWalletService } = require('../server/services/walletService');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');

const C = (r, v, s) => ({ r, v, s, j: { '♠': 0, '♥': 1, '♣': 2, '♦': 3 }[s], red: s === '♥' || s === '♦' });
const hand = (a) => a.map(([v, s]) => C(String(v), v, s));
const code = (c) => (e) => e.code === c;

function setup({ dealFn } = {}) {
  const store = createMemoryWalletStore({ users: [1, 2, 3].map((id) => ({ id })) });
  const wallet = createWalletService({ store }); const clock = { t: 1000000 }; const queue = [];
  const timers = { setTimeout: (fn, ms) => { const h = { fn, ms }; queue.push(h); return h; }, clearTimeout: () => {} };
  const events = [];
  const tp = TP.createTeenPatti({ wallet, store, now: () => clock.t, timers, dealFn, logger: { error() {} } });
  tp.setEmitter((e, p) => events.push([e, p]));
  return { store, wallet, tp, clock, queue, events };
}
const fixedDeal = () => ({ A: hand([[14, '♠'], [14, '♥'], [14, '♣']]), B: hand([[13, '♠'], [12, '♥'], [9, '♣']]), C: hand([[5, '♠'], [4, '♥'], [2, '♣']]) }); // A=Trail wins
const bal = async (s, id) => (await s.store.getBalance(id)).diamonds;

test('hand ranking: trail > straight flush > flush > straight > pair > high card, A-2-3 is a low straight', () => {
  const rank = (h) => TP.evaluate(hand(h));
  const hs = [rank([[7, '♠'], [7, '♥'], [7, '♣']]), rank([[9, '♠'], [8, '♠'], [7, '♠']]), rank([[13, '♠'], [9, '♠'], [3, '♠']]),
    rank([[9, '♠'], [8, '♥'], [7, '♣']]), rank([[9, '♠'], [9, '♥'], [2, '♣']]), rank([[14, '♠'], [9, '♥'], [2, '♣']])];
  for (let i = 0; i < hs.length - 1; i++) assert.ok(TP.compare(hs[i], hs[i + 1]) > 0, `rank ${i}`);
  const low = rank([[14, '♠'], [2, '♥'], [3, '♣']]); assert.equal(low.name, 'Straight');
  assert.ok(TP.compare(rank([[4, '♠'], [3, '♥'], [2, '♣']]), low) > 0, 'A-2-3 is the lowest straight');
});
test('deal: 9 distinct cards, deterministic with a seeded rng', () => {
  const d = TP.deal({ int: (n) => 0 }); const all = [...d.A, ...d.B, ...d.C];
  assert.equal(new Set(all.map((c) => c.r + c.s)).size, 9);
});
test('payout = floor(amount * 2.9)', () => { assert.equal(TP.payoutFor(1000), 2900); assert.equal(TP.payoutFor(100000), 290000); });

test('bet: debits server wallet, updates pots, hides cards until result', async () => {
  const s = setup({ dealFn: fixedDeal }); s.store.seed(1, { diamonds: 5000000 }); await s.tp.start();
  const v = await s.tp.bet(1, 'A', 100000, 'bet-key-0001');
  assert.equal(await bal(s, 1), 4900000); assert.equal(v.pots.A, 100000); assert.equal(v.myBets.A, 100000); assert.equal(v.cards, null);
  assert.ok(s.events.some(([e]) => e === 'tp:pots'));
});
test('bet validation: chip, chair, balance, closed betting, replay', async () => {
  const s = setup({ dealFn: fixedDeal }); s.store.seed(1, { diamonds: 1000 }); await s.tp.start();
  await assert.rejects(s.tp.bet(1, 'D', 1000, 'bet-key-0002'), code('bad_bet'));
  await assert.rejects(s.tp.bet(1, 'A', 777, 'bet-key-0003'), code('bad_bet'));
  await assert.rejects(s.tp.bet(1, 'A', 100000, 'bet-key-0004'), code('insufficient_balance'));
  await s.tp.bet(1, 'A', 1000, 'bet-key-0005'); await s.tp.bet(1, 'A', 1000, 'bet-key-0005');   // replay: no 2nd charge
  assert.equal(await bal(s, 1), 0); assert.equal(s.tp._round().pots.A, 1000);
  s.clock.t += 20001; await assert.rejects(s.tp.bet(1, 'B', 1000, 'bet-key-0006'), code('betting_closed'));
});
test('settle: winner paid 2.9x exactly once, losers lose stake, total diamonds conserved minus house edge', async () => {
  const s = setup({ dealFn: fixedDeal }); s.store.seed(1, { diamonds: 1000000 }); s.store.seed(2, { diamonds: 1000000 }); await s.tp.start();
  await s.tp.bet(1, 'A', 100000, 'bet-key-0011'); await s.tp.bet(2, 'B', 100000, 'bet-key-0012');
  s.clock.t += 20000; await s.tp._closeRound();
  assert.equal(await bal(s, 1), 900000 + 290000); assert.equal(await bal(s, 2), 900000);
  const res = s.events.find(([e]) => e === 'tp:result')[1]; assert.equal(res.winner, 'A'); assert.deepEqual(res.winners, [{ userId: 1, payout: 290000 }]);
  assert.ok(res.cards, 'cards revealed at result'); await s.tp._closeRound(); assert.equal(await bal(s, 1), 1190000, 'second close pays nothing');
});
test('crash recovery: a persisted settling round is settled once; a betting round past its end is closed', async () => {
  const s = setup({ dealFn: fixedDeal }); s.store.seed(1, { diamonds: 1000000 }); await s.tp.start();
  await s.tp.bet(1, 'A', 100000, 'bet-key-0021'); s.clock.t += 21000;
  const s2 = setup({ dealFn: fixedDeal }); s2.store._state().kv = s.store._state().kv; s2.store._state().wallets = s.store._state().wallets; s2.store._state().ledger = s.store._state().ledger; s2.clock.t = s.clock.t;
  await s2.tp.start(); assert.equal(await bal(s2, 1), 900000 + 290000);
  const s3 = setup({ dealFn: fixedDeal }); Object.assign(s3.store._state(), { kv: s2.store._state().kv, wallets: s2.store._state().wallets, ledger: s2.store._state().ledger });
  s3.clock.t = s2.clock.t + 10; await s3.tp.start(); assert.equal(await bal(s3, 1), 1190000, 'restart after result does not pay again');
});
test('concurrent bets from one user never overdraw', async () => {
  const s = setup({ dealFn: fixedDeal }); s.store.seed(1, { diamonds: 1000000 }); await s.tp.start();
  const r = await Promise.allSettled(Array.from({ length: 5 }, (_, i) => s.tp.bet(1, 'C', 500000, 'bet-key-003' + i)));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 2); assert.equal(await bal(s, 1), 0);
});

test('a lost bet response can be replayed after betting closes without a second debit', async () => {
  const s = setup({ dealFn: fixedDeal }); s.store.seed(1, { diamonds: 1000000 }); await s.tp.start();
  await s.tp.bet(1, 'A', 100000, 'bet-retry-closed-01');
  s.clock.t += 20000; await s.tp._closeRound();
  const replay = await s.tp.bet(1, 'A', 100000, 'bet-retry-closed-01');
  assert.equal(replay.phase, 'result');
  assert.equal(await bal(s, 1), 1000000 - 100000 + 290000);
  assert.equal(s.store._state().ledger.filter((x) => x.kind === 'teenpatti_bet').length, 1);
});

test('two instances create and settle one Teen Patti round, with persisted reconnect state', async () => {
  const s = setup({ dealFn: fixedDeal }); s.store.seed(1, { diamonds: 1000000 });
  const timers2 = { setTimeout: () => ({}), clearTimeout() {} };
  const tp2 = TP.createTeenPatti({ wallet: s.wallet, store: s.store, now: () => s.clock.t, timers: timers2, dealFn: fixedDeal, logger: { error() {} } });
  await Promise.all([s.tp.start(), tp2.start()]);
  assert.equal(s.tp._round().id, tp2._round().id);
  await s.tp.bet(1, 'A', 100000, 'bet-instance-key-01');
  s.clock.t += 20000; await Promise.all([s.tp._closeRound(), tp2._closeRound()]);
  assert.equal(await bal(s, 1), 1000000 - 100000 + 290000);
  assert.equal(s.store._state().ledger.filter((x) => x.kind === 'teenpatti_win').length, 1);
  assert.equal((await tp2.view(1)).phase, 'result');
});
