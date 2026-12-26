'use strict';
const { buildPdf } = require('../seller/simplePdf');
const DAY = 86400000, WEEK = 7 * DAY;
const fail = (code, message, status = 400) => Object.assign(new Error(message), { code, status });

// First configured closing moment strictly after t (ms).
function nextClose(t, s) {
  const off = s.tzOffset * 60000, local = t + off, day = Math.floor(local / DAY) * DAY;
  let c = day + (s.closeDow - new Date(day).getUTCDay()) * DAY + s.closeMinute * 60000;
  while (c <= local) c += WEEK;
  return c - off;
}
// Highest tier reached that has a confirmed amount, plus the next target.
function pickTier(total, tiers) {
  let hit = null, next = null;
  for (const x of tiers) { if (total >= x.target) { if (x.salary) hit = x; } else if (!next) next = x; }
  return { hit, next, aboveTable: tiers.some((x) => !x.salary && total >= x.target) };
}
const amount = (n) => Number(n).toLocaleString('en-US');

function createSalaryService({ store, now = Date.now }) {
  const label = (p, s) => { const f = (t) => new Date(t + s.tzOffset * 60000).toISOString().slice(0, 16).replace('T', ' '); return `${f(p.startsAt)} to ${f(p.endsAt)}`; };
  // Periods are contiguous. A new week starts by the clock, so no gift is ever lost while an older week waits for payment.
  async function ensurePeriod() {
    const s = await store.getSettings();
    let p = await store.latestPeriod();
    if (!p) { const end = nextClose(now(), s); p = await store.insertPeriod(end - WEEK, end); }
    while (p.endsAt <= now()) p = await store.insertPeriod(p.endsAt, nextClose(p.endsAt, s));
    return p;
  }
  async function period(id) {
    await ensurePeriod();
    const p = id ? await store.getPeriod(Number(id)) : (await store.listPeriods()).find((x) => x.endsAt <= now() && x.status !== 'released');
    if (!p) throw fail('no_period', 'No finished salary week is waiting', 404);
    return p;
  }
  async function calculate(id, actor) {
    const p = await period(id);
    if (p.endsAt > now()) throw fail('week_running', 'This week has not ended yet', 409);
    if (p.status !== 'open' && p.status !== 'calculated') throw fail('already_released', 'Salaries of this week were already released', 409);
    if ((await store.listPayouts({ periodId: p.id })).some((x) => x.status === 'paid')) throw fail('partly_paid', 'Some salaries of this week are already paid. Use Release to pay the rest.', 409);
    const tiers = await store.getTiers(), hosts = await store.hostTotals(p.startsAt, p.endsAt), s = await store.getSettings();
    const rows = [];
    for (const h of hosts) {
      const { hit } = pickTier(h.total, tiers);
      if (hit) rows.push({ userId: h.userId, total: h.total, tier: hit.tier, target: hit.target, salary: hit.salary, txnId: `SAL-${p.id}-${h.publicId}`, notice: `Salary ${amount(hit.salary)} Diamonds for ${label(p, s)}. Waiting for release.` });
    }
    await store.saveCalculation(p.id, hosts, rows);
    if (actor) await store.audit(actor, 'salary_calculate', p.id, { eligible: rows.length });
    return preview(p.id);
  }
  async function preview(id) {
    const p = await period(id), s = await store.getSettings(), payouts = await store.listPayouts({ periodId: p.id });
    const sum = (f) => payouts.filter(f).reduce((a, x) => a + x.salary, 0);
    return { period: { ...p, label: label(p, s), ended: p.endsAt <= now() }, payouts, summary: {
      registeredHosts: p.status === 'open' ? (await store.hostTotals(p.startsAt, p.endsAt)).length : p.hostsTotal,
      eligibleHosts: p.hostsEligible, targetsAchieved: payouts.length, totalSalary: sum(() => true),
      paidDiamonds: sum((x) => x.status === 'paid'), pendingDiamonds: sum((x) => x.status !== 'paid'),
      paidHosts: payouts.filter((x) => x.status === 'paid').length, failed: payouts.filter((x) => x.status === 'failed').length } };
  }
  async function makeReport(id) {
    const d = await preview(id), tiers = await store.getTiers(), complete = d.period.status === 'released';
    const L = [`Salary Week #${d.period.id}: ${d.period.label}`, `Release Date: ${new Date(now()).toISOString().slice(0, 19)}Z`,
      `Total Hosts: ${d.summary.registeredHosts}   Eligible Hosts: ${d.summary.eligibleHosts}`, `Report Status: ${complete ? 'COMPLETED' : 'INCOMPLETE - some payments are pending or failed'}`, ''];
    for (const r of d.payouts) {
      L.push(`${r.publicId}  ${String(r.name).slice(0, 30)}  ${r.status.toUpperCase()}  ${r.txnId}`);
      L.push(`    Gifts ${amount(r.total)} | Target ${amount(r.target)} | Tier ${r.tier} | Salary ${amount(r.salary)}${pickTier(r.total, tiers).aboveTable ? ' | 1B+ review' : ''}`);
    }
    L.push('', `Total Diamonds Distributed: ${amount(d.summary.paidDiamonds)}`, `Paid: ${d.summary.paidHosts}   Failed: ${d.summary.failed}   Pending/Failed Diamonds: ${amount(d.summary.pendingDiamonds)}`);
    await store.saveReport(d.period.id, buildPdf({ title: 'VOXLIVA - WEEKLY HOST SALARY DISTRIBUTION REPORT', lines: L }), complete);
  }
  async function release(id, actor) {
    const p = await period(id);
    if (p.status === 'open') throw fail('not_calculated', 'Calculate this week first', 409);
    const s = await store.getSettings();
    for (const r of await store.listPayouts({ periodId: p.id })) {
      if (r.status === 'paid') continue;
      const message = `Congratulations! 🎉\n\nYour weekly salary bonus has been successfully released!\n\n- Salary Period: ${label(p, s)}\n- Achieved Post Target: ${amount(r.target)}\n- Salary Bonus: ${amount(r.salary)} Diamonds\n- Status: Successfully Credited\n\nYour salary diamonds have been added to your VoxLiva wallet.\n\nKeep growing with VoxLiva! ❤️`;
      try { await store.payOne(r.id, { actorId: actor, message }); } catch (e) { await store.failPayout(r.id, String(e.message).slice(0, 200)); }
    }
    const unpaid = (await store.listPayouts({ periodId: p.id })).some((r) => r.status !== 'paid');
    await store.setStatus(p.id, unpaid ? 'partial' : 'released');
    await store.audit(actor, 'salary_release', p.id, { unpaid });
    await makeReport(p.id);
    return preview(p.id);
  }
  async function dashboard(userId) {
    const p = await ensurePeriod(), s = await store.getSettings(), tiers = await store.getTiers();
    const me = (await store.hostTotals(p.startsAt, p.endsAt, userId))[0];
    const history = await store.listPayouts({ userId });
    const total = me ? me.total : 0, { hit, next } = pickTier(total, tiers), paid = history.filter((x) => x.status === 'paid');
    return { isHost: !!me, week: label(p, s), total, achieved: hit, expectedSalary: hit ? hit.salary : 0, next,
      remaining: next ? next.target - total : 0, percent: next ? Math.floor(total * 100 / next.target) : 100,
      status: history.some((x) => x.status !== 'paid') ? 'Salary Pending' : hit ? 'Target Achieved' : paid[0] && !total ? 'Salary Released' : 'Target Not Achieved',
      last: paid[0] || null, totalEarned: paid.reduce((a, x) => a + x.salary, 0), history };
  }
  // Prepares the batch of any finished week; never pays (an admin releases).
  async function tick() {
    await ensurePeriod();
    for (const p of await store.listPeriods()) if (p.status === 'open' && p.endsAt <= now()) await calculate(p.id, null);
  }
  return { ensurePeriod, calculate, preview, release, dashboard, tick,
    periods: async () => { await ensurePeriod(); const s = await store.getSettings(); return (await store.listPeriods()).map((p) => ({ ...p, label: label(p, s) })); },
    search: (f) => store.listPayouts(f), report: (id) => store.getReport(Number(id)), tiers: () => store.getTiers(), settings: () => store.getSettings(),
    async saveSettings(v, actor) {
      const s = { closeDow: Number(v.closeDow), closeMinute: Number(v.closeMinute), tzOffset: Number(v.tzOffset) };
      if (![[s.closeDow, 0, 6], [s.closeMinute, 0, 1439], [s.tzOffset, -720, 840]].every(([n, a, b]) => Number.isInteger(n) && n >= a && n <= b)) throw fail('bad_settings', 'Invalid closing day, time or timezone');
      await ensurePeriod(); await store.saveSettings(s); await store.audit(actor, 'salary_settings', 1, s); return s;
    } };
}
module.exports = { createSalaryService, nextClose, pickTier, WEEK };
