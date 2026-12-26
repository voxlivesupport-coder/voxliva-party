'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { seedAdmin, DEFAULT_ID, DEFAULT_PASSWORD } = require('../scripts/seed-admin');
const { verifyPassword } = require('../server/auth/password');

function fakePool(existing) {
  const log = [];
  const client = { async query(sql, params) { log.push({ sql, params });
    if (/SELECT id, role FROM users/.test(sql)) return { rows: existing ? [{ id: 7, role: 'user' }] : [] };
    if (/INSERT INTO users/.test(sql)) return { rows: [{ id: 42 }] };
    return { rows: [] }; }, release() {} };
  return { log, async connect() { return client; } };
}

test('creates the admin with an 8-digit public id, admin role and a verifiable scrypt hash', async () => {
  const pool = fakePool(false);
  const r = await seedAdmin(pool);
  assert.equal(r.id, DEFAULT_ID); assert.equal(r.created, true);
  const ins = pool.log.find((x) => /INSERT INTO users/.test(x.sql));
  assert.ok(/'admin'/.test(ins.sql));
  assert.equal(ins.params[0], '25802580');
  assert.notEqual(ins.params[2], DEFAULT_PASSWORD, 'password is never stored in plain text');
  assert.equal(await verifyPassword(DEFAULT_PASSWORD, ins.params[2]), true);
  assert.equal(await verifyPassword('wrong-password', ins.params[2]), false);
  assert.ok(pool.log.some((x) => x.sql === 'COMMIT'));
});

test('repairs an existing account instead of duplicating it', async () => {
  const pool = fakePool(true);
  const r = await seedAdmin(pool, { id: '25802580', password: 'another-pass-1' });
  assert.equal(r.created, false);
  assert.ok(!pool.log.some((x) => /INSERT INTO users/.test(x.sql)));
  const up = pool.log.find((x) => /UPDATE users SET password_hash/.test(x.sql));
  assert.ok(up && /role='admin'/.test(up.sql) && /banned=false/.test(up.sql));
});

test('rejects a bad id or a weak password', async () => {
  await assert.rejects(() => seedAdmin(fakePool(false), { id: '123' }), /8 digits/);
  await assert.rejects(() => seedAdmin(fakePool(false), { password: 'short' }), /8-128/);
});
