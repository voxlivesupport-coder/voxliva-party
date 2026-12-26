'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthService } = require('../server/auth/authService');
const { createAuthHandlers } = require('../server/routes/auth');
const { errorBody, wrap } = require('../server/routes/adapter');
const { bearer } = require('../server/middleware/auth');
const { createSmsSender } = require('../server/auth/sms');
const { createMemoryStore } = require('./helpers/memoryStore');

const cfg = { jwtSecret: 'z'.repeat(48), accessTtl: 900, refreshTtlDays: 30, otpTtl: 300, otpMaxAttempts: 5 };
const mk = () => { const svc = createAuthService({ store: createMemoryStore(), config: cfg }); return { svc, h: createAuthHandlers(svc) }; };
const ctx = (o = {}) => ({ body: {}, headers: { 'user-agent': 'jest' }, ip: '9.9.9.9', ...o });

test('handlers: register -> me -> sessions -> logout flow', async () => {
  const { svc, h } = mk();
  const r = await h.register(ctx({ body: { username: 'zed', password: 'password123', displayName: 'Zed' } }));
  assert.equal(r.status, 201);
  const a = await svc.authenticate(r.body.accessToken);
  const me = await h.me(ctx({ user: a.user, sessionId: a.sessionId }));
  assert.equal(me.body.user.username, 'zed');
  assert.equal(JSON.stringify(me).includes('password_hash'), false);
  const s = await h.sessions(ctx({ user: a.user, sessionId: a.sessionId }));
  assert.equal(s.body.sessions.length, 1); assert.equal(s.body.sessions[0].current, true);
  await h.logout(ctx({ user: a.user, sessionId: a.sessionId }));
  await assert.rejects(svc.authenticate(r.body.accessToken));
});

test('errorBody maps known errors and hides internals', () => {
  assert.deepEqual(errorBody(Object.assign(new Error('bad'), { status: 400, code: 'validation_error', field: 'x' })), { status: 400, body: { success: false, error: 'validation_error', message: 'bad', field: 'x' } });
  const r = errorBody(new Error('SELECT secret FROM db password=hunter2'));
  assert.equal(r.status, 500); assert.equal(JSON.stringify(r).includes('hunter2'), false);
});

test('wrap sends 4xx with Retry-After and success envelope', async () => {
  const sent = {}; const res = { set(h) { sent.headers = { ...sent.headers, ...(typeof h === 'string' ? {} : h) }; }, status(s) { sent.status = s; return this; }, json(b) { sent.body = b; } };
  await wrap(async () => ({ body: { a: 1 } }))({ headers: {} }, res);
  assert.deepEqual([sent.status, sent.body], [200, { success: true, a: 1 }]);
  await wrap(async () => { throw Object.assign(new Error('slow'), { status: 429, code: 'rate_limited', retryAfterMs: 2500 }); })({ headers: {} }, res);
  assert.equal(sent.status, 429); assert.equal(sent.body.retryAfterSeconds, 3);
});

test('bearer parsing', () => {
  assert.equal(bearer({ authorization: 'Bearer abc' }), 'abc');
  assert.equal(bearer({ authorization: 'Basic abc' }), '');
  assert.equal(bearer({}), '');
});

test('sms: unconfigured => null; http success/failure; termux failure surfaces', async () => {
  assert.equal(createSmsSender({ smsProvider: '' }), null);
  assert.equal(createSmsSender({ smsProvider: 'http', smsGatewayUrl: '' }), null);
  const ok = createSmsSender({ smsProvider: 'http', smsGatewayUrl: 'http://g', smsGatewayToken: 't' }, { fetchImpl: async (u, o) => { assert.equal(o.headers.authorization, 'Bearer t'); return { ok: true, status: 200, json: async () => ({ success: true }) }; } });
  assert.equal((await ok.send('+8801700000000', 'hi')).success, true);
  const bad = createSmsSender({ smsProvider: 'http', smsGatewayUrl: 'http://g' }, { fetchImpl: async () => ({ ok: false, status: 502, json: async () => ({}) }) });
  await assert.rejects(bad.send('+8801700000000', 'hi'));
  const tx = createSmsSender({ smsProvider: 'termux' }, { execFileImpl: (bin, args, o, cb) => cb(new Error('ENOENT')) });
  await assert.rejects(tx.send('+8801700000000', 'hi'));
  const txOk = createSmsSender({ smsProvider: 'termux' }, { execFileImpl: (bin, args, o, cb) => { assert.deepEqual(args.slice(0, 2), ['-n', '+8801700000000']); cb(null); } });
  assert.equal((await txOk.send('+8801700000000', 'hi')).success, true);
});
