'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCpService, levelOf, FEE } = require('../server/cp/cpService');

function setup() {
  const clock = { t: Date.UTC(2026, 11, 17) }, rows = [], bal = { 1: 2e6, 2: 2e6, 3: 2e6, 4: 2e6 }, keys = new Set();
  const full = (r) => r && { ...r, a: { id: '1000000' + r.userA }, b: { id: '1000000' + r.userB }, giftExp: 0 };
  const open = (u) => rows.filter((r) => r.status !== 'ended' && (r.userA === u || r.userB === u)).map(full);
  const money = async (u, n, kind, key) => { if (bal[u] + n < 0) throw new Error('insufficient'); assert.ok(!keys.has(key)); keys.add(key); bal[u] += n; };
  const store = {
    findUser: async (p) => (bal[p.slice(-1)] === undefined ? null : { id: Number(p.slice(-1)) }), find: async (id) => full(rows[id - 1]), listOf: async (u) => open(u),
    historyOf: async (u) => rows.filter((r) => r.userA === u || r.userB === u).map(full), pendingBefore: async (t) => rows.filter((r) => r.status === 'pending' && r.at < t).map(full), activeAmong: async () => [],
    togetherOnMic: async () => rows.filter((r) => r.status === 'active').map(full),
    tx: async (_u, fn) => { const snap = JSON.stringify([rows, bal]); try { return await fn({ get: async (id) => full(rows[id - 1]), open: async (u) => open(u),
      insert: async (r) => { rows.push({ ...r, id: rows.length + 1, status: 'pending', at: clock.t, micExp: 0, micSeconds: 0, dayExp: 0 }); return rows.length; },
      update: async (id, p) => Object.assign(rows[id - 1], p), debit: (u, n, k, key) => money(u, -n, k, key), credit: money, notify: async () => {} }); }
      catch (e) { const [r, b] = JSON.parse(snap); rows.splice(0, rows.length, ...r); Object.assign(bal, b); throw e; } } };
  return { cp: createCpService({ store, now: () => clock.t }), clock, rows, bal };
}

test('invite fee, refund on reject and expiry, one-CP limit, unbind, mic exp cap', async () => {
  const x = setup(), pid = (n) => '1000000' + n;
  await x.cp.invite(1, pid(2)); assert.equal(x.bal[1], 2e6 - FEE);
  await assert.rejects(x.cp.invite(2, pid(1)), /already exists/);
  await assert.rejects(x.cp.respond(1, 1, true), /Only the invited/);
  await x.cp.respond(2, 1, false); assert.equal(x.bal[1], 2e6);
  await x.cp.invite(1, pid(2)); await x.cp.respond(2, 2, true);
  await assert.rejects(x.cp.invite(1, pid(4)), /already have a CP/);
  x.clock.t += 49 * 3600000; await x.cp.mine(1); assert.equal(x.bal[1], 2e6 - FEE);
  for (let i = 0; i < 5; i++) await x.cp.micTick();
  assert.equal(x.rows[1].micExp, 120);
  for (let i = 0; i < 700; i++) await x.cp.micTick();
  assert.equal(x.rows[1].micExp, 12000);
  await x.cp.unbind(2, 2); assert.equal(x.bal[2], 2e6 - FEE); assert.equal((await x.cp.mine(1)).list.length, 0);
  assert.equal(levelOf(0), 1); assert.equal(levelOf(4e9), 10);
});

test('one partner only: pending blocks a second invite, accept closes rivals and refunds them, history shows the outcome', async () => {
  const x = setup(), pid = (n) => '1000000' + n;
  await x.cp.invite(1, pid(2));
  await assert.rejects(x.cp.invite(1, pid(3)), /pending request/);
  await x.cp.invite(3, pid(2));
  await x.cp.respond(2, 1, true);
  assert.equal(x.bal[3], 2e6);
  await assert.rejects(x.cp.respond(2, 1, true), /no longer open/);
  await assert.rejects(x.cp.respond(2, 2, true), /no longer open/);
  await assert.rejects(x.cp.invite(4, pid(2)), /already has a CP/);
  assert.deepEqual((await x.cp.history(2)).list.map((c) => c.state).sort(), ['accepted', 'cancelled']);
  assert.equal(x.rows.filter((r) => r.status === 'active').length, 1);
});

test('an unanswered invite expires and is refunded', async () => {
  const x = setup();
  await x.cp.invite(1, '10000002');
  x.clock.t += 49 * 3600000;
  await x.cp.mine(1);
  assert.equal(x.bal[1], 2e6);
  assert.equal((await x.cp.history(1)).list[0].state, 'expired');
});
