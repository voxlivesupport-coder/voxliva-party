'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const voice = fs.readFileSync(path.join(root, 'public/js/vox-voice.js'), 'utf8');
const bridge = fs.readFileSync(path.join(root, 'frontend/room-bridge.inc.js'), 'utf8');

test('equipped-frame effect is derived from the server-fed active-frame map for the signed-in public ID', () => {
  assert.match(bridge, /fs\.byId\[rtMyId\(\)\]/);
  assert.match(bridge, /frameFx: frameFx/);
});

test('voice effect is processed in the shared outgoing audio bus, not only in local playback', () => {
  assert.match(voice, /function connectFrameEffect/);
  assert.match(voice, /delay\.delayTime\.value = 0\.19/);
  assert.match(voice, /function buildProcessedMix/);
  assert.match(voice, /connectFrameEffect\(ctx, bus, dest, nodes, enabled\)/);
});

test('both LiveKit and mesh sender pipelines pass microphone and room music through the same frame-effect mixer', () => {
  assert.match(voice, /buildProcessedMix\(ctx, track, wantMusic \? musicStream : null, st\.frameFx\)/);
  assert.match(voice, /buildProcessedMix\(ctx, micTrack, music, st\.frameFx\)/);
  assert.match(voice, /if \(musicOn \|\| \(st\.frameFx && micTrack\)\) return mixTrack\(micTrack\)/);
});

test('frame effect state changes rebuild the mesh sender and resync LiveKit publishing', () => {
  assert.match(voice, /changedFx = st\.frameFx !== !!s\.frameFx/);
  assert.match(voice, /meshApply\(changedSeat \|\| changedFx\)/);
  assert.match(voice, /if \(changedFx\) \{ apply\(\); return; \}/);
});
