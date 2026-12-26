'use strict';
// Golden Fire Swirl: server data flow (memory store; real PostgreSQL is covered by tests/integration/pg.integration.js on the Termux host)
// plus static guarantees about what the client may render. Real-browser rendering is tests/e2e/frame-render.e2e.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createWalletService } = require('../server/services/walletService');
const G = require('../server/games/gameService');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');

const DAY = 86400000, root = path.join(__dirname, '..');
const rng = { float: () => 0.5, int: () => 0 };
function setup() {
  const store = createMemoryWalletStore({ users: [1, 2, 3].map((id) => ({ id })), gifts: [] });
  const wallet = createWalletService({ store }); const clock = { t: Date.now() };
  return { store, wallet, clock, game: G.createGameService({ wallet, store, rng, now: () => clock.t }) };
}
const dia = async (s, id) => Number((await s.wallet.getBalance(id)).diamonds);

test('purchase deducts exactly 500,000, a failed purchase deducts nothing, a retry with the same key charges once', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 1200000 }); s.store.seed(2, { diamonds: 499999 });
  await assert.rejects(s.game.buyFrame(2, 'golden_fire_swirl', 'poor-key-00001'), (e) => e.code === 'insufficient_balance');
  assert.equal(await dia(s, 2), 499999);
  const a = await s.game.buyFrame(1, 'golden_fire_swirl', 'retry-key-00001');
  assert.equal(await dia(s, 1), 700000); assert.equal(new Date(a.expiresAt).getTime(), s.clock.t + 15 * DAY);
  assert.equal((await s.game.buyFrame(1, 'golden_fire_swirl', 'retry-key-00001')).replayed, true);
  assert.equal(await dia(s, 1), 700000);
});

test('the public active-frame list shows only owners who equipped a still-valid frame (second user sees it, expiry removes it)', async () => {
  const s = setup(); s.store.seed(1, { diamonds: 600000 }); s.store.seed(2, { diamonds: 600000 });
  await s.game.buyFrame(1, 'golden_fire_swirl', 'owner-key-00001'); await s.game.buyFrame(2, 'golden_fire_swirl', 'owner-key-00002');
  assert.deepEqual(await s.game.activeFrames(), [], 'owning is not enough: it must be equipped');
  await s.game.equipFrame(1, 'golden_fire_swirl');
  const list = await s.game.activeFrames();
  assert.deepEqual(list.map((x) => [x.publicId, x.frameId, x.asset]), [['1', 'golden_fire_swirl', '/assets/golden_fire_swirl_frame.svga']]);
  await assert.rejects(s.game.equipFrame(3, 'golden_fire_swirl'), (e) => e.code === 'frame_not_owned'); // a non-owner can never equip
  await s.game.equipFrame(1, null); assert.deepEqual(await s.game.activeFrames(), []);
  await s.game.equipFrame(1, 'golden_fire_swirl'); s.clock.t += 15 * DAY + 1000;
  assert.deepEqual(await s.game.activeFrames(), [], 'expired after 15 days: never visible');
  await assert.rejects(s.game.equipFrame(1, 'golden_fire_swirl'), (e) => e.code === 'frame_not_owned');
});

test('active-frame route is authenticated and PostgreSQL only counts frames valid on the server clock', () => {
  const routes = fs.readFileSync(path.join(root, 'server/routes/games.js'), 'utf8');
  assert.match(routes, /app\.get\('\/api\/store\/frames\/active', auth,/);
  const pg = fs.readFileSync(path.join(root, 'server/wallet/pgWalletStore.js'), 'utf8');
  assert.match(pg, /async activeFrames\(\)[\s\S]{0,700}f\.expires_at>now\(\)/);
});

test('the same real SVGA asset is used everywhere; no static image substitute and no localStorage for other users\' frames', () => {
  const mod = fs.readFileSync(path.join(root, 'public/js/vox-frame.js'), 'utf8');
  assert.match(mod, /new S\.Parser\(\)\.load\(FRAMES\[frameId\]\.asset/); assert.match(mod, /new w\.SVGA\.Player|new S\.Player/);
  assert.ok(!/localStorage|sessionStorage/.test(mod));
  assert.match(mod, /\/assets\/golden_fire_swirl_frame\.svga/);
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  assert.ok(html.includes('/js/vox-frame.js"'), 'module loaded in the page');
  const oldCanvas = 'canvas id=' + String.fromCharCode(34) + "'+id+";
  assert.ok(fs.readFileSync(path.join(root, 'source/VoxLiva-Clean-Fixed.html'), 'utf8').includes(oldCanvas), 'sanity: the needle exists in the unpatched source');
  assert.ok(!html.includes(oldCanvas), 'shop preview is no longer a canvas handed to the wrong document');
  assert.ok(html.includes('data-vx-mount=golden_fire_swirl'));
  assert.ok(fs.readFileSync(path.join(root, 'frontend/room-bridge.inc.js'), 'utf8').includes("s.src = '/js/vox-frame.js'"), 'room iframe loads the module');
});

test('the remaining-time countdown exists only inside Frame Shop', () => {
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const shopStart = html.indexOf('function frameById'), shopEnd = html.indexOf('@@LT@@/script>', shopStart);
  assert.ok(shopStart > 0 && shopEnd > shopStart);
  const idx = (re) => { const o = []; let m; const g = new RegExp(re, 'g'); while ((m = g.exec(html))) o.push(m.index); return o; };
  for (const i of idx('formatFrameTime\\(')) assert.ok(i >= shopStart && i <= shopEnd, 'countdown outside Frame Shop at ' + i);
  for (const i of idx('data-frame-timer')) assert.ok(i >= shopStart && i <= shopEnd);
  const paint = html.slice(html.indexOf('paintUserFrame(profile){'), html.indexOf('function countFollowing()'));
  assert.ok(paint.length > 100 && !/expires|remaining|left|countdown/i.test(paint.replace(/frameEvents/g, '')), 'profile/Events painter shows no expiry');
  const mod = fs.readFileSync(path.join(root, 'public/js/vox-frame.js'), 'utf8');
  assert.ok(!/expires|remaining|countdown/i.test(mod));
});

test('profile Events lists the purchased frame only from server data, and the profile frame comes from the server profile', () => {
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  assert.ok(html.includes("var events=profile&&profile.frameEvents||[]"));
  assert.ok(!html.includes("avEl.setAttribute('data-vx-frame','golden_fire_swirl')"), 'profile page must not show the frame');
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'vox-frame.js'), 'utf8').includes("SEAT_SEL = ['.seat', '#hostRow']"), 'frames only on room seats');
  const svc = fs.readFileSync(path.join(root, 'server/services/profileService.js'), 'utf8');
  assert.match(svc, /frameEvents/);
});
