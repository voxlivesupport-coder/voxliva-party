'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { FRAMES } = require('../server/games/gameService');

test('premium frame catalog contains only the supplied 15-day Golden Fire Swirl at 500,000 diamonds', () => {
  assert.deepEqual(Object.keys(FRAMES), ['golden_fire_swirl']);
  assert.equal(FRAMES.golden_fire_swirl.days, 15);
  assert.equal(FRAMES.golden_fire_swirl.price, 500000);
  assert.equal(FRAMES.golden_fire_swirl.asset, '/assets/golden_fire_swirl_frame.svga');
});

test('bundled SVGA asset is present and its compressed payload is valid', () => {
  const file = path.join(__dirname, '..', 'public', 'assets', 'golden_fire_swirl_frame.svga');
  const bytes = fs.readFileSync(file);
  const decoded = zlib.inflateSync(bytes);
  assert.ok(decoded.length > 100000, 'SVGA protobuf should contain the animation and image sprite');
  assert.match(decoded.subarray(0, 32).toString('latin1'), /2\.1\.0/);
  assert.ok(decoded.includes(Buffer.from('PNG')), 'SVGA should contain its PNG sprite');
});

// Regression: Store can run inside the embedded room iframe; resolve the API bridge in this window or its same-origin parent.
test('frame store resolves authenticated API bridge from parent when embedded', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.ok(html.includes('function storeLoadFrames()'));
  assert.ok(html.includes('function frameBridge()'));
  assert.ok(html.includes('window.parent.VoxApi&&window.parent.VoxRoom'));
  assert.ok(html.includes('bridge.VoxApi.ensureToken()'));
  assert.ok(html.includes('bridge.VoxRoom.buyFrame(f.id)'));
  assert.ok(html.includes('bridge.VoxRoom.equipFrame(id)'));
  assert.ok(!html.includes('Connect to the server to purchase this frame'));
  assert.ok(!html.includes('Connect to the server to equip this frame'));
});

test('Store and detail preview explicitly mount the transparent real SVGA asset', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.ok(html.includes("window.VoxFrame.mount(el,el.getAttribute('data-vx-mount'))"));
  assert.ok(html.includes('data-vx-mount="\'+f.id+\'"'));
  assert.ok(html.includes('background:transparent'));
});
