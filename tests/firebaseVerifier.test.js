'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFirebaseVerifier } = require('../server/auth/firebase');

function fakeAdmin(claims, error) {
  const calls = [];
  return { calls, apps: [], auth: () => ({ verifyIdToken: async (token, revoked) => { calls.push([token, revoked]); if (error) throw error; return claims; } }) };
}
const cfg = { firebaseJson: '{"project_id":"voxliva-test"}', firebaseBase64: '', firebaseProjectId: 'voxliva-test' };
const valid = { uid: 'uid-1', aud: 'voxliva-test', iss: 'https://securetoken.google.com/voxliva-test', firebase: { sign_in_provider: 'google.com' }, email: 'A@EXAMPLE.COM', email_verified: true };

test('Firebase verifier enforces configured project, Google provider and revoked-token check', async () => {
  const admin = fakeAdmin(valid); const verify = createFirebaseVerifier(cfg, admin);
  assert.deepEqual(await verify('id-token'), { uid: 'uid-1', email: 'a@example.com', email_verified: true, phone_number: null, name: null, picture: null });
  assert.deepEqual(admin.calls, [['id-token', true]]);
});

test('Firebase verifier accepts an unverified Google claim without passing its email on', async () => {
  for (const email_verified of [false, undefined, 'true']) {
    const r = await createFirebaseVerifier(cfg, fakeAdmin({ ...valid, email_verified }))('token');
    assert.equal(r.uid, 'uid-1'); assert.equal(r.email, null); assert.equal(r.email_verified, false);
  }
});

test('Firebase verifier rejects wrong audience, wrong issuer and non-Google provider, verified or not', async () => {
  for (const claims of [
    { ...valid, aud: 'other' },
    { ...valid, iss: 'https://securetoken.google.com/other' },
    { ...valid, email_verified: false, aud: 'other' },
    { ...valid, firebase: { sign_in_provider: 'password' } },
    { ...valid, email_verified: false, firebase: { sign_in_provider: 'password' } },
    { ...valid, firebase: undefined }
  ]) {
    await assert.rejects(createFirebaseVerifier(cfg, fakeAdmin(claims))('token'));
  }
});

test('Firebase verifier refuses service account project mismatch and revoked/expired token errors', async () => {
  assert.equal(createFirebaseVerifier({ ...cfg, firebaseProjectId: 'other' }, fakeAdmin(valid)), null);
  await assert.rejects(createFirebaseVerifier(cfg, fakeAdmin(null, new Error('revoked or expired')))('token'));
});

test('Google email identity migration is idempotent and case-insensitively unique', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const sql = fs.readFileSync(path.join(__dirname, '../database/migrations/905_google_email_identity.sql'), 'utf8');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS email/i);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_ci ON users \(lower\(email\)\)/i);
  assert.match(sql, /Rollback note/i);
});
