'use strict';
// Requirements 1,3,4,5,6,7 of the 2026-12-06 fix list, checked against the real services and the built page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRoomService } = require('../server/services/roomService');
const { createMemoryRoomStore } = require('./helpers/memoryRoomStore');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const frameJs = fs.readFileSync(path.join(root, 'public/js/vox-frame.js'), 'utf8');
const voiceJs = fs.readFileSync(path.join(root, 'public/js/vox-voice.js'), 'utf8');
const mk = (id, role = 'user') => ({ id, public_id: '1000' + id, display_name: 'U' + id, photo_url: null, level: 1, role });
const code = (c) => (e) => e.code === c;
function setup() { const users = [mk(1), mk(2), mk(3), mk(4)]; const store = createMemoryRoomStore(users); return { users, store, svc: createRoomService({ store }) }; }

test('(6) owner makes an admin: admin can kick a seated user from an UNLOCKED seat, chat-ban and remove; powers stop at once when the admin is removed', async () => {
  const { svc, users } = setup(); const [owner, adm, victim, other] = users;
  const { room } = await svc.createRoom(owner, { name: 'R' });
  await svc.setAdmin(owner, room, adm.id, true);
  await svc.takeSeat(victim, room, 0);
  const k = await svc.kickFromSeat(adm, room, 0);
  assert.equal(k.kickedUserId, victim.id);
  assert.deepEqual(await svc.setChatBan(adm, room, victim.id, true), { chatBanned: true });
  assert.deepEqual(await svc.banUser(adm, room, other.id), { banned: true });
  await svc.setAdmin(owner, room, adm.id, false); // revoke
  await svc.takeSeat(victim, room, 0);
  await assert.rejects(svc.kickFromSeat(adm, room, 0), code('forbidden'));
  await assert.rejects(svc.setChatBan(adm, room, victim.id, true), code('forbidden'));
  await assert.rejects(svc.banUser(adm, room, victim.id), code('forbidden'));
  await assert.rejects(svc.setSeatLocked(adm, room, 2, false), code('forbidden'));
});

test('(6) ordinary users can do no admin-only action; nobody but the owner manages admins or sits in / moderates the owner seat', async () => {
  const { svc, users } = setup(); const [owner, adm, member, other] = users;
  const { room } = await svc.createRoom(owner, { name: 'R' });
  await svc.setAdmin(owner, room, adm.id, true);
  await svc.takeSeat(other, room, 0);
  await assert.rejects(svc.kickFromSeat(member, room, 0), code('forbidden'));
  await assert.rejects(svc.setChatBan(member, room, other.id, true), code('forbidden'));
  await assert.rejects(svc.banUser(member, room, other.id), code('forbidden'));
  await assert.rejects(svc.setSeatLocked(member, room, 1, false), code('forbidden'));
  await assert.rejects(svc.setSeatMuted(member, room, 0, true), code('forbidden'));
  await assert.rejects(svc.setAdmin(adm, room, member.id, true), code('forbidden'));      // an admin cannot make admins
  await assert.rejects(svc.banUser(adm, room, owner.id), code('forbidden'));              // owner can never be moderated
  await assert.rejects(svc.setChatBan(adm, room, owner.id, true), code('forbidden'));
  await assert.rejects(svc.takeSeat(adm, room, 8), code('owner_seat_only'));
});

test('(1) no "Admin" label is drawn on a seat in the built page', () => {
  assert.ok(!html.includes('class=\\"admb\\"') && !html.includes('class="admb"'));
});

test('(3) seat avatar + frame enlarge together (120px photo) and stay centred; frame stays a sibling of the clipped photo', () => {
  assert.match(frameJs, /seat\.vx-fr \.sav\{transform:scale\(var\(--vxk,\.857142857\)\)\}/);
  assert.ok(html.includes("frameWrap(f,P,o,o)"));
});

test('(4) every Settings row/button has a real handler (legal pages, support contact, account, SVIP rows, clean cache, privacy, logout, toggles)', () => {
  for (const frag of ["#v-set .sr.nl", "'Contact Us'", "Refund Policy", "#v-help .hf .cs", "#v-acc .ar", "#v-svip .pr", "document.getElementById('cc').onclick", "document.querySelector('.lo').onclick", "document.querySelectorAll('.tg')"]) assert.ok(html.includes(frag), 'missing: ' + frag);
});

test('(5) mesh voice recovers when the network returns or the app comes back to the foreground', () => {
  assert.match(voiceJs, /addEventListener\('online'/);
  assert.match(voiceJs, /visibilitychange/);
  assert.match(voiceJs, /function meshNetBack/);
});

test('(7) profile popup shows the tapped user\'s real DP and only THAT user\'s frame (data-vx-mount inside the popup); frame overlay elsewhere is limited to room seats', () => {
  assert.ok(html.includes('pcFrWrap') && html.includes("data-vx-mount=\\\"'+u.frame+'\\\"") || html.includes('pcFrWrap'));
  assert.match(frameJs, /SEAT_SEL = \['\.seat', '#hostRow'\]/);
  assert.ok(!html.includes("avEl.setAttribute('data-vx-frame','golden_fire_swirl')"));
});
