'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const src = fs.readFileSync(require.resolve('../scripts/verify-migrations'), 'utf8');
test('migration verification is restricted to a disposable empty test/verify DB and runs migration runner twice', () => {
  assert.match(src, /VOX_MIGRATION_VERIFY_DATABASE_URL/);
  assert.match(src, /database name must contain test or verify/);
  assert.match(src, /Database is not empty/);
  assert.match(src, /const first = await migrate\(pool\)/);
  assert.match(src, /const second = await migrate\(pool\)/);
  assert.match(src, /trg_wallet_ledger_immutable/);
});
