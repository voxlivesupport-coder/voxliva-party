'use strict';
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('fs'); const path = require('path');
const config = require('../server/config');
const store = fs.readFileSync(path.join(__dirname, '../server/auth/pgStore.js'), 'utf8');

test('first account gets 500,000 diamonds by default (configurable)', () => assert.equal(config.signupDiamonds, 500000));
test('welcome diamonds are written with the wallet AND a ledger row in the account-creation transaction', () => {
  assert.match(store, /INSERT INTO wallets\(user_id, diamonds\) VALUES \(\$1,\$2\)/);
  assert.match(store, /'signup_bonus'/);
  assert.ok(store.indexOf("INSERT INTO users") < store.indexOf("signup_bonus") && store.indexOf("signup_bonus") < store.indexOf("return r.rows[0]"));
});

test('YouTube player is hosted on a real same-origin page and the room uses it', () => {
  const yt = fs.readFileSync(path.join(__dirname, '../public/yt.html'), 'utf8');
  assert.match(yt, /iframe_api/); assert.match(yt, /referrerpolicy/);
  assert.match(fs.readFileSync(path.join(__dirname, '../frontend/room-bridge.inc.js'), 'utf8'), /'\/yt\.html\?'/);
});

test('welcome bonus is first-account-only: claims by device / e-mail / phone, kept after account deletion, no FK', () => {
  assert.match(store, /signup_bonus_claims/); assert.match(store, /ON CONFLICT \(claim_key\) DO NOTHING/);
  assert.match(store, /const bonus = first \? config\.signupDiamonds : 0/);
  const mig = fs.readFileSync(path.join(__dirname, '../database/migrations/031_signup_bonus_claims.sql'), 'utf8');
  assert.match(mig, /claim_key\s+TEXT PRIMARY KEY/); assert.doesNotMatch(mig, /REFERENCES/);
});
test('new IDs get the default cat icon; DP ban shows the BANNED picture; both files ship', () => {
  assert.match(store, /DEFAULT_AVATAR = '\/assets\/default-avatar\.webp'/);
  assert.match(fs.readFileSync(path.join(__dirname, '../server/routes/admin.js'), 'utf8'), /\/assets\/banned-avatar\.webp/);
  for (const f of ['default-avatar.webp', 'banned-avatar.webp']) assert.ok(fs.statSync(path.join(__dirname, '../public/assets', f)).size > 5000);
  const api = fs.readFileSync(path.join(__dirname, '../public/js/vox-api.js'), 'utf8'); assert.match(api, /deviceId: deviceId\(\)/);
});
