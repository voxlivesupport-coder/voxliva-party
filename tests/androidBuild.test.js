'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('Android wrapper prepares Capacitor project, preserves VoxLiva icons and excludes credentials from source', () => {
  const prepare = fs.readFileSync(path.join(root, 'android-app/prepare-android.sh'), 'utf8');
  const config = JSON.parse(fs.readFileSync(path.join(root, 'android-app/capacitor.config.json'), 'utf8'));
  assert.match(prepare, /npx cap add android/);
  assert.match(prepare, /npx cap sync android/);
  assert.match(prepare, /android-icons\/res/);
  assert.match(prepare, /GOOGLE_SERVICES_JSON_B64/);
  assert.equal(config.appId, 'com.voxliva.app');
  assert.deepEqual(config.plugins.FirebaseAuthentication.providers, ['google.com']);
  assert.doesNotMatch(prepare, /AIzaSy[A-Za-z0-9_-]{20,}|BEGIN PRIVATE KEY/);
});

test('Android CI builds a debug APK and conditionally builds signed APK/AAB outputs', () => {
  const yml = fs.readFileSync(path.join(root, '.github/workflows/android-build.yml'), 'utf8');
  assert.match(yml, /^  android-build:/m);
  assert.match(yml, /workflow_dispatch:/);
  assert.match(yml, /android-release-hardening/);
  assert.match(yml, /KEYSTORE_BASE64/);
  assert.match(yml, /assembleDebug/);
  assert.match(yml, /assembleRelease/);
  assert.match(yml, /bundleRelease/);
  assert.match(yml, /if: steps\.signing\.outputs\.available == 'true'/);
  assert.match(yml, /name: voxliva-release-aab/);
  for (const secret of ['KEYSTORE_BASE64', 'KEYSTORE_PASSWORD', 'KEY_ALIAS', 'KEY_PASSWORD', 'APP_SERVER_URL']) {
    assert.match(yml, new RegExp(secret));
  }
  assert.match(yml, /missing_secrets\+=\(APP_SERVER_URL\)/);
  assert.match(yml, /npm test/);
});
