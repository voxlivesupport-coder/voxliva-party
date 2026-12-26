'use strict';
// SVIP live tags + English Seller Center + ID Ban page. Static/structural checks (no PostgreSQL, no browser in the build sandbox).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const BN = /[\u0980-\u09FF]/;

test('Seller Center (client + service + routes) contains no Bengali text at all', () => {
  for (const f of ['public/js/vox-seller.js', 'server/seller/sellerService.js', 'server/routes/seller.js', 'server/seller/pgSellerStore.js', 'server/seller/sellerPerks.js']) assert.ok(!BN.test(read(f)), f + ' still has Bengali');
});

test('room client carries a validated SVIP payload and paints badge + coloured/animated name on every seat', () => {
  const b = read('frontend/room-bridge.inc.js');
  assert.ok(/sip: rtSip\(u\.sip\)/.test(b));
  assert.ok(b.includes("/^#[0-9a-f]{6}$/i") && b.includes("/^\\/assets\\/sip-badges\\/sip-[1-8]\\.png$/"), 'badge path + colour must be validated');
  assert.ok(/onSipLevelUp: function/.test(b) && /rtSipCelebrate/.test(b));
  const html = read('public/index.html');
  assert.ok(html.includes('vxSipName(s.user,s.user.name||S.hostName)'));
  assert.ok(!html.includes("vxSipBadge(s.user.sip,"), 'owner request: no badge under the seat, it is on the profile card');
  assert.ok(read('public/js/vox-room.js').includes("s.on('sip:levelup'"));
});

test('server pushes a live SVIP level-up to the room (and to the user outside a room) and member cards carry SIP data', () => {
  const hub = read('server/sockets/hub.js');
  assert.ok(hub.includes("emitRoom(pid, 'sip:levelup'") && hub.includes("emit('sip:levelup'"));
  assert.ok(/async userUpdated\(userId, change = null\)/.test(hub));
  assert.ok(read('server/app.js').includes('hub.userUpdated(userId, change)'));
  assert.ok(/sip_tag_name/.test(read('server/auth/pgProfileStore.js')), 'findByPublicId must join the SIP tag');
  const svc = read('server/sip/sipService.js');
  assert.ok(svc.includes('onChanged(userId, result)') && svc.includes('previousLevel'));
});

test('SIP tags are named SVIP (migration only renames untouched defaults)', () => {
  const m = read('database/migrations/032_svip_tag_names.sql');
  assert.ok(/tag_name = 'SIP ' \|\| level/.test(m) && /'SVIP ' \|\| level/.test(m));
});

test('admin panel: ID Ban Management is a real page wired to the real ban/unban action', () => {
  const html = read('public/admin.html');
  assert.ok(/pages\.idban=idBanPage/.test(html) && /pages\.dpban=dpBanPage/.test(html));
  assert.ok(html.includes("action:'ban'") && html.includes("status=banned"));
  assert.ok(/REAL=\{idban:\['Banned IDs'\]/.test(html));
});
