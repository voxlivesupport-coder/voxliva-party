'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { createVoiceService } = require('../server/services/../voice/voiceService');
const { createVoiceHandlers } = require('../server/routes/voice');
const { createRoomService } = require('../server/services/roomService');
const { createHub } = require('../server/sockets/hub');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');

const cfg = (o = {}) => ({ voice: { livekitUrl: 'wss://lk.example.com', livekitKey: 'APIkey', livekitSecret: 'secret-secret-secret-secret-1234', turnUrls: [], turnUsername: '', turnCredential: '', turnSecret: '', tokenTtlSeconds: 300, ...o } });
const decode = (tok) => { const [h, p, s] = tok.split('.'); return { h: JSON.parse(Buffer.from(h, 'base64url')), p: JSON.parse(Buffer.from(p, 'base64url')), s, signed: `${h}.${p}` }; };
const user = { id: 5, public_id: '40005', display_name: 'Zed' };

test('token is a valid HS256 JWT with room-scoped grants', () => {
  const now = () => 1_700_000_000_000; const svc = createVoiceService({ config: cfg(), now });
  const j = svc.joinInfo({ publicRoomId: '123456', user, canPublish: true });
  const { h, p, s, signed } = decode(j.token);
  assert.deepEqual(h, { alg: 'HS256', typ: 'JWT' });
  assert.equal(s, crypto.createHmac('sha256', 'secret-secret-secret-secret-1234').update(signed).digest('base64url'));
  assert.equal(p.iss, 'APIkey'); assert.equal(p.sub, '40005'); assert.equal(p.exp - p.iat, 300); assert.ok(p.nbf <= p.iat);
  assert.deepEqual(p.video, { room: 'room-123456', roomJoin: true, canSubscribe: true, canPublish: true, canPublishSources: ['MICROPHONE'], canPublishData: false });
  assert.equal(j.url, 'wss://lk.example.com'); assert.equal(j.expiresIn, 300);
});
test('listener token cannot publish; each token has a unique id', () => {
  const svc = createVoiceService({ config: cfg() });
  const a = decode(svc.joinInfo({ publicRoomId: '1', user, canPublish: false }).token), b = decode(svc.joinInfo({ publicRoomId: '1', user, canPublish: false }).token);
  assert.equal(a.p.video.canPublish, false); assert.deepEqual(a.p.video.canPublishSources, []); assert.notEqual(a.p.jti, b.p.jti);
});
test('LiveKit token TTL is clamped to 60..600 seconds', () => {
  const now = () => 1_700_000_000_000;
  const short = decode(createVoiceService({ config: cfg({ tokenTtlSeconds: 5 }), now }).joinInfo({ publicRoomId: '1', user, canPublish: false }).token).p;
  const long = decode(createVoiceService({ config: cfg({ tokenTtlSeconds: 86400 }), now }).joinInfo({ publicRoomId: '1', user, canPublish: false }).token).p;
  assert.equal(short.exp - short.iat, 60); assert.equal(long.exp - long.iat, 600);
});
test('unconfigured voice is refused with 503 (never a fake token)', () => {
  const svc = createVoiceService({ config: cfg({ livekitSecret: '' }) });
  assert.equal(svc.configured(), false);
  assert.throws(() => svc.joinInfo({ publicRoomId: '1', user, canPublish: true }), (e) => e.code === 'voice_unavailable' && e.status === 503);
});
test('TURN: static credentials and coturn shared-secret credentials', () => {
  assert.deepEqual(createVoiceService({ config: cfg() }).iceServers('u'), []);
  assert.deepEqual(createVoiceService({ config: cfg({ turnUrls: ['turn:t.example.com:3478'], turnUsername: 'a', turnCredential: 'b' }) }).iceServers('u'), [{ urls: ['turn:t.example.com:3478'], username: 'a', credential: 'b' }]);
  const now = () => 1_700_000_000_000;
  const [ice] = createVoiceService({ config: cfg({ turnUrls: ['turn:t.example.com:3478'], turnSecret: 'shh' }), now }).iceServers('40005');
  assert.equal(ice.username, `${1_700_003_600}:40005`); assert.equal(ice.credential, crypto.createHmac('sha1', 'shh').update(ice.username).digest('base64'));
});
test('setPublish calls LiveKit UpdateParticipant with a roomAdmin token; failures never throw', async () => {
  let req; const fetchImpl = async (url, o) => { req = { url, o }; return { ok: true }; };
  const svc = createVoiceService({ config: cfg(), fetchImpl });
  assert.equal(await svc.setPublish('123456', '40005', false), true);
  assert.equal(req.url, 'https://lk.example.com/twirp/livekit.RoomService/UpdateParticipant');
  const body = JSON.parse(req.o.body); assert.equal(body.room, 'room-123456'); assert.equal(body.identity, '40005'); assert.equal(body.permission.can_publish, false);
  const g = decode(req.o.headers.Authorization.replace('Bearer ', '')).p.video; assert.equal(g.roomAdmin, true); assert.equal(g.room, 'room-123456');
  const bad = createVoiceService({ config: cfg(), fetchImpl: async () => { throw new Error('down'); }, logger: {} });
  assert.equal(await bad.setPublish('1', '2', true), false);
  assert.equal(await createVoiceService({ config: cfg({ livekitKey: '' }), fetchImpl }).setPublish('1', '2', true), false);
});
test('LiveKit moderation removes participants and can mute a published track through signed RoomService calls', async () => {
  const calls = []; const fetchImpl = async (url, o) => { calls.push({ url, body: JSON.parse(o.body), auth: o.headers.Authorization }); return { ok: true }; };
  const svc = createVoiceService({ config: cfg(), fetchImpl });
  assert.equal(await svc.removeParticipant('r1', 'u1'), true);
  assert.equal(await svc.mutePublishedTrack('r1', 'u1', 'TR_x', true), true);
  assert.equal(calls[0].url, 'https://lk.example.com/twirp/livekit.RoomService/RemoveParticipant');
  assert.deepEqual(calls[0].body, { room: 'room-r1', identity: 'u1' });
  assert.equal(calls[1].url, 'https://lk.example.com/twirp/livekit.RoomService/MutePublishedTrack');
  assert.deepEqual(calls[1].body, { room: 'room-r1', identity: 'u1', track_sid: 'TR_x', muted: true });
  assert.ok(calls.every((c) => c.auth.startsWith('Bearer ')));
  assert.equal(await svc.removeParticipant('r1', ''), false);
});

const mk = (id) => ({ id, public_id: '4000' + id, display_name: 'U' + id, photo_url: null, level: 1, role: 'user' });
function world() {
  const users = [mk(1), mk(2), mk(3)]; const store = createMemoryRoomStore(users); const rooms = createRoomService({ store });
  const calls = []; const removed = []; const voice = { ...createVoiceService({ config: cfg() }), setPublish: async (r, id, can) => { calls.push([r, id, can]); return true; }, removeParticipant: async (r, id) => { removed.push([r, id]); return true; } };
  const io = { to: () => ({ emit() {} }) }; let n = 0;
  const hub = createHub({ rooms, store, io, voice, findUserByPublicId: async (p) => users.find((u) => u.public_id === p) || null, timers: { setTimeout: () => ({}), clearTimeout() {} } });
  const connect = (u) => { const h = {}; const s = { id: 's' + ++n, data: { user: u, roomId: null }, join() {}, leave() {}, on(e, f) { h[e] = f; }, emit() {}, disconnect() {} }; hub.onConnection(s); s.call = (e, p) => new Promise((r) => h[e](p, r)); return s; };
  return { users, rooms, hub, voice, calls, removed, connect, handlers: createVoiceHandlers({ voice, hub, rooms }) };
}
test('voice route: must be in the room; only un-muted seat holders may publish', async () => {
  const w = world(); const { room } = await w.rooms.createRoom(w.users[0], { name: 'V' });
  await assert.rejects(w.handlers.join({ user: w.users[1], params: { id: room.public_id } }), (e) => e.code === 'not_in_room');
  const owner = w.connect(w.users[0]), a = w.connect(w.users[1]);
  await owner.call('room:join', { roomId: room.public_id }); await a.call('room:join', { roomId: room.public_id });
  const can = async (u) => decode((await w.handlers.join({ user: u, params: { id: room.public_id } })).body.voice.token).p.video.canPublish;
  assert.equal(await can(w.users[1]), false);                                  // listener
  await owner.call('seat:take', { index: 0 }); assert.equal(await can(w.users[0]), true);   // seated owner
  await w.rooms.setSeatMuted(w.users[0], room, 0, true); assert.equal(await can(w.users[0]), false); // muted seat
  await assert.rejects(w.handlers.join({ user: w.users[1], params: { id: '999999' } }), (e) => e.code === 'room_not_found');
});
test('seat actions push live publish permission to LiveKit', async () => {
  const w = world(); const { room } = await w.rooms.createRoom(w.users[0], { name: 'V' });
  const owner = w.connect(w.users[0]); await owner.call('room:join', { roomId: room.public_id });
  const a = w.connect(w.users[1]); await a.call('room:join', { roomId: room.public_id });
  await w.rooms.setSeatLocked(w.users[0], room, 1, false);
  await a.call('seat:take', { index: 1 }); assert.deepEqual(w.calls.pop(), [room.public_id, '40002', true]);
  await owner.call('seat:mute', { index: 1, muted: true }); assert.deepEqual(w.calls.pop(), [room.public_id, '40002', false]);
  await owner.call('seat:mute', { index: 1, muted: false }); assert.deepEqual(w.calls.pop(), [room.public_id, '40002', true]);
  await owner.call('seat:kick', { index: 1 }); assert.deepEqual(w.calls.pop(), [room.public_id, '40002', false]);
  await a.call('seat:take', { index: 1 }); w.calls.length = 0; await a.call('seat:leave', {}); assert.deepEqual(w.calls.pop(), [room.public_id, '40002', false]);
  await a.call('seat:take', { index: 1 }); w.calls.length = 0; await owner.call('seat:lock', { index: 1, locked: true }); assert.deepEqual(w.calls.pop(), [room.public_id, '40002', false]);
});

test('room kick and room switch remove the old LiveKit participant as well as Socket.IO presence', async () => {
  const w = world(); const { room } = await w.rooms.createRoom(w.users[0], { name: 'V' });
  const { room: second } = await w.rooms.createRoom(w.users[1], { name: 'V2' });
  const owner = w.connect(w.users[0]); const switcher = w.connect(w.users[1]); const kicked = w.connect(w.users[2]);
  await owner.call('room:join', { roomId: room.public_id });
  await switcher.call('room:join', { roomId: room.public_id });
  await kicked.call('room:join', { roomId: room.public_id });
  await owner.call('room:kick', { userId: w.users[2].public_id });
  assert.deepEqual(w.removed, [[room.public_id, w.users[2].public_id]]);
  await switcher.call('room:join', { roomId: second.public_id });
  assert.deepEqual(w.removed[1], [room.public_id, w.users[1].public_id]);
});

test('voice client shows Bengali reconnect/microphone UX and retries LiveKit after network or foreground recovery', () => {
  const fs = require('node:fs');
  const client = fs.readFileSync(require.resolve('../public/js/vox-voice.js'), 'utf8');
  assert.match(client, /সংযোগ পুনঃস্থাপন হচ্ছে/);
  assert.match(client, /মাইক্রোফোন ব্যবহারের অনুমতি/);
  assert.match(client, /recoverVoiceTransport/);
  assert.match(client, /visibilitychange/);
  assert.match(client, /addEventListener\('online', recoverVoiceTransport\)/);
});

test('LiveKit webhook signature binds API issuer, expiry and exact raw request body', () => {
  const now = () => 1_700_000_000_000;
  const secret = 'secret-secret-secret-secret-1234';
  const svc = createVoiceService({ config: cfg(), now });
  const raw = Buffer.from(JSON.stringify({ event: 'participant_left', room: { name: 'room-123' }, participant: { identity: '40005' } }));
  const digest = crypto.createHash('sha256').update(raw).digest('hex');
  const token = (claims) => 'Bearer ' + require('../server/voice/voiceService').signJwt(claims, secret);
  const good = { iss: 'APIkey', nbf: 1_699_999_990, exp: 1_700_000_060, sha256: digest };
  assert.equal(svc.verifyWebhook(token(good), raw).iss, 'APIkey');
  assert.equal(svc.verifyWebhook(token({ ...good, iss: 'other' }), raw), null);
  assert.equal(svc.verifyWebhook(token({ ...good, exp: 1_699_999_999 }), raw), null);
  assert.equal(svc.verifyWebhook(token(good), Buffer.from('tampered')), null);
  assert.equal(svc.verifyWebhook('Bearer malformed', raw), null);
});

test('LiveKit participant-left webhook clears stale speaking indication for that room user', async () => {
  const w = world(); const emitted = [];
  const io = { to: (room) => ({ emit: (event, payload) => emitted.push({ room, event, payload }) }) };
  w.hub.bind(io);
  const ok = await w.hub.handleVoiceWebhook({ event: 'participant_left', room: { name: 'room-123456' }, participant: { identity: '40002' } });
  assert.equal(ok, true);
  assert.ok(emitted.some((x) => x.event === 'voice:speaking' && x.payload.userId === '40002' && x.payload.speaking === false));
  assert.equal(await w.hub.handleVoiceWebhook({ event: 'participant_left', room: { name: 'invalid' }, participant: { identity: '40002' } }), false);
});

test('LiveKit webhook route rejects unsigned requests and accepts a verified webhook payload', async () => {
  const { createVoiceHandlers } = require('../server/routes/voice');
  const now = () => 1_700_000_000_000;
  const voice = createVoiceService({ config: cfg(), now });
  let handled = null;
  const handlers = createVoiceHandlers({ voice, rooms: {}, hub: { handleVoiceWebhook: async (e) => { handled = e; return true; } } });
  const rawBody = Buffer.from(JSON.stringify({ event: 'participant_joined', room: { name: 'room-123456' }, participant: { identity: '40005' } }));
  await assert.rejects(handlers.webhook({ headers: {}, rawBody, body: JSON.parse(rawBody) }), (e) => e.status === 401);
  const digest = crypto.createHash('sha256').update(rawBody).digest('hex');
  const jwt = require('../server/voice/voiceService').signJwt({ iss: 'APIkey', nbf: 1_699_999_990, exp: 1_700_000_060, sha256: digest }, cfg().voice.livekitSecret);
  const result = await handlers.webhook({ headers: { authorization: 'Bearer ' + jwt }, rawBody, body: JSON.parse(rawBody) });
  assert.deepEqual(result.body, { accepted: true });
  assert.equal(handled.event, 'participant_joined');
});
