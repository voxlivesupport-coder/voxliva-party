'use strict';
// Rankings (v-rank): Honor = diamonds gifted, Charm = value of gifts received, Room = value of gifts sent in a room.
// All numbers come from completed gift_transactions. Periods are calendar day / ISO-style week (Mon-Sun) / month
// in a configurable fixed UTC offset (RANKING_TZ_OFFSET_MINUTES, default 0).
const TYPES = ['honor', 'charm', 'room'];
const PERIODS = ['daily', 'weekly', 'monthly'];
const DAY = 86400000;

function periodRange(period, now, offsetMin = 0) {
  if (!PERIODS.includes(period)) throw Object.assign(new Error('Unknown period'), { status: 400, code: 'invalid_period' });
  const l = new Date(now + offsetMin * 60000);
  const y = l.getUTCFullYear(), m = l.getUTCMonth(), d = l.getUTCDate();
  const dayStart = Date.UTC(y, m, d);
  let from, to;
  if (period === 'daily') { from = dayStart; to = dayStart + DAY; }
  else if (period === 'weekly') { from = dayStart - ((l.getUTCDay() + 6) % 7) * DAY; to = from + 7 * DAY; }
  else { from = Date.UTC(y, m, 1); to = Date.UTC(y, m + 1, 1); }
  const fmt = (ms) => { const x = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return `${p(x.getUTCDate())}/${p(x.getUTCMonth() + 1)}/${x.getUTCFullYear()} ${p(x.getUTCHours())}:${p(x.getUTCMinutes())}`; };
  return { fromMs: from - offsetMin * 60000, toMs: to - offsetMin * 60000, label: `${fmt(from)} ~ ${fmt(to - 60000)}` };
}

// Minutes ahead of UTC of an IANA zone (e.g. Asia/Kolkata) at a given instant.
function zoneOffset(timeZone, at) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(at / 60000) * 60000) / 60000);
}

function createRankingService({ store, now = Date.now, timeZone = '', offsetMinutes = 0, cacheMs = 15000, limit = 50 }) {
  const cache = new Map();
  async function top(userId, type, period) {
    if (!TYPES.includes(type)) throw Object.assign(new Error('Unknown ranking type'), { status: 400, code: 'invalid_type' });
    const r = periodRange(period, now(), timeZone ? zoneOffset(timeZone, now()) : offsetMinutes);
    const key = `${type}|${period}|${r.fromMs}`;
    let hit = cache.get(key);
    if (!hit || now() - hit.at > cacheMs) {
      const rows = await store.rankTop({ type, from: new Date(r.fromMs), to: new Date(r.toMs), limit });
      hit = { at: now(), rows: rows.map((x, i) => ({ rank: i + 1, id: x.id, name: x.name || '', photo: x.photo || null, level: Number(x.level) || 1, amount: Number(x.amount) })) };
      cache.set(key, hit);
      if (cache.size > 200) cache.delete(cache.keys().next().value);
    }
    const me = await store.rankMe({ type, from: new Date(r.fromMs), to: new Date(r.toMs), userId });
    return { type, period, range: r.label, rows: hit.rows, me: me ? { rank: Number(me.rank), amount: Number(me.amount) } : { rank: 0, amount: 0 } };
  }
  return { top };
}
module.exports = { createRankingService, zoneOffset, periodRange, TYPES, PERIODS };
