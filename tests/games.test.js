'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWalletService } = require('../server/services/walletService');
const G = require('../server/games/gameService');
const { createPk, teamOf } = require('../server/games/pk');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');

const GIFTS = [{ id: 'dragon', name: 'Dragon', diamond_cost: 500000, bean_reward: 0, active: true }, { id: 'lips', name: 'Lips', diamond_cost: 100, bean_reward: 100, active: true }];
const rngOf = ({ floats = [], ints = [] } = {}) => { let f = 0, i = 0; return { float: () => (f < floats.length ? floats[f++] : 0.5), int: (n) => (i < ints.length ? ints[i++] % n : 0) }; };
function setup(rng, nowMs = Date.now()) {
  const store = createMemoryWalletStore({ users: [1, 2, 3, 4, 5].map((id) => ({ id })), gifts: GIFTS });
  const wallet = createWalletService({ store }); const clock = { t: nowMs };
  const game = G.createGameService({ wallet, store, rng: rng || rngOf(), now: () => clock.t });
  return { store, wallet, game, clock };
}
const bal = (s, id) => s.store.getBalance(id);
const code = (c) => (e) => e.code === c;
const total = async (s, ids, cur = 'diamonds') => { let n = 0; for (const id of ids) n += (await s.store.getBalance(id))[cur]; return n; };

test('racing table returns 95% (old HTML table paid 210%)', () => { assert.ok(Math.abs(G.racingExpectedReturn() - 0.95) < 1e-9); });
test('race payout boundaries', () => { for (const [r, w] of [[0, 0], [0.5, 0], [0.5001, 10], [0.8, 10], [0.8001, 20], [0.95, 20], [0.9501, 70], [0.999, 70]]) assert.equal(G.raceWin(r), w); });

test('race: bet taken, result drawn server-side, win credited; insufficient balance blocked', async () => {
  const s = setup(rngOf({ floats: [0.9, 0.1, 0.99] })); s.store.seed(1, { diamonds: 25 });
  assert.equal((await s.game.playRace(1, 'race-key-001')).win, 20); assert.equal((await bal(s, 1)).diamonds, 35);
  assert.equal((await s.game.playRace(1, 'race-key-002')).win, 0); assert.equal((await bal(s, 1)).diamonds, 25);
  const poor = setup(); poor.store.seed(1, { diamonds: 9 });
  await assert.rejects(poor.game.playRace(1, 'race-key-003'), code('insufficient_balance')); assert.equal((await bal(poor, 1)).diamonds, 9);
});
test('race: replay is not charged twice; daily cap enforced', async () => {
  const s = setup(rngOf({ floats: [0.1] })); s.store.seed(1, { diamonds: 1000 });
  await s.game.playRace(1, 'race-same-01'); assert.equal((await s.game.playRace(1, 'race-same-01')).replayed, true); assert.equal((await bal(s, 1)).diamonds, 990);
  const c = setup(); c.store.seed(1, { diamonds: 100000 }); const lim = G.createGameService({ wallet: c.wallet, store: c.store, rng: rngOf({ floats: [0.1] }), config: { racingDailyCap: 3 } });
  for (let i = 0; i < 3; i++) await lim.playRace(1, 'cap-key-000' + i);
  await assert.rejects(lim.playRace(1, 'cap-key-0009'), code('daily_limit'));
});
test('red packet: 20-120, once per UTC day, concurrent claims pay once', async () => {
  const s = setup(rngOf({ ints: [0] })); const r = await s.game.claimRedPacket(1); assert.equal(r.amount, 20);
  await assert.rejects(s.game.claimRedPacket(1), code('already_claimed'));
  s.clock.t += 86400000; const s2 = await s.game.claimRedPacket(1); assert.ok(s2.amount >= 20 && s2.amount <= 120);
  const c = setup(); const res = await Promise.allSettled(Array.from({ length: 6 }, () => c.game.claimRedPacket(2)));
  assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1); assert.ok((await bal(c, 2)).diamonds >= 20);
  const hi = setup(rngOf({ ints: [100] })); assert.equal((await hi.game.claimRedPacket(1)).amount, 120);
});
test('lucky shares: n shares, each >= 1, exact total', () => {
  for (const [amt, n] of [[60000, 10], [300000, 50], [150000, 20]]) { const sh = G.luckyShares(amt, n, { float: Math.random }); assert.equal(sh.length, n); assert.equal(sh.reduce((a, b) => a + b, 0), amt); assert.ok(sh.every((x) => x >= 1)); }
});
test('lucky bag: money is conserved, unused shares refunded, receivers credited', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 100000 });
  const r = await s.game.sendLuckyBag({ senderId: 1, roomId: 7, seatedUserIds: [1, 2, 3], amount: 60000, users: 10, idempotencyKey: 'bag-key-0001' });
  assert.equal(r.claims.length, 2); assert.ok(r.refunded > 0);
  assert.equal(await total(s, [1, 2, 3]), 100000);                       // nothing created or destroyed
  assert.equal((await bal(s, 1)).diamonds, 100000 - 60000 + r.refunded);
  for (const c of r.claims) assert.equal((await bal(s, c.userId)).diamonds, c.amount);
  assert.equal(s.store._state().bags.length, 1);
});
test('lucky bag: validation, replay, insufficient, nobody seated', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 100000 });
  const bag = (o) => s.game.sendLuckyBag({ senderId: 1, roomId: 7, seatedUserIds: [2, 3], amount: 60000, users: 10, idempotencyKey: 'bag-key-valid', ...o });
  await assert.rejects(bag({ amount: 1 }), code('bad_amount')); await assert.rejects(bag({ users: 7 }), code('bad_users'));
  await assert.rejects(bag({ seatedUserIds: [1] }), code('no_receivers')); await assert.rejects(bag({ idempotencyKey: 'x' }), code('bad_idempotency_key'));
  await bag({}); assert.equal((await bag({})).replayed, true); assert.equal(s.store._state().bags.length, 1);
  const poor = setup(); poor.store.seed(1, { diamonds: 100 });
  await assert.rejects(poor.game.sendLuckyBag({ senderId: 1, roomId: 7, seatedUserIds: [2], amount: 60000, users: 10, idempotencyKey: 'bag-key-poor1' }), code('insufficient_balance'));
  assert.equal((await bal(poor, 2)).diamonds, 0); assert.equal(poor.store._state().bags.length, 0);
});
test('rocket: gifts fill the bar, a full bar queues one reward, paid exactly once', async () => {
  const s = setup(rngOf({ ints: [1, 2] })); s.store.seed(1, { diamonds: 5000000 });
  const send = (key, qty) => s.wallet.sendGift({ senderId: 1, receiverIds: [2], giftId: 'dragon', quantity: qty, roomId: 7, idempotencyKey: key, hooks: [s.game.rocketHook({ roomId: 7, presentUserIds: [1, 2, 3] })] });
  const a = await send('rocket-key-01', 3);                               // 1.5M, below the 2M target
  assert.equal(a.extra[0].rocketBar, 1500000); assert.equal(a.extra[0].launches, 0); assert.deepEqual(await s.game.payRockets(7), []);
  const b = await send('rocket-key-02', 1);                               // 2.0M reached
  assert.equal(b.extra[0].launches, 1); assert.equal(b.extra[0].rocketBar, 0);
  const paid = await s.game.payRockets(7); assert.equal(paid.length, 1); assert.equal(paid[0].winnerId, 2); assert.equal(paid[0].amount, 30000);
  assert.deepEqual(await s.game.payRockets(7), []);                       // second call pays nothing
  assert.equal((await bal(s, 2)).diamonds, 30000);
});
test('rocket: a failed gift rolls back the bar too', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 10 });
  await assert.rejects(s.wallet.sendGift({ senderId: 1, receiverIds: [2], giftId: 'dragon', quantity: 1, idempotencyKey: 'rocket-fail-1', hooks: [s.game.rocketHook({ roomId: 7, presentUserIds: [1, 2] })] }), code('insufficient_balance'));
  assert.equal(s.store._state().kv.size, 0);
});
test('gift stats: sender wealth and receiver charm counters update atomically', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 1000 });
  await s.wallet.sendGift({ senderId: 1, receiverIds: [2, 3], giftId: 'lips', quantity: 2, idempotencyKey: 'stats-key-01' });
  assert.deepEqual(await s.wallet.getStats(1), { gifted: 200, received: 0 }); assert.deepEqual(await s.wallet.getStats(2), { gifted: 0, received: 100 });
});
test('frames: only Golden Fire Swirl is sold for 500,000 diamonds for 15 days; purchase is idempotent and equip expires', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 1100000 }); const day = 86400000;
  assert.deepEqual(Object.keys(s.game.constants.FRAMES), ['golden_fire_swirl']);
  await assert.rejects(s.game.equipFrame(1, 'golden_fire_swirl'), code('frame_not_owned')); await assert.rejects(s.game.buyFrame(1, 'gold', 'frame-key-0001'), code('frame_not_found'));
  const a = await s.game.buyFrame(1, 'golden_fire_swirl', 'frame-key-0001'); assert.equal(new Date(a.expiresAt).getTime(), s.clock.t + 15 * day);
  assert.equal((await s.game.buyFrame(1, 'golden_fire_swirl', 'frame-key-0001')).replayed, true); assert.equal((await bal(s, 1)).diamonds, 600000);
  const b = await s.game.buyFrame(1, 'golden_fire_swirl', 'frame-key-0002'); assert.equal(new Date(b.expiresAt).getTime(), s.clock.t + 30 * day);
  assert.deepEqual(await s.game.equipFrame(1, 'golden_fire_swirl'), { equipped: 'golden_fire_swirl' });
  s.clock.t += 31 * day; await assert.rejects(s.game.equipFrame(1, 'golden_fire_swirl'), code('frame_not_owned'));
  assert.deepEqual(await s.game.equipFrame(1, null), { equipped: null });
  const poor = setup(); poor.store.seed(1, { diamonds: 5 }); await assert.rejects(poor.game.buyFrame(1, 'golden_fire_swirl', 'frame-key-0003'), code('insufficient_balance'));
});
test('PK: team split by seat, only scores while running, result and draw', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(teamOf), [0, 0, 1, 1, 0, 0, 1, 1]);
  const pk = createPk(); assert.equal(pk.snapshot().on, false);
  assert.throws(() => pk.open(7), code('bad_pk_minutes')); assert.throws(() => pk.start(0), code('pk_off'));
  pk.open(5); assert.equal(pk.add([{ seat: 0, diamonds: 100 }]).length, 0);
  const st = pk.start(1000); assert.equal(st.endsAt, 1000 + 300000);
  assert.throws(() => pk.open(10), code('pk_running')); pk.add([{ seat: 0, diamonds: 100 }, { seat: 2, diamonds: 40 }]);
  const end = pk.end(); assert.equal(end.result.winner, 0); assert.equal(end.result.a, 100); assert.equal(end.result.b, 40); assert.equal(end.result.mvp, 0); assert.equal(pk.add([{ seat: 1, diamonds: 5 }]).length, 0);
  pk.start(2000); pk.add([{ seat: 0, diamonds: 5 }, { seat: 2, diamonds: 5 }]); assert.equal(pk.end().result.winner, -1);
  assert.equal(pk.close().on, false);
});

test('PK: a gift transaction is scored once, never after the deadline, gifters ranked per team', () => {
  const pk = createPk(); pk.open(5); pk.start(1000);
  const me = { id: '50001', n: 'Amy' };
  assert.equal(pk.add([{ seat: 2, diamonds: 100 }], { at: 2000, eventId: 'tx1', sender: me }).length, 1);
  assert.equal(pk.add([{ seat: 2, diamonds: 100 }], { at: 2000, eventId: 'tx1', sender: me }).length, 0);       // replay
  assert.equal(pk.add([{ seat: 0, diamonds: 70 }], { at: 301000, eventId: 'tx2', sender: me }).length, 0);       // at == deadline: late
  assert.equal(pk.add([{ seat: 0, diamonds: 70 }], { at: 300999, eventId: 'tx3', sender: me }).length, 1);
  assert.equal(pk.add([{ seat: 8, diamonds: 70 }], { at: 2000, eventId: 'tx4' }).length, 0);                      // throne seat: no team
  const s = pk.snapshot(); assert.deepEqual(s.teams, [70, 100]); assert.deepEqual(s.gifters[1], [{ id: '50001', n: 'Amy', d: 100 }]);
  assert.equal(pk.end(5).result.winner, 1);
  const r = createPk().restore({ mins: 5, endsAt: 99, battleId: '9', events: [{ key: 'tx1', seat: 2, diamonds: 100, sender: me }] });
  assert.deepEqual(r.teams, [0, 100]);
});
