'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
test('public account deletion page identifies VoxLiva and provides an external deletion request path', () => {
  const html = fs.readFileSync(path.join(root, 'public/delete-account.html'), 'utf8');
  assert.match(html, /VoxLiva account deletion/i);
  assert.match(html, /mailto:VoxLivesupport@gmail\.com\?subject=VoxLiva%20Account%20Deletion%20Request/i);
  assert.match(html, /uninstalled the app/i);
  assert.match(html, /ownership/i);
});
test('public privacy policy is a readable HTML page and links to account deletion and support', () => {
  const html = fs.readFileSync(path.join(root, 'public/privacy-policy.html'), 'utf8');
  assert.match(html, /VoxLiva Privacy Policy/);
  assert.match(html, /delete-account\.html/);
  assert.match(html, /mailto:VoxLivesupport@gmail\.com/);
  assert.match(html, /retention/i);
});
test('generated app includes support email and in-app account deletion entry', () => {
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  assert.match(html, /VoxLivesupport@gmail\.com/);
  assert.match(html, /vxDeleteAccountRow/);
  assert.match(html, /delete-account\.html/);
});
