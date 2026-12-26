'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const file = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'vox-vehicle.js'), 'utf8');

test('vehicle entry effect is fitted and centred in the viewport', () => {
  assert.match(file, /position:fixed;inset:0/);
  assert.match(file, /left = '50%'/);
  assert.match(file, /top = '50%'/);
  assert.match(file, /translate\(-50%,-50%\) scale\(/);
  assert.match(file, /Math\.min\(ww \/ sw, wh \/ sh\)/);
  assert.match(file, /visualViewport/);
  assert.match(file, /querySelectorAll\('canvas'\)/);
});

test('vehicle effect keeps non-blocking overlay and sound path', () => {
  assert.match(file, /pointer-events:none/);
  assert.match(file, /decodeAudioData/);
  assert.match(file, /createBufferSource/);
  assert.match(file, /vehicle asset URL/);
});
