'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DIAMONDS_PER_UNIT, DEFAULTS, eligibleAmountFromDiamonds, levelForDiamonds } = require('../server/sip/sipService');
const root = path.join(__dirname, '..');

test('SIP diamond conversion is exactly 1 amount unit = 10,000 diamonds', () => {
  assert.equal(DIAMONDS_PER_UNIT, 10000n);
  assert.equal(eligibleAmountFromDiamonds(1000000n), 100n);
  assert.equal(eligibleAmountFromDiamonds(20000000n), 2000n);
});
test('SIP 1 activates at 2,000 units and SIP 2 at 4,000 units', () => {
  assert.equal(levelForDiamonds(19999999n), 0);
  assert.equal(levelForDiamonds(20000000n), 1);
  assert.equal(levelForDiamonds(39999999n), 1);
  assert.equal(levelForDiamonds(40000000n), 2);
});
test('SIP 3 through SIP 8 use the exact cumulative thresholds', () => {
  const amounts = [12000n,24000n,48000n,96000n,192000n,384000n];
  amounts.forEach((amount,i) => assert.equal(levelForDiamonds(amount*10000n),i+3));
  assert.equal(DEFAULTS[7],3840000000n);
});
test('migration keeps Seller and approved Online recharge sources separate and backfills verified rows only', () => {
  const sql=fs.readFileSync(path.join(root,'database/migrations/030_sip_memberships.sql'),'utf8');
  assert.match(sql,/FROM seller_recharges/);
  assert.match(sql,/FROM recharge_requests WHERE status='approved' AND diamonds IS NOT NULL/);
  assert.match(sql,/UNIQUE\(source_type, source_id\)/);
  assert.match(sql,/validity_days INTEGER NOT NULL DEFAULT 30/);
});
test('SIP membership is not implemented by changing the existing wallet conversion', () => {
  const seller=fs.readFileSync(path.join(root,'server/seller/sellerService.js'),'utf8');
  const recharge=fs.readFileSync(path.join(root,'server/recharge/rechargeService.js'),'utf8');
  assert.match(seller,/sip\.recordRecharge/);
  assert.match(recharge,/sip\.recordRecharge/);
  assert.match(seller,/t\.creditUser/);
  assert.match(recharge,/apply\(\{ userId: r\.user_id, currency: 'diamonds'/);
});
test('SIP refund ledger is separate from the immutable wallet and caps refunds to the source recharge', () => {
  const sql=fs.readFileSync(path.join(root,'database/migrations/030_sip_memberships.sql'),'utf8');
  const service=fs.readFileSync(path.join(root,'server/sip/sipService.js'),'utf8');
  assert.match(sql,/CREATE TABLE IF NOT EXISTS sip_recharge_refunds/);
  assert.match(service,/refund exceeds the remaining eligible recharge amount/i);
  assert.match(service,/sip_recharge_refunds/);
  assert.match(service,/recalculate\(result\.userInternalId/);
  assert.doesNotMatch(service,/UPDATE wallets/);
});
test('SIP defaults to 30-day expiry and manual renewal unless admin explicitly configures otherwise', () => {
  const sql=fs.readFileSync(path.join(root,'database/migrations/030_sip_memberships.sql'),'utf8');
  const service=fs.readFileSync(path.join(root,'server/sip/sipService.js'),'utf8');
  assert.match(sql,/validity_days INTEGER NOT NULL DEFAULT 30/);
  assert.match(sql,/renewal_policy TEXT NOT NULL DEFAULT 'manual'/);
  assert.match(service,/allowRenewal=false/);
  assert.match(service,/allowRenewal:true/);
});
