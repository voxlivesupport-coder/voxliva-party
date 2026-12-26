'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
test('Golden Fire Swirl Store card mounts the real transparent SVGA frame', () => {
  const source = fs.readFileSync(path.join(root, 'source/VoxLiva-Clean-Fixed.html'), 'utf8');
  const built = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  assert.match(source, /data-vx-mount="golden_fire_swirl"/);       // untouched original
  assert.match(built, /data-vx-mount="'\+f\.id\+'"/);               // built: every catalog frame (dynamic)
  for (const html of [source, built]) {
    assert.match(html, /background:transparent/);
    assert.doesNotMatch(html, /canvas id="storeSvga/);
  }
  const frameClient = fs.readFileSync(path.join(root, 'public/js/vox-frame.js'), 'utf8');
  assert.match(frameClient, /querySelectorAll\('\[data-vx-mount\]'\)/);
  assert.match(frameClient, /golden_fire_swirl/);
});

test('detail preview scales and centers the transparent artwork around the full avatar', () => {
  const patch = fs.readFileSync(path.join(root, 'frontend/frameStorePatches.js'), 'utf8');
  const built = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  assert.ok(!/left:-20%;top:-20%;width:140%;height:140%/.test(patch + built), 'old 140% guess must be gone');
  assert.match(built, /function frameWrap\(f,d,l,t\)\{var g=/);
  assert.match(built, /data-vx-mount=\\?"'\+f\.id\+'/);
  assert.match(built, /frameWrap\(f,190,0,0\)/); // same helper, same avatar box as the 190px preview photo
});
