const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code = fs.readFileSync(path.join(__dirname, '..', 'public/js/vox-voice.js'), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 30));

function harness() {
  const rooms = [];
  class Room {
    constructor(opts) {
      this.opts = opts; this.handlers = {}; this.published = []; this.state = 'connected'; this.connectArgs = null; rooms.push(this);
      this.localParticipant = { publishTrack: async (t) => { this.published.push(t); }, unpublishTrack: async () => {} };
    }
    on(e, f) { this.handlers[e] = f; }
    async connect(...a) { this.connectArgs = a; }
    disconnect() {}
  }
  const events = { TrackSubscribed: 'ts', TrackUnsubscribed: 'tu', Reconnecting: 'rg', Reconnected: 'rd', Disconnected: 'dc' };
  const track = () => ({ readyState: 'live', stop() { this.readyState = 'ended'; } });
  const window = { LivekitClient: { Room, RoomEvent: events },
    VoxApi: { api: async () => ({ voice: { mode: 'livekit', url: 'wss://x', token: 't', canPublish: true, iceServers: [] } }) } };
  const el = () => ({ style: {}, setAttribute() {}, appendChild() {}, querySelectorAll: () => [], set innerHTML(v) {} });
  vm.runInNewContext(code, { window, document: { createElement: el, body: el() }, setTimeout, clearTimeout,
    navigator: { mediaDevices: { getUserMedia: async () => { const t = track(); return { getTracks: () => [t], getAudioTracks: () => [t] }; } } } });
  return { rooms, voice: window.VoxVoice };
}
const seat = (roomId) => ({ roomId, seated: true, mic: true, listen: true });

test('the microphone is published again after LiveKit disconnects and reconnects', async () => {
  const { rooms, voice } = harness();
  voice.sync(seat('1')); await tick();
  assert.equal(rooms[0].published.length, 1);
  rooms[0].handlers.dc(); await new Promise((r) => setTimeout(r, 1200));
  assert.equal(rooms.length, 2);
  assert.equal(rooms[1].published.length, 1);
  voice.stop();
});

test('an empty iceServers list does not override LiveKit Cloud servers', async () => {
  const { rooms, voice } = harness();
  voice.sync(seat('1')); await tick();
  assert.equal(rooms[0].opts.rtcConfig, undefined);
  assert.equal(rooms[0].connectArgs[2], undefined);
  voice.stop();
});
