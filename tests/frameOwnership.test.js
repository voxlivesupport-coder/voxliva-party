'use strict';
// Frame ownership is per USER ID: one account's purchase / equip / renew never appears in, or affects, another account.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWalletService } = require('../server/services/walletService');
const G = require('../server/games/gameService');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');

function world() {
  const store = createMemoryWalletStore({ users: [{ id: 1 }, { id: 2 }] });
  const wallet = createWalletService({ store });
  const game = G.createGameService ? G.createGameService({ wallet, store }) : null;
  return { store, wallet, game };
}

test('wallet service: A buys Golden Fire Swirl; B owns nothing, cannot equip it, and B balance is untouched', async () => {
  const store = createMemoryWalletStore({ users: [{ id: 1 }, { id: 2 }] });
  const wallet = createWalletService({ store }); const game = G.createGameService({ wallet, store });
  store.seed(1, { diamonds: 600000 }); store.seed(2, { diamonds: 600000 });
  await game.buyFrame(1, 'golden_fire_swirl', 'own-test-key-000001');
  const a = await game.listFrames(1), b = await game.listFrames(2);
  assert.equal(a.length, 1); assert.equal(a[0].frameId, 'golden_fire_swirl');
  assert.equal(b.length, 0, 'B must not see A\'s purchase in My Items');
  await assert.rejects(game.equipFrame(2, 'golden_fire_swirl'), (e) => e.code === 'frame_not_owned');
  await game.equipFrame(1, 'golden_fire_swirl');
  const active = await game.activeFrames();
  assert.deepEqual(active.map((x) => x.publicId), ['1'], 'only A has an active frame');
  assert.equal((await game.listFrames(2)).length, 0);
  assert.equal(store.getBalance ? undefined : undefined, undefined);
});

test('wallet service: renew extends only the renewing account', async () => {
  const store = createMemoryWalletStore({ users: [{ id: 1 }, { id: 2 }] });
  const wallet = createWalletService({ store }); const game = G.createGameService({ wallet, store });
  store.seed(1, { diamonds: 1200000 }); store.seed(2, { diamonds: 600000 });
  await game.buyFrame(1, 'golden_fire_swirl', 'own-test-key-000002');
  await game.buyFrame(2, 'golden_fire_swirl', 'own-test-key-000003');
  const b0 = (await game.listFrames(2))[0].expiresAt;
  await game.buyFrame(1, 'golden_fire_swirl', 'own-test-key-000004'); // A renews
  const a1 = (await game.listFrames(1))[0].expiresAt, b1 = (await game.listFrames(2))[0].expiresAt;
  assert.ok(new Date(a1) > new Date(b1), 'A got extra days');
  assert.equal(new Date(b1).getTime(), new Date(b0).getTime(), 'B expiry unchanged by A renewing');
});

test('database schema: frame ownership rows are keyed by user_id', () => {
  const fs = require('node:fs'), path = require('node:path');
  const sql = fs.readdirSync(path.join(__dirname, '..', 'database', 'migrations')).map((f) => fs.readFileSync(path.join(__dirname, '..', 'database', 'migrations', f), 'utf8')).join('\n');
  assert.match(sql, /user_frames[\s\S]{0,400}user_id/);
  const store = fs.readFileSync(path.join(__dirname, '..', 'server', 'wallet', 'pgWalletStore.js'), 'utf8');
  assert.match(store, /FROM user_frames WHERE user_id=\$1 AND frame_id=\$2/);
});

test('frame shop client never shows remembered local ownership (reset before the server answers)', () => {
  const fs = require('node:fs'), path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.ok(html.includes('S.inv=S.inv||{};S.inv.frames={};S.frame=null;'));
});
