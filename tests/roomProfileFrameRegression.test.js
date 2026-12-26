'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');

test('room seat renderer uses the server-provided equipped frame for every seated user', () => {
  assert.match(html, /var seatFrameId=s\.user&&s\.user\.frame\?String\(s\.user\.frame\):null/);
  assert.match(html, /\}\)\(seatFrame\)/);
  assert.match(html, /seatPhoto\(seatFrame\.id\)/);
  assert.match(html, /\}\)\(seatFrame\)/);
});

test('profile content has its own touch-friendly vertical scroll viewport', () => {
  assert.match(html, /top:1260px;width:1080px;height:1140px[^\"]*overflow-y:auto/);
  assert.match(html, /overscroll-behavior:contain/);
});

test('owner profile action opens the real profile instead of a placeholder toast', () => {
  assert.match(html, /ownProfAct[\s\S]{0,260}openProfileByPid\(String\(S\.ownerId\)/);
});
