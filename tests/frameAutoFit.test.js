'use strict';
// Auto-fit of animated frames (server/assets/svgaFrameFit.js), the measured geometry migration, compact profile tags and the admin panel session guard.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { measureFrameFit, fitFromAlphaFrames } = require('../server/assets/svgaFrameFit');

const root = path.join(__dirname, '..'), asset = (n) => fs.readFileSync(path.join(root, 'public', 'assets', n + '_frame.svga'));

// A synthetic frame: opaque ring with a round opening of diameter D centred at (cx, cy) on a W x W canvas.
function ring(W, D, cx, cy, deco) {
  const a = new Float32Array(W * W).fill(0);
  const outer = D / 2 + W * 0.08;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const d = Math.hypot(x + 0.5 - cx * W, y + 0.5 - cy * W); if (d <= outer && d >= D / 2) a[y * W + x] = 1; }
  if (deco) deco(a, W);
  return a;
}

test('synthetic ring: size, centre X and centre Y are recovered', () => {
  const W = 300, r = fitFromAlphaFrames([ring(W, 150, 0.5, 0.45), ring(W, 150, 0.5, 0.45)], W, W);
  assert.ok(r, 'a round opening must be measured');
  assert.ok(Math.abs(r.fitSize - 2.0) < 0.05, 'size ' + r.fitSize);   // 300 / 150
  assert.ok(Math.abs(r.fitCx - 0.5) < 0.01 && Math.abs(r.fitCy - 0.45) < 0.01, JSON.stringify(r));
});

test('synthetic ring: a particle crossing the opening in ONE frame does not move the result (median over frames)', () => {
  const W = 300, plain = ring(W, 150, 0.5, 0.5), noisy = ring(W, 150, 0.5, 0.5, (a, w) => { for (let y = 0; y < w; y++) for (let x = 130; x < 170; x++) a[y * w + x] = 1; });
  const r = fitFromAlphaFrames([plain, plain, noisy, plain, plain], W, W);
  assert.ok(r && Math.abs(r.fitSize - 2.0) < 0.06, JSON.stringify(r));
});

test('no opening (fully opaque art) or an opening that touches the canvas edge is not measurable -> null (caller keeps its default)', () => {
  const W = 200, solid = new Float32Array(W * W).fill(1), empty = new Float32Array(W * W).fill(0);
  assert.equal(fitFromAlphaFrames([solid, solid], W, W), null);
  assert.equal(fitFromAlphaFrames([empty, empty], W, W), null);
});

test('garbage / non-SVGA bytes never throw', () => {
  assert.equal(measureFrameFit(Buffer.from('not an svga')), null);
  assert.equal(measureFrameFit(Buffer.alloc(0)), null);
  assert.equal(measureFrameFit(null), null);
});

// Golden values: geometry that was tuned by eye and verified on a device. The measurement has to land close to them.
test('measured geometry matches the hand-tuned frames (Golden Ring, Emerald Ring, Golden Fire Swirl)', () => {
  const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: got ${got}, want ${want} +/- ${tol}`);
  const gr = measureFrameFit(asset('golden_ring')), er = measureFrameFit(asset('emerald_ring')), sw = measureFrameFit(asset('golden_fire_swirl'));
  [gr, er, sw].forEach((r) => assert.ok(r, 'every bundled frame must be measurable'));
  near(gr.fitSize, 1.32, 0.08, 'golden ring size'); near(gr.fitCy, 0.5, 0.03, 'golden ring cy');
  near(er.fitSize, 1.45, 0.10, 'emerald ring size'); near(er.fitCy, 0.509, 0.03, 'emerald ring cy');
  near(sw.fitSize, 2.22, 0.20, 'golden fire swirl size'); near(sw.fitCy, 0.479, 0.03, 'golden fire swirl cy');
  [gr, er, sw].forEach((r) => near(r.fitCx, 0.5, 0.02, 'cx'));
});

test('Seller Treasure and Super Admin Gorilla: opening is smaller and HIGHER than the old placeholder (2.22 / 0.5 / 0.5)', () => {
  const s = measureFrameFit(asset('seller_treasure')), g = measureFrameFit(asset('super_admin_gorilla'));
  assert.ok(s && g);
  for (const r of [s, g]) { assert.ok(r.fitSize > 1.5 && r.fitSize < 2.0, 'size ' + r.fitSize); assert.ok(r.fitCy > 0.42 && r.fitCy < 0.48, 'cy ' + r.fitCy); assert.ok(Math.abs(r.fitCx - 0.5) < 0.02); }
  assert.equal(s.nativePx, 300); assert.equal(g.nativePx, 600);
});

test('migration 910 stores the measured values for both frames and never overwrites a hand-tuned row', () => {
  const sql = fs.readFileSync(path.join(root, 'database', 'migrations', '910_frame_fit_seller_gorilla.sql'), 'utf8');
  const s = measureFrameFit(asset('seller_treasure')), g = measureFrameFit(asset('super_admin_gorilla'));
  const row = (id) => new RegExp(`UPDATE frames_catalog SET fit_size = ([\\d.]+), fit_cx = ([\\d.]+), fit_cy = ([\\d.]+)[^;]*WHERE id = '${id}' AND fit_size = 2\\.220 AND fit_cx = 0\\.500 AND fit_cy = 0\\.500;`).exec(sql);
  for (const [id, m] of [['seller_treasure', s], ['super_admin_gorilla', g]]) {
    const r = row(id); assert.ok(r, id + ' update (guarded by the old placeholder) missing');
    assert.ok(Math.abs(Number(r[1]) - m.fitSize) < 0.03 && Math.abs(Number(r[3]) - m.fitCy) < 0.01, `${id}: migration ${r.slice(1, 4)} vs measured ${JSON.stringify(m)}`);
    assert.ok(Number(r[1]) >= 1 && Number(r[1]) <= 4, 'fit_size CHECK constraint is 1..4');
  }
});

test('both SVGA frame upload paths use the measured geometry when the admin leaves a field empty', () => {
  const v = fs.readFileSync(path.join(root, 'server', 'vehicles', 'vehicleService.js'), 'utf8'), a = fs.readFileSync(path.join(root, 'server', 'assets', 'assetService.js'), 'utf8');
  assert.match(v, /measureFrameFit\(buffer\)/); assert.match(a, /measureFrameFit\(buffer\)/);
});

test('profile tags are compact: share one height, admin keeps its aspect', () => {
  global.window = global; global.document = { readyState: 'complete', querySelectorAll: () => [], addEventListener() {} }; const si = global.setInterval; global.setInterval = () => 0;
  delete require.cache[require.resolve('../public/js/vox-tags.js')]; require('../public/js/vox-tags.js'); global.setInterval = si;
  const T = global.VoxTags, admin = T.dims({ nw: 310, nh: 68 }, 33), seller = T.dims({ nw: 2, nh: 1 }, 33);
  assert.ok(admin.w <= 33 * 5 && admin.h === 33, JSON.stringify(admin));
  assert.ok(Math.abs(admin.w / admin.h - 310 / 68) < 0.1, 'admin must not be stretched');
  assert.deepEqual(seller, { w: 66, h: 33 });
  const h = T.html(['seller', 'admin'], 33);
  assert.match(h, /data-vx-tag="admin"[^>]*width:150px;height:33px/); assert.match(h, /data-vx-tag="seller"[^>]*height:33px/);
  const tp = fs.readFileSync(path.join(root, 'frontend', 'tagPatches.js'), 'utf8');
  assert.doesNotMatch(tp, /VoxTags\.(putMe|put)\([^)]*34\)/);
});

test('admin panel: router is inert until the server confirmed an admin session; logout forgets the open module; fresh login starts on the dashboard', () => {
  const h = fs.readFileSync(path.join(root, 'public', 'admin.html'), 'utf8');
  assert.match(h, /function route\(\)\{if\(!window\.__voxAdminReady\)return;/);
  assert.match(h, /await api\('\/api\/admin\/me'\);window\.__voxAdminReady=true;route\(\)/);
  assert.match(h, /\$\('#logout'\)\.onclick=async function\(\)\{window\.__voxAdminReady=false;[\s\S]*?history\.replaceState\(null,'',location\.pathname\+location\.search\);location\.reload\(\)/);
  assert.match(h, /history\.replaceState\(null,'','#dash'\);cur=\{id:'dash',k:0\};await boot\(\)/);
});
