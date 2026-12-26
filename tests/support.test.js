'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createAuthService } = require('../server/auth/authService');
const { createProfileService } = require('../server/services/profileService');
const { createUserHandlers } = require('../server/routes/users');
const { createMemoryStore } = require('./helpers/memoryStore');
const { createMemoryProfileStore } = require('./helpers/memoryProfileStore');

async function world() {
  const t = 1_700_000_000_000;
  const base = createMemoryStore(() => t);
  const store = createMemoryProfileStore(base, () => t);
  const cfg = { jwtSecret: 'q'.repeat(48), accessTtl: 900, refreshTtlDays: 30, otpTtl: 300, otpMaxAttempts: 5, storage: { driver: 'local', dir: fs.mkdtempSync(path.join(os.tmpdir(), 'vx-')), maxBytes: 1024 * 1024 } };
  const auth = createAuthService({ store: base, config: cfg, now: () => t });
  const mk = async (n) => { await auth.register({ username: n, password: 'password123', displayName: n }, 'ip' + n); return base._users.find((u) => u.username === n); };
  return { base, store, profile: createProfileService({ store }), mk };
}

test('support contact: not configured when ID is empty, malformed or unknown', async () => {
  const w = await world();
  for (const bad of ['', undefined, 'abc', '1', '99999999']) assert.deepEqual(await w.profile.supportContact(bad), { configured: false });
});

test('support contact: returns only public card fields and records no visit', async () => {
  const w = await world();
  const desk = await w.mk('deskuser'); const me = await w.mk('someone');
  const r = await w.profile.supportContact(desk.public_id);
  assert.equal(r.configured, true);
  assert.deepEqual(Object.keys(r.user).sort(), ['country', 'displayName', 'id', 'level', 'photoUrl', 'username']);
  assert.equal(r.user.id, desk.public_id);
  const visitors = await w.store.listVisitors(desk.id, 10, 0);
  assert.equal(visitors.length, 0);
  assert.ok(me);
});

test('support contact: banned support account is treated as not configured', async () => {
  const w = await world();
  const desk = await w.mk('deskban'); desk.banned = true;
  assert.deepEqual(await w.profile.supportContact(desk.public_id), { configured: false });
});

test('GET /api/support handler uses the configured ID (not client input)', async () => {
  const w = await world();
  const desk = await w.mk('deskh'); const me = await w.mk('userh');
  const h = createUserHandlers({ profile: w.profile, photos: {}, supportPublicId: desk.public_id });
  const out = await h.support({ user: me, query: { id: '1' }, body: { id: '2' }, params: { id: '3' } });
  assert.equal(out.body.user.id, desk.public_id);
  const none = createUserHandlers({ profile: w.profile, photos: {}, supportPublicId: '' });
  assert.deepEqual((await none.support({ user: me })).body, { configured: false });
});
