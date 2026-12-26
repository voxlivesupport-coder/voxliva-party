'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('login: "Continue with Google" opens the VoxLiva account card, which starts the Google popup (no fake accounts in the app)', () => {
  const client = read('frontend/googleSignIn.client.js');
  const card = read('frontend/googleCardPatches.js');
  assert.match(client, /\$\('#vx-gbtn'\)\.onclick=function\(\)\{if\(!googleBusy\)vxGoogleCard\(true\)\}/);
  assert.match(client, /b\.onclick=startGoogleLogin/);
  assert.match(client, /signInWithPopup\(provider\)/);
  assert.match(client, /prompt:'select_account'/);
  assert.match(card, /Choose an account/);
  assert.match(card, /to continue to VoxLiva/);
  assert.doesNotMatch(card + client, /@gmail\.com/i, 'no e-mail address from the reference picture may be copied into the app');
});

test('built index.html contains the card exactly once and the Google handler is wired', () => {
  const html = read('public/index.html');
  assert.equal(html.split('id="vx-gcard"').length - 1, 1);
  assert.equal(html.split('function startGoogleLogin').length - 1, 1);
});

test('voice: blocked audio is unlocked from taps inside the room iframe, and failures are no longer silent', () => {
  const v = read('public/js/vox-voice.js');
  assert.match(v, /function bindUnlock\(\)/);
  assert.match(v, /querySelectorAll\('iframe'\)/);
  assert.match(v, /w\.VoxVoice\.resume = resumeAudio/);
  assert.match(v, /restartIce/);
  assert.match(v, /ভয়েস সংযোগ হচ্ছে না/);
  assert.match(v, /seat was un-muted after the token was issued/);
});
