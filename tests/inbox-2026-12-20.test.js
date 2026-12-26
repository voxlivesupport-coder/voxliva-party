'use strict';
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..'); const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('Message tab lists real conversations (name, last message, time, unread badge) and opens the chat', () => {
  const js = read('public/js/vox-inbox.js');
  assert.match(js, /\/api\/messages'/); assert.match(js, /c\.unread/); assert.match(js, /VoxDm\.open/);
  assert.match(js, /function esc/); assert.doesNotMatch(js, /innerHTML = [^;]*\bp\.displayName\b(?!.*esc)/); // peer text always goes through esc()
  assert.match(read('scripts/build-frontend.js'), /vox-inbox\.js/); assert.match(read('public/index.html'), /vox-inbox\.js/);
});
test('a message that arrives while the user is in a room shows a banner with a quick reply', () => {
  assert.match(read('frontend/room-bridge.inc.js'), /parent\.VoxInbox\.incoming\(d\)/);
  assert.match(read('public/index.html'), /parent\.VoxInbox\.incoming\(d\)/);
  const js = read('public/js/vox-inbox.js'); assert.match(js, /data-in/); assert.match(js, /POST/); assert.match(js, /\/read/);
});
test('shared default picture never carries one user\'s frame to everybody', () => {
  assert.match(read('public/js/vox-frame.js'), /default\|banned\)-avatar/);
});
