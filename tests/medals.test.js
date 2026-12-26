'use strict';
// Worn medals: server stores the selection (max 10, strict id format, no duplicates).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthService } = require('../server/auth/authService');
const { createProfileService } = require('../server/services/profileService');
const { createMemoryStore } = require('./helpers/memoryStore');
const { createMemoryProfileStore } = require('./helpers/memoryProfileStore');

async function world() {
  const t = 1_700_000_000_000;
  const base = createMemoryStore(() => t);
  const pstore = createMemoryProfileStore(base, () => t);
  const cfg = { jwtSecret: 'q'.repeat(48), accessTtl: 900, refreshTtlDays: 30, otpTtl: 300, otpMaxAttempts: 5 };
  const auth = createAuthService({ store: base, config: cfg, now: () => t });
  const mk = async (n) => { await auth.register({ username: n, password: 'password123', displayName: n }, 'ip' + n); return base._users.find((u) => u.username === n); };
  return { profile: createProfileService({ store: pstore }), mk };
}

test('medals default to empty and persist what the user wears', async () => {
  const w = await world(); const a = await w.mk('alice');
  assert.deepEqual((await w.profile.getSettings(a)).settings.wornMedals, []);
  const r = await w.profile.updateSettings(a, { wornMedals: ['lv10', 'mil', 'top0'] });
  assert.deepEqual(r.settings.wornMedals, ['lv10', 'mil', 'top0']);
  assert.deepEqual((await w.profile.getSettings(a)).settings.wornMedals, ['lv10', 'mil', 'top0']);
});

test('medal updates leave the privacy toggles untouched', async () => {
  const w = await world(); const a = await w.mk('bob');
  await w.profile.updateSettings(a, { hideOnlineStatus: true });
  const r = await w.profile.updateSettings(a, { wornMedals: ['lv20'] });
  assert.equal(r.settings.hideOnlineStatus, true);
  assert.deepEqual(r.settings.wornMedals, ['lv20']);
});

test('invalid medal lists are rejected', async () => {
  const w = await world(); const a = await w.mk('carol');
  const bad = [
    'lv10', ['lv10', 'lv10'], new Array(11).fill(0).map((_, i) => 'm' + i),
    [1], ['<script>'], ['LV10'], ['a'.repeat(20)], [{}], null
  ];
  for (const b of bad) await assert.rejects(() => w.profile.updateSettings(a, { wornMedals: b }), (e) => e.code === 'validation_error');
  assert.deepEqual((await w.profile.getSettings(a)).settings.wornMedals, []);
});

test('exactly 10 medals are accepted; empty list clears', async () => {
  const w = await world(); const a = await w.mk('dave');
  const ten = new Array(10).fill(0).map((_, i) => 'm' + i);
  assert.equal((await w.profile.updateSettings(a, { wornMedals: ten })).settings.wornMedals.length, 10);
  assert.deepEqual((await w.profile.updateSettings(a, { wornMedals: [] })).settings.wornMedals, []);
});

test('settings read from a jsonb value (pg returns parsed arrays) and from JSON text (memory)', async () => {
  const w = await world(); const a = await w.mk('erin');
  a.worn_medals = ['lv30'];
  assert.deepEqual((await w.profile.getSettings(a)).settings.wornMedals, ['lv30']);
  a.worn_medals = '["lv40","evil<"]';
  assert.deepEqual((await w.profile.getSettings(a)).settings.wornMedals, ['lv40']);
});
