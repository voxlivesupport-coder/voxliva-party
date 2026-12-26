'use strict';
// SVGA gifts (Eagle 1,000,000 / Star 200,000): files + migration, and the real hub charges once and sends the svga payload to the whole room.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateSvga } = require('../server/assets/svgaValidator');
const { createRoomService } = require('../server/services/roomService');
const { createWalletService } = require('../server/services/walletService');
const { createHub } = require('../server/sockets/hub');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');
const root = path.join(__dirname, '..');

test('svga gifts: valid files, preview pictures, migration seeds both at the requested prices', () => {
  const sql = fs.readFileSync(path.join(root, 'database/migrations/026_svga_gifts.sql'), 'utf8');
  for (const f of ['eagle', 'star']) {
    assert.equal(validateSvga(fs.readFileSync(path.join(root, 'public/assets/gifts', f + '.svga'))).format, 'svga2');
    const png = fs.readFileSync(path.join(root, 'public/assets/gifts', f + '.png')); assert.equal(png.slice(1, 4).toString(), 'PNG');
    assert.ok(sql.includes("'sg_" + f + "'") && sql.includes('/assets/gifts/' + f + '.svga') && sql.includes('/assets/gifts/' + f + '.png'));
  }
  assert.ok(/'sg_eagle'[^\n]*1000000, 1000000/.test(sql) && /'sg_star'[^\n]*200000,\s+200000/.test(sql));
  assert.ok(sql.includes("media_kind IN ('video','svg','svga')") && sql.includes('ON CONFLICT (id) DO NOTHING'));
});

const mk = (id) => ({ id, public_id: '7000' + id, display_name: 'U' + id, photo_url: null, level: 1, role: 'user' });
const STAR = { id: 'sg_star', name: 'Star', category: 'customized', is_custom: true, diamond_cost: 200000, bean_reward: 200000, active: true, media_kind: 'svga', svg_url: '/assets/gifts/star.svga', thumbnail_url: '/assets/gifts/star.png', duration_ms: 5000 };
test('svga gift through the real hub: charged once, whole room gets the svga payload', async () => {
  const users = [mk(1), mk(2)]; const roomStore = createMemoryRoomStore(users), rooms = createRoomService({ store: roomStore });
  const wstore = createMemoryWalletStore({ users, gifts: [{ ...STAR }] }); const wallet = createWalletService({ store: wstore });
  const events = []; let sid = 0; const io = { to: (k) => ({ emit: (evt, p) => events.push({ k, evt, p }) }), emit() {} };
  const hub = createHub({ rooms, store: roomStore, io, wallet, now: () => 1e6, findUserByPublicId: async (p) => users.find((u) => u.public_id === p) || null });
  const connect = (u) => { const h = {}; const s = { id: 's' + ++sid, data: { user: u, roomId: null }, join() {}, leave() {}, on(e, f) { h[e] = f; }, emit() {}, disconnect() {} }; hub.onConnection(s); s.call = (e, p) => new Promise((res) => h[e](p, res)); return s; };
  const { room } = await rooms.createRoom(users[0], { name: 'G' }); const owner = connect(users[0]), a = connect(users[1]);
  for (const s of [owner, a]) await s.call('room:join', { roomId: room.public_id });
  await rooms.setSeatLocked(users[0], room, 1, false); await owner.call('seat:take', { index: 0 }); await a.call('seat:take', { index: 1 });
  wstore.seed(2, { diamonds: 250000 }); events.length = 0;
  const r = await a.call('gift:send', { giftId: 'sg_star', quantity: 1, to: '70001', idempotencyKey: 'svga-send-0001' });
  assert.equal(r.ok, true); assert.equal((await wstore.getBalance(2)).diamonds, 50000); assert.equal((await wstore.getBalance(1)).beans, 200000);
  const e = events.filter((x) => x.evt === 'gift:sent'); assert.equal(e.length, 1);
  assert.deepEqual(e[0].p.svga, { url: '/assets/gifts/star.svga', durationMs: 5000, name: 'Star', thumbnailUrl: '/assets/gifts/star.png', unitPrice: 200000 });
  const again = await a.call('gift:send', { giftId: 'sg_star', quantity: 1, to: '70001', idempotencyKey: 'svga-send-0001' });
  assert.equal(again.replayed, true); assert.equal((await wstore.getBalance(2)).diamonds, 50000);
  const poor = await a.call('gift:send', { giftId: 'sg_star', quantity: 1, to: '70001', idempotencyKey: 'svga-send-0002' });
  assert.equal(poor.ok, false); assert.equal(poor.error, 'insufficient_balance');
});

test('client bridge knows svga gifts (catalog filter, temp gift, player)', () => {
  const b = fs.readFileSync(path.join(root, 'frontend/room-bridge.inc.js'), 'utf8');
  for (const t of ["mediaKind === 'svga'", 'd.svga', 'cgLoadSvga', 'player.startAnimation()']) assert.ok(b.includes(t), t);
});

test('GET /api/gifts shape for an svga gift (what the Gift Box reads)', () => {
  const { giftDto } = require('../server/routes/wallet');
  assert.deepEqual(giftDto(STAR), { id: 'sg_star', name: 'Star', category: 'customized', diamondCost: 200000, beanReward: 200000, custom: true, mediaKind: 'svga', description: '', svgaUrl: '/assets/gifts/star.svga', thumbnailUrl: '/assets/gifts/star.png', durationMs: 5000 });
});
