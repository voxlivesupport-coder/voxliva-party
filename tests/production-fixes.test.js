'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'source/VoxLiva-Clean-Fixed.html'), 'utf8');
const roomBridge = fs.readFileSync(path.join(root, 'frontend/room-bridge.inc.js'), 'utf8');
const auth = fs.readFileSync(path.join(root, 'server/auth/authService.js'), 'utf8');
const config = fs.readFileSync(path.join(root, 'server/config/index.js'), 'utf8');

test('inventory has no seeded vehicle, frame, medal or fake gift ownership', () => {
  assert.match(html, /var INV=\{veh:\[\],frm:\[\],med:\[\]\}/);
  assert.match(html, /function gifts\(\)\{var o=\{\};try\{o=JSON\.parse\(localStorage\.getItem\('vl_gifts'\)\|\|'null'\)\|\|\{\}\}catch\(e\)\{\}return o;\}/);
});

test('YouTube embed declares origin, widget referrer and playback permissions', () => {
  assert.match(html, /encodeURIComponent\(location\.origin\)/);
  assert.match(html, /widget_referrer=/);
  assert.match(html, /allow="autoplay; encrypted-media; picture-in-picture; web-share; fullscreen"/);
});

test('muted microphone state applies the existing crossed-mic CSS class', () => {
  assert.match(html, /classList\.toggle\('off',!micOn\)/);
  assert.match(roomBridge, /micLive = !!\(micOn && seated\)/);   // `seated` includes the owner top seat
  assert.match(roomBridge, /classList\.toggle\('off', !micLive\)/);
});

test('registration rate is configurable for mobile-carrier NAT environments', () => {
  assert.match(auth, /registerMaxPerWindow/);
  assert.match(config, /AUTH_REGISTER_MAX_PER_HOUR/);
});
