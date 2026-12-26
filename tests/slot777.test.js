'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../server/games/slot777');
const { createWalletService } = require('../server/services/walletService');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');
const code = (c) => (e) => e.code === c;
function setup(gridFn) {
  const store = createMemoryWalletStore({ users: [1, 2, 3].map((id) => ({ id, public_id: 'V' + id, display_name: 'Player ' + id })) });
  const wallet = createWalletService({ store });
  const queue = []; let i = 0;
  const rng = { float: () => (queue.length ? queue.shift() : 0.999) };
  const slot = S.createSlot777({ wallet, store, rng, logger: { error() {} } });
  return { store, wallet, slot, rng, queue };
}
// make rng produce a fixed symbol sequence (9 draws per spin)
const floatFor = (idx) => { let acc = 0; const lo = S.SYMBOLS.slice(0, idx).reduce((a, s) => a + s.w, 0); return (lo + S.SYMBOLS[idx].w / 2) / 100; };
const rig = (s, symbols) => symbols.forEach((x) => s.queue.push(floatFor(x)));
const bal = async (s, id) => (await s.store.getBalance(id)).diamonds;

test('rules match the supplied HTML: weights sum 100, bets x5 lines, RTP is exact', () => {
  assert.equal(S.SYMBOLS.reduce((a, s) => a + s.w, 0), 100);
  assert.deepEqual(S.SYMBOLS.map((s) => s.m), [1000, 75, 50, 40, 25, 15, 6]);
  assert.deepEqual(S.BETS, [5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000]);
  assert.ok(Math.abs(S.expectedReturn() - 0.8005) < 0.001);
});
test('evaluate: three of a kind on a row, diagonal, two cherries', () => {
  // grid[reel][row]; row 1 all BELL(1); diag top-left->bottom-right all MANGO(5)? use distinct
  const g = [[0, 1, 4], [3, 1, 5], [2, 1, 3]];
  const r = S.evaluate(g, 10000); assert.equal(r.total, 10000 * 75); assert.equal(r.res.length, 1); assert.equal(r.res[0].name, 'BELL');
  const c = [[6, 1, 2], [6, 3, 4], [3, 5, 1]]; const rc = S.evaluate(c, 5000); assert.equal(rc.total, 5000 * 2); assert.equal(rc.res[0].name, 'CHERRY×2 + ANY');
  const none = S.evaluate([[0, 1, 2], [3, 4, 5], [1, 2, 3]], 5000); assert.equal(none.total, 0);
});
test('spin debits the total bet and credits the win to the real Diamond balance', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 1000000 });
  // draw order is reel0 rows 0..2, reel1 rows 0..2, reel2 rows 0..2: top row = BELL on all three reels, rest CHERRY/MANGO mix
  rig(s, [1, 5, 4, 1, 4, 5, 1, 5, 4]);
  const out = await s.slot.spin(1, 10000, 'slot-key-0001');
  assert.equal(out.bet, 50000); assert.equal(out.win, 10000 * 75); assert.deepEqual(out.grid[0], [1, 5, 4]);
  assert.equal(await bal(s, 1), 1000000 - 50000 + out.win); assert.equal(out.balance, await bal(s, 1));
});
test('same idempotency key replays the SAME result and never charges or pays twice', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 1000000 });
  const a = await s.slot.spin(1, 5000, 'slot-key-0002'); const after = await bal(s, 1);
  const b = await s.slot.spin(1, 5000, 'slot-key-0002');
  assert.equal(b.replayed, true); assert.deepEqual(b.grid, a.grid); assert.equal(b.win, a.win); assert.equal(await bal(s, 1), after);
});
test('invalid bet and insufficient balance are rejected without touching the wallet', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 20000 });
  await assert.rejects(s.slot.spin(1, 7777, 'slot-key-0003'), code('bad_bet'));
  await assert.rejects(s.slot.spin(1, 5000, 'x'), (e) => !!e.code);
  await assert.rejects(s.slot.spin(1, 10000, 'slot-key-0004'), code('insufficient_balance'));
  assert.equal(await bal(s, 1), 20000);
});
test('concurrent spins cannot overdraw the balance', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 100000 });
  const r = await Promise.allSettled([1, 2, 3, 4, 5].map((n) => s.slot.spin(1, 10000, 'slot-key-100' + n))); // each costs 50,000
  const ok = r.filter((x) => x.status === 'fulfilled'); assert.ok(ok.length <= 2 + ok.reduce((n, x) => n + (x.value.win > 0 ? 1 : 0), 0));
  assert.ok((await bal(s, 1)) >= 0);
});
test('leaderboard ranks real winners, hides internal ids, flags me; records show the pattern and balances', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 10000000 }); s.store.seed(2, { diamonds: 10000000 });
  for (let i = 0; i < 12; i++) { await s.slot.spin(1, 5000, 'slot-key-2' + String(i).padStart(3, '0')); await s.slot.spin(2, 5000, 'slot-key-3' + String(i).padStart(3, '0')); }
  const lb = await s.slot.leaderboard(1, 'today'); assert.ok(lb.rows.every((r) => !('userId' in r) && !('id' in r)));
  assert.equal(lb.rows.some((r) => r.me), lb.myRank !== null);
  const rec = await s.slot.records(1); assert.equal(rec.entries.length, 12); const e = rec.entries[0];
  assert.equal(e.bet, 25000); assert.equal(e.to, e.from - e.bet + e.win); assert.equal(e.to, await bal(s, 1));
  const y = await s.slot.leaderboard(1, 'yesterday'); assert.equal(y.rows.length, 0);
});
test('view returns the real balance, bets, symbols and a pool that grows with real bets', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 5000000 });
  const v0 = await s.slot.view(1); assert.equal(v0.balance, 5000000); assert.equal(v0.bets.length, 8); assert.equal(v0.me.name, 'Player 1');
  await s.slot.spin(1, 100000, 'slot-key-4001'); const v1 = await s.slot.view(1);
  assert.equal(v1.balance, await bal(s, 1)); assert.ok(v1.pool >= v0.pool);
});
