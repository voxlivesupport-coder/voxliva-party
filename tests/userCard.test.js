'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const bridge = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'room-bridge.inc.js'), 'utf8');
test('seat tap (other user, my own seat, owner top seat) opens the new user card', () => {
  assert.match(bridge, /if \(s\.user\) \{ vxCard\(i, false\); return; \}/);
  assert.match(bridge, /vxCard\(-1, true\)/);
  assert.ok(html.includes('function vxCard(i, isTop)'));
});
test('user card: role from the room member list, moderation only for owner/admin, own card has Leave the seat', () => {
  assert.ok(html.includes('function vxRoleOf(u)'));
  assert.ok(html.includes('canAct = !me && mod && !targetIsOwner'));
  assert.ok(html.includes("'Leave the seat'"));
  assert.ok(html.includes('Send Gifts') && html.includes('vcFol'));
  assert.ok(!/cpHeart\(clv/.test(html.split('function vxCard(i, isTop)')[1].split('/* ---------- chat with a room user')[0]));
});
test('user card: frame falls back to the server active-frame map so it does not disappear', () => {
  assert.ok(html.includes('VF._store.byId[pid]'));
});
