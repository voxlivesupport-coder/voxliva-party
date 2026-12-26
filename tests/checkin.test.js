'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWalletService } = require('../server/services/walletService');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');
const rules = require('../server/services/walletRules');

const DAY = 86400000, T0 = Date.parse('2026-11-10T10:00:00Z');
const setup = () => { const store = createMemoryWalletStore({ users: [{ id: 1 }, { id: 2 }], gifts: [] }); return { store, svc: createWalletService({ store }) }; };
const code = (c) => (e) => e.code === c;

test('reward table equals the HTML table', () => assert.deepEqual([...rules.CHECKIN_REWARDS], [10000, 20000, 30000, 40000, 50000, 60000, 100000]));

test('first claim pays 10000 diamonds, writes a ledger row, and a second claim the same UTC day is refused', async () => {
  const { svc, store } = setup();
  const r = await svc.dailyCheckin(1, T0);
  assert.equal(r.reward, 10000); assert.equal(r.streak, 1); assert.deepEqual(await store.getBalance(1), { diamonds: 10000, beans: 0 });
  const h = await svc.history(1); assert.equal(h[0].kind, 'daily_checkin'); assert.equal(h[0].delta, 10000);
  await assert.rejects(svc.dailyCheckin(1, T0 + 3600000), code('already_checked_in'));
  assert.deepEqual(await store.getBalance(1), { diamonds: 10000, beans: 0 });
});

test('7-day streak: total 310000, then complete', async () => {
  const { svc, store } = setup(); let total = 0;
  for (let i = 0; i < 7; i++) { const r = await svc.dailyCheckin(1, T0 + i * DAY); total += r.reward; assert.equal(r.streak, i + 1); }
  assert.equal(total, 310000); assert.deepEqual(await store.getBalance(1), { diamonds: 310000, beans: 0 });
  assert.equal((await svc.history(1, { limit: 100 })).length, 7, 'every day writes one ledger row');
  await assert.rejects(svc.dailyCheckin(1, T0 + 8 * DAY), code('checkin_complete'));
});

test('concurrent taps on the same day pay exactly once', async () => {
  const { svc, store } = setup();
  const res = await Promise.allSettled(Array.from({ length: 10 }, () => svc.dailyCheckin(1, T0)));
  assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1);
  assert.deepEqual(await store.getBalance(1), { diamonds: 10000, beans: 0 });
});

test('state endpoint reflects claim and users are independent', async () => {
  const { svc } = setup();
  let s = await svc.checkinState(1, T0); assert.equal(s.canClaim, true); assert.equal(s.streak, 0);
  await svc.dailyCheckin(1, T0);
  s = await svc.checkinState(1, T0); assert.equal(s.canClaim, false); assert.equal(s.streak, 1);
  s = await svc.checkinState(1, T0 + DAY); assert.equal(s.canClaim, true);
  assert.equal((await svc.checkinState(2, T0)).streak, 0);
});


test('daily reward UI shows only diamond amounts and no vehicle or gift rewards', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '..', 'source', 'VoxLiva-Clean-Fixed.html'), 'utf8');
  const gridStart = source.indexOf('<div class="dg" id="dg">');
  const gridEnd = source.indexOf('</div></div><button class="dsb" id="dsb">', gridStart);
  assert.ok(gridStart >= 0 && gridEnd > gridStart, 'daily reward grid exists');
  const grid = source.slice(gridStart, gridEnd);
  assert.equal((grid.match(/data-day="/g) || []).length, 7, 'all seven days remain');
  for (const amount of ['>10,000<', '>20,000<', '>30,000<', '>40,000<', '>50,000<', '>60,000<', '>100,000<']) assert.ok(grid.includes(amount));
  assert.doesNotMatch(grid, /🏍|🏎|🏅|🎁|🌅|Big Reward|x1 Day|x3 Days|🪙|💰/);
});
