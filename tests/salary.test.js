'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSalaryService, nextClose, pickTier, WEEK } = require('../server/salary/salaryService');
const sql = require('fs').readFileSync(__dirname + '/../database/migrations/901_weekly_salary.sql', 'utf8');
const TIERS = [...sql.split('INSERT INTO salary_tiers VALUES')[1].split(';')[0].matchAll(/\((\d+),(\d+),(\d+|NULL)\)/g)].map((m) => ({ tier: +m[1], target: +m[2], salary: m[3] === 'NULL' ? null : +m[3] }));
const M = 1e6, OFFICIAL = [[50,35],[90,63],[130,119],[170,147],[210,175],[250,203],[290,238],[340,312],[390,360],[450,408],[510,464],[580,512],[640,560],[700,646],[760,697],[820,756.5],[890,790.5],[930,900]];

function setup() {
  const clock = { t: Date.UTC(2026, 11, 16) }, periods = [], payouts = [], gifts = [], wallet = {}, notes = [], reports = {}, broken = new Set();
  let settings = { closeDow: 1, closeMinute: 0, tzOffset: 330 };
  const store = {
    getSettings: async () => settings, saveSettings: async (s) => { settings = s; }, getTiers: async () => TIERS, audit: async () => {},
    latestPeriod: async () => periods[periods.length - 1], getPeriod: async (id) => periods.find((p) => p.id === id), listPeriods: async () => [...periods].reverse(),
    insertPeriod: async (startsAt, endsAt) => { const p = { id: periods.length + 1, startsAt, endsAt, status: 'open', hostsTotal: 0, hostsEligible: 0 }; periods.push(p); return p; },
    hostTotals: async (a, b, uid) => [1, 2, 3].filter((u) => !uid || u === uid).map((u) => ({ userId: u, publicId: '1000000' + u, name: 'Host ' + u, total: gifts.filter((g) => g.u === u && g.at >= a && g.at < b).reduce((s, g) => s + g.v, 0) })),
    saveCalculation: async (id, hosts, rows) => { for (let i = payouts.length; i--;) if (payouts[i].periodId === id) payouts.splice(i, 1); rows.forEach((r) => payouts.push({ ...r, id: payouts.length + 1, periodId: id, status: 'pending', publicId: '1000000' + r.userId, name: 'Host' })); Object.assign(periods[id - 1], { status: 'calculated', hostsTotal: hosts.length, hostsEligible: rows.length }); },
    listPayouts: async (f) => payouts.filter((p) => (!f.periodId || p.periodId === f.periodId) && (!f.userId || p.userId === f.userId)).map((p) => ({ ...p })),
    payOne: async (id, { message }) => { const p = payouts.find((x) => x.id === id); if (p.status === 'paid') return; if (broken.has(p.userId)) throw new Error('db down'); wallet[p.userId] = (wallet[p.userId] || 0) + p.salary; notes.push(message); p.status = 'paid'; },
    failPayout: async (id) => { payouts.find((x) => x.id === id).status = 'failed'; }, setStatus: async (id, s) => { periods[id - 1].status = s; },
    saveReport: async (id, pdf, complete) => { reports[id] = { pdf, complete }; }, getReport: async (id) => reports[id] && reports[id].pdf };
  return { s: createSalaryService({ store, now: () => clock.t }), clock, gifts, wallet, notes, reports, broken };
}

test('official tiers, highest tier wins, 1B amount is never invented', () => {
  OFFICIAL.forEach(([t, s]) => assert.equal(pickTier(t * M, TIERS).hit.salary, s * M));
  assert.equal(pickTier(50 * M - 1, TIERS).hit, null);
  assert.equal(pickTier(89 * M, TIERS).hit.tier, 1);
  const top = pickTier(1500 * M, TIERS); assert.equal(top.hit.salary, 900 * M); assert.equal(top.aboveTable, true);
});
test('week closes at the configured local time', () => {
  assert.equal(new Date(nextClose(Date.UTC(2026, 11, 16), { closeDow: 1, closeMinute: 0, tzOffset: 330 })).toISOString(), '2026-12-20T18:30:00.000Z');
});
test('accumulate, calculate, partial failure, retry without double pay, report, new week', async () => {
  const x = setup(); await x.s.ensurePeriod();
  x.gifts.push({ u: 1, v: 40 * M, at: x.clock.t }, { u: 1, v: 60 * M, at: x.clock.t }, { u: 2, v: 250 * M, at: x.clock.t });
  assert.equal((await x.s.dashboard(1)).total, 100 * M);
  await assert.rejects(x.s.calculate(1, 9), /not ended/);
  x.clock.t += WEEK; await x.s.tick();
  assert.equal((await x.s.dashboard(1)).total, 0); assert.equal((await x.s.dashboard(1)).status, 'Salary Pending');
  x.broken.add(2);
  let r = await x.s.release(1, 9);
  assert.equal(r.period.status, 'partial'); assert.equal(r.summary.failed, 1); assert.equal(x.reports[1].complete, false);
  await assert.rejects(x.s.calculate(1, 9), /already released/);
  x.broken.clear(); r = await x.s.release(1, 9); await x.s.release(1, 9);
  assert.deepEqual(x.wallet, { 1: 63 * M, 2: 203 * M }); assert.equal(x.notes.length, 2);
  assert.equal(r.period.status, 'released'); assert.equal(x.reports[1].complete, true);
  assert.equal(x.reports[1].pdf.subarray(0, 4).toString(), '%PDF');
  assert.equal((await x.s.dashboard(1)).totalEarned, 63 * M);
});
