'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const totp = require('../server/stepup/totp');
const { createStepUpService, requireStepUp } = require('../server/stepup/stepUpService');
const registry = require('../server/stepup/registry');
const { createLimiter } = require('../server/middleware/rateLimit');
const KEY = 'ab'.repeat(32);

test('TOTP matches RFC 6238 SHA-1 vectors (8-digit reference truncated to 6) and RFC 4648 base32', () => {
  const secret = Buffer.from('12345678901234567890');
  for (const [t, exp] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']]) assert.equal(totp.hotp(secret, Math.floor(t / 30)), exp, 't=' + t);
  assert.equal(totp.base32Encode(Buffer.from('foobar')), 'MZXW6YTBOI'); assert.equal(totp.base32Decode('MZXW6YTBOI').toString(), 'foobar');
  assert.throws(() => totp.base32Decode('!!!'));
  const s = totp.newSecret(); assert.equal(totp.base32Decode(s).length, 20);
});
test('verify: accepts +-1 step, rejects 2 steps away, malformed, and returns the matched step', () => {
  const s = totp.newSecret(); const t0 = 1_700_000_000_000; const c = totp.code(s, t0);
  assert.equal(totp.verify(s, c, t0), totp.stepOf(t0)); assert.equal(totp.verify(s, c, t0 + 30000), totp.stepOf(t0)); assert.equal(totp.verify(s, c, t0 + 60000 + 1000), null);
  for (const bad of ['', '12345', '1234567', 'abcdef', null, undefined, '12 345']) assert.equal(totp.verify(s, bad, t0), null);
});
test('seed is encrypted at rest: round-trips, tampering and wrong key fail, ciphertext never contains the seed', () => {
  const sl = totp.sealer(KEY); const sec = totp.newSecret(); const blob = sl.seal(sec);
  assert.equal(sl.open(blob), sec); assert.ok(!blob.includes(sec)); assert.notEqual(sl.seal(sec), blob, 'random IV');
  assert.throws(() => sl.open(blob.slice(0, -2) + 'AA')); assert.throws(() => totp.sealer('cd'.repeat(32)).open(blob)); assert.throws(() => totp.sealer('short'));
});

function memStore() {
  const m = new Map();
  return { m,
    async get(u) { return m.get(u) || null; },
    async putPending(u, enc) { const r = m.get(u); if (r && r.enabled) return; m.set(u, { secret_enc: enc, enabled: false, last_step: 0 }); },
    async enable(u, step) { const r = m.get(u); if (!r || r.enabled) return false; Object.assign(r, { enabled: true, last_step: step }); return true; },
    async consumeStep(u, step) { const r = m.get(u); if (!r || !r.enabled || r.last_step >= step) return false; r.last_step = step; return true; },
    async remove(u) { return m.delete(u) ? 1 : 0; } };
}
const mk = (o = {}) => { let t = 1_700_000_000_000; const st = memStore(); const svc = createStepUpService({ store: st, sealKey: KEY, required: true, limiter: createLimiter({ windowMs: 300000, max: 5, now: () => t }), now: () => t, ...o }); return { svc, st, adv: (ms) => { t += ms; }, at: () => t }; };
const U = { id: 7, public_id: '10000007' };
async function enrol(x) { const { secret } = await x.svc.begin(U); await x.svc.confirm(U, totp.code(secret, x.at())); return secret; }

test('enrolment: begin -> confirm with a valid code enables; wrong code does not; cannot re-enrol while enabled', async () => {
  const x = mk(); const { secret, otpauth } = await x.svc.begin(U); assert.match(otpauth, /^otpauth:\/\/totp\/VoxLiva:admin-10000007\?secret=/);
  await assert.rejects(x.svc.confirm(U, '000000'), (e) => e.code === 'bad_code'); assert.equal(x.st.m.get(7).enabled, false);
  await x.svc.confirm(U, totp.code(secret, x.at())); assert.equal(x.st.m.get(7).enabled, true);
  await assert.rejects(x.svc.begin(U), (e) => e.code === 'already_enrolled' && e.status === 409);
});
test('assertStepUp: needs enrolment, valid code; a code works ONCE (replay refused); next step works', async () => {
  const x = mk(); await assert.rejects(x.svc.assertStepUp(U, '123456'), (e) => e.code === 'totp_enrollment_required');
  const secret = await enrol(x); x.adv(30000);
  const c = totp.code(secret, x.at()); await x.svc.assertStepUp(U, c);
  await assert.rejects(x.svc.assertStepUp(U, c), (e) => e.code === 'step_up_required', 'same code twice');
  const next = totp.code(secret, x.at() + 30000); x.adv(30000);
  const results = await Promise.allSettled([x.svc.assertStepUp(U, next), x.svc.assertStepUp(U, next)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, 'two concurrent uses of one code: exactly one wins');
});
test('wrong codes are throttled (5 / 5 min) even when the next code is right', async () => {
  const x = mk(); const secret = await enrol(x); x.adv(30000);
  for (let i = 0; i < 4; i++) await assert.rejects(x.svc.assertStepUp(U, '000000'), (e) => e.code === 'step_up_required');
  await assert.rejects(x.svc.assertStepUp(U, totp.code(secret, x.at())), (e) => e.code === 'totp_rate_limited' && e.status === 429);
});
test('when REQUIRE_ADMIN_TOTP is off the service does not demand a code; when no TOTP_ENC_KEY it reports unavailable', async () => {
  const off = createStepUpService({ store: memStore(), required: false, limiter: createLimiter({ windowMs: 1000, max: 5 }) }); assert.equal(await off.assertStepUp(U, undefined), true);
  await assert.rejects(off.begin(U), (e) => e.code === 'totp_unavailable' && e.status === 503);
  assert.throws(() => createStepUpService({ store: memStore(), required: true, sealKey: '', limiter: {} }));
});
test('middleware: 403 without a code, passes with a fresh one; the registry guard FAILS CLOSED when no service is installed', async () => {
  const x = mk(); const secret = await enrol(x); x.adv(30000); const mw = requireStepUp(x.svc);
  const run = async (guard, req) => { let ok = false; const res = { code: 200, status(n) { this.code = n; return this; }, json(b) { this.body = b; return this; } }; await guard(req, res, () => { ok = true; }); return { ok, res }; };
  assert.equal((await run(mw, { user: U, headers: {} })).res.code, 403);
  assert.equal((await run(mw, { user: U, headers: { 'x-step-up-code': totp.code(secret, x.at()) } })).ok, true);
  const prev = registry.current(); registry.install(null);
  const r = await run(registry.stepUpGuard, { user: U, headers: {} }); assert.equal(r.ok, false); assert.equal(r.res.code, 503);
  registry.install(prev);
});
test('every money/privilege route carries the step-up guard (wallet adjust, recharge approve/reject, staff role, seller adjust, salary release)', () => {
  const must = [['server/routes/wallet.js', "stepUpGuard, money"], ['server/recharge/routes.js', "review, stepUpGuard, staffLimit, wrap(h.approve)"], ['server/recharge/routes.js', "review, stepUpGuard, staffLimit, wrap(h.reject)"],
    ['server/routes/admin.js', "STEP_UP=new Set(['walletAdjust','staffSetRole','godOfPowerSet'])"], ['server/routes/seller.js', "requirePermission('finance.write'), stepUpGuard"], ['server/salary/routes.js', "requirePermission('salary.release'), stepUpGuard"]];
  for (const [f, frag] of must) assert.ok(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').includes(frag), f + ' :: ' + frag);
});
test('config: REQUIRE_ADMIN_TOTP without a valid TOTP_ENC_KEY is fatal', () => {
  const c = require('../server/config'); const prev = [c.requireAdminTotp, c.totpEncKey];
  c.requireAdminTotp = true; c.totpEncKey = ''; assert.ok(c.validate().fatal.some((m) => /TOTP_ENC_KEY/.test(m))); c.totpEncKey = KEY; assert.ok(!c.validate().fatal.some((m) => /TOTP_ENC_KEY/.test(m)));
  [c.requireAdminTotp, c.totpEncKey] = prev;
});
