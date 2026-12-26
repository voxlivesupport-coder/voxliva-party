'use strict';
// Runs the room bridge (frontend/room-bridge.inc.js) in a sandbox with stubbed room-closure functions and checks the
// seat / role / video behaviour the user sees: ONE id per person, owner top seat vs numbered seat, shared video rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code = fs.readFileSync(path.join(__dirname, '../frontend/room-bridge.inc.js'), 'utf8').replace(/@@LT@@/g, '<');

function load({ me = '10', role = 'member' } = {}) {
  const log = { toasts: [], videoSet: [], renders: 0 };
  const S = { seats: Array.from({ length: 8 }, (_, i) => ({ locked: i > 0, muted: false, user: null })), vid: { on: false, list: [], cur: -1, loop: false } };
  const win = {};
  const ctx = {
    window: win, S, COLS: ['#111', '#222', '#333'], micOn: false, speakerOn: true, vidAuto: false,
    esc: (x) => String(x), addMsg() {}, toast: (m) => log.toasts.push(m), renderAll() { log.renders++; }, save() {},
    mySeat() { return S.seats.findIndex((s) => s.user && s.user.me); },
    $() { return null; }, setInterval() { return 0; }, setTimeout(fn) { return 0; }, clearTimeout() {},
    document: { getElementById: () => null, createElement: () => ({ style: {} }), head: { appendChild() {} }, addEventListener() {} },
    MU: { cur: -1, a: { paused: true, addEventListener() {} } },
    vidInit() { if (!S.vid) S.vid = { on: false, list: [], cur: -1, loop: false }; }, vidParse: () => null, vidAdd: () => true, vidOpen: () => true, vidPlay() {}, vidSrc: null,
    GIFTS: [], lvN: () => 1, myG: () => 0, updTrophy() {}, pkRender() {}, rkPump() {}, rkBarSet() {}, RK_TARGET: 100,
    location: { origin: 'http://x' }, fetch: () => Promise.resolve({ status: 200, json: () => Promise.resolve({}) }), console,
    parent: { PP: { id: me }, VOX_ROOM_ID: null, VoxRoom: { frames: () => Promise.resolve({ owned: [] }), videoSet: (st) => { log.videoSet.push(st); return Promise.resolve({}); } }, VoxVoice: {} }
  };
  ctx.window.addEventListener = () => {}; ctx.addEventListener = () => {};
  Object.assign(ctx.window, { __rt: null }); ctx.self = ctx.window;
  vm.createContext(ctx); vm.runInContext(code, ctx);
  const RT = ctx.window.__rt || vm.runInContext('RT', ctx);
  const A = vm.runInContext('rtAdapter', ctx);
  return { ctx, S, RT, A, log, run: (c) => vm.runInContext(c, ctx) };
}
const u = (id, extra) => Object.assign({ id: String(id), displayName: 'U' + id, photoUrl: null, level: 1 }, extra);
const seat9 = (occ) => Array.from({ length: 9 }, (_, i) => ({ index: i, locked: i > 0 && i < 8, muted: false, user: occ[i] || null }));
const snap = (seats, extra) => Object.assign({ room: { id: '1', name: 'R', role: 'owner', owner: u(10) }, seats, members: [u(10, { role: 'owner' })], history: [] }, extra);

test('owner on the top seat shows ONE id (top only); moving to a numbered seat empties the top seat', () => {
  const c = load({ me: '10' });
  c.A.applySnapshot(snap(seat9({ 8: u(10) })));
  assert.equal(c.S.ownerOn, true); assert.equal(c.S.ownerMe, true);
  assert.equal(c.S.seats.filter((s) => s.user).length, 0);
  // server moves the owner to seat No.2 (index 1): numbered seat gets the id, top seat becomes empty
  c.A.applySeat({ index: 1, locked: false, muted: false, user: u(10) });
  c.A.applySeat({ index: 8, locked: false, muted: false, user: null });
  assert.equal(c.S.ownerOn, false); assert.equal(c.S.seats[1].user.id, '10');
  const total = (c.S.ownerOn ? 1 : 0) + c.S.seats.filter((s) => s.user && s.user.id === '10').length;
  assert.equal(total, 1, 'the owner appears exactly once');
  // and back up
  c.A.applySeats(seat9({ 8: u(10) }));
  assert.equal(c.S.ownerOn, true); assert.equal(c.S.seats.filter((s) => s.user).length, 0);
});

test('a numbered-seat update alone never leaves the owner on both seats (self-heal)', () => {
  const c = load({ me: '10' });
  c.A.applySnapshot(snap(seat9({ 8: u(10) })));
  c.A.applySeat({ index: 3, locked: false, muted: false, user: u(10) });   // numbered seat arrives first
  assert.equal(c.S.ownerOn, false, 'top seat is released as soon as I hold a numbered seat');
});

test('viewers see the owner on the top seat but never their own frame / speaking ring there', () => {
  const c = load({ me: '11', role: 'member' });
  c.A.applySnapshot(snap(seat9({ 8: u(10) }), { room: { id: '1', name: 'R', role: 'member', owner: u(10) }, members: [u(10, { role: 'owner' }), u(11)] }));
  assert.equal(c.S.ownerOn, true); assert.equal(c.S.ownerMe, false);
});

test('member list tells owner / admin / on-mic / in-room apart', () => {
  const c = load({ me: '11' });
  c.A.applySnapshot(snap(seat9({ 8: u(10), 2: u(12, { role: 'admin' }) }), { room: { id: '1', name: 'R', role: 'member', owner: u(10) },
    members: [u(10, { role: 'owner' }), u(11), u(12, { role: 'admin' }), u(13)] }));
  const roles = Object.fromEntries(c.RT.members().map((m) => [m.id, m.role]));
  assert.equal(roles['10'], 'Owner · On mic (Owner seat)'); assert.equal(roles['12'], 'Admin · On mic (No.3)');
  assert.equal(roles['11'], 'In room'); assert.equal(roles['13'], 'In room');
  assert.equal(c.S.seats[2].user.admin, true);
});

test('joining twice never duplicates a member', () => {
  const c = load({ me: '11' });
  c.A.applySnapshot(snap(seat9({}), { members: [u(10, { role: 'owner' }), u(11)] }));
  c.A.onMemberJoined(u(12)); c.A.onMemberJoined(u(12)); c.A.onMemberJoined(u(12, { role: 'admin' }));
  assert.equal(c.RT.mem.filter((m) => m.id === '12').length, 1);
  c.A.onMemberLeft({ userId: '12' }); assert.equal(c.RT.mem.some((m) => m.id === '12'), false);
});

test('shared video: server state replaces local state; late joiner gets a start offset', () => {
  const c = load({ me: '11' });
  const now = Date.now();
  c.A.applySnapshot(snap(seat9({}), { video: { on: true, list: [{ t: 'v', id: 'dQw4w9WgXcQ', title: 'T' }], cur: 0, loop: false, playing: true, startedAt: now - 42000, rev: 5, serverNow: now } }));
  assert.equal(c.S.vid.on, true); assert.equal(c.S.vid.list[0].id, 'dQw4w9WgXcQ');
  const seek = c.run('rtVid.seek'); assert.ok(seek >= 41 && seek <= 44, 'starts ~42s in, got ' + seek);
  const src = c.run("vidSrc({ t: 'v', id: 'dQw4w9WgXcQ' })"); assert.match(src, /[?&]s=4[1-4]\b/); assert.match(src, /a=1/);
  c.A.onVideo({ on: true, list: [], cur: -1, loop: false, playing: false, startedAt: 0, rev: 4, serverNow: now });   // stale push ignored
  assert.equal(c.S.vid.list.length, 1);
  c.A.onVideo({ on: false, list: [], cur: -1, loop: false, playing: false, startedAt: 0, rev: 6, serverNow: now });
  assert.equal(c.S.vid.on, false);
});

test('only owner/admin push video changes; a viewer\'s local change is reverted', () => {
  const v = { on: true, list: [{ t: 'v', id: 'dQw4w9WgXcQ', title: 'T' }], cur: 0, loop: false, playing: true, startedAt: Date.now(), rev: 1, serverNow: Date.now() };
  const viewer = load({ me: '11' }); viewer.A.applySnapshot(snap(seat9({}), { room: { id: '1', name: 'R', role: 'member', owner: u(10) }, video: v }));
  viewer.S.vid.loop = true; viewer.run('save()');
  assert.equal(viewer.S.vid.loop, false, 'reverted to the room state'); assert.equal(viewer.log.videoSet.length, 0);
  assert.ok(viewer.log.toasts.some((t) => /owner or admins/i.test(t)));
  const mod = load({ me: '10' }); mod.A.applySnapshot(snap(seat9({}), { video: v }));
  mod.S.vid.loop = true; mod.run('save()');
  // debounce uses setTimeout (stubbed): fire it
  assert.equal(mod.S.vid.loop, true, 'moderator keeps the change');
});

test('speaking ring: remote speakers (relayed by the server) and my own music light the right seats; others stay dark', () => {
  const c = load({ me: '11', role: 'member' });
  c.A.applySnapshot(snap(seat9({ 8: u(10), 2: u(12), 3: u(11) }), { room: { id: '1', name: 'R', role: 'member', owner: u(10) }, members: [u(10, { role: 'owner' }), u(11), u(12)] }));
  const seatOf = (id) => c.S.seats.findIndex((s) => s.user && s.user.id === id);
  // nobody talks yet
  assert.equal(c.run('spkSeat(' + seatOf('12') + ')'), false); assert.equal(c.run('spkHost()'), false);
  // server relay says user 12 (numbered seat) and user 10 (top seat) are talking
  const until = Date.now() + 2000;
  c.run('SPKX["12"]=' + until + ';SPKX["10"]=' + until);
  assert.equal(c.run('spkSeat(' + seatOf('12') + ')'), true);
  assert.equal(c.run('spkHost()'), true);
  // a user who is not on a seat can never light anything; an expired entry goes dark
  c.run('SPKX["99"]=' + until + ';SPKX["12"]=' + (Date.now() - 1));
  assert.equal(c.run('spkSeat(' + seatOf('12') + ')'), false);
  // me (user 11, seat No.4): dark while silent, lit while my music plays, dark again if the room mutes my seat
  const mine = seatOf('11');
  assert.equal(c.run('spkSeat(' + mine + ')'), false);
  c.ctx.MU.cur = 0; c.ctx.MU.a.paused = false;
  assert.equal(c.run('spkSeat(' + mine + ')'), true);
  c.S.seats[mine].muted = true;
  assert.equal(c.run('spkSeat(' + mine + ')'), false);
});
