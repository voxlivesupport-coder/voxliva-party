'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
test('premium home module is shipped and included in the generated page', () => {
  const js = fs.readFileSync(path.join(root, 'public/js/vox-home.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  assert.match(html, /\/js\/vox-home\.js/);
  for (const token of ['recent', 'followed', 'vox-popular-list', 'create-room-btn', 'refreshRooms']) assert.ok(js.includes(token), 'missing home feature token: ' + token);
});
test('home rendering consumes live room data; it does not embed screenshot sample users or rooms', () => {
  const js = fs.readFileSync(path.join(root, 'public/js/vox-home.js'), 'utf8');
  for (const sample of ['WEST BENGAL', 'India Guiding Room', 'my L,OVE', 'Pooja']) assert.ok(!js.includes(sample), 'reference sample data must not be copied');
  assert.match(js, /w\.VoxRoomsList|refreshRooms/);
});
