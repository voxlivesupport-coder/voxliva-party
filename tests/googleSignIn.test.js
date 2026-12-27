'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('Google sign-in client uses native Capacitor auth on Android and sends its Firebase ID token to the same backend', () => {
  const src = fs.readFileSync(path.join(root, 'frontend/googleSignIn.client.js'), 'utf8');
  assert.match(src, /isNativePlatform\(\)/);
  assert.match(src, /FirebaseAuthentication/);
  assert.match(src, /signInWithGoogle\(\)/);
  assert.match(src, /getIdToken\(\{forceRefresh:true\}\)/);
  assert.doesNotMatch(src, /=result&&result\.credential/, 'the Google OAuth token is never sent as a Firebase ID token');
  assert.match(src, /VoxApi\.firebaseLogin\(idToken/);
  assert.doesNotMatch(src, /AIzaSy[A-Za-z0-9_-]{20,}/);
});

test('Firebase public web config is server-provided and native provider is enabled in Capacitor config', () => {
  const client = fs.readFileSync(path.join(root, 'frontend/googleSignIn.client.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'server/app.js'), 'utf8');
  const cap = JSON.parse(fs.readFileSync(path.join(root, 'android-app/capacitor.config.json'), 'utf8'));
  assert.match(client, /fetch\('\/api\/config\/firebase'/);
  assert.match(app, /\/api\/config\/firebase/);
  assert.deepEqual(cap.plugins.FirebaseAuthentication.providers, ['google.com']);
});
