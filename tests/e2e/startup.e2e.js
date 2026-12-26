'use strict';
// Startup / login-first flow in a real browser against a MOCK API: a device without a session ALWAYS opens on the login
// page, then walks country -> profile -> ID -> home step by step; sessions are restored; stale caches never skip login.
const http = require('http'); const fs = require('fs'); const path = require('path'); const assert = require('assert');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/npm-tools/node_modules/playwright')); }
const pub = path.join(__dirname, '..', '..', 'public'); const shots = path.join(__dirname, 'shots');
const db = { user: null, tok: 'a1', rt: 'r1', calls: [], refreshOk: true };
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0]; const chunks = [];
  req.on('data', (d) => chunks.push(d));
  req.on('end', () => {
    if (u.startsWith('/api/')) {
      db.calls.push(req.method + ' ' + u); const raw = Buffer.concat(chunks).toString('utf8'); const j = raw ? JSON.parse(raw) : {};
      if (u === '/api/auth/firebase') { db.user = { id: '48151623', displayName: j.displayName, bio: '', level: 1, country: j.country || 'BD', gender: 'female' }; db.refreshOk = true; return send(res, 200, { success: true, user: db.user, accessToken: db.tok, refreshToken: db.rt }); }
      if (u === '/api/auth/refresh') { if (!db.refreshOk || j.refreshToken !== db.rt || !db.user) return send(res, 401, { success: false, error: 'invalid_refresh', message: 'Session expired' }); return send(res, 200, { success: true, accessToken: db.tok, refreshToken: db.rt }); }
      if (req.headers.authorization !== 'Bearer ' + db.tok) return send(res, 401, { success: false, error: 'unauthorized', message: 'Unauthorized' });
      if (u === '/api/auth/me') return send(res, 200, { success: true, user: db.user });
      if (u === '/api/wallet') return send(res, 200, { success: true, balance: { beans: 100, diamonds: 5 } });
      if (u === '/api/wallet/ledger') return send(res, 200, { success: true, entries: [] });
      if (u === '/api/users/me') return send(res, 200, { success: true, profile: { id: db.user.id, displayName: db.user.displayName, followers: 0, following: 0, visitors: 0 } });
      if (u === '/api/users/me/settings') return send(res, 200, { success: true, settings: { hideVisitorRecords: false, avoidDisturbing: false, hideOnlineStatus: false, wornMedals: [] } });
      if (u === '/api/rooms') return send(res, 200, { success: true, rooms: [{ id: '555001', name: 'Night Talk', announcement: 'hi', owner: { id: '22222222', displayName: 'Bob', photoUrl: null }, online: 4 }] });
      return send(res, 200, { success: true, users: [], rooms: [] });
    }
    const f = path.join(pub, u === '/' ? 'index.html' : u);
    if (!f.startsWith(pub) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); res.end(fs.readFileSync(f));
  });
});
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(); const results = []; const errors = [];
  const check = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' -> ' + e.message]); } };
  const newPage = async () => { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); await ctx.addInitScript(require('./google-stub')('Mira')); const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept()); return { ctx, page }; };
  const on = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#vxob .vx-screen.vx-on')).map((s) => s.id));
  const topIsLogin = (page) => page.evaluate(() => { const e = document.elementFromPoint(195, 420); return !!(e && e.closest('#vxob')); });

  // ---- A. fresh device ----
  let { ctx, page } = await newPage(); const t0 = Date.now(); await page.goto(base + '/'); await page.waitForTimeout(1200);
  await check('fresh device opens on the LOGIN page (only that step is active)', async () => { assert.ok(await page.locator('#vxob').isVisible()); assert.deepEqual(await on(page), ['vx-login']); });
  await check('the login page covers the whole app (nothing of Home/Wallet is reachable behind it)', async () => assert.ok(await topIsLogin(page)));
  await check('no account / wallet exists before the user logs in and no API call is made', async () => { assert.equal(await page.evaluate(() => window.PP), null); assert.deepEqual(db.calls, []); });
  await page.screenshot({ path: path.join(shots, '1-login.png') });
  await page.click('#vx-gbtn'); await page.waitForTimeout(300);
  await check('Continue with Google opens the account card; nothing is created yet', async () => { assert.ok(await page.locator('#vx-gpick').isVisible()); assert.ok(!db.calls.includes('POST /api/auth/firebase')); });
  await page.click('#vx-gpick'); await page.waitForTimeout(2500);
  await check('Google login creates the session, restarts signed in and closes the login page', async () => {
    assert.ok(db.calls.includes('POST /api/auth/firebase')); assert.ok(db.calls.includes('POST /api/auth/refresh'), 'page restarted with the stored session');
    assert.equal(await page.locator('#vxob').isVisible(), false); assert.ok(!(await topIsLogin(page)));
  });
  await check('Home opens on Popular with the server room list', async () => assert.ok(await page.locator('#vox-popular-list .vox-popular-card:has-text("Night Talk")').isVisible()));
  // ---- C. returning user (session + cache) ----
  await page.reload(); await page.waitForTimeout(1500);
  await check('returning user goes straight to Home (no login page)', async () => { assert.equal(await page.locator('#vxob').isVisible(), false); assert.equal(await page.evaluate(() => PP.name), 'Mira'); });
  // ---- E. session survives but the cached profile is gone ----
  await page.evaluate(() => localStorage.removeItem('pingpong_user_v2')); await page.reload(); await page.waitForTimeout(1800);
  await check('session without cached profile: login wizard is dismissed once the server confirms the session', async () => { assert.equal(await page.locator('#vxob').isVisible(), false); assert.equal(await page.evaluate(() => PP.name), 'Mira'); });
  // ---- F. session expired on the server ----
  db.refreshOk = false; await page.evaluate(() => { VoxApi.refreshToken; }); await page.reload(); await page.waitForTimeout(2200);
  await check('expired session returns to the LOGIN page (cache cleared)', async () => { assert.ok(await page.locator('#vxob').isVisible()); assert.deepEqual(await on(page), ['vx-login']); assert.equal(await page.evaluate(() => localStorage.getItem('pingpong_user_v2')), null); });
  await ctx.close();

  // ---- D. stale cache without any session (e.g. old demo data) ----
  ({ ctx, page } = await newPage()); await page.addInitScript(() => { try { if (!localStorage.getItem('__seeded')) { localStorage.setItem('__seeded', '1'); localStorage.setItem('pingpong_user_v2', JSON.stringify({ id: '1234567', name: 'Demo', beans: 999999, diamonds: 999999, records: [] })); } } catch (e) { /* ignore */ } });
  await page.goto(base + '/'); await page.waitForTimeout(1200);
  await check('stale/demo cached profile WITHOUT a server session never skips the login page', async () => { assert.ok(await page.locator('#vxob').isVisible()); assert.deepEqual(await on(page), ['vx-login']); assert.equal(await page.evaluate(() => window.PP), null); });
  await ctx.close();

  // ---- G. server unreachable at start with a cached session: app stays usable from cache, no crash ----
  ({ ctx, page } = await newPage()); await page.goto(base + '/'); await page.waitForTimeout(800);
  await page.click('#vx-gbtn'); await page.click('#vx-gpick'); await page.waitForTimeout(2500);
  await ctx.route('**/api/**', (r) => r.abort()); await page.reload(); await page.waitForTimeout(2000);
  await check('server down at start: cached session still opens Home (no blank page / no login loop)', async () => { assert.equal(await page.locator('#vxob').isVisible(), false); assert.equal(await page.evaluate(() => PP.name), 'Mira'); });
  await ctx.close();

  await browser.close(); server.close();
  results.forEach((r) => console.log(r[0] + ' ' + r[1]));
  const bad = results.filter((r) => r[0] === 'FAIL').length; if (errors.length) console.log('PAGE ERRORS:', errors.slice(0, 5));
  console.log(`\n${results.length - bad}/${results.length} passed (MOCK API)`); process.exit(bad || errors.length ? 1 : 0);
})().catch((e) => { console.error('E2E crashed:', e); process.exit(2); });
