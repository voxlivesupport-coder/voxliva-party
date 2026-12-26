'use strict';
// Real WebRTC between two headless Chromium pages (fake microphone). Signalling/roster are relayed by this script,
// mimicking the server's `voice:roster` / `voice:signal` events. Verifies RTP audio actually flows speaker -> listener.
const fs = require('fs'); const path = require('path');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/npm-tools/node_modules/playwright')); }
const VOICE = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'vox-voice.js'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const ok = (c, n) => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n); } };

const HTML = (id) => `<!doctype html><meta charset=utf8><body><script>
window.__h = {};
window.VoxApi = { api: function () { return Promise.resolve({ voice: { mode: 'mesh', canPublish: true, iceServers: [], maxSpeakers: 10, maxPeers: 30 } }); } };
window.VoxRoom = { emit: function (e, p) { return window.__emit(e, p || {}); }, on: function (e, f) { (window.__h[e] = window.__h[e] || []).push(f); return Promise.resolve(); } };
window.__deliver = function (e, d) { (window.__h[e] || []).forEach(function (f) { f(d); }); };
</script><script>${VOICE}</script>`;

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ permissions: ['microphone'] });
  const users = { '100': { page: await ctx.newPage() }, '200': { page: await ctx.newPage() } };
  let speakers = ['100'];
  const members = ['100', '200'];
  const sigLog = [];
  for (const id of Object.keys(users)) {
    const pg = users[id].page;
    await pg.route('http://localhost/**', (r) => r.fulfill({ contentType: 'text/html', body: HTML(id) }));
    await pg.exposeFunction('__emit', async (evt, payload) => {
      if (evt === 'voice:roster') return { ok: true, me: id, speakers, members };
      if (evt === 'voice:signal') {
        const to = users[payload.to]; if (!to) throw new Error('peer not in room');
        sigLog.push(evt); await to.page.evaluate(([from, data]) => window.__deliver('voice:signal', { from, roomId: 'R1', data }), [id, payload.data]); return {};
      }
      return {};
    });
    await pg.goto('http://localhost/');
  }
  const ping = () => Promise.all(Object.values(users).map((u) => u.page.evaluate(() => window.__deliver('voice:roster-changed', {}))));
  // A (100) sits on an un-muted seat with the mic on; B (200) only listens.
  await users['200'].page.evaluate(() => window.VoxVoice.sync({ roomId: 'R1', seated: false, mic: false, listen: true }));
  await users['100'].page.evaluate(() => window.VoxVoice.sync({ roomId: 'R1', seated: true, mic: true, listen: true }));
  await sleep(4000);
  const stat = (pg) => pg.evaluate(async () => {
    const a = document.querySelector('audio[data-vox-remote-audio]'); const out = { audio: !!a, muted: a ? a.muted : null, live: a && a.srcObject ? a.srcObject.getAudioTracks().some((t) => t.readyState === 'live') : false, bytes: 0, sent: 0 };
    return out;
  });
  const bytes = (pg) => pg.evaluate(async () => { let rx = 0, tx = 0; for (const t of (window.__pcs || [])) { /* unused */ } return { rx, tx }; });
  // collect inbound bytes through RTCPeerConnection stats: wrap via getStats of the audio element's connection is not exposed, so use performance of the pc list
  const rx = await users['200'].page.evaluate(async () => {
    const a = document.querySelector('audio[data-vox-remote-audio]'); if (!a || !a.srcObject) return -1;
    return a.srcObject.getAudioTracks().length;
  });
  const s200 = await stat(users['200'].page), s100 = await stat(users['100'].page);
  ok(sigLog.length >= 3, 'signalling offer/answer/candidates relayed (' + sigLog.length + ')');
  ok(s200.audio && s200.live, 'listener received a live remote audio track from the speaker');
  ok(s200.muted === false, 'listener plays the speaker (not muted)');
  ok(rx === 1, 'exactly one remote track on the listener');
  ok(!s100.audio || s100.muted === true, 'speaker never plays a listener (not on the speaker list)');
  // prove RTP bytes flow: read stats through a fresh getStats on the audio element is impossible, so measure via WebAudio level
  const level = await users['200'].page.evaluate(async () => {
    const a = document.querySelector('audio[data-vox-remote-audio]'); const ac = new AudioContext(); await ac.resume();
    const src = ac.createMediaStreamSource(a.srcObject); const an = ac.createAnalyser(); an.fftSize = 512; src.connect(an);
    const buf = new Float32Array(an.fftSize); let peak = 0; const t0 = performance.now();
    while (performance.now() - t0 < 2500) { an.getFloatTimeDomainData(buf); for (const v of buf) peak = Math.max(peak, Math.abs(v)); await new Promise((r) => setTimeout(r, 50)); }
    return peak;
  });
  ok(level > 0.01, 'real audio samples arrive at the listener (peak ' + level.toFixed(3) + ')');
  // Server mutes the speaker's seat -> roster no longer lists them -> listener must stop playing them.
  speakers = []; await ping(); await sleep(800);
  const afterMute = await stat(users['200'].page);
  ok(!afterMute.audio || afterMute.muted === true, 'when the seat is muted/vacated the listener no longer plays that peer (link closed)');
  speakers = ['100']; await ping(); await sleep(800);
  ok((await stat(users['200'].page)).muted === false, 'speaker audible again after un-mute');
  // Leaving the room tears everything down.
  await users['200'].page.evaluate(() => window.VoxVoice.stop()); await sleep(300);
  ok((await users['200'].page.evaluate(() => document.querySelectorAll('audio').length)) === 0, 'stop() removes all audio elements');
  await browser.close();
  console.log(`\nmesh voice e2e: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
