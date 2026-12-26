'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { netEligible, netEligibleFromUnits, levelForDiamonds } = require('../server/sip/sipService');
const src = fs.readFileSync(path.join(__dirname, '../server/sip/sipService.js'), 'utf8');

test('refund is subtracted exactly once from net eligibility', () => {
  assert.equal(netEligibleFromUnits(4000n, 500n), 35000000n);
});
test('partial refund below a threshold downgrades the computed level', () => {
  assert.equal(levelForDiamonds(netEligibleFromUnits(4000n, 0n)), 2);
  assert.equal(levelForDiamonds(netEligibleFromUnits(4000n, 2001n)), 0);
  assert.equal(levelForDiamonds(netEligibleFromUnits(4000n, 2000n)), 1);
});
test('over-refund never produces negative eligibility', () => {
  assert.equal(netEligibleFromUnits(100n, 500n), 0n);
  assert.equal(netEligible('-5'), 0n);
});
test('totals(), recalculate() and adminSet() all net refunds out of the ledger once', () => {
  assert.equal((src.match(/FROM sip_recharge_refunds WHERE user_id=\$1\),0\)\)\)-COALESCE/g) || []).length, 0, 'no double subtraction');
  const netQueries = src.match(/SUM\(amount_units\*10000\) FROM sip_recharge_refunds WHERE user_id=\$1\)/g) || [];
  assert.ok(netQueries.length >= 3, 'refunds netted in totals, recalculate and adminSet');
});
