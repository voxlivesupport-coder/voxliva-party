'use strict';
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..'); const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('seat frames: photo size follows each frame (rings big, huge swirl capped)', () => {
  const src = read('public/js/vox-frame.js');
  const win = { document: {}, parent: null }; // minimal harness: evaluate only the pure helper
  const m = /function seatPhoto\(frameId\) \{[\s\S]*?\n  \}/.exec(src); assert.ok(m);
  const FRAMES = { ring: { size: 1.32 }, emerald: { size: 1.45 }, swirl: { size: 2.22 } };
  const seatPhoto = new Function('FRAMES', m[0] + '; return seatPhoto;')(FRAMES);
  const outer = (id) => seatPhoto(id) * FRAMES[id].size;
  assert.ok(outer('ring') >= 195 && outer('ring') <= 270);
  assert.ok(outer('emerald') >= 200 && outer('emerald') <= 270);
  assert.ok(outer('swirl') <= 271);
  for (const id of Object.keys(FRAMES)) assert.ok(seatPhoto(id) <= 152 && seatPhoto(id) >= 110);
  assert.equal(seatPhoto('unknown'), 120);
});

test('built index.html uses the per-frame seat photo and embeds the Teen Patti auto-fit', () => {
  const html = read('public/index.html');
  assert.ok(html.includes('window.VoxFrame.seatPhoto'));
  assert.ok(html.includes('rel="manifest"') && html.includes('/icons/apple-touch-icon.png'));
  const b64 = /TP_B64\s*=\s*["\']([A-Za-z0-9+/=]+)["\']/.exec(html)[1]; const tp = Buffer.from(b64, 'base64').toString('utf8');
  assert.ok(tp.includes('.game>*{flex:none}') && tp.includes('__tpFit'));
  assert.ok(tp.includes("g.style.alignSelf='flex-start'"), 'scaled game must be left-aligned, not centred (centred = cut off on the left, empty on the right)');
});

test('admin panel only lists modules with a real page', () => {
  const html = read('public/admin.html');
  for (const dead of ['devban', 'pk', 'teen', 'lucky', 'rep', 'srv']) assert.ok(!new RegExp("REAL=\\{[^}]*\\b" + dead + ":").test(html));
  assert.ok(/REAL=\{[^}]*\bframes:/.test(html));
  // ID Ban + DP Ban now have real pages (user list + ban/unban through /api/admin/users/:id/action).
  assert.ok(/REAL=\{[^}]*\bidban:/.test(html) && /pages\.idban=idBanPage/.test(html));
});

test('icons and manifest exist', () => {
  for (const f of ['public/icons/icon-192.png', 'public/icons/icon-512.png', 'public/icons/maskable-512.png', 'public/manifest.webmanifest', 'android-icons/res/mipmap-xxxhdpi/ic_launcher.png', 'android-icons/res/mipmap-anydpi-v26/ic_launcher.xml']) assert.ok(fs.existsSync(path.join(root, f)), f);
  assert.equal(JSON.parse(read('public/manifest.webmanifest')).short_name, 'VoxLiva');
});
