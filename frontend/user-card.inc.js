/* ---------- Room user card (tap on a seat): other user / my own seat ----------
   Layout follows the supplied reference: avatar + frame overlapping the top of the white sheet, name (+ gender), level + role pill,
   "Id | N Followers", quick actions, moderation grid (only for the owner / admins), bottom bar "Follow | Send Gifts".
   All data and actions go through the server (rpFetch / rpFollowToggle / __rt.*). No CP section. */
function vxRoleOf(u) {
  var id = String(u && (u.pid || u.id) || ''), role = (u && u.role) || 'member';
  try {
    if (RT.owner && String(RT.owner.id) === id) return 'owner';
    (RT.mem || []).forEach(function (m) { if (m.id === id && m.role) role = m.role; });
  } catch (e) { /* keep the seat's own role */ }
  return role === 'owner' || role === 'admin' ? role : 'member';
}
function vxFrameOf(u) {
  var VF = window.VoxFrame || (parent && parent.VoxFrame), id = u && u.frame, pid = String(u && (u.pid || u.id) || '');
  try { if (!id && VF && VF._store && VF._store.byId) id = VF._store.byId[pid] || null; } catch (e) { id = null; }
  return id && VF && VF.FRAMES && VF.FRAMES[id] ? { id: id, fr: VF.FRAMES[id] } : null;
}
function vxCardAvatar(u, d) {
  var ph = rpPhotoOk(u.photo), f = vxFrameOf(u), fr = f && f.fr;
  var core = '<div style="width:' + d + 'px;height:' + d + 'px;border-radius:50%;overflow:hidden;border:6px solid #fff;box-shadow:0 4px 20px rgba(0,0,0,.2);box-sizing:border-box;background:' + (u.color || '#7a6cc8') + '">' +
    (ph ? '<img src="' + esc(ph) + '" alt="" style="width:100%;height:100%;object-fit:cover;display:block">' :
      '<div class="gav" style="background:' + (u.color || '#7a6cc8') + ';font-size:' + Math.round(d * 0.5) + 'px">' + esc(String(u.name || '?').charAt(0)) + '</div>') + '</div>';
  if (!fr) return { html: core, below: d / 2 };
  var F = d * fr.size, x = d / 2 - F * fr.cx, y = d / 2 - F * fr.cy;
  return { html: core + '<div data-vx-mount="' + esc(f.id) + '" style="position:absolute;left:' + x + 'px;top:' + y + 'px;width:' + F + 'px;height:' + F + 'px;max-width:none;pointer-events:none;z-index:6"></div>',
    below: Math.max(d / 2, F * (1 - fr.cy) * 0.78) };
}
var VXI = {
  prof: '<svg width="96" height="96" viewBox="0 0 90 90"><circle cx="45" cy="30" r="20" fill="#a56cf0"/><rect x="8" y="58" width="74" height="26" rx="13" fill="#a56cf0"/></svg>',
  chat: '<svg width="96" height="96" viewBox="0 0 90 90"><ellipse cx="45" cy="42" rx="40" ry="34" fill="#2ccf70"/><path d="M60 66l22 14-6-24z" fill="#2ccf70"/><circle cx="29" cy="42" r="5" fill="#fff"/><circle cx="45" cy="42" r="5" fill="#fff"/><circle cx="61" cy="42" r="5" fill="#fff"/></svg>',
  at: '<svg width="96" height="96" viewBox="0 0 90 90"><text x="45" y="70" text-anchor="middle" font-size="92" font-weight="800" fill="#3a8ff0">@</text></svg>',
  seat: '<svg width="96" height="96" viewBox="0 0 90 90"><rect x="12" y="14" width="52" height="40" rx="10" fill="#f5b400"/><path d="M52 62h26M68 52l10 10-10 10" stroke="#f08a00" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};
// modIcon(k): the grey icons that already ship with the original popup (PCI table)
function vxIcon(k) { try { return '<img src="' + PCI[k] + '" style="width:96px;height:96px;object-fit:contain;display:block;margin:0 auto">'; } catch (e) { return ''; } }
var vxWho = null;   // set for one call: show this person instead of whoever is on the top seat
function vxCard(i, isTop) {
  var s = isTop ? { user: vxWho || RT.throne, muted: false } : S.seats[i];
  if (!s || !s.user) return;
  var u = s.user, me = rpIsMe(u), role = vxRoleOf(u), myRole = RT.role, mod = RT.canMod();
  var targetIsOwner = role === 'owner', canAct = !me && mod && !targetIsOwner && !(myRole === 'admin' && role === 'admin');
  var av = vxCardAvatar(u, 230);
  var pill = { owner: ['Owner', '#ff6b6b'], admin: ['Admin', '#1fb85a'], member: ['Member', '#7b3ff2'] }[role];
  var ov = document.createElement('div');
  ov.style.cssText = 'position:absolute;inset:0;z-index:110;background:rgba(0,0,0,.45)';
  function act(id, ic, label) { return '<div id="' + id + '" style="text-align:center;cursor:pointer;padding:18px 0 6px;min-width:0"><div style="height:96px">' + ic + '</div><div style="font-size:38px;color:#222;margin-top:12px;white-space:nowrap">' + label + '</div></div>'; }
  var quick = act('vcPf', VXI.prof, 'Profile') + (me ? '' : act('vcCh', VXI.chat, 'Chat')) + act('vcMn', VXI.at, 'Mention');
  var grid = '';
  if (canAct) {
    var g = [['vcBan', vxIcon('ban'), 'Ban Chat'], ['vcKick', vxIcon('kick'), 'Kick (1 hour)'], ['vcBlock', vxIcon('ban'), 'Block']];
    if (!isTop) g.push(['vcMute', vxIcon('mute'), s.muted ? 'Unmute Voice' : 'Mute Voice'], ['vcRm', vxIcon('kick'), 'Remove Mic']);
    if (myRole === 'owner') g.push(['vcAd', vxIcon('adm'), role === 'admin' ? 'Remove Admin' : 'Set Admin']);
    var cols = g.length <= 4 ? 2 : 3;
    grid = '<div style="border-top:2px solid #eee;margin:18px 60px 0"></div><div style="display:grid;grid-template-columns:repeat(' + cols + ',1fr);padding:6px 60px 0">' +
      g.map(function (x) { return act(x[0], x[1], x[2]); }).join('') + '</div>';
  }
  var bottom = me
    ? '<div style="display:flex;gap:40px;padding:34px 70px 0">' +
        '<div id="vcPf2" style="flex:1;text-align:center;font-size:48px;font-weight:700;line-height:116px;border-radius:58px;border:4px solid #1ecb97;color:#1ecb97;cursor:pointer">Profile</div>' +
        '<div id="vcLeave" style="flex:1;text-align:center;font-size:48px;font-weight:700;line-height:124px;border-radius:62px;background:#1ecb97;color:#fff;cursor:pointer">' + 'Leave the seat' + '</div></div><div id="vcGift" style="margin:30px 70px 0;text-align:center;font-size:48px;font-weight:700;line-height:124px;border-radius:62px;background:#1ecb97;color:#fff;cursor:pointer">Gift myself</div>'
    : '<div style="display:flex;gap:40px;padding:34px 70px 0"><div id="vcFol" style="flex:1;text-align:center;font-size:50px;font-weight:700;line-height:116px;border-radius:58px;cursor:pointer;box-sizing:border-box;border:4px solid #1ecb97;color:#1ecb97">Follow</div>' +
      (isTop ? '' : '<div id="vcGift" style="flex:1;text-align:center;font-size:50px;font-weight:700;line-height:124px;border-radius:62px;background:#1ecb97;color:#fff;cursor:pointer">Send Gifts</div>') + '</div>';
  var gd = rpGender(u);
  var extra = (function () { try { var b = rkPill(u, 90) + (u.badges || []).map(function (x) { return '<img src="' + esc(x) + '" style="width:88px;height:88px;object-fit:contain">'; }).join(''); return b ? '<div style="display:flex;justify-content:center;flex-wrap:wrap;gap:14px;margin-top:22px">' + b + '</div>' : ''; } catch (e) { return ''; } })();
  ov.innerHTML = '<div id="vcBox" style="position:absolute;left:0;right:0;bottom:0;background:#fff;color:#222;border-radius:56px 56px 0 0;text-align:center;padding:0 0 70px;box-sizing:border-box">' +
    '<div style="position:relative;height:' + Math.round(av.below + 10) + 'px"><div style="position:absolute;left:50%;top:-' + 22 + 'px;width:230px;height:230px;margin-left:-115px;margin-top:-' + 115 + 'px">' + av.html + '</div></div>' +
    '<div style="display:flex;justify-content:center;align-items:center;gap:18px;margin-top:20px"><span id="vcNm" style="font-size:54px;font-weight:800;max-width:700px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(u.name) + '</span>' +
    '<span id="vcGd" style="' + (gd.show ? '' : 'display:none;') + 'width:62px;height:62px;border-radius:50%;background:' + gd.bg + ';color:#fff;font-size:40px;line-height:62px">' + gd.sym + '</span></div>' +
    '<div id="vcTags" style="display:flex;justify-content:center;align-items:center;flex-wrap:wrap;gap:16px;margin:22px 30px 0"></div>' + extra +
    '<div style="font-size:38px;color:#999;margin:30px 0 8px">Id: ' + esc(u.pid) + '&emsp;|&emsp;<span id="vcFolN">' + (u.fol == null ? '\u2013' : u.fol) + ' Followers</span></div>' +
    '<div style="display:flex;justify-content:space-around;padding:18px 40px 0">' + quick + '</div>' + grid + bottom + '</div>';
  $('#wrap').appendChild(ov);
  var q = function (id) { return ov.querySelector(id); }, close = function () { ov.remove(); };
  ov.onclick = function (e) { if (e.target === ov) close(); };
  var tagSig = null;
  // One tidy row, every badge 68 high: SVIP, level, Seller / Admin tag, room role. Redrawn only when something changed (keeps the animation running).
  function paintTags() {
    var box = q('#vcTags'); if (!box) return;
    var VT = window.VoxTags, sip = u.sip, lv = lvPill(u, 68), tags = VT ? VT.html(u.tags, 68, 3) : '';
    var sb = sip && sip.badgeAsset ? '<img alt="SVIP" src="' + esc(sip.badgeAsset) + '" style="height:68px;width:auto;max-width:210px;object-fit:contain">' : '';
    var sig = sb + lv + tags; if (sig === tagSig) return; tagSig = sig;
    box.innerHTML = sb + lv + tags + '<span style="font-size:34px;font-weight:700;color:#fff;height:58px;line-height:58px;padding:0 26px;border-radius:29px;background:' + pill[1] + '">' + pill[0] + '</span>';
    if (VT) VT.scan();
  }
  function paint() {
    paintTags();
    var n = q('#vcFolN'); if (n) n.textContent = (u.fol == null ? '\u2013' : u.fol) + ' Followers';
    var g2 = rpGender(u), gb = q('#vcGd'); if (gb) { gb.style.display = g2.show ? '' : 'none'; gb.style.background = g2.bg; gb.textContent = g2.sym; }
    var nm = q('#vcNm'); if (nm) nm.textContent = u.name;
    var b = q('#vcFol'); if (!b) return; var on = !!u.isFol;
    b.textContent = on ? 'Following' : 'Follow'; b.style.background = on ? '#f1f1f1' : '#fff'; b.style.color = on ? '#999' : '#1ecb97'; b.style.borderColor = on ? '#f1f1f1' : '#1ecb97';
  }
  paint();
  var refresh = function () { rpFetch(u, true).then(function () { if (ov.isConnected) paint(); }).catch(function () { /* keeps what is shown */ }); };
  refresh(); rpWatch(u.pid); rpRegister(ov, refresh);
  var openProf = function () { close(); setTimeout(function () { openProfileUser(u); }, 50); };
  q('#vcPf').onclick = openProf; if (q('#vcPf2')) q('#vcPf2').onclick = openProf;
  if (q('#vcCh')) q('#vcCh').onclick = function () { close(); setTimeout(function () { openUserChat(u); }, 50); };
  q('#vcMn').onclick = function () { close(); var b = $('#inputBar'); b.classList.add('open'); $('#msgIn').value = '@' + u.name + ' '; setTimeout(function () { $('#msgIn').focus(); }, 50); };
  if (q('#vcFol')) q('#vcFol').onclick = function () { rpFollowToggle(u, paint); };
  if (q('#vcGift')) q('#vcGift').onclick = function () { close(); setTimeout(function () { giftSheet({ sel: 0, qty: 1, to: isTop ? -1 : i, tab: 'gifts', qo: false }); }, 50); };
  if (q('#vcLeave')) q('#vcLeave').onclick = function () { close(); if (RT.ready) RT.leaveSeat(); else leaveSeat(); };
  if (q('#vcBan')) q('#vcBan').onclick = function () { RT.chatBan(String(u.pid)); close(); };
  if (q('#vcKick')) q('#vcKick').onclick = function () { RT.kickUser(String(u.pid)); close(); };
  if (q('#vcBlock')) q('#vcBlock').onclick = function () { if (!confirm('Block this user until the owner unblocks them?')) return; parent.VoxRoom.blockUser(String(u.pid)).then(function () { toast('User blocked'); }, rtFail); close(); };
  if (q('#vcMute')) q('#vcMute').onclick = function () { RT.seatMute(i, !s.muted); close(); };
  if (q('#vcRm')) q('#vcRm').onclick = function () { RT.kick(i); close(); };
  if (q('#vcAd')) q('#vcAd').onclick = function () { RT.setAdmin(String(u.pid), role !== 'admin'); close(); };
}
