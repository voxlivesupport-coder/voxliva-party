'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
test('built index.html has the fixed-header / independent-scroll / fixed-bar profile page', () => {
  const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const i = html.indexOf('<section id="v-user"'); assert.ok(i > 0);
  const sec = html.slice(i, html.indexOf('<script', i));
  for (const id of ['vu-head', 'vu-tab', 'vu-scroll', 'vu-bar', 'vu-follow', 'vu-chat', 'vu-fers', 'vu-fing', 'vu-vis', 'vu-bio', 'vu-veh', 'vu-frm', 'vu-med', 'vu-gft', 'vu-av', 'vu-name', 'vu-id', 'vu-level', 'vu-meta', 'vu-room', 'vu-rfollow'])
    assert.ok(sec.includes('id="' + id + '"'), id + ' present');
  assert.ok(sec.indexOf('id="vu-head"') < sec.indexOf('id="vu-scroll"') && sec.indexOf('id="vu-scroll"') < sec.indexOf('id="vu-bar"'), 'header, scroll body, bottom bar in order');
  assert.ok(/#v-user\[style\*="display: block"\][^{]*\{[^}]*overflow:hidden/.test(sec), 'page itself does not scroll');
  assert.ok(/#v-user #vu-scroll\{[^}]*overflow-y:auto/.test(sec), 'body scrolls on its own');
  assert.ok(html.includes('/js/vox-userprofile.js'), 'client script loaded');
});
test('profile API exposes medals, gifts and vehicle read-only', () => {
  const s = fs.readFileSync(path.join(root, 'server/services/profileService.js'), 'utf8');
  assert.ok(/medals: parseMedals\(u\.worn_medals\)/.test(s) && /giftsReceived/.test(s) && /equippedVehicle/.test(s));
  const st = fs.readFileSync(path.join(root, 'server/auth/pgProfileStore.js'), 'utf8');
  assert.ok(/status='completed'/.test(st), 'only completed gifts are counted');
});
