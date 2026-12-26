'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('wallet schema enforces non-negative balances and unique per-user idempotency keys', () => {
  const sql = fs.readFileSync(path.join(root, 'database/migrations/001_core.sql'), 'utf8');
  assert.match(sql, /diamonds\s+BIGINT NOT NULL DEFAULT 0 CHECK \(diamonds >= 0\)/i);
  assert.match(sql, /beans\s+BIGINT NOT NULL DEFAULT 0 CHECK \(beans >= 0\)/i);
  assert.match(sql, /uq_ledger_idem ON wallet_ledger\(user_id, currency, idempotency_key\)/i);
});

test('904 migration makes wallet ledger append-only and includes rollback instructions', () => {
  const sql = fs.readFileSync(path.join(root, 'database/migrations/904_wallet_ledger_immutable.sql'), 'utf8');
  assert.match(sql, /BEFORE UPDATE OR DELETE ON wallet_ledger/i);
  assert.match(sql, /compensating entry/i);
  assert.match(sql, /Rollback note/i);
});

test('wallet reconciliation script compares every currency and exits non-zero on mismatch', () => {
  const src = fs.readFileSync(path.join(root, 'scripts/reconcile-wallet.js'), 'utf8');
  assert.match(src, /SUM\(delta\).*currency='diamonds'/s);
  assert.match(src, /SUM\(delta\).*currency='beans'/s);
  assert.match(src, /process\.exitCode = 2/);
  assert.match(src, /WALLET_RECONCILIATION_OK/);
});
