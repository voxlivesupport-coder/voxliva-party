'use strict';
// Regression: Emerald Ring / Golden Ring (catalog frames) must render on seats after the room iframe is re-created.
// Root cause was that the room iframe had its OWN FRAMES table that only knew the built-in frame.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const path = require('path'); const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'public/js/vox-frame.js'), 'utf8');
function load(win) {
  const doc = { body: null, head: null, documentElement: null, addEventListener() {}, getElementById() { return null; } };
  win.document = doc; win.window = win; vm.runInNewContext(src, win); return win;
}
test('room iframe shares the parent frame table, so catalog frames are known after a reload', () => {
  const parent = load({ console });
  parent.VoxFrame.register([{ id: 'emerald_ring', asset: '/assets/emerald_ring_frame.svga', kind: 'svga', fit: { size: 1.45, cx: 0.5, cy: 0.509, native: 220 } },
    { id: 'golden_ring', asset: '/assets/golden_ring_frame.svga', kind: 'svga', fit: { size: 1.32, cx: 0.5, cy: 0.5, native: 400 } }]);
  const child = load({ console, parent });
  assert.ok(child.VoxFrame.FRAMES.emerald_ring, 'emerald ring known inside the iframe');
  assert.ok(child.VoxFrame.FRAMES.golden_ring, 'golden ring known inside the iframe');
  assert.strictEqual(child.VoxFrame.FRAMES, parent.VoxFrame.FRAMES, 'one shared table');
  assert.ok(child.VoxFrame.FRAMES.golden_fire_swirl, 'built-in frame still present');
});
test('standalone page still has the built-in frame', () => {
  const top = load({ console });
  assert.ok(top.VoxFrame.FRAMES.golden_fire_swirl);
});
