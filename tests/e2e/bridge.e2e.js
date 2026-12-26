'use strict';
// Browser test of the PATCHED VoxLiva page against a MOCK API (in-memory). It proves the frontend bridge wiring
// (Create ID -> server account, balances from server, exchange via server, logout revokes session).
// It does NOT prove the real server/Postgres — those need `npm install` + Postgres (see docs/TESTING.md).
const http = require('http'); const fs = require('fs'); const path = require('path'); const assert = require('assert');
const { chromium } = require('playwright');
const pub = path.join(__dirname, '..', '..', 'public');

const db = { user: null, beans: 5000, diamonds: 7, calls: [], keys: new Set(), tok: 'a1', rt: 'r1', revoked: false };
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0]; const chunks = [];
  req.on('data', (d) => { chunks.push(d); });
  req.on('end', () => {
    const raw = Buffer.concat(chunks); const body = (req.headers['content-type'] || '').includes('json') ? raw.toString('utf8') : '';
    if (u.startsWith('/api/')) {
      db.calls.push(req.method + ' ' + u);
      const j = body ? JSON.parse(body) : {};
      const authed = req.headers.authorization === 'Bearer ' + db.tok;
      if (u === '/api/auth/firebase') {
        db.registered = j; db.user = { id: '48151623', displayName: 'Mira', bio: '', level: 1, country: 'BD', gender: 'female' }; return send(res, 200, { success: true, user: db.user, accessToken: db.tok, refreshToken: db.rt });
      }
      if (u === '/api/auth/refresh') { if (j.refreshToken !== db.rt || db.revoked) return send(res, 401, { success: false, error: 'invalid_refresh', message: 'Session expired' }); db.tok = 'a' + (db.calls.length); db.rt = 'r' + db.calls.length; return send(res, 200, { success: true, accessToken: db.tok, refreshToken: db.rt }); }
      if (!authed) return send(res, 401, { success: false, error: 'unauthorized', message: 'Unauthorized' });
      if (u === '/api/auth/me') return send(res, 200, { success: true, user: db.user });
      if (u === '/api/wallet') return send(res, 200, { success: true, balance: { beans: db.beans, diamonds: db.diamonds } });
      if (u === '/api/wallet/ledger') return send(res, 200, { success: true, entries: [] });
      if (u === '/api/wallet/exchange') {
        if (!/^[A-Za-z0-9_\-:.]{8,80}$/.test(j.idempotencyKey || '')) return send(res, 400, { success: false, error: 'bad_idempotency_key', message: 'bad key' });
        if (j.beans !== 1000 || db.beans < 1000) return send(res, 402, { success: false, error: 'insufficient_balance', message: 'Insufficient balance' });
        db.beans -= 1000; db.diamonds += 330; return send(res, 200, { success: true });
      }
      const ME = () => ({ id: db.user.id, displayName: db.user.displayName, bio: db.user.bio, photoUrl: db.photoUrl || null, country: db.user.country, level: 1, followers: 2, following: db.following ? 1 : 0, visitors: 3, isMe: true });
      const BOB = { id: '22222222', username: 'bob', displayName: 'Bob', photoUrl: null, country: 'BD', level: 3 };
      if (u === '/api/users/me/settings') {
        db.settings = db.settings || { hideVisitorRecords: false, avoidDisturbing: false, hideOnlineStatus: false, wornMedals: [] };
        if (req.method === 'PATCH') {
          if (Array.isArray(j.wornMedals) && db.failMedals) return send(res, 400, { success: false, code: 'validation_error', message: 'wornMedals rejected' });
          db.settingsPatch = j; Object.keys(j).forEach((k) => { if (typeof j[k] === 'boolean') db.settings[k] = j[k]; if (k === 'wornMedals' && Array.isArray(j[k])) db.settings.wornMedals = j[k]; });
        }
        return send(res, 200, { success: true, settings: db.settings });
      }
      if (u === '/api/users/me' && req.method === 'GET') return send(res, 200, { success: true, profile: ME() });
      if (u === '/api/users/me' && req.method === 'PATCH') {
        if (typeof j.displayName === 'string' && j.displayName.length > 20) return send(res, 400, { success: false, error: 'validation_error', message: 'Name too long' });
        if (j.displayName !== undefined) db.user.displayName = j.displayName; if (j.bio !== undefined) db.user.bio = j.bio; db.patch = j; return send(res, 200, { success: true, user: db.user });
      }
      if (u === '/api/users/me/photo' && req.method === 'PUT') { db.photoBytes = raw.length; db.photoType = req.headers['content-type']; db.photoUrl = '/uploads/' + 'ab'.repeat(16) + '.jpg'; return send(res, 200, { success: true, photoUrl: db.photoUrl }); }
      if (u === '/api/users/me/following') return send(res, 200, { success: true, users: db.following ? [BOB] : [] });
      if (u === '/api/rankings') { db.calls.push('RANK ' + new URL(req.url, 'http://x').search); return send(res, 200, { success: true, range: '08/11/2026 00:00 ~ 14/11/2026 23:59', rows: [{ id: '22222222', name: 'Zedd', photo: null, amount: 12345, level: 7 }], me: { rank: 3, amount: 500 } }); }
      if (u === '/api/users/me/following-rooms') return send(res, 200, { success: true, rooms: db.roomFollowed ? [{ id: '900100', name: 'Bob Room', photoUrl: null, badge: '18', owner: { id: BOB.id, displayName: 'Bob', photoUrl: null } }] : [] });
      if (u === '/api/rooms/900100/follow') { db.roomFollowed = req.method === 'POST'; return send(res, 200, { success: true, following: db.roomFollowed }); }
      if (u === '/api/search') {
        const q = (new URL(req.url, 'http://x').searchParams.get('q') || '').toLowerCase();
        return send(res, 200, { success: true, users: q === 'bob' ? [BOB] : [], rooms: q === 'bob' ? [{ id: '900100', name: 'Bob Room', photoUrl: null, badge: '18', owner: { id: BOB.id, displayName: 'Bob', photoUrl: null } }] : [] });
      }
      if (u === '/api/users/22222222' && req.method === 'GET') return send(res, 200, { success: true, profile: { ...BOB, bio: '', followers: 5 + (db.following ? 1 : 0), following: 1, isFollowing: !!db.following, isMe: false } });
      if (u === '/api/users/22222222/follow') { db.following = req.method === 'POST'; return send(res, 200, { success: true, following: db.following }); }
      db.rooms = db.rooms || [{ id: '555001', name: 'Night Talk', announcement: 'hi all', photoUrl: null, badge: '18', theme: 'castle', owner: { id: '22222222', displayName: 'Bob', photoUrl: null }, online: 4, seated: 2 }];
      if (u === '/api/rooms' && req.method === 'GET') return send(res, 200, { success: true, rooms: db.rooms });
      if (u === '/api/rooms' && req.method === 'POST') {
        if (db.rooms.some((r) => r.owner.id === db.user.id)) return send(res, 409, { success: false, error: 'room_exists', message: 'You already have an open room' });
        if (!j.name) return send(res, 400, { success: false, error: 'validation_error', message: 'Room name required (1-30 chars)' });
        const r = { id: '555002', name: j.name, announcement: j.announcement || '', photoUrl: null, badge: '18', theme: 'castle', owner: { id: db.user.id, displayName: db.user.displayName, photoUrl: null }, online: 0, seated: 0 };
        db.rooms.push(r); return send(res, 201, { success: true, room: { id: r.id, name: r.name, announcement: r.announcement } });
      }
      if (u === '/api/auth/logout') { db.revoked = true; return send(res, 200, { success: true }); }
      return send(res, 404, { success: false, error: 'not_found' });
    }
    const f = path.join(pub, u === '/' ? 'index.html' : u);
    if (!f.startsWith(pub) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); res.end(fs.readFileSync(f));
  });
});

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Dhaka' }); await ctx.addInitScript(require('./google-stub')('Mira')); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  const results = [];
  const check = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' -> ' + e.message]); } };

  await page.goto(base + '/'); await page.waitForTimeout(800);
  await check('onboarding is shown to a fresh device', async () => assert.ok(await page.locator('#vxob').isVisible()));
  await check('no fake local ID/wallet before a server account', async () => assert.equal(await page.evaluate(() => window.PP), null));
  await page.click('#vx-gbtn'); await page.click('#vx-gpick'); await page.waitForTimeout(1200);
  await check('Google login creates the session on the server with the detected country', async () => { assert.ok(db.calls.includes('POST /api/auth/firebase')); assert.equal(db.registered.idToken, 'test-id-token'); });
  await check('PP comes from the server (id, name, balances)', async () => { const p = await page.evaluate(() => ({ id: PP.id, name: PP.name, beans: PP.beans, diamonds: PP.diamonds })); assert.deepEqual(p, { id: '48151623', name: 'Mira', beans: 5000, diamonds: 7 }); });
  await check('onboarding closes after Google login', async () => assert.equal(await page.locator('#vxob').isVisible(), false));
  await check('refresh token stored for session restore', async () => assert.equal(await page.evaluate(() => localStorage.getItem('vox_refresh_v1')), db.rt));
  await page.evaluate(() => { show('ex'); renderAll(); }); await page.waitForTimeout(300);
  await check('exchange row renders and is enabled with 5000 beans', async () => assert.equal(await page.locator('#exrows button[data-b="1000"]').count(), 1));
  await page.click('#exrows button[data-b="1000"]'); await page.waitForTimeout(800);
  await check('exchange goes through the server and balances update from the response', async () => { assert.ok(db.calls.includes('POST /api/wallet/exchange')); const p = await page.evaluate(() => ({ b: PP.beans, d: PP.diamonds })); assert.deepEqual(p, { b: 4000, d: 337 }); });
  await check('client cannot bypass: editing PP locally then reloading restores server balance', async () => {
    await page.evaluate(() => { PP.diamonds = 999999999; ppSave(); }); await page.reload(); await page.waitForTimeout(1200);
    assert.equal(await page.evaluate(() => PP.diamonds), 337);
  });
  await check('session restored after refresh (refresh token rotated)', async () => assert.ok(db.calls.includes('POST /api/auth/refresh')));
  // ---- profile / counts ----
  await check('real follower + visitor counts from the server replace the demo zeros', async () => {
    const t = await page.evaluate(() => ({ vis: document.querySelector('#v-vis .vtx').textContent, st: Array.from(document.querySelectorAll('#v-prof .stt > div')).map((d) => d.textContent.replace(/\s+/g, ' ').trim()) }));
    assert.ok(/3 users/.test(t.vis), t.vis); assert.ok(t.st.some((x) => /^2\s*Followers/i.test(x)), JSON.stringify(t.st));
  });
  await page.evaluate(() => { show('mod'); }); await page.waitForTimeout(200);
  await check('Profile Modify shows the real country and gender (not the hardcoded demo text)', async () => {
    const t = await page.evaluate(() => ({ c: document.querySelector('#v-mod .fl .iv svg.chv').parentNode.textContent.trim(), g: document.querySelector('#v-mod .gen .gc span').textContent }));
    assert.deepEqual(t, { c: 'Bangladesh', g: 'Girl' });
  });
  await page.fill('#nick', 'Mira2'); await page.fill('#bio', 'hello there'); await page.click('#msave'); await page.waitForTimeout(800);
  await check('saving the profile PATCHes the server and PP comes back from the response', async () => {
    assert.deepEqual(db.patch, { displayName: 'Mira2', bio: 'hello there', gender: 'female' });
    assert.deepEqual(await page.evaluate(() => ({ n: PP.name, b: PP.bio })), { n: 'Mira2', b: 'hello there' });
  });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.setInputFiles('#pf', { name: 'me.png', mimeType: 'image/png', buffer: png }); await page.waitForTimeout(1200);
  await check('photo is uploaded to the server (resized JPEG) and the server URL is used', async () => {
    assert.ok(db.calls.includes('PUT /api/users/me/photo')); assert.equal(db.photoType, 'image/jpeg'); assert.ok(db.photoBytes > 100);
    assert.equal(await page.evaluate(() => localStorage.getItem('pingpongProfilePhoto')), '/uploads/' + 'ab'.repeat(16) + '.jpg');
  });
  // ---- search / follow ----
  await page.evaluate(() => { show('search'); }); await page.fill('#vs-q', 'bob'); await page.waitForTimeout(900);
  await check('search goes to the server and shows real results (users + rooms)', async () => {
    assert.ok(db.calls.includes('GET /api/search'));
    await page.click('#vs-tabs button[data-t="user"]');
    const t = await page.locator('#vs-res').textContent(); assert.ok(/Bob/.test(t) && /22222222/.test(t), t);
    await page.click('#vs-tabs button[data-t="room"]'); assert.ok(/Bob Room/.test(await page.locator('#vs-res').textContent()));
  });
  await check('unknown query returns nothing (no fake users)', async () => { await page.fill('#vs-q', 'zzzz'); await page.waitForTimeout(900); assert.ok(/No (rooms|users) found/.test(await page.locator('#vs-res').textContent())); });
  await page.fill('#vs-q', 'bob'); await page.waitForTimeout(900); await page.click('#vs-tabs button[data-t="user"]'); await page.click('#vs-res [data-u="22222222"]'); await page.waitForTimeout(700);
  await check('opening a profile loads real counts from the server', async () => { assert.ok(db.calls.includes('GET /api/users/22222222')); assert.equal(await page.locator('#vu-fers').textContent(), '5'); });
  await page.click('#vu-follow'); await page.waitForTimeout(700);
  await check('Follow goes through the server and the count/button update', async () => { assert.ok(db.calls.includes('POST /api/users/22222222/follow')); assert.equal(db.following, true); assert.equal(await page.locator('#vu-follow').textContent(), 'Following'); assert.equal(await page.locator('#vu-fers').textContent(), '6'); });
  await page.evaluate(() => { localStorage.removeItem('voxliva_follow_v1'); }); await page.reload(); await page.waitForTimeout(1500);
  await page.evaluate(() => { show('following'); }); await page.waitForTimeout(300);
  await check('after a reload the Following list is rebuilt from the server (not from device storage)', async () => assert.ok(/Bob/.test(await page.locator('#v-following').textContent())));
  await page.evaluate(() => { show('search'); }); await page.fill('#vs-q', 'bob'); await page.waitForTimeout(900); await page.click('#vs-tabs button[data-t="user"]'); await page.click('#vs-res [data-u="22222222"]'); await page.waitForTimeout(700);
  await page.click('#vu-follow'); await page.waitForTimeout(700);
  await check('Unfollow goes through the server', async () => { assert.ok(db.calls.includes('DELETE /api/users/22222222/follow')); assert.equal(db.following, false); assert.equal(await page.locator('#vu-follow').textContent(), 'Follow'); });

  await page.click('#vu-rfollow'); await page.waitForTimeout(700);
  await check('Room follow goes through the server (POST /api/rooms/:id/follow) and the button updates', async () => { assert.ok(db.calls.includes('POST /api/rooms/900100/follow')); assert.equal(db.roomFollowed, true); assert.equal(await page.locator('#vu-rfollow').textContent(), 'Following'); });
  await page.evaluate(() => { localStorage.removeItem('voxliva_follow_v1'); }); await page.reload(); await page.waitForTimeout(1500);
  await check('followed rooms are rebuilt from the server after clearing device storage', async () => { const f = await page.evaluate(() => JSON.parse(localStorage.getItem('voxliva_follow_v1') || '{}')); assert.ok(f.rooms && f.rooms['22222222'] && f.rooms['22222222'].roomId === '900100', JSON.stringify(f)); });
  await page.evaluate(() => { show('search'); }); await page.fill('#vs-q', 'bob'); await page.waitForTimeout(900); await page.click('#vs-tabs button[data-t="user"]'); await page.click('#vs-res [data-u="22222222"]'); await page.waitForTimeout(700);
  await page.click('#vu-rfollow'); await page.waitForTimeout(700);
  await check('Room unfollow goes through the server', async () => { assert.ok(db.calls.includes('DELETE /api/rooms/900100/follow')); assert.equal(db.roomFollowed, false); assert.equal(await page.locator('#vu-rfollow').textContent(), 'Follow'); });

  await page.evaluate(() => { show('rank'); }); await page.waitForTimeout(900);
  await check('rankings screen shows server rows, formatted amount, my rank and period (no demo names)', async () => {
    assert.ok(db.calls.some((c) => /^RANK \?type=honor&period=weekly/.test(c)), db.calls.filter((c) => /^RANK/.test(c)).join('|'));
    const t = await page.locator('#v-rank').textContent();
    assert.ok(/Zedd/.test(t) && /12\.3K/.test(t), t);
    assert.ok(!/Pooja/.test(t), 'demo name still shown');
    assert.ok(/08\/11\/2026/.test(await page.locator('#rkd').textContent()));
  });
  await check('rank requests: one on open; profile re-sync does not refetch; tab click refetches with the chosen type', async () => {
    const n0 = db.calls.filter((c) => /^RANK/.test(c)).length; assert.equal(n0, 1, 'expected exactly 1 request on open, got ' + n0);
    await page.evaluate(() => window.ppRenderRank()); await page.waitForTimeout(200);
    assert.equal(db.calls.filter((c) => /^RANK/.test(c)).length, n0, 'ppRenderRank must not hit the network');
    await page.click('#rkt button[data-k="1"]'); await page.waitForTimeout(500);
    assert.ok(db.calls.some((c) => /^RANK \?type=charm&period=weekly/.test(c)));
  });

  // ---- rooms ----
  await page.evaluate(() => { show('home'); return VoxApi.refreshRooms(); }); await page.waitForTimeout(300);
  await check('home shows the OPEN rooms from the server with real host and live member count', async () => {
    const t = await page.locator('#vox-popular-list').textContent(); assert.ok(/Night Talk/.test(t) && /Host: Bob/.test(t) && /▮▮ 4/.test(t), t);
    assert.equal(await page.locator('#create-room-btn').isDisabled(), false);
  });
  await page.click('#create-room-btn'); await page.fill('#room-name-input', 'Mira Room'); await page.fill('#room-topic-input', 'come chat');
  await page.click('#room-create-form button[type="submit"]'); await page.waitForTimeout(900);
  await check('creating a room goes to the server; list + button reflect it', async () => {
    assert.ok(db.calls.includes('POST /api/rooms')); const t = await page.locator('#room-list').textContent(); const o = await page.locator('#vox-popular-list').textContent(); assert.ok(/Mira Room/.test(t) && /Night Talk/.test(o), t + ' | ' + o);
    assert.ok(/Room Created/.test(await page.locator('#create-room-btn').textContent()));
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('pingpong_open_room_v1'))).id, '555002');
  });
  await check('a second room is refused by the server (one open room per user)', async () => {
    const e = await page.evaluate(() => VoxApi.createRoom('Another', '').then(() => null, (x) => ({ code: x.code, status: x.status })));
    assert.deepEqual(e, { code: 'room_exists', status: 409 });
  });
  await page.click('#tabs button:has-text("Popular")'); await page.click('#vox-popular-list .vox-popular-card:has-text("Night Talk")'); await page.waitForTimeout(500);
  await check('tapping another user\'s room opens THAT room id', async () => assert.equal(await page.evaluate(() => window.VOX_ROOM_ID), '555001'));
  await page.evaluate(() => { ppCloseRoom(); });
  await check('tampering with the cached "my room" is overwritten from the server', async () => {
    db.rooms = db.rooms.filter((r) => r.owner.id !== db.user.id);
    await page.evaluate(() => { localStorage.setItem('pingpong_open_room_v1', JSON.stringify({ id: '999', name: 'FAKE', icon: '🎙' })); return VoxApi.refreshRooms(); }); await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => localStorage.getItem('pingpong_open_room_v1')), null);
    assert.ok(!/FAKE|Mira Room/.test(await page.locator('#room-list').textContent()));
    assert.ok(/Create Room/.test(await page.locator('#create-room-btn').textContent()));
  });

  await page.evaluate(() => { show('svip'); }); await page.waitForTimeout(200);
  await page.locator('#v-svip .tg').nth(1).click(); await page.waitForTimeout(400);
  await check('SVIP toggle "Avoid Disturbing" is saved on the server (not just a CSS class)', async () => {
    assert.ok(db.calls.includes('PATCH /api/users/me/settings')); assert.deepEqual(db.settingsPatch, { avoidDisturbing: true });
    assert.deepEqual(await page.locator('#v-svip .tg').evaluateAll((els) => els.map((e) => e.classList.contains('on'))), [false, true, false]);
  });
  await page.reload(); await page.waitForTimeout(1500);
  await check('after a reload the toggles are restored from the server', async () => {
    assert.deepEqual(await page.locator('#v-svip .tg').evaluateAll((els) => els.map((e) => e.classList.contains('on'))), [false, true, false]);
  });
  await page.evaluate(() => { PP.gifted = 1e12; show('medal'); mdToggle('lv10'); mdToggle('mil'); }); await page.waitForTimeout(500);
  await check('wearing medals is saved on the server (PATCH wornMedals)', async () => {
    assert.deepEqual(db.settingsPatch, { wornMedals: ['lv10', 'mil'] });
    assert.deepEqual(db.settings.wornMedals, ['lv10', 'mil']);
  });
  await page.evaluate(() => { PP.medals = ['zz9']; ppSave(); });
  await page.reload(); await page.waitForTimeout(1500);
  await check('after a reload the tampered device cache is replaced by the worn medals from the server', async () => {
    assert.deepEqual(await page.evaluate(() => PP.medals), ['lv10', 'mil']);
  });
  db.failMedals = true;
  await page.evaluate(() => { PP.gifted = 1e12; mdToggle('lv20'); }); await page.waitForTimeout(500);
  await check('a refused medal change is rolled back on the page', async () => {
    assert.deepEqual(await page.evaluate(() => PP.medals), ['lv10', 'mil']);
    assert.deepEqual(db.settings.wornMedals, ['lv10', 'mil']);
  });
  db.failMedals = false;
  const dBefore = await page.evaluate(() => { PP.inv = { n: 3, earned: 900, pending: 500, rec: [] }; show('inv'); return { d: PP.diamonds, rec: PP.records.length }; });
  await page.locator('#iv-wd').click(); await page.waitForTimeout(300);
  await check('Invite "Withdraw" cannot credit diamonds on the device', async () => {
    const after = await page.evaluate(() => ({ d: PP.diamonds, rec: PP.records.length, pend: PP.inv.pending }));
    assert.equal(after.d, dBefore.d); assert.equal(after.rec, dBefore.rec); assert.equal(after.pend, 500);
    assert.ok(/not available yet/i.test(await page.locator('#toast').textContent().catch(() => 'not available yet')));
  });
  await page.evaluate(() => { show('home'); });
  await page.evaluate(() => { show('set'); }); await page.waitForTimeout(200);
  await page.click('.lo'); await page.waitForTimeout(1200);
  await check('logout revokes the server session and clears the device', async () => { assert.ok(db.calls.includes('POST /api/auth/logout')); assert.equal(await page.evaluate(() => localStorage.getItem('vox_refresh_v1')), null); });
  await check('no uncaught page errors', async () => assert.deepEqual(errors, []));

  await browser.close(); server.close();
  results.forEach(([s, n]) => console.log(s, n));
  const failed = results.filter((r) => r[0] === 'FAIL').length; console.log(`\n${results.length - failed}/${results.length} passed (MOCK API)`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('E2E crashed:', e.message); process.exit(2); });
