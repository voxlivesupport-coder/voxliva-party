'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const patches = require('../frontend/roomPatches');
const source = fs.readFileSync(path.join(__dirname, '../source/VoxLiva-Clean-Fixed.html'), 'utf8');
const byName = (name) => patches.find((p) => p.name === name);

test('custom uploaded room wallpaper hides all built-in decorative artwork', () => {
  const p = byName('room: custom wallpaper hides the built-in heart, wings and decorative overlay');
  assert.ok(p, 'wallpaper patch exists');
  assert.equal(source.split(p.find).length - 1, 1, 'patch target exists exactly once');
  assert.match(p.replace, /deco\.style\.display=isImg\?'none':''/);
});

test('owner label is blank unless the real owner seat is occupied', () => {
  const p = byName('room: owner name is visible only while the real owner seat is occupied');
  assert.ok(p, 'owner-seat label patch exists');
  assert.equal(source.split(p.find).length - 1, 1, 'patch target exists exactly once');
  assert.match(p.replace, /S\.ownerOn\?\(S\.hostName\|\|'Owner'\):''/);
});
