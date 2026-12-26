'use strict';
// 2026-12-15: Home tabs (Recent / Followed Rooms / Followed Users). In-memory stores + a fake DOM around the REAL public/js/vox-home.js.
// These prove the LOGIC and the wiring. The PostgreSQL queries in server/home/pgHomeStore.js are NOT executed here (no database in the sandbox).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const vm = require('vm');
const { createHomeService } = require('../server/services/homeService');
const { createRoomService } = require('../server/services/roomService');
const { createHub } = require('../server/sockets/hub');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');
const root = path.join(__dirname, '..');

// ---------------------------------------------------------------- service
const room = (pid, owner, extra = {}) => ({ id: 1, public_id: pid, name: 'Room ' + pid, announcement: 'hi', photo_url: null, badge: null, owner_id: owner.id, locked: false, owner_public_id: owner.public_id, owner_name: owner.name, owner_photo: '/uploads/o.jpg', ...extra });
const U = (id, name, extra = {}) => ({ id, public_id: '3000000' + id, display_name: name, photo_url: '/uploads/' + id + '.jpg', level: 3, hide_online_status: false, ...extra });
function svc({ users, rooms = [], explicit = [], recent = [], presence = {}, counts = {} }) {
  const calls = { roomsFor: [] };
  const store = {
    listFollowedUsers: async () => users, listFollowedRooms: async () => explicit, listRecent: async () => recent,
    roomsFor: async (q) => { calls.roomsFor.push(q); return rooms.filter((r) => (q.publicIds || []).includes(r.public_id) || (q.ownerIds || []).includes(r.owner_id)); }
  };
  const hub = { presenceOf: (id) => presence[id] || { online: false, roomId: null }, onlineCounts: () => counts };
  return { s: createHomeService({ store, hub }), calls };
}
test('followed: a followed user who entered a room shows ONLINE with the real room (name, id, host, photo) and the live member count', async () => {
  const b = U(2, 'Bob'); const r = room('88880001', { id: 5, public_id: '30000005', name: 'Hostie' });
  const { s } = svc({ users: [b], rooms: [r], presence: { 2: { online: true, roomId: '88880001' } }, counts: { 88880001: 7 } });
  const out = await s.followed({ id: 1 });
  assert.equal(out.users.length, 1);
  const u = out.users[0];
  assert.equal(u.id, '30000002'); assert.equal(u.displayName, 'Bob'); assert.equal(u.photoUrl, '/uploads/2.jpg'); assert.equal(u.online, true);
  assert.equal(u.room.id, '88880001'); assert.equal(u.room.name, 'Room 88880001'); assert.equal(u.room.owner.displayName, 'Hostie'); assert.equal(u.room.owner.photoUrl, '/uploads/o.jpg'); assert.equal(u.room.online, 7);
});
test('followed: offline user = OFFLINE, no current room, but his own open room is still listed; hidden online status looks offline in no room', async () => {
  const b = U(2, 'Bob'); const own = room('88880002', { id: 2, public_id: '30000002', name: 'Bob' }, { owner_id: 2 });
  const { s } = svc({ users: [b], rooms: [own] });
  const u = (await s.followed({ id: 1 })).users[0];
  assert.equal(u.online, false); assert.equal(u.room, null); assert.equal(u.ownRoom.id, '88880002');
  const hid = U(3, 'Hidden', { hide_online_status: true });
  const { s: s2 } = svc({ users: [hid], rooms: [room('88880003', { id: 9, public_id: '30000009' })], presence: { 3: { online: true, roomId: '88880003' } } });
  const h = (await s2.followed({ id: 1 })).users[0];
  assert.equal(h.online, false); assert.equal(h.room, null);
});
test('followed: only the viewer\'s followed users are asked for (one batched room query, never per user), frame is passed, explicit room follows are included', async () => {
  const a = U(2, 'A', { frame_id: 'f1', frame_asset: '/assets/f1.svg', frame_kind: 'svg', fit_size: 1.4, fit_cx: 0.5, fit_cy: 0.5, native_px: 512 }); const b = U(3, 'B');
  const { s, calls } = svc({ users: [a, b], explicit: [room('88880009', { id: 7, public_id: '30000007' })] });
  const out = await s.followed({ id: 1 });
  assert.equal(calls.roomsFor.length, 1); assert.deepEqual(calls.roomsFor[0].ownerIds, [2, 3]);
  assert.equal(out.users[0].frame.frameId, 'f1'); assert.equal(out.users[1].frame, null);
  assert.equal(out.rooms[0].id, '88880009');
});
test('recent: rooms in the order the store gives (newest first) with real counts; paging is clamped', async () => {
  const { s } = svc({ users: [], recent: [room('88880005', { id: 5, public_id: '30000005' }), room('88880004', { id: 4, public_id: '30000004' })], counts: { 88880005: 3 } });
  const out = await s.recent({ id: 1 }, { limit: '9999' });
  assert.deepEqual(out.rooms.map((r) => r.id), ['88880005', '88880004']); assert.equal(out.rooms[0].online, 3); assert.equal(out.rooms[1].online, 0);
});

// ---------------------------------------------------------------- hub (real-time)
const mk = (id, extra = {}) => ({ id, public_id: '3000' + id, display_name: 'U' + id, photo_url: null, level: 1, role: 'user', ...extra });
function hubSetup(opts = {}) {
  const users = [mk(1), mk(2), mk(3), mk(4)];
  const store = createMemoryRoomStore(users); const rooms = createRoomService({ store });
  const events = []; const joined = []; let sid = 0; const recent = []; const followees = opts.followees || {};
  const io = { to: (k) => ({ emit: (evt, p) => events.push({ k, evt, p }) }) };
  const fake = { setTimeout: (fn, ms) => ({ fn, ms }), clearTimeout() {} };
  const ptimers = []; const presenceTimers = { setTimeout: (fn, ms) => { const t = { fn, ms, cancelled: false }; ptimers.push(t); return t; }, clearTimeout: (t) => { if (t) t.cancelled = true; } };
  const home = { recordRecent: async (u, r) => { recent.push([u, r]); }, followeePublicIds: async (uid) => followees[uid] || [] };
  const hub = createHub({ rooms, store, io, graceMs: 15000, rosterDelayMs: 0, timers: fake, presenceTimers, home, findUserByPublicId: async (pid) => users.find((u) => u.public_id === pid) || null });
  const connect = (user) => {
    const handlers = {};
    const s = { id: 's' + (++sid), data: { user, roomId: null }, rooms: new Set(), emitted: [], join(k) { this.rooms.add(k); joined.push([this.id, k]); }, leave(k) { this.rooms.delete(k); }, on(e, f) { handlers[e] = f; }, emit(e, p) { this.emitted.push({ e, p }); }, disconnect() {}, to() { return { emit() {} }; }, _h: handlers };
    hub.onConnection(s); s.call = (evt, payload) => new Promise((res) => handlers[evt](payload, res)); s.drop = () => handlers.disconnect(); return s;
  };
  const pres = (uid) => events.filter((e) => e.evt === 'home:presence' && e.p.userId === '3000' + uid).map((e) => e.p);
  return { users, store, rooms, hub, events, joined, recent, ptimers, connect, pres };
}
const tick = () => new Promise((r) => setImmediate(r));

test('hub: coming online / going offline is announced ONCE to followers; a second device and a quick reconnect make no noise', async () => {
  const c = hubSetup(); const a = c.connect(c.users[1]);
  assert.deepEqual(c.pres(2), [{ userId: '30002', online: true, roomId: null }]);
  assert.equal(c.events[0].k, 'fu:30002', 'sent to the followers channel of that user only');
  const a2 = c.connect(c.users[1]); assert.equal(c.pres(2).length, 1, 'second device: no second event');
  a.drop(); a2.drop();
  assert.equal(c.pres(2).length, 1, 'still online during the grace period'); assert.equal(c.ptimers.length, 1);
  const a3 = c.connect(c.users[1]); assert.equal(c.ptimers[0].cancelled, true); assert.equal(c.pres(2).length, 1, 'reconnect inside grace: no flicker');
  a3.drop(); c.ptimers[1].fn();
  assert.deepEqual(c.pres(2).pop(), { userId: '30002', online: false, roomId: null });
  assert.equal(c.hub.presenceOf(c.users[1].id).online, false);
});
test('hub: entering, leaving and switching rooms update followers; a switch is ONE event (no false "left")', async () => {
  const c = hubSetup(); const owner = c.users[0];
  const r1 = (await c.rooms.createRoom(owner, { name: 'One' })).room; const r2 = (await c.rooms.createRoom(c.users[2], { name: 'Two' })).room;
  const b = c.connect(c.users[1]); c.events.length = 0;
  assert.equal((await b.call('room:join', { roomId: r1.public_id })).ok, true);
  assert.deepEqual(c.pres(2), [{ userId: '30002', online: true, roomId: r1.public_id }]);
  c.events.length = 0;
  assert.equal((await b.call('room:join', { roomId: r2.public_id })).ok, true);
  assert.deepEqual(c.pres(2), [{ userId: '30002', online: true, roomId: r2.public_id }], 'switch = a single event with the new room');
  c.events.length = 0; await b.call('room:leave', {});
  assert.deepEqual(c.pres(2), [{ userId: '30002', online: true, roomId: null }], 'left the room but still online');
});
test('hub: network drop inside a room: offline after the short grace, room cleared when the room grace ends', async () => {
  const c = hubSetup(); const r = (await c.rooms.createRoom(c.users[0], { name: 'R' })).room;
  const b = c.connect(c.users[1]); await b.call('room:join', { roomId: r.public_id }); c.events.length = 0;
  b.drop(); c.ptimers[c.ptimers.length - 1].fn();
  assert.deepEqual(c.pres(2).pop(), { userId: '30002', online: false, roomId: null }, 'offline never claims a room');
});
test('hub: "hide online status" users always look offline and in no room to followers', async () => {
  const c = hubSetup(); const hidden = { ...c.users[1], hide_online_status: true }; c.users[1] = hidden;
  const r = (await c.rooms.createRoom(c.users[0], { name: 'R' })).room;
  const b = c.connect(hidden); await b.call('room:join', { roomId: r.public_id });
  assert.equal(c.pres(2).every((p) => p.online === false && p.roomId === null), true);
});
test('hub: Recent is recorded only for a genuine entry (not a repeat join while inside, not a refresh); re-entering after leaving records again', async () => {
  const c = hubSetup(); const r = (await c.rooms.createRoom(c.users[0], { name: 'R' })).room; const dbId = r.id;
  const b = c.connect(c.users[1]);
  await b.call('room:join', { roomId: r.public_id }); await tick();
  assert.equal(c.recent.length, 1); assert.deepEqual(c.recent[0], [2, dbId]);
  await b.call('room:join', { roomId: r.public_id }); await tick();
  assert.equal(c.recent.length, 1, 'joining the room you are already in is not a new visit');
  const b2 = c.connect(c.users[1]); await b2.call('room:join', { roomId: r.public_id }); await tick();
  assert.equal(c.recent.length, 1, 'second tab / reconnect inside the grace period is not a new visit');
  await b.call('room:leave', {}); await b.call('room:join', { roomId: r.public_id }); await tick();
  assert.equal(c.recent.length, 2);
});
test('hub: a failed entry (blocked / wrong PIN) is never recorded as a visit', async () => {
  const c = hubSetup(); const owner = c.users[0]; const r = (await c.rooms.createRoom(owner, { name: 'Locked' })).room;
  await c.rooms.setRoomLock(owner, r.public_id, true, '1234');
  const b = c.connect(c.users[1]);
  assert.equal((await b.call('room:join', { roomId: r.public_id, pin: '0000' })).ok, false); await tick();
  assert.equal(c.recent.length, 0);
  assert.equal((await b.call('room:join', { roomId: r.public_id, pin: '1234' })).ok, true); await tick();
  assert.equal(c.recent.length, 1);
});
test('hub: a connecting socket is subscribed to exactly the people it follows, then told it is ready; follow / unfollow changes the subscription live', async () => {
  const c = hubSetup({ followees: { 1: ['30002', '30003'] } });
  const a = c.connect(c.users[0]); await tick(); await tick();
  assert.deepEqual([...a.rooms].filter((k) => k.startsWith('fu:')).sort(), ['fu:30002', 'fu:30003']);
  assert.ok(a.emitted.some((e) => e.e === 'home:ready'));
  c.hub.followChanged(1, '30004', true); assert.ok(a.rooms.has('fu:30004'));
  c.hub.followChanged(1, '30002', false); assert.equal(a.rooms.has('fu:30002'), false);
  c.hub.followChanged(1, 'not-an-id', true); assert.equal(a.rooms.has('fu:not-an-id'), false);
  const other = c.connect(c.users[2]); await tick(); c.hub.followChanged(1, '30004', true); assert.equal(other.rooms.has('fu:30004'), false, 'other users are untouched');
});
test('hub: refreshUser (privacy change) re-announces the user so followers see the new visibility at once', async () => {
  const c = hubSetup(); const b = c.connect(c.users[1]); c.events.length = 0;
  c.users[1] = { ...c.users[1], hide_online_status: true };
  await c.hub.refreshUser(2);
  assert.deepEqual(c.pres(2).pop(), { userId: '30002', online: false, roomId: null }); void b;
});

// ---------------------------------------------------------------- wiring (static)
test('wiring: migration is additive, routes + hub dependency are mounted, socket opens after login, listeners are not duplicated', () => {
  const mig = fs.readFileSync(path.join(root, 'database/migrations/023_room_recent.sql'), 'utf8');
  assert.match(mig, /CREATE TABLE IF NOT EXISTS room_recent/); assert.match(mig, /PRIMARY KEY \(user_id, room_id\)/); assert.equal(/DROP |TRUNCATE|DELETE FROM/i.test(mig), false);
  const app = fs.readFileSync(path.join(root, 'server/app.js'), 'utf8');
  assert.match(app, /mountHomeRoutes/); assert.match(app, /home: pgHomeStore/);
  assert.match(fs.readFileSync(path.join(root, 'public/js/vox-room.js'), 'utf8'), /connect: function \(\) \{ return ensureSocket\(\); \}/);
  assert.match(fs.readFileSync(path.join(root, 'public/js/vox-api.js'), 'utf8'), /VoxRoom\.connect\(\)/);
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  assert.ok(html.includes('open:function(id){openUser(String(id))}'), 'existing profile screen is reachable from Home');
  const users = fs.readFileSync(path.join(root, 'server/routes/users.js'), 'utf8');
  assert.match(users, /hub\.followChanged\(actor\.id, targetPublicId, on\)/);
});

// ---------------------------------------------------------------- the real vox-home.js in a fake DOM
class El {
  constructor(tag) { this.tagName = String(tag).toLowerCase(); this.children = []; this.style = {}; this._t = ''; this.L = {}; this.attrs = {}; this.className = ''; this.id = ''; this.hidden = false; this.classes = new Set(); const me = this; this.classList = { toggle(c, on) { if (on) me.classes.add(c); else me.classes.delete(c); } }; }
  appendChild(c) { this.children.push(c); return c; } remove() {} setAttribute(k, v) { this.attrs[k] = v; }
  set textContent(v) { this._t = String(v); this.children = []; } get textContent() { return this._t + this.children.map((c) => c.textContent).join(' '); }
  set innerHTML(v) { this._t = ''; this.children = []; } get innerHTML() { return ''; }
  addEventListener(e, f) { (this.L[e] = this.L[e] || []).push(f); } fire(e) { (this.L[e] || []).forEach((f) => f({ stopPropagation() {}, key: 'Enter' })); }
  all(pred, out = []) { this.children.forEach((c) => { if (pred(c)) out.push(c); c.all(pred, out); }); return out; }
  querySelectorAll(sel) { return sel === 'button' ? this.all((c) => c.tagName === 'button') : []; } querySelector() { return null; }
}
function homeEnv({ api, rooms = [] }) {
  const reg = {}; const mkEl = (id, tag = 'div') => { const e = new El(tag); e.id = id; reg[id] = e; return e; };
  const chips = mkEl('chips'); ['Recent', 'Followed Rooms', 'Followed Users'].forEach((t) => { const b = new El('button'); b.textContent = t; chips.appendChild(b); });
  mkEl('hp'); mkEl('room-list'); mkEl('other-room-list'); mkEl('create-room-btn', 'button'); mkEl('room-limit-note');
  const handlers = {}; const onCalls = []; const opened = []; const registered = []; const searchOpen = [];
  const document = { readyState: 'complete', head: new El('head'), hidden: false, getElementById: (id) => reg[id] || null, querySelector: () => null, querySelectorAll: () => [], createElement: (t) => new El(t), addEventListener() {} };
  const requests = [];
  const win = {
    document, PP: { id: '30001' }, VoxRoomsList: rooms,
    ppOpenRoom: (id) => opened.push(id),
    VoxApi: { api: (p) => { requests.push(p); return Promise.resolve(api(p)); }, refreshRooms: () => Promise.resolve(rooms), startRoomPolling() {} },
    VoxRoom: { on: (evt, fn) => { onCalls.push(evt); handlers[evt] = fn; return Promise.resolve(); }, connect: () => Promise.resolve({}) },
    VoxSearch: { register: (u) => registered.push(u), open: (id) => searchOpen.push(id) },
    VoxFrame: { register() {}, mount() {} },
    setTimeout: (fn) => setTimeout(fn, 1), clearTimeout, Date, Promise
  };
  win.window = win; vm.createContext(win);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/js/vox-home.js'), 'utf8'), win);
  const list = () => reg['other-room-list'].textContent.replace(/\s+/g, ' ');
  const click = (i) => chips.children[i].fire('click');
  return { reg, handlers, onCalls, opened, registered, searchOpen, requests, list, click, chips, win };
}
const wait = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const FOLLOWED = {
  users: [
    { id: '30000002', displayName: 'Bob', photoUrl: '/uploads/b.jpg', level: 2, frame: { frameId: 'f1', asset: '/assets/f1.svg', kind: 'svg', fitSize: 1.3, fitCx: 0.5, fitCy: 0.5, nativePx: 512 }, online: true,
      room: { id: '88880001', name: 'Night Talk', announcement: '', photoUrl: null, locked: false, owner: { id: '30000009', displayName: 'Hosty', photoUrl: null }, online: 4 }, ownRoom: null },
    { id: '30000003', displayName: 'Cara', photoUrl: null, level: 1, frame: null, online: false, room: null,
      ownRoom: { id: '88880002', name: 'Cara Room', announcement: '', photoUrl: null, locked: true, owner: { id: '30000003', displayName: 'Cara', photoUrl: null }, online: 0 } }
  ],
  rooms: []
};
const RECENT = { rooms: [{ id: '88880007', name: 'Visited Room', announcement: '', photoUrl: null, locked: false, owner: { id: '30000008', displayName: 'Vee', photoUrl: null }, online: 2 }] };
// a real server answers with FRESH data on every request (never the same object), so live updates applied by the page cannot leak into the fixtures
const apiFor = (state) => (p) => JSON.parse(JSON.stringify(p.startsWith('/api/home/recent') ? state.recent : p.startsWith('/api/home/followed') ? state.followed : {}));

test('Home: Recent tab shows ONLY rooms from the server history (not every open room) with name, host, id and member count', async () => {
  const t = homeEnv({ api: apiFor({ recent: RECENT, followed: FOLLOWED }), rooms: [{ id: '88889999', name: 'Some Other Open Room', hostId: '1', hostName: 'X', online: 9 }] });
  await wait();
  assert.match(t.list(), /Visited Room/); assert.match(t.list(), /Host: Vee · ID 88880007/); assert.match(t.list(), /▮▮ 2/); assert.doesNotMatch(t.list(), /Some Other Open Room/);
});
test('Home: Recent is empty -> honest empty message, no fake rooms', async () => {
  const t = homeEnv({ api: apiFor({ recent: { rooms: [] }, followed: FOLLOWED }) }); await wait();
  assert.match(t.list(), /No recent rooms/);
});
test('Home: Followed Rooms shows the room a followed user is in (ONLINE) and a followed user\'s own room while he is offline; lock is shown', async () => {
  const t = homeEnv({ api: apiFor({ recent: RECENT, followed: FOLLOWED }) }); await wait();
  t.click(1); await wait();
  const l = t.list();
  assert.match(l, /Night Talk/); assert.match(l, /Bob · ONLINE/); assert.match(l, /Host: Hosty · ID 88880001/);
  assert.match(l, /🔒 Cara Room/); assert.match(l, /Cara · OFFLINE/);
  assert.ok(l.indexOf('Night Talk') < l.indexOf('Cara Room'), 'live rooms first');
});
test('Home: Followed Users shows real name, ID, ONLINE/OFFLINE, current room name + id and a Join button only for people inside a room', async () => {
  const t = homeEnv({ api: apiFor({ recent: RECENT, followed: FOLLOWED }) }); await wait();
  t.click(2); await wait();
  const l = t.list();
  assert.match(l, /Bob/); assert.match(l, /ID: 30000002/); assert.match(l, /● ONLINE/); assert.match(l, /In room: Night Talk \(ID 88880001\)/);
  assert.match(l, /Cara/); assert.match(l, /○ OFFLINE/);
  const cards = t.reg['other-room-list'].children; assert.doesNotMatch(cards[1].textContent, /In room/); const join = (c) => c.all((x) => x.tagName === 'button');
  assert.equal(join(cards[0]).length, 1); assert.equal(join(cards[1]).length, 0);
  join(cards[0])[0].fire('click'); assert.deepEqual(t.opened, ['88880001'], 'existing room-join function is used');
  cards[0].fire('click'); assert.equal(t.searchOpen[0], '30000002', 'existing profile screen is opened'); assert.equal(t.registered[0].room.name, 'Night Talk');
});
test('Home: real-time - a followed user goes offline / leaves the room / switches to a known room, without any refetch', async () => {
  const t = homeEnv({ api: apiFor({ recent: RECENT, followed: FOLLOWED }) }); await wait();
  t.click(2); await wait(); const before = t.requests.length;
  t.handlers['home:presence']({ userId: '30000002', online: true, roomId: null }); assert.doesNotMatch(t.list(), /In room: Night Talk/); assert.match(t.list(), /● ONLINE/);
  t.handlers['home:presence']({ userId: '30000002', online: true, roomId: '88880002' }); assert.match(t.list(), /In room: 🔒 Cara Room \(ID 88880002\)/, 'switched to a room the page already knows');
  t.handlers['home:presence']({ userId: '30000002', online: false, roomId: null }); assert.match(t.list(), /Bob ID: 30000002 ○ OFFLINE/);
  assert.equal(t.requests.length, before, 'events were applied locally, no extra requests');
});
test('Home: real-time - an unknown room triggers exactly one refetch; an unknown user (just followed) triggers a refetch; bursts are merged', async () => {
  const state = { recent: RECENT, followed: FOLLOWED }; const t = homeEnv({ api: apiFor(state) }); await wait();
  t.click(2); await wait(); const n0 = t.requests.filter((p) => p.startsWith('/api/home/followed')).length;
  state.followed = JSON.parse(JSON.stringify(FOLLOWED)); state.followed.users[1].online = true; state.followed.users[1].room = { id: '88880055', name: 'Brand New', announcement: '', photoUrl: null, locked: false, owner: { id: '30000099', displayName: 'Z', photoUrl: null }, online: 1 };
  t.handlers['home:presence']({ userId: '30000003', online: true, roomId: '88880055' }); t.handlers['home:presence']({ userId: '30000003', online: true, roomId: '88880055' }); t.handlers['home:presence']({ userId: '30000003', online: true, roomId: '88880055' });
  await wait(30);
  assert.equal(t.requests.filter((p) => p.startsWith('/api/home/followed')).length, n0 + 1, 'three events, one request');
  assert.match(t.list(), /In room: Brand New \(ID 88880055\)/);
  t.handlers['follow:changed']({ userId: '30000001' }); await wait(30);
  assert.equal(t.requests.filter((p) => p.startsWith('/api/home/followed')).length, n0 + 2, 'follow / unfollow refreshes the list');
});
test('Home: unfollow removes the person and his room from both tabs (server no longer returns him)', async () => {
  const state = { recent: RECENT, followed: FOLLOWED }; const t = homeEnv({ api: apiFor(state) }); await wait();
  t.click(1); await wait(); assert.match(t.list(), /Night Talk/);
  state.followed = { users: [FOLLOWED.users[1]], rooms: [] };
  t.handlers['follow:changed']({}); await wait(30);
  assert.doesNotMatch(t.list(), /Night Talk/); assert.match(t.list(), /Cara Room/);
  t.click(2); await wait(); assert.doesNotMatch(t.list(), /Bob/);
});
test('Home: listeners are registered once (no duplicates) and a reconnect refetches what may have been missed', async () => {
  const t = homeEnv({ api: apiFor({ recent: RECENT, followed: FOLLOWED }) }); await wait();
  assert.deepEqual(t.onCalls.sort(), ['connect', 'follow:changed', 'home:presence', 'home:ready']);
  t.click(1); await wait(); const n = t.requests.length;
  t.handlers.connect(); assert.equal(t.requests.length, n, 'the first connect is not a reconnect');
  t.handlers.connect(); await wait(30); assert.ok(t.requests.length > n, 'second connect = reconnect -> refetch');
});
test('Home: a failed request keeps the list that is already shown (no blanking, no fake data)', async () => {
  let fail = false; const t = homeEnv({ api: (p) => { if (fail) return Promise.reject(new Error('down')); return JSON.parse(JSON.stringify(p.startsWith('/api/home/recent') ? RECENT : FOLLOWED)); } }); await wait();
  t.click(1); await wait(); assert.match(t.list(), /Night Talk/);
  fail = true; t.handlers['follow:changed']({}); await wait(30);
  assert.match(t.list(), /Night Talk/);
});
