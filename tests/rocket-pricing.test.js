'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const base = fs.readFileSync(require.resolve('./games.test.js'), 'utf8');
const { zoneOffset, periodRange } = require('../server/services/rankingService');

// Reuse the games test setup (in-memory wallet).
const setup = new Function('require', base.slice(0, base.indexOf("\ntest(")) + '\nreturn setup;')(require);
const open = (c, userId, key) => c.game.openRocket({ userId, roomId: 7, presentUserIds: [userId], idempotencyKey: key });

test('rocket costs 5M then 20M, once per request, never a third', async () => {
  const c = setup(); c.store.seed(1, { diamonds: 26000000 });
  assert.equal((await c.game.rocketPrice(7)).price, 5000000);
  const a = await open(c, 1, 'key-first-0001'); assert.equal(a.price, 5000000); assert.equal(a.balance.diamonds, 21000000);
  const again = await open(c, 1, 'key-first-0001'); assert.equal(again.replayed, true); assert.equal(again.balance.diamonds, 21000000);
  const b = await open(c, 1, 'key-second-002'); assert.equal(b.price, 20000000); assert.equal(b.balance.diamonds, 1000000);
  await assert.rejects(open(c, 1, 'key-third-0003'), /No price/);
});
test('insufficient balance opens nothing', async () => {
  const c = setup(); c.store.seed(1, { diamonds: 4999999 });
  await assert.rejects(open(c, 1, 'key-poor-00001'));
  assert.equal((await c.game.rocketPrice(7)).openingNo, 1);
});
test('midnight follows the configured zone', () => {
  const at = Date.parse('2026-12-26T19:00:00Z');   // 00:30 on the 27th in India
  assert.equal(zoneOffset('Asia/Kolkata', at), 330);
  assert.equal(new Date(periodRange('daily', at, 330).fromMs).toISOString(), '2026-12-26T18:30:00.000Z');
});
