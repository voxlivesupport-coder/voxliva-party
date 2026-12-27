const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createVoiceService } = require('../server/voice/voiceService');

const config = { voice: { livekitUrl: 'wss://x.livekit.cloud', livekitKey: 'APIkey', livekitSecret: 'secret-secret-secret-secret-1234', turnUrls: [] } };
const claims = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
// Same rule as LiveKit's VideoGrant.GetCanPublishSource: an empty list allows all, otherwise an exact lower-case match.
const sfuAllowsMic = (video) => video.canPublish && (!video.canPublishSources.length || video.canPublishSources.includes('microphone'));

test('a seated speaker token is accepted by the SFU for the microphone source', () => {
  const svc = createVoiceService({ config });
  for (const id of ['40001', '40002']) {
    const { token } = svc.joinInfo({ publicRoomId: '123456', user: { public_id: id }, canPublish: true });
    const video = claims(token).video;
    assert.equal(sfuAllowsMic(video), true);
    assert.equal(video.canSubscribe, true);
  }
});

test('a live permission change keeps the microphone-only restriction', async () => {
  const bodies = [];
  const svc = createVoiceService({ config, fetchImpl: async (_u, o) => { bodies.push(JSON.parse(o.body)); return { ok: true }; } });
  await svc.setPublish('123456', '40001', true);
  await svc.setPublish('123456', '40001', false);
  assert.deepEqual(bodies[0].permission.can_publish_sources, ['MICROPHONE']);
  assert.equal(bodies[0].permission.can_subscribe, true);
  assert.deepEqual(bodies[1].permission.can_publish_sources, []);
});

/* ---- client: two phones against a fake SFU that forwards published tracks to the other side ---- */
const code = fs.readFileSync(path.join(__dirname, '..', 'public/js/vox-voice.js'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const events = { TrackSubscribed: 'ts', TrackUnsubscribed: 'tu', Reconnecting: 'rg', Reconnected: 'rd', Disconnected: 'dc', LocalTrackUnpublished: 'ltu', ParticipantPermissionsChanged: 'ppc' };

function phone(sfu) {
  const p = { rooms: [], audio: [], mics: [], listeners: {} };
  class Room {
    constructor() {
      this.handlers = {}; this.state = 'connected'; p.rooms.push(this); sfu.push(this);
      const pubs = new Map();
      this.deliver = (t) => this.handlers.ts({ kind: 'audio', attach: () => ({ from: t, setAttribute() {}, play: async () => {}, remove() {} }) });
      this.localParticipant = {
        trackPublications: pubs, permissions: { canPublish: true }, published: [],
        publishTrack: async (t) => {
          this.localParticipant.published.push(t); pubs.set(t, { track: { mediaStreamTrack: t } });
          for (const other of sfu) if (other !== this) other.deliver(t);
        },
        unpublishTrack: async (t) => { pubs.delete(t); }
      };
    }
    on(e, f) { this.handlers[e] = f; }
    async connect() { for (const other of sfu) if (other !== this) for (const t of other.localParticipant.trackPublications.keys()) this.deliver(t); }
    disconnect() { sfu.splice(sfu.indexOf(this), 1); }
  }
  const mic = () => {
    const ended = [];
    const t = { readyState: 'live', stop() { this.readyState = 'ended'; }, addEventListener: (_e, f) => ended.push(f), interrupt() { this.readyState = 'ended'; ended.forEach((f) => f()); } };
    p.mics.push(t); return { getTracks: () => [t], getAudioTracks: () => [t] };
  };
  const el = () => ({ style: {}, setAttribute() {}, appendChild(a) { if (a && a.from) p.audio.push(a); }, querySelectorAll: () => [], set innerHTML(v) {} });
  const window = { LivekitClient: { Room, RoomEvent: events }, addEventListener: (e, f) => { p.listeners[e] = f; },
    VoxApi: { api: async () => ({ voice: { mode: 'livekit', url: 'wss://x', token: 't', canPublish: true, iceServers: [] } }) } };
  vm.runInNewContext(code, { window, document: { createElement: el, body: el() }, setTimeout, clearTimeout, navigator: { mediaDevices: { getUserMedia: async () => mic() } } });
  p.voice = window.VoxVoice;
  p.join = () => p.voice.sync({ roomId: '1', seated: true, mic: true, listen: true });
  Object.defineProperty(p, 'room', { get: () => p.rooms[p.rooms.length - 1] });
  Object.defineProperty(p, 'sent', { get: () => p.room.localParticipant.published });
  return p;
}
async function pair() {
  const sfu = []; const a = phone(sfu), b = phone(sfu);
  a.join(); await sleep(30); b.join(); await sleep(30);
  return { a, b, end: () => { a.voice.stop(); b.voice.stop(); } };
}

test('audio is published and played in both directions, once each', async () => {
  const { a, b, end } = await pair();
  assert.equal(a.sent.length, 1); assert.equal(b.sent.length, 1);
  assert.deepEqual(b.audio.map((e) => e.from), [a.mics[0]]);   // A -> B
  assert.deepEqual(a.audio.map((e) => e.from), [b.mics[0]]);   // B -> A
  end();
});

test('a microphone ended by the phone is captured and published again', async () => {
  const { a, end } = await pair();
  a.mics[0].interrupt(); await sleep(1100);
  assert.equal(a.mics.length, 2);
  assert.equal(a.sent.at(-1), a.mics[1]);
  assert.equal(a.room.localParticipant.trackPublications.size, 1);
  end();
});

test('a track removed by the server is published again when permission returns', async () => {
  const { a, end } = await pair();
  const lp = a.room.localParticipant, pub = [...lp.trackPublications.values()][0];
  lp.trackPublications.clear(); a.room.handlers.ltu(pub);
  lp.permissions = { canPublish: true }; a.room.handlers.ppc(null, lp); await sleep(30);
  assert.equal(a.sent.length, 2);
  assert.equal(lp.trackPublications.size, 1);
  end();
});

test('after a reconnect only a lost publication is published again', async () => {
  const { a, end } = await pair();
  a.room.handlers.rd(); await sleep(30);
  assert.equal(a.sent.length, 1);
  a.room.localParticipant.trackPublications.clear(); a.room.handlers.rd(); await sleep(30);
  assert.equal(a.sent.length, 2);
  end();
});

test('returning to the app retries a publish that had failed', async () => {
  const { a, end } = await pair();
  const lp = a.room.localParticipant, ok = lp.publishTrack;
  a.voice.sync({ roomId: '1', seated: true, mic: false, listen: true }); await sleep(10);
  lp.publishTrack = async () => { throw new Error('publication of local track timed out, no response from server'); };
  a.voice.sync({ roomId: '1', seated: true, mic: true, listen: true }); await sleep(30);
  lp.publishTrack = ok; a.listeners.online(); await sleep(30);
  assert.equal(lp.trackPublications.size, 1);
  end();
});

test('a late event from a replaced room attaches no audio element', async () => {
  const sfu = []; const a = phone(sfu); a.join(); await sleep(30);
  const old = a.room; a.voice.stop();
  old.handlers.ts({ kind: 'audio', attach: () => assert.fail('stale room attached audio') });
});
