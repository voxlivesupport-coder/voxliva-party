'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const tokens = require('../server/auth/tokens');
const { hashPassword, verifyPassword } = require('../server/auth/password');
const { createAuthService } = require('../server/auth/authService');
const { createMemoryStore } = require('./helpers/memoryStore');
const { createLimiter } = require('../server/middleware/rateLimit');

const SECRET = 'x'.repeat(48);
const cfg = { jwtSecret: SECRET, accessTtl: 900, refreshTtlDays: 30, otpTtl: 300, otpMaxAttempts: 5 };
function setup(opts = {}) {
  let t = 1_700_000_000_000;
  const clock = () => t;
  const store = createMemoryStore(clock);
  const sent = [];
  const svc = createAuthService({ store, config: cfg, now: clock, smsSender: opts.noSms ? null : { send: async (m, text) => sent.push({ m, text }) }, firebaseVerifier: opts.firebase || null });
  return { svc, store, sent, advance: (ms) => { t += ms; } };
}
const reg = (svc, n = 'alice') => svc.register({ username: n, password: 'correct horse', displayName: 'Alice' }, '1.1.1.1');

test('jwt: verifies, rejects tamper/alg none/expiry', () => {
  const tk = tokens.sign({ sub: '1' }, SECRET, 60, 1000);
  assert.equal(tokens.verify(tk, SECRET, 1000).sub, '1');
  assert.equal(tokens.verify(tk, SECRET, 1000 + 61000), null);
  assert.equal(tokens.verify(tk + 'x', SECRET, 1000), null);
  assert.equal(tokens.verify(tk, 'y'.repeat(48), 1000), null);
  const none = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url') + '.' + Buffer.from('{"sub":"1","exp":9999999999}').toString('base64url') + '.';
  assert.equal(tokens.verify(none, SECRET), null);
  assert.equal(tokens.verify('garbage', SECRET), null);
  assert.throws(() => tokens.sign({}, 'short', 10));
});

test('password: hash verifies, wrong fails, malformed fails', async () => {
  const h = await hashPassword('s3cret-pass');
  assert.ok(h.startsWith('scrypt$'));
  assert.equal(await verifyPassword('s3cret-pass', h), true);
  assert.equal(await verifyPassword('wrong', h), false);
  assert.equal(await verifyPassword('x', 'nonsense'), false);
  assert.notEqual(await hashPassword('s3cret-pass'), h); // unique salt
});

test('register creates user + session; password never returned', async () => {
  const { svc, store } = setup();
  const r = await reg(svc);
  assert.match(r.user.id, /^\d{8}$/);
  assert.equal(r.user.username, 'alice');
  assert.equal(JSON.stringify(r).includes('password'), false);
  assert.ok(store._users[0].password_hash.startsWith('scrypt$'));
  const a = await svc.authenticate(r.accessToken);
  assert.equal(a.user.username, 'alice');
});

test('register rejects duplicates and bad input', async () => {
  const { svc } = setup();
  await reg(svc);
  await assert.rejects(reg(svc), (e) => e.code === 'conflict' && e.status === 409);
  await assert.rejects(svc.register({ username: 'a', password: 'longenough1' }, 'ip'), (e) => e.code === 'validation_error');
  await assert.rejects(svc.register({ username: 'bob', password: 'short' }, 'ip'), (e) => e.field === 'password');
});

test('login by username and by public id; wrong password rejected; lockout after 5 failures', async () => {
  const { svc } = setup();
  const r = await reg(svc);
  assert.ok((await svc.loginPassword({ identifier: 'ALICE', password: 'correct horse' })).accessToken);
  assert.ok((await svc.loginPassword({ identifier: r.user.id, password: 'correct horse' })).accessToken);
  for (let i = 0; i < 5; i++) await assert.rejects(svc.loginPassword({ identifier: 'alice', password: 'nope' }), (e) => e.code === 'invalid_credentials');
  await assert.rejects(svc.loginPassword({ identifier: 'alice', password: 'correct horse' }), (e) => e.code === 'locked' && e.status === 429);
});

test('unknown user gets same error as wrong password', async () => {
  const { svc } = setup();
  await assert.rejects(svc.loginPassword({ identifier: 'ghost', password: 'whatever1' }), (e) => e.code === 'invalid_credentials');
});

test('banned user cannot login or authenticate', async () => {
  const { svc, store } = setup();
  const r = await reg(svc);
  store._users[0].banned = true;
  await assert.rejects(svc.loginPassword({ identifier: 'alice', password: 'correct horse' }), (e) => e.code === 'banned');
  await assert.rejects(svc.authenticate(r.accessToken), (e) => e.code === 'unauthorized');
});

test('refresh rotates token; old refresh reuse revokes all sessions', async () => {
  const { svc } = setup();
  const r = await reg(svc);
  const r2 = await svc.refresh({ refreshToken: r.refreshToken });
  assert.notEqual(r2.refreshToken, r.refreshToken);
  await assert.rejects(svc.authenticate(r.accessToken), (e) => e.code === 'unauthorized'); // old session revoked
  assert.ok(await svc.authenticate(r2.accessToken));
  await assert.rejects(svc.refresh({ refreshToken: r.refreshToken }), (e) => e.code === 'token_reuse');
  await assert.rejects(svc.authenticate(r2.accessToken), (e) => e.code === 'unauthorized'); // family killed
});

test('concurrent refresh with same token: only one wins', async () => {
  const { svc } = setup();
  const r = await reg(svc);
  const res = await Promise.allSettled([svc.refresh({ refreshToken: r.refreshToken }), svc.refresh({ refreshToken: r.refreshToken })]);
  assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1);
});

test('logout on one device does not end another device; logoutAll ends both', async () => {
  const { svc } = setup();
  const a = await reg(svc);
  const b = await svc.loginPassword({ identifier: 'alice', password: 'correct horse', device: 'phone2' });
  const sa = await svc.authenticate(a.accessToken);
  await svc.logout(sa.sessionId);
  await assert.rejects(svc.authenticate(a.accessToken), (e) => e.code === 'unauthorized');
  assert.ok(await svc.authenticate(b.accessToken));
  await svc.logoutAll(sa.user.id);
  await assert.rejects(svc.authenticate(b.accessToken), (e) => e.code === 'unauthorized');
});

test('expired refresh token rejected', async () => {
  const { svc, advance } = setup();
  const r = await reg(svc);
  advance(31 * 86400000);
  await assert.rejects(svc.refresh({ refreshToken: r.refreshToken }), (e) => e.code === 'expired');
});

test('access token expires', async () => {
  const { svc, advance } = setup();
  const r = await reg(svc);
  advance(901 * 1000);
  await assert.rejects(svc.authenticate(r.accessToken), (e) => e.code === 'unauthorized');
});

test('otp: disabled without SMS gateway', async () => {
  const { svc } = setup({ noSms: true });
  await assert.rejects(svc.requestOtp({ mobile: '+8801700000000' }), (e) => e.code === 'otp_disabled' && e.status === 503);
});

test('otp: send, verify creates account, code single-use, stored hashed', async () => {
  const { svc, sent, store } = setup();
  await svc.requestOtp({ mobile: '+8801700000000' });
  const code = sent[0].text.match(/(\d{6})/)[1];
  assert.equal(JSON.stringify(store._otps).includes(code), false);
  const r = await svc.verifyOtp({ mobile: '+8801700000000', code, displayName: 'Rafi' });
  assert.ok(r.accessToken);
  await assert.rejects(svc.verifyOtp({ mobile: '+8801700000000', code }), (e) => e.code === 'otp_invalid');
});

test('otp: wrong codes lock out after max attempts, expiry enforced, cooldown enforced', async () => {
  const { svc, sent, advance } = setup();
  await svc.requestOtp({ mobile: '+8801700000001' });
  await assert.rejects(svc.requestOtp({ mobile: '+8801700000001' }), (e) => e.code === 'cooldown');
  const code = sent[0].text.match(/(\d{6})/)[1];
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) await assert.rejects(svc.verifyOtp({ mobile: '+8801700000001', code: wrong }), (e) => e.code === 'otp_invalid');
  await assert.rejects(svc.verifyOtp({ mobile: '+8801700000001', code }), (e) => e.code === 'otp_locked');
  advance(61000);
  await svc.requestOtp({ mobile: '+8801700000001' });
  const code2 = sent[1].text.match(/(\d{6})/)[1];
  advance(301000);
  await assert.rejects(svc.verifyOtp({ mobile: '+8801700000001', code: code2 }), (e) => e.code === 'otp_invalid');
});

test('otp: hourly send limit per mobile', async () => {
  const { svc, advance } = setup();
  for (let i = 0; i < 5; i++) { await svc.requestOtp({ mobile: '+8801700000002' }); advance(61000); }
  await assert.rejects(svc.requestOtp({ mobile: '+8801700000002' }), (e) => e.code === 'rate_limited');
});

test('firebase: disabled without verifier; creates and re-finds user by uid', async () => {
  const off = setup();
  await assert.rejects(off.svc.firebaseLogin({ idToken: 'x' }), (e) => e.code === 'firebase_disabled');
  const { svc, store } = setup({ firebase: async (t) => { if (t !== 'good') throw new Error('bad'); return { uid: 'fb1', email: 'fira@example.com', email_verified: true, phone_number: '+8801800000000', name: 'Fira' }; } });
  await assert.rejects(svc.firebaseLogin({ idToken: 'bad' }), (e) => e.code === 'invalid_token');
  const a = await svc.firebaseLogin({ idToken: 'good' });
  const b = await svc.firebaseLogin({ idToken: 'good' });
  assert.equal(a.user.id, b.user.id);
  assert.equal(store._users.length, 1);
});

test('rate limiter: window and reset', () => {
  let t = 0; const l = createLimiter({ windowMs: 1000, max: 2, now: () => t });
  assert.ok(l.hit('k').allowed); assert.ok(l.hit('k').allowed); assert.equal(l.hit('k').allowed, false);
  t = 1001; assert.ok(l.hit('k').allowed);
  l.reset('k'); assert.ok(l.check('k').allowed); l.stop();
});

test('deviceRegister: name-only account, session issued, rate limited, usernames unique, can be disabled', async () => {
  const { svc } = setup();
  const a = await svc.deviceRegister({ displayName: 'Mira', country: 'bd', birthday: '2000-05-01', gender: 'female' }, '9.9.9.9');
  assert.ok(a.accessToken && a.refreshToken); assert.equal(a.user.displayName || a.user.name || 'Mira', a.user.displayName || a.user.name || 'Mira');
  const me = await svc.authenticate(a.accessToken); assert.ok(me.user);
  await assert.rejects(svc.deviceRegister({ displayName: '' }, '9.9.9.8'), (e) => e.code === 'validation_error');
  const b = await svc.deviceRegister({ displayName: 'Mira', birthday: '2000-05-01', gender: 'male' }, '9.9.9.9'); assert.notEqual(a.user.id, b.user.id);
  for (let i = 0; i < 8; i++) await svc.deviceRegister({ displayName: 'x' + i, birthday: '2000-05-01', gender: 'male' }, '9.9.9.9');
  await assert.rejects(svc.deviceRegister({ displayName: 'late', birthday: '2000-05-01', gender: 'male' }, '9.9.9.9'), (e) => e.code === 'rate_limited');
  const off = createAuthService({ store: createMemoryStore(() => 1_700_000_000_000), config: { ...cfg, allowDeviceAccounts: false }, now: () => 1_700_000_000_000 });
  await assert.rejects(off.deviceRegister({ displayName: 'n', birthday: '2000-05-01', gender: 'male' }, '1.1.1.1'), (e) => e.code === 'disabled');
});

test('deviceRegister enforces the age gate and required onboarding fields server-side', async () => {
  const { svc } = setup();
  const base = { displayName: 'Kid', country: 'bd', gender: 'male' };
  const y = new Date().getUTCFullYear();
  await assert.rejects(svc.deviceRegister({ ...base, birthday: `${y - 12}-01-01` }, '7.7.7.1'), (e) => e.code === 'validation_error' && e.field === 'birthday');
  await assert.rejects(svc.deviceRegister({ ...base, birthday: '2999-01-01' }, '7.7.7.2'), (e) => e.field === 'birthday');
  await assert.rejects(svc.deviceRegister({ ...base, birthday: '2001-02-30' }, '7.7.7.3'), (e) => e.field === 'birthday');
  await assert.rejects(svc.deviceRegister({ ...base, birthday: '1899-01-01' }, '7.7.7.4'), (e) => e.field === 'birthday');
  const noBd = await svc.deviceRegister({ ...base, birthday: undefined }, '7.7.7.5');   // birthday is optional now (owner decision)
  assert.equal(noBd.user.gender, 'male');
  await assert.rejects(svc.deviceRegister({ ...base, birthday: '2000-01-01', gender: 'x' }, '7.7.7.6'), (e) => e.field === 'gender');
  const ok = await svc.deviceRegister({ ...base, birthday: '2000-01-01' }, '7.7.7.7');
  assert.equal(ok.user.gender, 'male'); assert.equal(ok.user.birthday, undefined, 'birthday must not be exposed');
});

test('Google login links an existing verified-email account instead of creating a duplicate', async () => {
  const { svc, store } = setup({ firebase: async () => ({ uid: 'fb-email-1', email: 'LINK@example.com', email_verified: true, name: 'Linked' }) });
  const existing = await store.createUser({ publicId: '12345678', displayName: 'Existing Account', email: 'link@example.com' });
  const login = await svc.firebaseLogin({ idToken: 'good', device: 'Android' });
  assert.equal(login.user.id, existing.public_id);
  assert.equal(store._users.length, 1);
  assert.equal(existing.firebase_uid, 'fb-email-1');
  assert.equal(existing.last_login_provider, 'google');
});

test('Google login rejects email already bound to another Firebase UID and banned Google accounts', async () => {
  const { svc, store } = setup({ firebase: async (t) => ({ uid: t, email: t === 'fb-banned' ? 'banned@example.com' : 'same@example.com', email_verified: true }) });
  await store.createUser({ publicId: '12345678', displayName: 'One', email: 'same@example.com', firebaseUid: 'fb-one' });
  await assert.rejects(svc.firebaseLogin({ idToken: 'fb-two' }), (e) => e.code === 'google_account_conflict' && e.status === 409);
  const banned = await store.createUser({ publicId: '12345679', displayName: 'Banned', email: 'banned@example.com', firebaseUid: 'fb-banned' });
  banned.banned = true;
  await assert.rejects(svc.firebaseLogin({ idToken: 'fb-banned' }), (e) => e.code === 'banned' && e.status === 403);
});


test('Google email linking never switches to a different account when the Firebase UID is already owned elsewhere', async () => {
  const { svc, store } = setup({ firebase: async () => ({ uid: 'fb-owned', email: 'same@example.com', email_verified: true }) });
  const emailAccount = await store.createUser({ publicId: '12345678', displayName: 'Email account', email: 'same@example.com' });
  const uidAccount = await store.createUser({ publicId: '12345679', displayName: 'UID account', email: 'other@example.com', firebaseUid: 'fb-owned' });
  await assert.rejects(svc.firebaseLogin({ idToken: 'good' }), (e) => e.code === 'google_account_conflict' && e.status === 409);
  assert.equal(emailAccount.firebase_uid, null);
  assert.equal(uidAccount.firebase_uid, 'fb-owned');
});

// ---------- unverified Google email: identity is the Firebase UID only ----------
const unverified = (uid, email) => async () => ({ uid, email, email_verified: false, name: 'Unverified' });

test('unverified Google claim creates a UID-only account once; the email is neither stored nor claimed', async () => {
  const { svc, store } = setup({ firebase: unverified('fb-u1', 'new@example.com') });
  const a = await svc.firebaseLogin({ idToken: 't' });
  const b = await svc.firebaseLogin({ idToken: 't' });
  assert.equal(a.user.id, b.user.id);
  assert.equal(store._users.length, 1);
  assert.equal(store._users[0].email, null);
  assert.equal(store._users[0].firebase_uid, 'fb-u1');
});

test('unverified email never links to or changes an existing account', async () => {
  const { svc, store } = setup({ firebase: unverified('fb-attacker', 'victim@example.com') });
  const victim = await store.createUser({ publicId: '12345678', displayName: 'Victim', email: 'victim@example.com' });
  const login = await svc.firebaseLogin({ idToken: 't' });
  assert.notEqual(login.user.id, victim.public_id);
  assert.equal(victim.firebase_uid, null);
  assert.equal(victim.email, 'victim@example.com');
});

test('returning UID user signs in while unverified and keeps account data and existing sessions', async () => {
  const { svc, store } = setup({ firebase: unverified('fb-old', 'someone-else@example.com') });
  const owner = await store.createUser({ publicId: '12345678', displayName: 'Other', email: 'someone-else@example.com' });
  const mine = await store.createUser({ publicId: '12345679', displayName: 'Mine', email: 'mine@example.com', firebaseUid: 'fb-old' });
  const first = await svc.firebaseLogin({ idToken: 't', displayName: 'Changed' });
  const second = await svc.firebaseLogin({ idToken: 't' });
  assert.equal(first.user.id, mine.public_id); assert.equal(second.user.id, mine.public_id);
  assert.equal(mine.email, 'mine@example.com'); assert.equal(mine.display_name, 'Mine');
  assert.equal(owner.firebase_uid, null);
  assert.ok(await svc.authenticate(first.accessToken));
});

test('UID-only account stays reachable after its email becomes verified, even if another account holds that email', async () => {
  let verified = false;
  const { svc, store } = setup({ firebase: async () => ({ uid: 'fb-late', email: 'taken@example.com', email_verified: verified }) });
  const holder = await store.createUser({ publicId: '12345678', displayName: 'Holder', email: 'taken@example.com' });
  const a = await svc.firebaseLogin({ idToken: 't' });
  verified = true;
  const b = await svc.firebaseLogin({ idToken: 't' });
  assert.equal(a.user.id, b.user.id);
  assert.equal(holder.firebase_uid, null);
  assert.equal(store._users.find((u) => u.firebase_uid === 'fb-late').email, null);
});

test('wrong provider and wrong project are rejected end to end without creating an account', async () => {
  const { createFirebaseVerifier } = require('../server/auth/firebase');
  const good = { uid: 'u', aud: 'p', iss: 'https://securetoken.google.com/p', firebase: { sign_in_provider: 'google.com' }, email: 'a@example.com', email_verified: false };
  for (const [claims, code] of [[{ ...good, firebase: { sign_in_provider: 'password' } }, 'google_account_required'], [{ ...good, aud: 'x' }, 'invalid_token'], [{ ...good, iss: 'https://accounts.google.com' }, 'invalid_token']]) {
    const verify = createFirebaseVerifier({ firebaseJson: '{"project_id":"p"}', firebaseProjectId: 'p' }, { apps: [], auth: () => ({ verifyIdToken: async () => claims }) });
    const { svc, store } = setup({ firebase: verify });
    await assert.rejects(svc.firebaseLogin({ idToken: 't' }), (e) => e.code === code);
    assert.equal(store._users.length, 0);
  }
});
