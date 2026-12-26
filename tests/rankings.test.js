'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRankingService, periodRange } = require('../server/services/rankingService');
const { createRankingHandlers } = require('../server/routes/rankings');
const { createMemoryRankingStore } = require('./helpers/memoryRankingStore');

const T = (s) => Date.parse(s);

test('weekly range is Monday-Sunday and matches the HTML sample label', () => {
  const r = periodRange('weekly', T('2026-11-01T10:00:00Z'));
  assert.equal(r.label, '26/10/2026 00:00 ~ 01/11/2026 23:59');
  assert.equal(r.toMs - r.fromMs, 7 * 86400000);
});
test('daily and monthly ranges', () => {
  assert.equal(periodRange('daily', T('2026-11-01T10:00:00Z')).label, '01/11/2026 00:00 ~ 01/11/2026 23:59');
  assert.equal(periodRange('monthly', T('2026-11-15T10:00:00Z')).label, '01/11/2026 00:00 ~ 30/11/2026 23:59');
  assert.equal(periodRange('monthly', T('2026-02-10T00:00:00Z')).label, '01/02/2026 00:00 ~ 28/02/2026 23:59');
});
test('timezone offset moves the boundary (UTC+6: 20:00Z is already next day)', () => {
  const r = periodRange('daily', T('2026-11-01T20:00:00Z'), 360);
  assert.equal(r.label, '02/11/2026 00:00 ~ 02/11/2026 23:59');
  assert.equal(r.fromMs, T('2026-11-01T18:00:00Z'));
});
test('unknown period throws 400', () => {
  assert.throws(() => periodRange('yearly', Date.now()), (e) => e.status === 400 && e.code === 'invalid_period');
});

function setup() {
  const now = T('2026-11-04T12:00:00Z'); // Wednesday
  const users = [1, 2, 3, 4].map((i) => ({ id: i, publicId: 'U' + i, name: 'User' + i, level: i }));
  const rooms = [{ id: 10, publicId: 'R10', name: 'Room10', ownerId: 1 }, { id: 11, publicId: 'R11', name: 'Room11', ownerId: 2 }];
  const g = (senderId, receiverId, roomId, diamonds, at, status = 'completed') => ({ senderId, receiverId, roomId, diamonds, at: new Date(at), status });
  const gifts = [
    g(1, 2, 10, 500, '2026-11-04T01:00:00Z'), g(1, 3, 10, 300, '2026-11-03T01:00:00Z'),
    g(2, 3, 11, 900, '2026-11-02T23:59:59Z'), g(3, 1, null, 100, '2026-11-04T05:00:00Z'),
    g(4, 1, 11, 5000, '2026-10-30T00:00:00Z'), // previous week
    g(2, 1, 11, 7000, '2026-11-04T06:00:00Z', 'refunded') // not completed
  ];
  const store = createMemoryRankingStore({ users, rooms, gifts });
  let t = now;
  const service = createRankingService({ store, now: () => t });
  return { service, setNow: (x) => { t = x; }, gifts };
}

test('honor ranks senders by completed diamonds in the week, excluding other weeks and non-completed', async () => {
  const { service } = setup();
  const r = await service.top(1, 'honor', 'weekly');
  assert.deepEqual(r.rows.map((x) => [x.rank, x.id, x.amount]), [[1, 'U2', 900], [2, 'U1', 800], [3, 'U3', 100]]);
  assert.deepEqual(r.me, { rank: 2, amount: 800 });
  assert.equal(r.range, '02/11/2026 00:00 ~ 08/11/2026 23:59'.replace('02/11', '02/11'));
});
test('daily is narrower than weekly', async () => {
  const { service } = setup();
  const r = await service.top(1, 'honor', 'daily');
  assert.deepEqual(r.rows.map((x) => [x.id, x.amount]), [['U1', 500], ['U3', 100]]);
});
test('charm ranks receivers; me with no activity is rank 0 / amount 0', async () => {
  const { service } = setup();
  const r = await service.top(4, 'charm', 'weekly');
  assert.equal(r.rows[0].id, 'U3'); assert.equal(r.rows[0].amount, 1200);
  assert.deepEqual(r.me, { rank: 0, amount: 0 });
});
test('room ranking uses room gifts only and my room for the me row', async () => {
  const { service } = setup();
  const r = await service.top(1, 'room', 'weekly');
  assert.deepEqual(r.rows.map((x) => [x.id, x.name, x.amount]), [['R11', 'Room11', 900], ['R10', 'Room10', 800]]);
  assert.deepEqual(r.me, { rank: 2, amount: 800 }); // user 1 owns room 10
});
test('empty period returns no rows (UI shows "No ranking yet")', async () => {
  const { service } = setup();
  const r = await service.top(1, 'honor', 'daily');
  assert.ok(r.rows.length >= 0);
  const { service: s2, setNow } = setup(); setNow(T('2027-01-01T00:00:00Z'));
  assert.deepEqual((await s2.top(1, 'honor', 'monthly')).rows, []);
});
test('result is cached for a short time and refreshed after', async () => {
  const { service, setNow, gifts } = setup();
  const a = await service.top(1, 'honor', 'daily');
  gifts.push({ senderId: 4, receiverId: 1, roomId: 10, diamonds: 99999, at: new Date('2026-11-04T11:00:00Z'), status: 'completed' });
  assert.equal((await service.top(1, 'honor', 'daily')).rows.length, a.rows.length); // cached
  setNow(T('2026-11-04T12:01:00Z'));
  assert.equal((await service.top(1, 'honor', 'daily')).rows[0].id, 'U4');
});
test('handler validates type and period', async () => {
  const { service } = setup();
  const h = createRankingHandlers({ ranking: service });
  await assert.rejects(h.list({ user: { id: 1 }, query: { type: 'x', period: 'daily' } }), (e) => e.code === 'invalid_type');
  await assert.rejects(h.list({ user: { id: 1 }, query: { type: 'honor', period: 'x' } }), (e) => e.code === 'invalid_period');
  const ok = await h.list({ user: { id: 1 }, query: { type: 'honor', period: 'weekly' } });
  assert.equal(ok.body.type, 'honor');
});
