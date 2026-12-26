'use strict';
// Real-Chromium test of public/js/vox-frame.js against a tiny mock server (no Express/PostgreSQL needed).
// SVGA playback itself is STUBBED here (the player library needs the CDN/npm package): this verifies positioning, matching of
// OTHER users' avatars from server data, de-duplication, cleanup/no leaks, expiry removal and the room-iframe path.
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const assert = require('node:assert/strict');
let chromium; try { ({ chromium } = require('playwright')); } catch (_) { ({ chromium } = require('/home/claude/.npm-global/lib/node_modules/playwright')); }
const root = path.join(__dirname, '..', '..', 'public');
let active = [{ publicId: '11111111', photoUrl: '/uploads/owner.jpg', frameId: 'golden_fire_swirl' }, { publicId: '22222222', photoUrl: '/uploads/second.jpg', frameId: 'golden_fire_swirl' }];

const STUB = `<script>
window.__live=0; window.__made=0; window.__stopped=0;
window.SVGA={Parser:function(){this.load=function(u,ok){setTimeout(function(){ok({url:u})},5)}},
 Player:function(el){window.__live++;window.__made++;var c=document.createElement('canvas');el.appendChild(c);this.setVideoItem=function(){};this.startAnimation=function(){this.running=true};this.stopAnimation=function(){window.__stopped++};this.pauseAnimation=function(){};this.clear=function(){window.__live--;c.remove()}}};
window.VoxApi={ensureToken:function(){return Promise.resolve()},api:function(p){return fetch(p).then(function(r){return r.json()})}};
</script>`;
const PAGE = (body) => `<!doctype html><html><head><meta charset=utf-8><style>body{margin:0;font:14px sans-serif}.av{width:60px;height:60px;border-radius:50%;overflow:hidden;background-size:cover}.row{position:relative;display:flex;gap:30px;padding:40px}</style>${STUB}</head><body>${body}<script src="/js/vox-frame.js"></script></body></html>`;
const ROOM = `<!doctype html><html><head><meta charset=utf-8>${STUB}</head><body style="margin:0"><div style="position:relative;padding:40px"><img id=seat src="/uploads/second.jpg" width=64 height=64 style="border-radius:50%"></div><script src="/js/vox-frame.js"></script></body></html>`;

const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/api/store/frames/active') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ frames: active })); }
  if (u === '/page') { res.setHeader('content-type', 'text/html'); return res.end(PAGE(`
    <div class=row id=row>
      <img id=a src="/uploads/owner.jpg" width=60 height=60 style="border-radius:50%">
      <div id=b class=av style="background-image:url('/uploads/second.jpg')"></div>
      <img id=c src="/uploads/stranger.jpg" width=60 height=60>
      <div id=d style="position:relative;width:60px;height:60px"><div id=d1 class=av style="background-image:url('/uploads/owner.jpg')"><img id=d2 src="/uploads/owner.jpg" width=60 height=60></div></div>
      <img id=e src="/uploads/owner.jpg" width=8 height=8>
      <img id=cover src="/uploads/owner.jpg" width=300 height=120>
    </div><div id=pv data-vx-mount="golden_fire_swirl" style="width:90px;height:90px"></div><div id=profile class=av data-vx-frame="golden_fire_swirl" style="width:100px;height:100px"></div><iframe id=room src="/room" width=300 height=200></iframe>`)); }
  if (u === '/room') { res.setHeader('content-type', 'text/html'); return res.end(ROOM); }
  if (u.startsWith('/uploads/')) { res.setHeader('content-type', 'image/gif'); return res.end(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')); }
  const f = path.join(root, u); if (f.startsWith(root) && fs.existsSync(f) && fs.statSync(f).isFile()) { res.setHeader('content-type', u.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); return res.end(fs.readFileSync(f)); }
  res.statusCode = 404; res.end('nf');
});
const results = []; const ok = (name) => { results.push(name); console.log('ok -', name); };

(async () => {
  await new Promise((r) => srv.listen(0, r)); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch(); const page = await browser.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base + '/page'); await page.waitForFunction(() => window.VoxFrame && window.VoxFrame.count() >= 3, null, { timeout: 8000 });
  await page.waitForTimeout(300);

  const info = await page.evaluate(() => {
    const ovOf = (el) => { const n = el.nextElementSibling; return n && n.classList.contains('vx-frame-ov') ? [n] : []; };
    const rect = (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; };
    const q = (id) => document.getElementById(id);
    return { a: ovOf(q('a')).map(rect), aImg: rect(q('a')), b: ovOf(q('b')).map(rect), bAv: rect(q('b')), c: ovOf(q('c')).length, d: q('d').querySelectorAll('.vx-frame-ov').length,
      e: ovOf(q('e')).length, cover: ovOf(q('cover')).length, pvCanvas: !!q('pv').querySelector('canvas'), profile: q('profile').parentElement.querySelectorAll(':scope > .vx-frame-ov').length,
      live: window.__live, made: window.__made, cmp: getComputedStyle(q('a').nextElementSibling).pointerEvents };
  });
  assert.equal(info.a.length, 1, 'owner <img> avatar gets exactly one frame'); assert.ok(Math.abs(info.a[0].w - 60 * 2.22) < 1.5, 'frame box is 2.22x the avatar (measured SVGA opening geometry)'); assert.ok(Math.abs(info.a[0].x - info.aImg.x) < 1.5 && Math.abs(info.a[0].y - (0.5 - 0.479) * info.a[0].w - info.aImg.y) < 1.5, 'opening centred on the avatar'); ok('frame drawn around an OTHER user\'s <img> avatar, 2.22x, opening centred');
  assert.equal(info.b.length, 1); assert.ok(Math.abs(info.b[0].x - info.bAv.x) < 1.5); ok('background-image avatar (round, overflow:hidden) gets an un-clipped sibling overlay');
  assert.equal(info.c, 0); assert.equal(info.e, 0, 'tiny image skipped'); assert.equal(info.cover, 0, 'wide cover image is not an avatar'); ok('users without a frame, tiny images and cover photos get no frame');
  assert.equal(info.d, 1, 'wrapper + inner img of the same avatar share ONE frame'); ok('no duplicate animation on the same avatar');
  assert.equal(info.cmp, 'none'); ok('frame never blocks taps (pointer-events:none) and sits above the photo');
  assert.ok(info.pvCanvas, 'shop preview mount runs a player'); assert.equal(info.profile, 1, 'explicit profile avatar (data-vx-frame) is framed'); ok('shop preview mount and explicit profile avatar are animated');
  const ifr = await page.frame({ url: /\/room$/ }).evaluate(() => ({ ov: document.querySelectorAll('.vx-frame-ov').length, shared: window.VoxFrame._store === window.parent.VoxFrame._store }));
  assert.equal(ifr.ov, 1); assert.ok(ifr.shared); ok('room iframe draws the frame from the parent\'s server data (second user\'s seat)');
  const before = await page.evaluate(() => ({ live: window.__live, count: window.VoxFrame.count() }));
  assert.ok(before.live >= 5);

  // expiry / unequip on the server -> next poll removes every frame
  active = [];
  // the profile page re-reads the server profile (no frame any more) and drops the explicit attribute, exactly like paintUserFrame does
  await page.evaluate(() => document.getElementById('profile').removeAttribute('data-vx-frame'));
  await page.evaluate(() => window.VoxFrame.refresh()); await page.waitForTimeout(400);
  const gone = await page.evaluate(() => ({ ov: document.querySelectorAll('.vx-frame-ov').length, count: window.VoxFrame.count(), stopped: window.__stopped }));
  assert.equal(gone.ov, 0); assert.equal(gone.count, 0); assert.ok(gone.stopped >= 3); ok('expired/unequipped frame disappears everywhere after the server refresh (players stopped)');
  const ifr2 = await page.frame({ url: /\/room$/ }).evaluate(() => document.querySelectorAll('.vx-frame-ov').length); assert.equal(ifr2, 0); ok('...including inside the room iframe');

  // equip again, remove avatars from the DOM -> no leaked players
  active = [{ publicId: '11111111', photoUrl: '/uploads/owner.jpg', frameId: 'golden_fire_swirl' }];
  await page.evaluate(() => window.VoxFrame.refresh()); await page.waitForTimeout(400);
  assert.ok(await page.evaluate(() => window.VoxFrame.count()) >= 1);
  await page.evaluate(() => { document.getElementById('row').remove(); document.getElementById('pv').remove(); document.getElementById('profile').remove(); }); await page.waitForTimeout(1500);
  const leak = await page.evaluate(() => ({ live: window.__live, count: window.VoxFrame.count(), ov: document.querySelectorAll('.vx-frame-ov').length }));
  assert.equal(leak.count, 0); assert.equal(leak.ov, 0); assert.equal(leak.live, 0, 'every created SVGA player was cleared'); ok('removing avatars destroys their SVGA players (no leaks): live players = 0');

  // many avatars: capped
  await page.evaluate(() => { const w = document.createElement('div'); w.style.cssText = 'position:relative;display:flex;flex-wrap:wrap'; for (let i = 0; i < 60; i++) { const im = document.createElement('img'); im.src = '/uploads/owner.jpg'; im.width = 40; im.height = 40; w.appendChild(im); } document.body.appendChild(w); });
  await page.waitForTimeout(1500);
  const capped = await page.evaluate(() => ({ live: window.__live, count: window.VoxFrame.count() })); assert.ok(capped.count <= 24 && capped.live <= 24); ok('at most 24 simultaneous animations on one screen (' + capped.count + ')');
  const own = errors.filter((e) => !/Failed to load resource/.test(e)); assert.deepEqual(own, [], 'no page errors: ' + own.join(' | ')); ok('no JavaScript errors');
  await browser.close(); srv.close(); console.log('\n' + results.length + ' browser checks passed (SVGA playback stubbed)');
})().catch((e) => { console.error('FAILED:', e.message); srv.close(); process.exit(1); });
