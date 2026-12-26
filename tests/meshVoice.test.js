'use strict';
// Built-in voice (WebRTC mesh) — server side: who may speak, signalling relay rules, and voice mode selection.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRoomService } = require('../server/services/roomService');
const { createHub } = require('../server/sockets/hub');
const { createVoiceService } = require('../server/voice/voiceService');
const { createVoiceHandlers } = require('../server/routes/voice');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');

const mk = (id, role = 'user') => ({ id, public_id: '3000' + id, display_name: 'U' + id, photo_url: null, level: 1, role });
function setup() {
  const users = [mk(1), mk(2), mk(3), mk(4)];
  const store = createMemoryRoomStore(users);
  const rooms = createRoomService({ store });
  const events = []; let sid = 0;
  const io = { to: (k) => ({ emit: (evt, p) => events.push({ k, evt, p }) }) };
  const fakeTimers = { setTimeout: () => ({}), clearTimeout() {} };
  const hub = createHub({ rooms, store, io, graceMs: 15000, rosterDelayMs: 0, timers: fakeTimers, findUserByPublicId: async (pid) => users.find((u) => u.public_id === pid) || null });
  const connect = (user) => {
    const handlers = {};
    const s = { id: 's' + (++sid), data: { user, roomId: null }, join() {}, leave() {}, on(e, f) { handlers[e] = f; }, emit() {}, disconnect() {} };
    hub.onConnection(s); s.call = (evt, p) => new Promise((res) => handlers[evt](p, res)); return s;
  };
  return { users, store, rooms, hub, events, connect };
}
async function room3() {
  const c = setup(); const { room } = await c.rooms.createRoom(c.users[0], { name: 'R' });
  const [o, a, b] = [c.connect(c.users[0]), c.connect(c.users[1]), c.connect(c.users[2])];
  for (const s of [o, a, b]) await s.call('room:join', { roomId: room.public_id });
  return { c, room, o, a, b };
}
const sig = (c) => c.events.filter((e) => e.evt === 'voice:signal');

test('roster lists members and ONLY seated, un-muted users as speakers', async () => {
  const { c, room, o, a, b } = await room3();
  let r = await a.call('voice:roster', {});
  assert.equal(r.ok, true); assert.equal(r.me, '30002'); assert.deepEqual(r.speakers, []); assert.deepEqual(r.members.sort(), ['30001', '30002', '30003']);
  await c.rooms.setSeatLocked(c.users[0], room, 1, false);
  await a.call('seat:take', { index: 1 });
  r = await b.call('voice:roster', {}); assert.deepEqual(r.speakers, ['30002']);
  assert.equal((await o.call('seat:mute', { index: 1, muted: true })).ok, true);
  r = await b.call('voice:roster', {}); assert.deepEqual(r.speakers, [], 'a muted seat is not a speaker');
  await o.call('seat:mute', { index: 1, muted: false });
  r = await b.call('voice:roster', {}); assert.deepEqual(r.speakers, ['30002']);
  await a.call('seat:leave', {});
  r = await b.call('voice:roster', {}); assert.deepEqual(r.speakers, [], 'leaving the seat removes the speaker');
});

test('roster changes are announced to the room whenever seats/members change', async () => {
  const { c, room, a } = await room3();
  c.events.length = 0;
  await c.rooms.setSeatLocked(c.users[0], room, 1, false); await a.call('seat:take', { index: 1 });
  await new Promise((r) => setTimeout(r, 15));   // roster pushes are coalesced into one message a moment later
  const ev = c.events.filter((e) => e.evt === 'voice:roster-changed');
  assert.ok(ev.length >= 1, 'seat:take must trigger voice:roster-changed');
  assert.ok(Array.isArray(ev[ev.length - 1].p.speakers) && Array.isArray(ev[ev.length - 1].p.members), 'the push carries the roster itself (no per-listener DB read)');
});

test('signalling is relayed only to the target on its personal channel, with the sender id and room id', async () => {
  const { c, room, a, b } = await room3();
  const r = await a.call('voice:signal', { to: '30003', data: { d: { type: 'offer', sdp: 'v=0' } } });
  assert.equal(r.ok, true);
  const s = sig(c); assert.equal(s.length, 1);
  assert.equal(s[0].k, 'u:3'); assert.equal(s[0].p.from, '30002'); assert.equal(s[0].p.roomId, room.public_id); assert.deepEqual(s[0].p.data, { d: { type: 'offer', sdp: 'v=0' } });
});

test('signalling rules: must be in a room, target must be in the SAME room, no self-signal, size and rate limits', async () => {
  const { c, room, a } = await room3();
  const out = c.connect(c.users[3]);                                   // user 4 never joined
  assert.equal((await out.call('voice:signal', { to: '30002', data: { c: {} } })).error, 'not_in_room');
  assert.equal((await out.call('voice:roster', {})).error, 'not_in_room');
  assert.equal((await a.call('voice:signal', { to: '30004', data: { c: {} } })).error, 'receiver_not_in_room'); // other room / not present
  assert.equal((await a.call('voice:signal', { to: '30002', data: { c: {} } })).error, 'receiver_not_in_room'); // self
  assert.equal((await a.call('voice:signal', { to: '30003', data: 'x' })).error, 'bad_request');
  assert.equal((await a.call('voice:signal', { to: '30003', data: { d: { sdp: 'x'.repeat(13000) } } })).error, 'bad_request');
  let limited = null; for (let i = 0; i < 130 && !limited; i++) { const r = await a.call('voice:signal', { to: '30003', data: { c: { i } } }); if (!r.ok) limited = r; }
  assert.ok(limited && limited.error === 'rate_limited', 'signalling flood is rate limited');
});

test('voice mode: no LiveKit credentials -> built-in mesh with STUN; LiveKit configured -> livekit token', async () => {
  const { c, room, a, b } = await room3();
  await c.rooms.setSeatLocked(c.users[0], room, 1, false); await a.call('seat:take', { index: 1 });
  const mkSvc = (voice) => createVoiceService({ config: { voice }, logger: { warn() {} } });
  const meshH = createVoiceHandlers({ voice: mkSvc({ turnUrls: [], meshMaxSpeakers: 6, meshMaxPeers: 20 }), hub: c.hub, rooms: c.rooms });
  const asSeated = await meshH.join({ params: { id: room.public_id }, user: c.users[1] });
  assert.equal(asSeated.body.voice.mode, 'mesh'); assert.equal(asSeated.body.voice.canPublish, true); assert.equal(asSeated.body.voice.maxSpeakers, 6); assert.equal(asSeated.body.voice.maxPeers, 20);
  assert.ok(asSeated.body.voice.iceServers.length >= 1 && asSeated.body.voice.iceServers[0].urls.every((u) => /^stun:/.test(u)));
  const asListener = await meshH.join({ params: { id: room.public_id }, user: c.users[2] });
  assert.equal(asListener.body.voice.canPublish, false, 'a user without a seat cannot publish');
  const lk = createVoiceHandlers({ voice: mkSvc({ livekitUrl: 'wss://lk.example', livekitKey: 'k', livekitSecret: 's'.repeat(32), turnUrls: [] }), hub: c.hub, rooms: c.rooms });
  const l = await lk.join({ params: { id: room.public_id }, user: c.users[1] });
  assert.equal(l.body.voice.mode, 'livekit'); assert.ok(l.body.voice.token && l.body.voice.url);
  await assert.rejects(meshH.join({ params: { id: room.public_id }, user: c.users[3] }), (e) => e.code === 'not_in_room');
});

test('speaking ring relay: only a seated, un-muted user can light up (and only their own id); everybody in the room gets it', async () => {
  const { c, room, o, a, b } = await room3();
  const sp = () => c.events.filter((e) => e.evt === 'voice:speaking');
  // listener without a seat: nothing is relayed
  assert.equal((await a.call('voice:speaking', { speaking: true })).ok, true);
  assert.equal(sp().length, 0, 'a user without a seat cannot light up');
  await c.rooms.setSeatLocked(c.users[0], room, 1, false);
  await a.call('seat:take', { index: 1 });
  await a.call('voice:speaking', { speaking: true });
  assert.equal(sp().length, 1); assert.deepEqual(sp()[0].p, { userId: '30002', speaking: true });
  await a.call('voice:speaking', { speaking: false });
  assert.deepEqual(sp()[1].p, { userId: '30002', speaking: false });
  // the room mutes the seat: the ring can no longer be switched on
  await o.call('seat:mute', { index: 1, muted: true });
  await a.call('voice:speaking', { speaking: true });
  assert.equal(sp().length, 2, 'a muted seat cannot light up');
  // spoofing: the id comes from the socket, never from the body
  await o.call('seat:mute', { index: 1, muted: false });
  await a.call('voice:speaking', { speaking: true, userId: '30003' });
  assert.equal(sp()[2].p.userId, '30002');
  // not in a room at all
  const c2 = setup(); const lone = c2.connect(c2.users[1]);
  assert.equal((await lone.call('voice:speaking', { speaking: true })).ok, false);
});
