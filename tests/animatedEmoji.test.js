'use strict';
// Animated (Lottie) seat emoji: server rules (seat-only, spoof-proof, whitelisted, rate limited), asset/catalog consistency,
// removal of the old text emoji, and the client bridge rules (seat required, one id per person).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const { createRoomService } = require('../server/services/roomService');
const { createHub } = require('../server/sockets/hub');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');
const { EMOJI_CODES } = require('../server/config/emojiCatalog');

const mk = (id) => ({ id, public_id: '3000' + id, display_name: 'U' + id, photo_url: null, level: 1, role: 'user' });
function setup() {
  const users = [mk(1), mk(2), mk(3)]; const store = createMemoryRoomStore(users); const rooms = createRoomService({ store });
  const events = []; let sid = 0;
  const io = { to: (k) => ({ emit: (evt, p) => events.push({ k, evt, p }) }) };
  const hub = createHub({ rooms, store, io, graceMs: 15000, rosterDelayMs: 0, timers: { setTimeout: () => ({}), clearTimeout() {} }, findUserByPublicId: async (pid) => users.find((u) => u.public_id === pid) || null });
  const connect = (user) => { const h = {}; const s = { id: 's' + (++sid), data: { user, roomId: null }, join() {}, leave() {}, on(e, f) { h[e] = f; }, emit() {}, disconnect() {} }; hub.onConnection(s); s.call = (evt, p) => new Promise((res) => h[evt](p, res)); return s; };
  return { users, rooms, events, connect };
}
const code = (r) => (r.error && r.error.code) || r.error || r.code;
async function room3() {
  const c = setup(); const { room } = await c.rooms.createRoom(c.users[0], { name: 'R' });
  const [o, a, b] = [c.connect(c.users[0]), c.connect(c.users[1]), c.connect(c.users[2])];
  for (const s of [o, a, b]) await s.call('room:join', { roomId: room.public_id });
  const em = () => c.events.filter((e) => e.evt === 'voice:emoji');
  return { c, room, o, a, b, em };
}

test('catalog = the 44 supplied animations, every file is valid Lottie JSON', () => {
  const dir = path.join(root, 'public/assets/emoji');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
  assert.equal(EMOJI_CODES.length, 44);
  assert.deepEqual([...EMOJI_CODES].sort(), files);
  for (const f of files) { const j = JSON.parse(fs.readFileSync(path.join(dir, f + '.json'), 'utf8')); assert.ok(Array.isArray(j.layers) && j.layers.length && j.op > j.ip, f); }
  const m = /var VXE_CODES = (\[[^\]]*\]);/.exec(fs.readFileSync(path.join(root, 'frontend/room-bridge.inc.js'), 'utf8'));
  assert.ok(m, 'client list present'); assert.deepEqual(JSON.parse(m[1].replace(/'/g, '"')), [...EMOJI_CODES], 'client list == server list');
});

test('only a seated user can send an emoji; it is relayed to the whole room with the id from the socket', async () => {
  const { c, room, o, a, em } = await room3();
  const r = await a.call('voice:emoji', { code: 'grinning' }); assert.equal(r.ok, false); assert.equal(code(r), 'not_seated');
  assert.equal(em().length, 0, 'a listener without a seat cannot show an emoji');
  await c.rooms.setSeatLocked(c.users[0], room, 1, false);
  await a.call('seat:take', { index: 1 });
  assert.equal((await a.call('voice:emoji', { code: 'grinning', userId: '30003' })).ok, true);
  assert.equal(em().length, 1); assert.deepEqual(em()[0].p, { userId: '30002', code: 'grinning' }, 'spoofed userId in the body is ignored');
  // muted seat can still show an emoji (it is a seat, not the mic)
  await o.call('seat:mute', { index: 1, muted: true });
  assert.equal((await a.call('voice:emoji', { code: 'smile' })).ok, true);
  assert.equal(em().length, 2);
  // the owner on the top seat counts as seated too
  const top = await o.call('seat:take', { index: 8 }); assert.equal(top.ok, true);
  assert.equal((await o.call('voice:emoji', { code: 'red-heart' })).ok, true);
  assert.deepEqual(em()[2].p, { userId: '30001', code: 'red-heart' });
});

test('unknown codes are refused and the sender is rate limited', async () => {
  const { c, room, a, em } = await room3();
  await c.rooms.setSeatLocked(c.users[0], room, 1, false); await a.call('seat:take', { index: 1 });
  for (const bad of ['', '../../etc/passwd', 'GRINNING', '😀', null, undefined]) { const r = await a.call('voice:emoji', { code: bad }); assert.equal(r.ok, false); assert.equal(code(r), 'bad_emoji'); }
  assert.equal(em().length, 0);
  let ok = 0, limited = 0;
  for (let i = 0; i < 10; i++) { const r = await a.call('voice:emoji', { code: 'smile' }); if (r.ok) ok++; else if (code(r) === 'rate_limited') limited++; }
  assert.equal(ok, 6); assert.equal(limited, 4);
});

test('old text emoji are gone from the built page; new panel is wired', () => {
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  assert.ok(!html.includes("var EMOJI=["), 'old EMOJI list removed');
  assert.ok(!html.includes("querySelectorAll('.emo span')"), 'old emoji panel removed');
  assert.ok(!html.includes('.emo span{font-size:88px'), 'old css removed');
  assert.ok(html.includes("$('#btnEmoji').onclick=function(){vxeOpen();};"));
  assert.ok(html.includes('voice:emoji'));
});

function loadBridge({ me = '10', seated = true } = {}) {
  const code = fs.readFileSync(path.join(root, 'frontend/room-bridge.inc.js'), 'utf8').replace(/@@LT@@/g, '<');
  const log = { toasts: [], sent: [] };
  const S = { seats: Array.from({ length: 8 }, (_, i) => ({ locked: i > 0, muted: false, user: null })), vid: { on: false, list: [], cur: -1, loop: false } };
  if (seated) S.seats[0].user = { id: me, me: true, name: 'Me' };
  const win = {};
  const ctx = {
    window: win, S, COLS: ['#111'], micOn: false, speakerOn: true, vidAuto: false, esc: String, addMsg() {}, toast: (m) => log.toasts.push(m), renderAll() {}, save() {},
    mySeat() { return S.seats.findIndex((s) => s.user && s.user.me); }, $() { return null; }, setInterval() { return 0; }, setTimeout() { return 0; }, clearTimeout() {},
    document: { getElementById: () => null, createElement: () => ({ style: {} }), head: { appendChild() {} }, addEventListener() {}, querySelector: () => null },
    MU: { cur: -1, a: { paused: true, addEventListener() {} } }, vidInit() {}, vidParse: () => null, vidAdd: () => true, vidOpen: () => true, vidPlay() {}, vidSrc: null,
    GIFTS: [], lvN: () => 1, myG: () => 0, updTrophy() {}, pkRender() {}, rkPump() {}, rkBarSet() {}, RK_TARGET: 100, location: { origin: 'http://x' },
    fetch: () => Promise.resolve({ status: 200, json: () => Promise.resolve({}) }), console, openSheet() {}, closeSheet() {}, requestAnimationFrame() {},
    parent: { PP: { id: me }, VOX_ROOM_ID: null, VoxRoom: { emoji: (c) => { log.sent.push(c); return Promise.resolve({}); }, on() {}, frames: () => Promise.resolve({ owned: [] }) }, VoxVoice: {} }
  };
  ctx.window.addEventListener = () => {}; ctx.addEventListener = () => {}; Object.assign(ctx.window, { __rt: null }); ctx.self = ctx.window;
  vm.createContext(ctx); vm.runInContext(code, ctx);
  return { ctx, log, run: (c) => vm.runInContext(c, ctx) };
}

test('client: no seat -> toast and nothing is sent; seated -> sent to the server (no chat message)', () => {
  const a = loadBridge({ seated: false }); a.run("var __rt = RT; RT.ready = true; vxeSend('smile')");
  assert.deepEqual(a.log.sent, []); assert.ok(a.log.toasts.some((t) => /সিটে বসুন/.test(t)));
  const b = loadBridge({ seated: true }); b.run("var __rt = RT; RT.ready = true; vxeSend('smile')");
  assert.deepEqual(b.log.sent, ['smile']);
  assert.equal(b.run('vxeIAmSeated()'), true);
});

test('client: emoji only targets the seat that really belongs to that user id', () => {
  const c = loadBridge({ seated: true, me: '10' });
  c.run("S.seats[2].user = { id: '77', name: 'X' }; var _q = []; document.querySelector = function (s) { _q.push(s); return { tag: s }; };");
  assert.equal(c.run("vxeTarget('77').tag"), '#seats .seat[data-i="2"]');
  assert.equal(c.run("vxeTarget('10').tag"), '#seats .seat[data-i="0"]');
  assert.equal(c.run("vxeTarget('999')"), null, 'a user without a seat has no target');
});
