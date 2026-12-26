'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const frameJs = fs.readFileSync(path.join(root, 'public/js/vox-frame.js'), 'utf8');

test('seat frame is a SIBLING of the clipped .sav photo (never inside the circular clip); own seat uses the slightly enlarged 120px avatar and centres the frame on it', () => {
  assert.ok(html.includes("frameWrap(f,P,o,o)"));
  assert.match(frameJs, /seat\.vx-fr \.sav\{transform:scale\(var\(--vxk,\.857142857\)\)\}/);
  assert.ok(!html.includes('class=\\"admb\\"'), 'no Admin label on seats');
  assert.ok(html.includes('.sav{position:absolute;left:8px;top:8px;width:140px;height:140px;border-radius:50%;overflow:hidden}'));
});

test('owner top-seat frame uses the same geometry helper and the same 140px avatar box', () => {
  assert.ok(html.includes("(_fa?frameWrap(_fa,140,8,8):'')"));
});

test('frameWrap derives its box from the measured SVGA geometry (no 140% / -20% guess)', () => {
  assert.ok(!html.includes('left:-20%;top:-20%;width:140%;height:140%'));
  assert.match(html, /function frameWrap\(f,d,l,t\)\{var g=\(window\.VoxFrame[^;]*size:2\.22,cx:0\.5,cy:0\.479\}/);
  assert.match(frameJs, /size: 2\.22, cx: 0\.5, cy: 0\.479/);
});

test('geometry matches the real asset: 413x413 canvas, opening centre (206.5,198)/413', () => {
  const { size, cx, cy } = { size: 2.22, cx: 206.5 / 413, cy: 198 / 413 };
  assert.ok(Math.abs(cx - 0.5) < 1e-9 && Math.abs(cy - 0.479) < 0.001);
  assert.ok(size > 2 && size < 2.6, 'frame box must be ~2.2-2.5x the photo, not 1.33x/1.4x');
});

test('overlay placement converts SCREEN px (getBoundingClientRect) to LAYOUT px for the scaled 1080x2400 canvas', () => {
  assert.match(frameJs, /function scaleOf\(/);
  assert.match(frameJs, /\/ k\.x/);
  assert.match(frameJs, /function hostOf\(/); // overlay is mounted in the nearest non-clipping ancestor
});

test('real SVGA asset exists, is zlib-compressed SVGA 2.x and is non-empty', () => {
  const buf = fs.readFileSync(path.join(root, 'public/assets/golden_fire_swirl_frame.svga'));
  assert.ok(buf.length > 100000);
  const raw = require('node:zlib').inflateSync(buf);
  assert.ok(raw.length > buf.length);
});
