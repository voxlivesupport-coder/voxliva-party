'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('GreedyBaby retirement migration refunds unsettled bets and deletes only its state keys', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../database/migrations/024_retire_greedybaby.sql'), 'utf8');
  assert.match(sql, /phase.*betting.*settling/s);
  assert.match(sql, /jsonb_each/);
  assert.match(sql, /wallet_ledger/);
  assert.match(sql, /greedybaby_refund/);
  assert.match(sql, /gb-retire-refund:/);
  assert.match(sql, /DELETE FROM game_state WHERE key IN \('gb:round', 'gb:history', 'gb:meta'\)/);
  assert.doesNotMatch(sql, /DELETE FROM wallet_ledger/);
});
