'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createDeviceService, DeviceError, TEMPLATES, LINK } = require('../server/notifications/deviceService');
const { createFcmSender } = require('../server/notifications/fcmSender');
const { mountDeviceRoutes } = require('../server/notifications/routes');
const silent = { log() {}, error() {} };
const TOK = (n) => 'tok_' + String(n).padStart(24, 'x');

function memStore() {
  const rows = []; const deliveries = []; let id = 1;
  return {
    rows, deliveries,
    async upsert({ userId, token, platform, deviceId, appVersion, max }) {
      const ex = rows.find((r) => r.token === token);
      if (ex) Object.assign(ex, { userId, platform, deviceId, appVersion, seen: id++ }); else rows.push({ id: id++, seen: id++, userId, token, platform, deviceId, appVersion });
      const mine = rows.filter((r) => r.userId === userId).sort((a, b) => b.seen - a.seen).slice(max);
      for (const m of mine) rows.splice(rows.indexOf(m), 1);
    },
    async remove(userId, token) { const i = rows.findIndex((r) => r.userId === userId && r.token === token); if (i < 0) return 0; rows.splice(i, 1); return 1; },
    async removeAllForUser(u) { const n = rows.length; for (let i = rows.length - 1; i >= 0; i--) if (rows[i].userId === u) rows.splice(i, 1); return n - rows.length; },
    async list(u) { return rows.filter((r) => r.userId === u).map((r) => ({ platform: r.platform })); },
    async tokensFor(u) { return rows.filter((r) => r.userId === u && !r.banned).map((r) => r.token); },
    async removeTokens(ts) { let n = 0; for (const t of ts) { const i = rows.findIndex((r) => r.token === t); if (i >= 0) { rows.splice(i, 1); n++; } } return n; },
    async recordDelivery(d) { deliveries.push(d); }
  };
}
const A = { id: 1 }, B = { id: 2 };

test('register: validates token/platform; multiple devices; re-register is idempotent; max devices evicts the oldest', async () => {
  const st = memStore(); const svc = createDeviceService({ store: st, maxDevices: 3, log: silent });
  await assert.rejects(svc.register(A, { token: 'short', platform: 'android' }), (e) => e instanceof DeviceError && e.code === 'bad_token');
  await assert.rejects(svc.register(A, { token: TOK(1) + '<script>', platform: 'android' }), (e) => e.code === 'bad_token');
  await assert.rejects(svc.register(A, { token: TOK(1), platform: 'symbian' }), (e) => e.code === 'bad_platform');
  for (let i = 1; i <= 4; i++) await svc.register(A, { token: TOK(i), platform: 'android', deviceId: 'd' + i });
  assert.equal((await svc.list(A)).length, 3); assert.ok(!st.rows.some((r) => r.token === TOK(1)), 'oldest evicted');
  await svc.register(A, { token: TOK(4), platform: 'android' }); assert.equal(st.rows.filter((r) => r.token === TOK(4)).length, 1);
});
test('a token belongs to one account: re-registering on a shared phone moves it; users cannot remove each other\'s tokens', async () => {
  const st = memStore(); const svc = createDeviceService({ store: st, log: silent });
  await svc.register(A, { token: TOK(9), platform: 'android' }); await svc.register(B, { token: TOK(9), platform: 'android' });
  assert.equal(st.rows.find((r) => r.token === TOK(9)).userId, 2);
  assert.deepEqual(await svc.unregister(A, { token: TOK(9) }), { removed: false }); assert.equal(st.rows.length, 1);
  assert.deepEqual(await svc.unregister(B, { token: TOK(9) }), { removed: true }); assert.deepEqual(await svc.unregister(B, { token: TOK(9) }), { removed: false });
});
test('notifyUser: fixed template only (no private data), link allow-list, delivery tracked, invalid tokens deleted', async () => {
  const st = memStore(); let seen; const sender = { async send(tokens, msg) { seen = msg; return { results: tokens.map((t, i) => ({ token: t, ok: i === 0, invalid: i === 1, code: i === 1 ? 'messaging/registration-token-not-registered' : null })) }; } };
  const svc = createDeviceService({ store: st, sender, log: silent });
  for (let i = 1; i <= 3; i++) await svc.register(A, { token: TOK(i), platform: 'android' });
  const r = await svc.notifyUser(1, 'recharge_decision', { link: 'voxliva://wallet' });
  assert.deepEqual(r, { sent: 1, failed: 1, invalid: 1 });
  assert.equal(seen.notification.body, TEMPLATES.recharge_decision.body); assert.equal(seen.data.link, 'voxliva://wallet'); assert.deepEqual(Object.keys(seen.data).sort(), ['kind', 'link']);
  assert.equal(st.rows.length, 2, 'invalid token removed'); assert.deepEqual(st.deliveries[0], { userId: 1, kind: 'recharge_decision', sent: 1, failed: 1, invalid: 1 });
  for (const bad of ['https://evil.example/x', 'voxliva://room/../../x', 'javascript:alert(1)', 'voxliva://admin', 'voxliva://room/' + 'a'.repeat(50)]) { await svc.notifyUser(1, 'dm', { link: bad }); assert.equal(seen.data.link, undefined, bad); }
  await svc.notifyUser(1, 'dm', { link: 'voxliva://dm/10000042' }); assert.equal(seen.data.link, 'voxliva://dm/10000042');
  await assert.rejects(svc.notifyUser(1, 'custom_text_from_user'), (e) => e.code === 'bad_kind');
  for (const t of Object.values(TEMPLATES)) assert.ok(!/\d{3,}|₹|diamond|@/i.test(t.title + t.body), 'template leaks nothing: ' + t.body);
  assert.ok(LINK.test('voxliva://wallet'));
});
test('notifyUser never throws into the caller: sender failure and "not configured" are summarised', async () => {
  const st = memStore(); await createDeviceService({ store: st }).register(A, { token: TOK(1), platform: 'android' });
  assert.deepEqual(await createDeviceService({ store: st, sender: null }).notifyUser(1, 'dm'), { skipped: 'push_not_configured' });
  const boom = createDeviceService({ store: st, sender: { send: async () => { throw new Error('fcm down'); } }, log: silent });
  assert.deepEqual(await boom.notifyUser(1, 'dm'), { error: 'delivery_failed' });
  assert.deepEqual(await createDeviceService({ store: st, sender: { send: async () => ({ results: [] }) } }).notifyUser(99, 'dm'), { sent: 0, failed: 0, invalid: 0 });
});
test('FCM sender: disabled without credentials; refuses a service account for another project; flags only dead-token errors as invalid; batches at 500', async () => {
  assert.equal(createFcmSender({}), null);
  const sa = JSON.stringify({ project_id: 'proj-a', client_email: 'x@y', private_key: 'k' });
  assert.equal(createFcmSender({ firebaseJson: sa, firebaseProjectId: 'proj-b' }, {}), null);
  const batches = []; const admin = { apps: [1], messaging: () => ({ sendEachForMulticast: async (m) => { batches.push(m.tokens.length); return { responses: m.tokens.map((t, i) => (i === 0 ? { success: false, error: { code: 'messaging/registration-token-not-registered' } } : i === 1 ? { success: false, error: { code: 'messaging/internal-error' } } : { success: true })) }; } }) };
  const s = createFcmSender({ firebaseJson: sa, firebaseProjectId: 'proj-a' }, admin);
  const { results } = await s.send(Array.from({ length: 1200 }, (_, i) => TOK(i)), { notification: { title: 't', body: 'b' }, data: {}, channelId: 'activity' });
  assert.deepEqual(batches, [500, 500, 200]); assert.equal(results[0].invalid, true); assert.equal(results[1].invalid, false); assert.equal(results[1].ok, false);
});
test('routes: all device routes require auth and are rate limited; no client-callable send route exists', () => {
  const routes = []; const rec = (m) => (p, ...h) => routes.push({ m, p, h });
  mountDeviceRoutes({ get: rec('GET'), post: rec('POST'), delete: rec('DELETE'), put: rec('PUT') }, { devices: {} }, { authenticate: async () => ({}) }, { expressLimit: () => (q, r, n) => n(), createLimiter: () => ({}) });
  assert.equal(routes.length, 3); for (const r of routes) assert.ok(r.h.length >= 2, r.m + r.p);
  assert.ok(!routes.some((r) => /send|notify|push/i.test(r.p)));
});
test('migration 908: unique token, platform CHECK, cascade on user delete', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../database/migrations/908_device_tokens.sql'), 'utf8');
  assert.match(sql, /token\s+TEXT\s+NOT NULL UNIQUE/); assert.match(sql, /platform IN \('android','ios','web'\)/); assert.match(sql, /REFERENCES users\(id\) ON DELETE CASCADE/);
});
test('recharge approve/reject trigger a fixed-template push AFTER commit; a failing push never changes the money result', async () => {
  const { createMemoryWalletStore } = require('./helpers/memoryWalletStore'); const { createWalletService } = require('../server/services/walletService'); const { createRechargeService } = require('../server/recharge/rechargeService');
  const os = require('node:os'); const store = createMemoryWalletStore({ users: [{ id: 1, public_id: '10000001' }, { id: 9, public_id: '10000009' }] }); const wallet = createWalletService({ store });
  const sent = []; let fail = false;
  const rc = createRechargeService({ wallet, store, config: { proofDir: fs.mkdtempSync(path.join(os.tmpdir(), 'p-')), requireProof: false }, notify: async (u, k, o) => { if (fail) throw new Error('push down'); sent.push([u, k, o.link]); } });
  const a = await rc.create({ id: 1 }, { amountInr: 100, utr: 'UTR000000001' }); await rc.approve({ id: 9, role: 'admin' }, a.request.ref, { diamonds: 10 }); await new Promise((r) => setImmediate(r));
  assert.deepEqual(sent, [[1, 'recharge_decision', 'voxliva://wallet']]);
  await rc.approve({ id: 9, role: 'admin' }, a.request.ref, { diamonds: 10 }); await new Promise((r) => setImmediate(r)); assert.equal(sent.length, 1, 'replay does not re-notify');
  fail = true; const b = await rc.create({ id: 1 }, { amountInr: 100, utr: 'UTR000000002' }); const r = await rc.approve({ id: 9, role: 'admin' }, b.request.ref, { diamonds: 5 }); assert.equal(r.replayed, false);
  assert.equal((await wallet.getBalance(1)).diamonds, 15);
});
