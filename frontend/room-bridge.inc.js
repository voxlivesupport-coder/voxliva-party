/* VoxLiva room realtime bridge — runs INSIDE the embedded room closure. JS only; no markup/CSS changes.
   Server is authoritative for seats, members, chat and roles. Falls back to the original local behaviour
   only if the parent has no realtime connection (window.__rt.ready stays false). */
(function () { try { if (window.parent && window.parent.VoxTags && !document.getElementById('vx-tags-js')) { var st = document.createElement('script'); st.id = 'vx-tags-js'; st.src = '/js/vox-tags.js'; (document.head || document.documentElement).appendChild(st); } } catch (e) { /* tags are cosmetic */ } })();
(function () { try { if (window.parent && window.parent.VoxFrame && !document.getElementById('vx-frame-js')) { var s = document.createElement('script'); s.id = 'vx-frame-js'; s.src = '/js/vox-frame.js'; (document.head || document.documentElement).appendChild(s); } } catch (e) { /* frames are cosmetic */ } })();
var RT = window.__rt = { ready: false, role: 'member', owner: null, mem: [], me: null };
// Premium live-speaker treatment; visual-only and respects reduced-motion preferences.
(function(){if(document.getElementById('vox-premium-voice-fx'))return;var st=document.createElement('style');st.id='vox-premium-voice-fx';st.textContent='@keyframes voxSpeakHalo{0%{box-shadow:0 0 0 2px rgba(38,211,167,.95),0 0 0 0 rgba(38,211,167,.55),0 0 18px rgba(38,211,167,.45)}70%{box-shadow:0 0 0 2px rgba(38,211,167,.95),0 0 0 15px rgba(38,211,167,0),0 0 24px rgba(38,211,167,.2)}100%{box-shadow:0 0 0 2px rgba(38,211,167,.95),0 0 0 0 rgba(38,211,167,0),0 0 18px rgba(38,211,167,.35)}}.seat.speak{animation:voxSpeakHalo 1.45s ease-out infinite!important;filter:saturate(1.16)}#hostAv.speak{animation:voxSpeakHalo 1.45s ease-out infinite!important;border-radius:50%}@media(prefers-reduced-motion:reduce){.seat.speak,#hostAv.speak{animation:none!important;box-shadow:0 0 0 3px #26d3a7!important}}';document.head.appendChild(st);})();

// ---- SVIP tag (server payload -> safe client object; badge path and colour are validated, never trusted) ----
function rtSip(x) {
  if (!x || !(Number(x.level) >= 1 && Number(x.level) <= 8)) return null;
  var col = /^#[0-9a-f]{6}$/i.test(String(x.color || '')) ? x.color : '#ffffff';
  var badge = (typeof x.badgeAsset === 'string' && /^\/assets\/sip-badges\/sip-[1-8]\.png$/.test(x.badgeAsset)) ? x.badgeAsset : null;
  return { level: Number(x.level), tagName: String(x.tagName || '').slice(0, 30), color: col, animationEnabled: !!x.animationEnabled, badgeAsset: badge };
}
(function () {
  if (document.getElementById('vox-sip-css')) return;
  var st = document.createElement('style'); st.id = 'vox-sip-css';
  st.textContent = '.vxsn{font-weight:800}.vxsn.vxan{background:linear-gradient(90deg,var(--c),#fff,var(--c));background-size:220% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:vxSipShine 2.4s linear infinite}'
    + '.vxsb{text-align:center;pointer-events:none;line-height:0}.vxsb img{height:52px;width:auto;max-width:186px;object-fit:contain}.vxsb i{font:800 26px/1 sans-serif;border:2px solid;border-radius:14px;padding:3px 10px;font-style:normal;line-height:1.1;display:inline-block}'
    + '.vxsb.vxan img{animation:vxSipPulse 2.2s ease-in-out infinite}'
    + '@keyframes vxSipShine{to{background-position:-220% 0}}@keyframes vxSipPulse{0%,100%{filter:drop-shadow(0 0 2px rgba(255,255,255,.3))}50%{filter:drop-shadow(0 0 9px rgba(255,255,255,.9))}}'
    + '#vxSipUp{position:fixed;inset:0;z-index:99990;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;background:radial-gradient(closest-side,rgba(120,60,255,.45),transparent);animation:vxSipIn .35s ease-out}'
    + '#vxSipUp img{width:min(78vw,420px);animation:vxSipPop 1.1s cubic-bezier(.2,1.4,.4,1) both}#vxSipUp b{margin-top:10px;font:800 22px/1.2 sans-serif;color:#fff;text-shadow:0 2px 10px #000;text-align:center;padding:0 16px}'
    + '@keyframes vxSipIn{from{opacity:0}to{opacity:1}}@keyframes vxSipPop{0%{transform:scale(.2) rotate(-6deg);opacity:0}60%{transform:scale(1.12)}100%{transform:scale(1);opacity:1}}'
    + '@media(prefers-reduced-motion:reduce){.vxsn.vxan,.vxsb.vxan img,#vxSipUp img{animation:none!important}}';
  document.head.appendChild(st);
})();
// Live celebration when someone reaches a new SVIP tier (everybody in the room sees it).
function rtSipCelebrate(sip, name) {
  var old = document.getElementById('vxSipUp'); if (old) old.remove();
  var o = document.createElement('div'); o.id = 'vxSipUp';
  var tag = (sip && sip.tagName) || ('SVIP ' + (sip && sip.level));
  o.innerHTML = (sip && sip.badgeAsset ? '<img alt="" src="' + sip.badgeAsset + '">' : '') + '<b style="color:' + (sip ? sip.color : '#fff') + '">' + esc(name || 'User') + ' reached ' + esc(tag) + '!</b>';
  document.body.appendChild(o); setTimeout(function () { if (o.parentNode) o.remove(); }, 3800);
}
function rtMyId() { try { return String(parent.PP.id); } catch (e) { return ''; } }
function rtPhoto(u) { var p = u && u.photoUrl; return (typeof p === 'string' && /^\/uploads\/[A-Za-z0-9_.\-\/]+$/.test(p)) ? p : null; }
function rtColor(id) { var h = 0, s = String(id); for (var k = 0; k < s.length; k++) h = (h * 31 + s.charCodeAt(k)) >>> 0; return COLS[h % COLS.length]; }
function rtUser(u) {
  if (!u) return null;
  var id = String(u.id);
  return { id: id, pid: id, name: u.displayName || 'User', photo: rtPhoto(u), me: id === rtMyId(), color: rtColor(id), admin: u.role === 'admin', role: u.role || 'member', fol: 0, level: u.level || 1, gifted: Number(u.gifted) || 0, rcvd: Number(u.received) || 0, frame: (typeof u.frame === 'string' && u.frame) ? u.frame : null, sip: rtSip(u.sip) };
}
// MY own DP (or none). In a live room S.hostPhoto belongs to the OWNER, so it must never be used as "my" picture.
function rtMine() {
  var id = rtMyId(), p = null;
  RT.mem.forEach(function (m) { if (m.id === id && m.photo) p = m.photo; });
  if (!p && RT.throne && RT.throne.me && RT.throne.photo) p = RT.throne.photo;
  return p || null;
}
function rtMyPhoto() { return RT.ready ? rtMine() : S.hostPhoto; }
RT.canMod = function () { return RT.role === 'owner' || RT.role === 'admin' || RT.role === 'god'; };
RT.members = function () {
  var out = [], oid = RT.owner ? String(RT.owner.id) : '';
  RT.mem.forEach(function (m) {
    var si = S.seats.findIndex(function (s) { return s.user && s.user.id === m.id; });
    var onTop = !!(RT.throne && RT.throne.id === m.id);
    var isOwner = m.id === oid || m.role === 'owner', isAdmin = m.role === 'admin', isGod = m.role === 'god';
    var where = onTop ? 'On mic (Owner seat)' : (si >= 0 ? 'On mic (No.' + (si + 1) + ')' : '');
    var role = isOwner ? (where ? 'Owner · ' + where : 'Owner') : isGod ? (where ? 'God of Power · ' + where : 'God of Power') : isAdmin ? (where ? 'Admin · ' + where : 'Admin') : (where || 'In room');
    var o = { id: m.id, name: m.name, me: m.me, photo: m.photo, color: m.color, role: role, admin: isAdmin, owner: isOwner, god: isGod };
    if (si >= 0 && !m.me) o.seat = si;
    out.push(o);
  });
  return out;
};
// Lock item inside the room: everyone in a password-protected room can see it.
function rtLockBadge() {
  var b = document.getElementById('rtLock');
  if (!b) { b = document.createElement('div'); b.id = 'rtLock'; b.textContent = '\ud83d\udd12 Locked'; b.style.cssText = 'position:absolute;left:30px;top:218px;z-index:20;padding:8px 24px;border-radius:40px;background:rgba(0,0,0,.55);color:#ffd54a;font-size:34px;font-weight:700;pointer-events:none'; $('#wrap').appendChild(b); }
  b.style.display = S.roomLocked ? 'block' : 'none';
}
function rtApplyRoom(r) {
  if (!r) return;
  if (r.name != null) S.roomName = r.name;
  if (r.id != null) S.roomId = r.id;
  if (r.announcement != null) S.announce = r.announcement;
  if (r.badge != null) S.badge = r.badge;
  if (r.theme) S.theme = r.theme;
  if (r.chatWho) S.chatWho = r.chatWho;
  if (r.micWho) S.micWho = r.micWho;
  if ('locked' in r) { S.roomLocked = !!r.locked; rtLockBadge(); }
  var rp = rtPhoto({ photoUrl: r.photoUrl }); if ('photoUrl' in r) S.roomPhoto = rp;
}
// Server seat 8 = the owner's top seat. It is a REAL seat, so the owner is on exactly one seat at a time (top OR numbered).
var RT_TOP = 8;
function rtSplit(seats) {
  var list = (seats || []).slice(), top = null, num = [];
  list.forEach(function (x) { if (!x) return; if (x.index === RT_TOP) top = x; else num[x.index] = x; });
  var out = []; for (var k = 0; k < 8; k++) { var x = num[k] || { locked: k > 0, muted: false, user: null }; out.push({ locked: !!x.locked, muted: !!x.muted, user: rtUser(x.user) }); }
  return { seats: out, top: top && top.user ? rtUser(top.user) : null };
}
function rtSetTop(u) { var was = !!(RT.throne && RT.throne.me); RT.throne = u || null; if (RT.throne && RT.throne.me && !was) micOn = true; if (!(RT.throne && RT.throne.me)) { if (was) micOn = false; } }
RT.onTop = function () { return !!(RT.throne && RT.throne.me); };
RT.hostTap = function () {
  if (RT.role === 'owner' || RT.role === 'god') {
    if (!RT.throne) { parent.VoxRoom.seatTake(RT_TOP).then(function () { toast('You are on mic (Owner)'); }, rtFail); return true; }
    vxCard(-1, true); return true;
  }
  if (RT.throne) { vxCard(-1, true); return true; }
  toast((RT.owner && RT.owner.displayName ? RT.owner.displayName : 'Owner') + ' · Room owner'); return true;
};
function rtSync() {
  if (RT.owner) { S.hostName = RT.owner.displayName || 'Owner'; S.hostPhoto = rtPhoto(RT.owner); S.ownerId = String(RT.owner.id); }
  S.ownerOn = !!RT.throne; S.ownerMe = !!(RT.throne && RT.throne.me);
  var my = mySeat(); if (my < 0 && !RT.onTop()) micOn = false;
  renderAll();
}
function rtChatLine(m) { var f = m.from || {}; addMsg('@@LT@@span class="nm">' + esc(f.displayName || 'User') + '@@LT@@/span>: ' + esc(m.text), 'vxrt'); }
function rtFail(e) {
  if (window.console) console.error('[VoxRoom] action failed', e && e.code, e);
  var code = e && e.code, msg = (e && e.message) || 'Action failed';
  if (code === 'insufficient_funds' || code === 'insufficient_balance') msg = 'Not enough diamonds for this purchase';
  else if (code === 'frame_not_owned') msg = 'You do not own this frame, or it has expired';
  else if (code === 'unauthorized' || /unauthor|token|session/i.test(msg)) msg = 'Your session expired. Please sign in again';
  toast(msg);
}
function rtSeatOf(id) { for (var k = 0; k < S.seats.length; k++) { if (S.seats[k].user && S.seats[k].user.id === String(id)) return k; } return -1; }
// Gifts: every gift event carries the server's transaction id, so a duplicate (repeated socket event, reconnect, snapshot + live) is shown once.
var rtSeenGifts = {}, rtSeenOrder = [];
function rtGiftSeen(id) {
  if (id == null) return false;
  id = String(id); if (rtSeenGifts[id]) return true;
  rtSeenGifts[id] = 1; rtSeenOrder.push(id);
  if (rtSeenOrder.length > 500) delete rtSeenGifts[rtSeenOrder.shift()];
  return false;
}
function rtFindGift(giftId) { var g = null; for (var k = 0; k < GIFTS.length; k++) { if (GIFTS[k][4] === giftId) g = GIFTS[k]; } return g; }
function rtGiftLine(d, g) {
  var qty = Number(d.quantity) || 1, from = d.from || {}, all = d.to === 'all';
  var toName = '<span class="nm">@' + (all ? 'everyone' : esc((d.to && d.to.displayName) || 'user')) + '</span>';
  // a gift this client has no artwork for (e.g. added by an admin) is still listed
  var what = g ? gIco(g, 56) + ' ' + g[1] + ' x' + qty : '\ud83c\udf81 Gift x' + qty;
  return '@@LT@@span class="nm">' + esc(from.displayName || 'User') + '@@LT@@/span> sent @@LT@@span class="gift">' + what + '@@LT@@/span> to ' + toName;
}
// Top banner: the REAL sender (photo + name) and the @receiver, taken from the server event (never the room owner).
function rtBannerAv(u) {
  var box = '<div style="width:90px;height:90px;border-radius:50%;overflow:hidden;border:3px solid #fff;flex:none;display:flex;align-items:center;justify-content:center;font-size:46px;color:#fff;background:';
  if (!u) return box + '#6a6f86">\ud83d\udc65</div>';
  var ph = rtPhoto(u);
  if (ph) return box + '#6a6f86"><img src="' + ph + '" style="width:100%;height:100%;object-fit:cover"></div>';
  return box + rtColor(u.id) + '">' + esc(String(u.displayName || 'U').charAt(0)) + '</div>';
}
function rtGiftBanner(g, qty, from, to) {
  var all = to === 'all', rcv = all ? null : (to || { displayName: 'user' });
  var key = g[1] + '|' + from.id + '|' + (all ? 'all' : rcv.id);   // combos never merge two different senders
  var ex = gbList.filter(function (b) { return b.key === key; })[0];
  if (ex) {
    ex.n += qty; var x = ex.el.querySelector('.gbx'); x.textContent = 'x' + ex.n;
    clearTimeout(ex.t); ex.t = setTimeout(function () { gbEnd(ex); }, 3200); return;
  }
  var free = function () { var used = gbList.map(function (b) { return b.slot; }), n = 0; while (used.indexOf(n) >= 0) n++; return n; };
  var slot = free(); if (slot > 4) { gbEnd(gbList[0]); slot = free(); }
  var line = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:800;line-height:1.2;';
  var el = document.createElement('div');
  el.style.cssText = 'position:absolute;left:24px;top:' + (306 + slot * 180) + 'px;width:940px;height:132px;box-sizing:border-box;border-radius:66px;border:5px solid #2fe08a;background:linear-gradient(90deg,#17c964,#16b7a0 80%,rgba(22,183,160,.35));z-index:45;pointer-events:none;animation:gbIn .35s ease-out;display:flex;align-items:center;padding:0 12px;gap:16px';
  el.innerHTML = rtBannerAv(from)
    + '<div style="flex:1;min-width:0"><div style="' + line + 'font-size:42px;color:#fff">' + esc(from.displayName || 'User') + '</div>'
    + '<div style="' + line + 'font-size:42px;color:#fff29a">\u279c @' + (all ? 'everyone' : esc(rcv.displayName || 'user')) + '</div></div>'
    + rtBannerAv(rcv)
    + '<div style="font-size:90px;line-height:1;flex:none">' + gIco(g, 100) + '</div>'
    + '<div class="gbx" style="font:italic 900 72px/1 Arial,sans-serif;color:#ffe14d;flex:none;text-shadow:0 4px 0 #a85a00">x' + qty + '</div>';
  $('#wrap').appendChild(el);
  var b = { key: key, n: qty, slot: slot, el: el }; b.t = setTimeout(function () { gbEnd(b); }, 3200); gbList.push(b);
}
// Visual effects for a gift the SERVER has already charged and credited. Same effects/messages as the original UI.
function rtGift(d) {
  if (!d || rtGiftSeen(d.id)) return;
  var g = rtFindGift(d.giftId);
  if (!g && (d.video || d.svg || d.svga)) g = cgTemp(d);   // catalog not loaded on this device yet: the event itself carries everything needed
  addMsg(rtGiftLine(d, g), 'vxrt');
  if (!g) return;
  var qty = Number(d.quantity) || 1, tot = g[2] * qty, from = d.from || {};
  var all = d.to === 'all', idx = all ? 'all' : (d.to ? rtSeatOf(d.to.id) : -1);
  S.contrib.push({ n: from.displayName || 'User', a: tot, t: Date.now(), p: from.id ? String(from.id) : null, ph: rtPhoto(from) }); updTrophy();
  if (idx !== -1) { if (g[3] === 'cp' && idx !== 'all') cpGift(idx, tot); rcAdd(idx, tot); }
  gbShow(g, qty, idx, from, d.to);
  if (!g[4] && g[1] !== 'Rocket') fly(g[0], qty);
  if (g.cg || d.video || d.svg || d.svga) cgPlayVideo(d, g); else gaPlay(g);
}
// Room settings (name, announcement, cover photo, preset badge) are saved ON THE SERVER, so they survive leaving the room, a restart and other devices.
RT.saveRoom = function (T, name, announce) {
  if (!RT.canMod()) { toast('Only the owner or admins can change the room settings'); return; }
  var V = parent.VoxRoom, patch = { announcement: String(announce || '') };
  if (name) patch.name = name;
  var isUp = function (x) { return /^\/uploads\/[0-9a-f]{32}\.(jpg|png|webp|gif)$/.test(String(x || '')); };
  if (T.badge && String(T.badge).indexOf('data:') !== 0 && (String(T.badge).length <= 4 || isUp(T.badge))) patch.badge = T.badge;   // picture badges are uploaded below and kept on the server
  if (T.theme && String(T.theme).indexOf('data:') !== 0) patch.theme = T.theme;
  var p = V.updateRoom(patch);
  if (T.badge && String(T.badge).indexOf('data:') === 0) p = p.then(function () { return parent.VoxApi.uploadRoomPhoto(String(parent.VOX_ROOM_ID), T.badge, 'badge'); });
  if (T.theme && String(T.theme).indexOf('data:') === 0) p = p.then(function () { return parent.VoxApi.uploadRoomPhoto(String(parent.VOX_ROOM_ID), T.theme, 'wallpaper'); });
  if (T.roomPhoto && String(T.roomPhoto).indexOf('data:') === 0) p = p.then(function () { return parent.VoxApi.uploadRoomPhoto(String(parent.VOX_ROOM_ID), T.roomPhoto); });
  else if (!T.roomPhoto && S.roomPhoto) p = p.then(function () { return V.updateRoom({ photoUrl: null }); });
  p.then(function () { closeSheet(); toast('Settings saved'); }, rtFail);
};
// Own picture as the room background: uploaded to the server and kept in the room row (never reverts on leaving / rejoining).
RT.setWallpaper = function (dataUrl) {
  if (!RT.canMod()) { toast('Only the owner or admins can change the theme'); return; }
  parent.VoxApi.uploadRoomPhoto(String(parent.VOX_ROOM_ID), dataUrl, 'wallpaper').then(function (url) { S.theme = url; applyTheme(); toast('Room background changed'); themeSheet(); }, rtFail);
};
RT.setTheme = function (k) {
  if (!RT.canMod()) { toast('Only the owner or admins can change the theme'); return; }
  parent.VoxRoom.updateRoom({ theme: k }).then(function () { S.theme = k; applyTheme(); toast('Theme: ' + (THEMES[k] ? THEMES[k].n : k)); themeSheet(); }, rtFail);
};
RT.redPacket = function () {
  parent.VoxRoom.redPacket().then(function (r) {
    addMsg('@@LT@@span class="gift">🧧 You got ' + Number(r.amount) + ' diamonds from the red packet@@LT@@/span>', 'vxrt');
    envSheet('You won ' + dia(30) + ' ' + Number(r.amount) + ' diamonds!');
  }, rtFail);
};
RT.race = function () {
  parent.VoxRoom.race().then(function (r) {
    var w = Number(r.win) || 0; gameSheet(w ? '🏁 You won ' + dia(30) + ' ' + w + '!' : '😅 No luck this time');
  }, rtFail);
};
// Frame ownership/equip state is the server's; the local vr_state_v2 copy is overwritten on every join.
RT.loadFrames = function () {
  return parent.VoxRoom.frames().then(function (r) {
    var inv = {}, eq = null;
    (r.owned || []).forEach(function (o) { var t = Date.parse(o.expiresAt); if (t > Date.now()) { inv[o.frameId] = t; if (o.equipped) eq = o.frameId; } });
    S.inv = S.inv || {}; S.inv.frames = inv; S.frame = eq; renderAll();
  }, function (e) { if (window.console) console.error('[VoxRoom] loadFrames failed', e && e.code, e); });
};
RT.buyFrame = function (f, done) {
  parent.VoxRoom.buyFrame(f.id).then(function () { return parent.VoxRoom.equipFrame(f.id).catch(function () { /* bought; equip can be done from My Items */ }); }).then(function () { return RT.loadFrames(); }).then(function () {
    var b = $('#stBal'); if (b) b.textContent = S.coins.toLocaleString('en-US'); toast('Purchased ' + f.name); done();
  }, rtFail);
};
RT.equipFrame = function (id, ok) { parent.VoxRoom.equipFrame(id).then(function () { S.frame = id; ok(); }, rtFail); };
RT.gift = function (g, st) {
  var seat = st.to === 'all' ? null : S.seats[st.to], to = st.to === 'all' ? 'all' : (st.to === -1 ? (RT.throne && RT.throne.id) : (seat && seat.user ? seat.user.id : null));   // -1 = the owner's top seat (self)
  if (!to) { toast('Choose someone on a seat'); return; }
  if (!g[4]) { toast('This gift is not available yet'); return; }
  parent.VoxRoom.giftSend(g[4], st.qty, to).then(function () { closeSheet(); toast('Gift sent ' + g[1]); }, rtFail);
};
// ===== Custom Video Gifts =====
// Admin-published gifts (category 'customized') come from GET /api/gifts. Each one has a thumbnail, a name, a price and a 7-10 s video.
// The SERVER charges the sender; every device in the room then plays the same video from the gift:sent event.
var CG = { sig: '', t: 0 };
function cgAbs(u) { try { return new URL(u, parent.location.origin).href; } catch (e) { return u; } }
function cgMake(x) {
  var g = [cgAbs(x.thumbnailUrl || ''), x.name, Number(x.diamondCost) || 0, 'customized', x.id];
  g.cg = x.svgaUrl ? { svgaUrl: cgAbs(x.svgaUrl), durationMs: Number(x.durationMs) || 5000, description: x.description || '' } : x.svgUrl ? { svgUrl: cgAbs(x.svgUrl), durationMs: Number(x.durationMs) || 5000, description: x.description || '' } : { videoUrl: cgAbs(x.videoUrl), durationMs: Number(x.durationMs) || 8000, description: x.description || '' };
  return g;
}
function cgTemp(d) { if (d.svga) return cgMake({ id: d.giftId, name: d.svga.name || 'Gift', diamondCost: Number(d.svga.unitPrice) || 0, thumbnailUrl: d.svga.thumbnailUrl || '', svgaUrl: d.svga.url, durationMs: d.svga.durationMs }); if (d.svg) return cgMake({ id: d.giftId, name: d.svg.name || 'Gift', diamondCost: Number(d.svg.unitPrice) || 0, thumbnailUrl: d.svg.url, svgUrl: d.svg.url, durationMs: d.svg.durationMs }); var v = d.video, qty = Number(d.quantity) || 1; return cgMake({ id: d.giftId, name: v.name || 'Gift', diamondCost: Number(v.unitPrice) || 0, thumbnailUrl: v.thumbnailUrl || '', videoUrl: v.url, durationMs: v.durationMs }); }
RT.cgRefresh = function (force) {
  if (!force && Date.now() - CG.t < 15000) return Promise.resolve(false);
  CG.t = Date.now();
  var V = null; try { V = parent.VoxRoom; } catch (e) { /* standalone */ }
  if (!V || typeof V.giftCatalog !== 'function') return Promise.resolve(false);   // never let a catalog problem touch joining a room
  var req; try { req = V.giftCatalog(); } catch (e) { return Promise.resolve(false); }
  return req.then(function (r) {
    var list = (r.gifts || []).filter(function (x) { return x.custom && ((x.videoUrl && x.thumbnailUrl) || (x.mediaKind === 'svg' && x.svgUrl) || (x.mediaKind === 'svga' && x.svgaUrl && x.thumbnailUrl)); });
    var sig = JSON.stringify(list.map(function (x) { return [x.id, x.name, x.diamondCost, x.thumbnailUrl, x.videoUrl, x.svgUrl, x.svgaUrl, x.durationMs]; }));
    if (sig === CG.sig) return false;
    CG.sig = sig;
    var st = window.__cgSt, selId = st && GIFTS[st.sel] ? GIFTS[st.sel][4] : null;
    for (var k = GIFTS.length - 1; k >= 0; k--) { if (GIFTS[k].cg) GIFTS.splice(k, 1); }
    list.forEach(function (x) { GIFTS.push(cgMake(x)); var im = new Image(); im.src = cgAbs(x.thumbnailUrl); });
    if (st) { var ni = -1; GIFTS.forEach(function (g, i) { if (g[4] === selId) ni = i; }); st.sel = ni >= 0 ? ni : 0; }
    return true;
  }, function () { return false; });
};
var cgQ = [], cgBusy = false, cgSvgaLib = null;
function cgLoadSvga() {
  if (window.SVGA && window.SVGA.Player && window.SVGA.Parser) return Promise.resolve(window.SVGA);
  if (cgSvgaLib) return cgSvgaLib;
  var srcs = ['/js/svga.min.js', 'https://cdn.jsdelivr.net/npm/svgaplayerweb@2.3.2/build/svga.min.js'];
  function one(i) {
    return new Promise(function (ok, no) {
      var sc = document.createElement('script'); sc.src = srcs[i]; sc.async = true;
      sc.onload = function () { window.SVGA && window.SVGA.Player ? ok(window.SVGA) : no(new Error('svga missing')); };
      sc.onerror = function () { no(new Error('load failed')); }; document.head.appendChild(sc);
    }).catch(function (e) { if (i + 1 < srcs.length) return one(i + 1); throw e; });
  }
  cgSvgaLib = one(0).catch(function (e) { cgSvgaLib = null; throw e; });
  return cgSvgaLib;
}
function cgPlayVideo(d, g) {
  var v = d.video || {}, c = (g && g.cg) || {}, sv = d.svg || null, sa = d.svga || null, svgaUrl = sa ? cgAbs(sa.url) : (c.svgaUrl || '');
  if (svgaUrl) { if (cgQ.length >= 200) return; cgQ.push({ svga: svgaUrl, ms: Math.min(Math.max(Number((sa && sa.durationMs) || c.durationMs) || 5000, 1000), 15000) }); if (!cgBusy) cgNext(); return; }
  var svgUrl = sv ? cgAbs(sv.url) : (c.svgUrl || ''), url = svgUrl || cgAbs(v.url || c.videoUrl);
  if (!url) return;
  if (cgQ.length >= 200) return;
  if (svgUrl) { cgQ.push({ svg: svgUrl, ms: Math.min(Math.max(Number((sv && sv.durationMs) || c.durationMs) || 5000, 1000), 15000) }); if (!cgBusy) cgNext(); return; }   // safety net only (memory); every charged gift plays, one after the other, in the order the server sent them
  cgQ.push({ url: url, ms: Math.min(Math.max(Number(v.durationMs || c.durationMs) || 8000, 3000), 10500) });
  if (!cgBusy) cgNext();
}
function cgNext() {
  var it = cgQ.shift();
  if (!it) { cgBusy = false; return; }
  cgBusy = true;
  var box = document.createElement('div');
  box.style.cssText = 'position:absolute;left:0;top:0;width:1080px;height:2400px;z-index:73;pointer-events:none;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);opacity:0;transition:opacity .25s';
  if (it.svga) {   // SVGA gift: full-screen animation (the SVGA player draws it; an SVGA is data, never script)
    box.style.background = 'rgba(0,0,0,.35)';
    var holder = document.createElement('div'); holder.style.cssText = 'width:1080px;height:2000px'; box.appendChild(holder); $('#wrap').appendChild(box);
    var adone = false, at = null, player = null;
    function aend() { if (adone) return; adone = true; clearTimeout(at); box.style.opacity = '0'; try { player && player.stopAnimation(); player && player.clear(); } catch (e) { /* ignore */ } setTimeout(function () { box.remove(); cgNext(); }, 260); }
    at = setTimeout(aend, it.ms + 2500);   // hard stop: the overlay can never stay on screen
    cgLoadSvga().then(function (SV) {
      if (adone) return;
      player = new SV.Player(holder); var parser = new SV.Parser();
      player.loops = 1; player.clearsAfterStop = true; try { player.setContentMode('AspectFit'); } catch (e) { /* older player */ }
      player.onFinished(aend);
      parser.load(it.svga, function (item) { if (adone) return; player.setVideoItem(item); player.startAnimation(); box.style.opacity = '1'; }, function () { aend(); });
    }, aend);
    return;
  }
  if (it.svg) {   // admin-uploaded SVG gift: the sanitized file is shown as an image (its own animation plays; scripts can never run inside an <img>)
    var im = document.createElement('img'); im.alt = ''; im.style.cssText = 'width:820px;height:820px;object-fit:contain';
    var sdone = false, st = null;
    function send() { if (sdone) return; sdone = true; clearTimeout(st); box.style.opacity = '0'; setTimeout(function () { box.remove(); cgNext(); }, 260); }
    im.onload = function () { box.style.opacity = '1'; }; im.onerror = send; im.src = it.svg;
    box.appendChild(im); $('#wrap').appendChild(box); st = setTimeout(send, it.ms); return;
  }
  var vid = document.createElement('video');
  vid.setAttribute('playsinline', ''); vid.setAttribute('webkit-playsinline', ''); vid.preload = 'auto'; vid.src = it.url;
  vid.style.cssText = 'width:1080px;max-height:1900px;object-fit:contain;background:#000';
  box.appendChild(vid); $('#wrap').appendChild(box);
  var fin = false, timer = null;
  function end() { if (fin) return; fin = true; clearTimeout(timer); box.style.opacity = '0'; try { vid.pause(); } catch (e) { /* ignore */ } setTimeout(function () { box.remove(); cgNext(); }, 260); }
  vid.onended = end;
  // A video that cannot play used to vanish silently. Say why (1 aborted, 2 network, 3 cannot decode this file, 4 file missing / format not supported).
  vid.onerror = function () { try { toast('Gift video could not play (code ' + (vid.error ? vid.error.code : '?') + ')'); } catch (e) { /* ignore */ } end(); };
  vid.onplaying = function () { box.style.opacity = '1'; };
  var p = vid.play();
  if (p && p.catch) p.catch(function () { vid.muted = true; var q = vid.play(); if (q && q.catch) q.catch(end); });   // sound blocked by the browser: play muted instead of not at all
  timer = setTimeout(end, it.ms + 700);   // hard stop: the overlay can never stay on screen
}
// Lucky Bag: the SERVER picked the receivers and the shares and moved the diamonds. This only shows the outcome (names as text).
RT.luckyBag = function (amt, n, ok) { parent.VoxRoom.luckyBag(amt, n).then(function () { ok(); }, rtFail); };
function rtLuckyBag(d) {
  var from = d.from || {}, amt = Number(d.amount) || 0, n = Number(d.users) || 0, claims = d.claims || [], ref = Number(d.refunded) || 0, mine = String(from.id) === rtMyId();
  addMsg('🧧 <span class="nm">' + esc(from.displayName || 'User') + '</span> sent a <span class="gift">Lucky Bag ' + dia(34) + ' ' + lbNum(amt) + '</span> · ' + n + ' users', 'vxrt');
  claims.forEach(function (c, i) { setTimeout(function () { addMsg('<span class="nm">' + esc((c.user && c.user.displayName) || 'User') + '</span> grabbed ' + dia(30) + ' <span class="gift">' + lbNum(c.amount) + '</span> from the Lucky Bag', 'vxrt'); }, 500 + i * 400); });
  setTimeout(function () { addMsg('🧧 Lucky Bag finished · ' + claims.length + '/' + n + ' claimed' + (mine && ref > 0 ? ' · refunded ' + dia(30) + ' ' + lbNum(ref) : ''), 'vxrt'); }, 700 + claims.length * 400);
  if (mine) { S.lb = S.lb || []; S.lb.unshift({ id: Date.parse(d.at) || Date.now(), amt: amt, n: n, shares: [], got: claims.map(function (c) { return { name: (c.user && c.user.displayName) || 'User', amt: Number(c.amount) }; }), open: false, ref: ref }); if (S.lb.length > 30) S.lb.length = 30; save(); }
}

// PK: the SERVER owns the mode, the timer and the per-seat scores (it counts only gifts it charged). The client only draws it.
var rtPkPrev = null;
function rtPkMap(p, off) {
  if (!p || !p.on) return null;
  var r = p.result;
  return { on: true, mins: p.mins, run: !!p.running, end: p.running ? Number(p.endsAt) - off : 0, sc: (p.scores || []).slice(0, 8), t: (p.teams || [0, 0]).slice(0, 2), res: r ? { w: r.winner, a: r.a, b: r.b, mvp: r.mvp } : null, gf: p.gifters || [[], []] };
}

// ---- PK victory presentation: pure presentation of the SERVER result (winner/scores are never computed here) ----
function pkTeamName(w) { return w === 0 ? 'Team 1' : 'Team 2'; }
function pkResTxt(r) { return r.w < 0 ? 'Draw' : pkTeamName(r.w) + ' wins!'; }
function pkGlow(c) { var r = S.pk && !S.pk.run && S.pk.res; return r && r.w === c ? ';box-shadow:0 0 0 3px #ffe27a,0 0 28px 10px rgba(255,214,90,.85);animation:pkGlowP 1.1s ease-in-out infinite' : ''; }
function pkSound(win) {
  try {
    var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; var c = new AC();
    (win ? [523, 659, 784, 1047, 1319] : [392, 392]).forEach(function (f, i) {
      var o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.14; o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.22, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.6);
    });
    setTimeout(function () { try { c.close(); } catch (e) { /* ignore */ } }, 2000);
  } catch (e) { /* sound is optional */ }
}
var rtWinTm = 0;
function pkWinFx(res) {
  if (!res) return;
  var st = document.getElementById('pkWinCss');
  if (!st) {
    st = document.createElement('style'); st.id = 'pkWinCss';
    st.textContent = '@keyframes pkGlowP{0%,100%{filter:brightness(1)}50%{filter:brightness(1.35)}}@keyframes pkConf{0%{transform:translate(0,-80px) rotate(0);opacity:1}100%{transform:translate(var(--dx),1100px) rotate(720deg);opacity:.9}}@keyframes pkBan{0%{transform:scale(.3);opacity:0}18%{transform:scale(1.12);opacity:1}30%{transform:scale(1)}88%{opacity:1}100%{opacity:0;transform:scale(1.05)}}@keyframes pkShine{0%{background-position:-600px 0}100%{background-position:600px 0}}#pkWin{position:absolute;left:0;top:560px;width:1080px;height:1200px;overflow:hidden;pointer-events:none;z-index:31}#pkWin i{position:absolute;top:0;width:18px;height:30px;border-radius:3px;animation:pkConf 3.2s ease-in both}';
    document.head.appendChild(st);
  }
  var host = document.getElementById('seats'); host = host && host.parentNode; if (!host) return;
  var el = document.getElementById('pkWin'); if (!el) { el = document.createElement('div'); el.id = 'pkWin'; host.appendChild(el); }
  var draw = res.w < 0, col = res.w === 0 ? ['#ff5aa5', '#e0156a'] : ['#5aa0ff', '#1f55e0'], h = '';
  if (!draw) { for (var k = 0; k < 70; k++) { var cs = ['#ffe45a', '#ff5aa5', '#5aa0ff', '#7dffb0', '#fff']; h += '<i style="left:' + Math.floor(Math.random() * 1060) + 'px;background:' + cs[k % cs.length] + ';--dx:' + (Math.floor(Math.random() * 300) - 150) + 'px;animation-delay:' + (Math.random() * 1.2).toFixed(2) + 's"></i>'; } }
  var top = !draw && S.pk && S.pk.gf && S.pk.gf[res.w] && S.pk.gf[res.w][0];
  h += '<div style="position:absolute;left:90px;top:300px;width:900px;padding:46px 20px 40px;border-radius:44px;text-align:center;border:6px solid #ffe27a;background:linear-gradient(180deg,' + (draw ? '#6b6f86,#3a3d52' : col[0] + ',' + col[1]) + ');box-shadow:0 0 90px 24px ' + (draw ? 'rgba(200,200,255,.45)' : 'rgba(255,214,90,.7)') + ';animation:pkBan 4.6s ease both;font-family:Arial,sans-serif;color:#fff">'
    + '<div style="font:900 40px/1 Arial,sans-serif;color:#ffe27a;letter-spacing:6px">' + (draw ? 'PK RESULT' : '🏆 VICTORY 🏆') + '</div>'
    + '<div style="font:900 104px/1.15 Arial,sans-serif;text-shadow:0 6px 18px rgba(0,0,0,.45);margin-top:14px">' + (draw ? 'DRAW' : pkTeamName(res.w).toUpperCase() + ' WINS') + '</div>'
    + '<div style="font:800 54px/1.2 Arial,sans-serif;margin-top:14px">' + pkFmt(res.a) + ' <span style="color:#ffe27a">★</span> &nbsp;vs&nbsp; ' + pkFmt(res.b) + ' <span style="color:#ffe27a">★</span></div>'
    + (top ? '<div style="font:700 38px/1.2 Arial,sans-serif;margin-top:16px;opacity:.95">Top gifter: ' + esc(top.n) + ' · ' + pkFmt(top.d) + '</div>' : '')
    + '</div>';
  el.innerHTML = h; pkSound(!draw);
  clearTimeout(rtWinTm); rtWinTm = setTimeout(function () { el.innerHTML = ''; }, 4800);
}
function rtApplyPk(p, quiet) {
  var off = p && p.serverNow ? Number(p.serverNow) - Date.now() : 0; // server clock offset, so the countdown matches
  var prev = rtPkPrev, next = rtPkMap(p, off);
  rtPkPrev = next ? { run: next.run } : null;
  S.pk = next;
  if (!quiet) {
    if (next && next.run && !(prev && prev.run)) { pkMsg('The PK mode was started by <span class="nm">' + esc(S.hostName) + '</span>'); pkSplash(); }
    else if (next && !next.run && next.res && prev && prev.run) { pkMsg('PK ended · Team 1 ' + pkFmt(next.res.a) + ' vs Team 2 ' + pkFmt(next.res.b) + '<br><span class="gift">' + (next.res.w < 0 ? 'Draw' : pkTeamName(next.res.w) + ' wins!') + '</span>'); pkWinFx(next.res); }
    else if (!next && prev) { pkMsg('The PK mode was closed by <span class="nm">' + esc(S.hostName) + '</span>'); }
    else if (next && !next.run && !next.res && !prev) { pkMsg('The PK mode was opened by <span class="nm">' + esc(S.hostName) + '</span>'); }
  }
  save(); renderAll();
}
RT.pkOpen = function (m, ok) { parent.VoxRoom.pkOpen(m).then(function () { ok(); }, rtFail); };
RT.pkStart = function () { parent.VoxRoom.pkStart().catch(rtFail); };
RT.pkClose = function () {
  var P = parent.VoxRoom;
  (S.pk && S.pk.run ? P.pkEnd().catch(function () { /* already ended */ }) : Promise.resolve()).then(function () { return P.pkClose(); }).catch(rtFail);
};
// Rocket: the SERVER fills the bar from gifts it charged, picks the winner and tier (crypto RNG) and pays the reward exactly once.
function rtRkWinner(e) {
  var u = e && e.winner, id = u ? String(u.id) : '';
  return [{ n: (u && u.displayName) || 'User', me: id !== '' && id === rtMyId(), c: rtColor(id || 'x'), a: Number(e.amount) || 0 }];
}
function rtRocketBar(d) {
  var t = Number(d && d.target) || RK_TARGET, b = Math.max(0, Math.min(Number(d && d.bar) || 0, t));
  S.rkBar = Math.floor(b / t * RK_TARGET);
  if (!S.rkP.length) rkBarSet(b / t * 100);
}
function rtRocket(d) {
  (d && d.events || []).forEach(function (e) {
    if (!e || S.rkDone[e.id] || S.rkP.some(function (x) { return x.id === e.id; })) return;
    S.rkP.push({ id: e.id, w: rtRkWinner(e) });
  });
  save(); rkPump();
}
var rtAdapter = {
  onGift: rtGift,
  onGiftsChanged: function () { RT.cgRefresh(true).then(function (changed) { if (changed && window.__cgSt && document.getElementById('bSend')) giftSheet(window.__cgSt); }); },
  onLuckyBag: rtLuckyBag,
  onPk: function (p) { rtApplyPk(p, false); },
  onRocketBar: rtRocketBar,
  onRocket: rtRocket,
  applySnapshot: function (d) {
    RT.ready = true; RT.role = (d.room && d.room.role) || 'member'; RT.owner = (d.room && d.room.owner) || null;
    rtApplyRoom(d.room);
    RT.mem = (d.members || []).map(rtUser);
    var sp = rtSplit(d.seats); S.seats = sp.seats; RT.throne = null; rtSetTop(sp.top);
    var c = $('#chat'); if (c) Array.prototype.forEach.call(c.querySelectorAll('.vxrt'), function (e) { e.remove(); }); // only lines added by the bridge; never the original welcome/announcement blocks
    // chat history + the room's completed gifts (from the database) in time order; history never replays animations.
    // Gift ranking (day/week/month) comes from the database, not from what this device remembers.
    var srvContrib = Array.isArray(d.contrib);
    if (srvContrib) S.contrib = d.contrib.map(function (c) { return { n: String(c[0]), a: Number(c[1]) || 0, t: Number(c[2]) || 0, p: c[3] ? String(c[3]) : null, ph: rtPhoto({ photoUrl: c[4] }) }; });
    var lines = (d.history || []).slice().sort(function (a, b) { return Number(a.id) - Number(b.id); }).map(function (m, k) { return { t: Date.parse(m.at) || 0, k: k, m: m }; });
    (d.gifts || []).forEach(function (g, k) { lines.push({ t: Date.parse(g.at) || 0, k: 100000 + k, g: g }); });
    lines.sort(function (a, b) { return a.t - b.t || a.k - b.k; });
    lines.forEach(function (x) {
      if (x.m) { rtChatLine(x.m); return; }
      var g = rtFindGift(x.g.giftId), fresh = !rtGiftSeen(x.g.id);
      addMsg(rtGiftLine(x.g, g), 'vxrt');
      if (fresh && g && !srvContrib) { S.contrib.push({ n: (x.g.from && x.g.from.displayName) || 'User', a: g[2] * (Number(x.g.quantity) || 1), t: Date.parse(x.g.at) || Date.now(), p: x.g.from && x.g.from.id ? String(x.g.from.id) : null, ph: rtPhoto(x.g.from) }); }
    });
    try { updTrophy(); } catch (e) { /* trophy widget not mounted */ }
    var my = mySeat(); micOn = RT.onTop() || (my >= 0 && !S.seats[my].muted);
    try { RT.lv = lvN(myG()); } catch (e) { /* level badge helper unavailable */ }
    S.rkP = []; S.rkDone = S.rkDone || {}; if (d.rocket) rtRocketBar(d.rocket);
    rtApplyPk(d.pk, true); rtApplyVideo(d.video, true);
    rtSync(); RT.loadFrames(); RT.cgRefresh(true);
  },
  applySeats: function (seats) {
    var sp = rtSplit(seats); S.seats = sp.seats; rtSetTop(sp.top);
    var my = mySeat(); if (my < 0 && !RT.onTop()) micOn = false; rtSync();
  },
  applySeat: function (x) {
    if (!x) return;
    if (x.index === RT_TOP) { rtSetTop(x.user ? rtUser(x.user) : null); rtSync(); return; }
    if (!S.seats[x.index]) return;
    var was = mySeat();
    S.seats[x.index] = { locked: !!x.locked, muted: !!x.muted, user: rtUser(x.user) };
    var my = mySeat();
    if (my >= 0 && RT.throne && RT.throne.me) RT.throne = null;   // one seat only: a numbered seat frees the top seat
    if (my >= 0 && was !== my) micOn = !S.seats[my].muted;
    if (my >= 0 && S.seats[my].muted) micOn = false;
    if (my < 0 && !RT.onTop()) micOn = false;
    rtSync();
  },
  onVideo: function (v) { rtApplyVideo(v, false); },
  onChat: rtChatLine,
  onDm: function (d) { var f = (d && d.from) || {}, m = (d && d.message) || {}; var h = RTDM[String(f.id)]; if (h && h({ from: 'them', body: m.body, kind: m.kind, mediaUrl: m.mediaUrl, durationMs: m.durationMs })) return; try { $('#mailDot').style.display = ''; } catch (e) { /* ignore */ } try { if (parent.VoxInbox) { parent.VoxInbox.incoming(d); return; } } catch (e) { /* fall back to the toast */ } toast('New message from ' + (f.displayName || 'a user')); },
  // One member's card changed (DP upload / DP ban): replace ONLY that member everywhere (member list, seats, top seat, owner card).
  onMemberUpdated: function (u) {
    var m = rtUser(u); if (!m) return;
    RT.mem = RT.mem.map(function (x) { return x.id === m.id ? m : x; });
    if (m.me) RT.role = m.role || 'member';
    S.seats.forEach(function (st, k) { if (st.user && st.user.id === m.id) S.seats[k] = { locked: st.locked, muted: st.muted, user: m }; });
    if (RT.throne && RT.throne.id === m.id) RT.throne = m;
    if (RT.owner && String(RT.owner.id) === m.id) RT.owner = Object.assign({}, RT.owner, { displayName: u.displayName, photoUrl: u.photoUrl });
    rtSync();
  },
  // A member reached a higher SVIP tier: refresh their seat/name at once, then everybody sees the celebration.
  onSipLevelUp: function (d) {
    var u = d && d.user; if (!u) return;
    rtAdapter.onMemberUpdated(u);
    var m = rtUser(u); rtSipCelebrate(m && m.sip, u.displayName);
    addMsg('<span class="nm">' + esc(u.displayName || 'User') + '</span> reached <span class="gift">' + esc((m && m.sip && m.sip.tagName) || 'SVIP') + '</span>', 'vxrt');
  },
  onMemberJoined: function (u) { var m = rtUser(u); if (m) { var i = -1; RT.mem.forEach(function (x, k) { if (x.id === m.id) i = k; }); if (i < 0) RT.mem.push(m); else RT.mem[i] = m; } rtSync(); },
  onMemberLeft: function (d) { var id = String(d && d.userId); RT.mem = RT.mem.filter(function (x) { return x.id !== id; }); if (RT.throne && RT.throne.id === id) RT.throne = null; S.seats.forEach(function (st, k) { if (st.user && st.user.id === id) S.seats[k] = { locked: st.locked, muted: st.muted, user: null }; }); rtSync(); },
  onRoomUpdated: function (r) { rtApplyRoom(r); if (r && r.owner) RT.owner = r.owner; rtSync(); },
  onRoomClosed: function () { RT.ready = false; $('#leftScr').classList.add('open'); },
  onKicked: function () { RT.ready = false; toast('You were removed from this room'); $('#leftScr').classList.add('open'); },
  onJoinFailed: function (e) { RT.ready = false; toast((e && e.message) || 'Could not join this room'); $('#leftScr').classList.add('open'); },
  onWallet: function () { var l = lvN(myG()); if (RT.lv && l > RT.lv) { addMsg('@@LT@@span class="gift">🎉 Level up! ' + lvB(myG(), 40) + '@@LT@@/span>', 'vxrt'); toast('Level up! Lv.' + l); } RT.lv = l; renderAll(); }
};
RT.take = function (i) { parent.VoxRoom.seatTake(i).then(function () { toast('You are on mic (No.' + (i + 1) + ')'); }, rtFail); };
RT.leaveSeat = function () { parent.VoxRoom.seatLeave().then(function () { toast('You left the mic'); }, rtFail); };
RT.chat = function (t) { parent.VoxRoom.chatSend(t).catch(rtFail); };
RT.kick = function (i) { parent.VoxRoom.seatKick(i).catch(rtFail); };
RT.lockSeat = function (i, on) { parent.VoxRoom.seatLock(i, on).then(function () { toast('Seat ' + (i + 1) + (on ? ' locked' : ' unlocked')); }, rtFail); };
RT.seatMute = function (i, on) { parent.VoxRoom.seatMute(i, on).then(function () { toast(on ? 'Seat muted' : 'Seat unmuted'); }, rtFail); };
RT.kickUser = function (pid) { parent.VoxRoom.kickUser(pid).then(function () { toast('User removed from the room'); }, rtFail); };
RT.chatBan = function (pid) { parent.VoxRoom.chatBan(pid).then(function (r) { toast(r && r.banned ? 'Chat banned' : 'Chat restored'); }, rtFail); };
RT.setAdmin = function (id, on) { if (RT.role !== 'owner' && RT.role !== 'god') { toast('Only the room owner or God of Power can manage admins'); return; } parent.VoxRoom.setAdmin(id, on).then(function () { toast(on ? 'Room admin assigned' : 'Room admin removed'); }, rtFail); };
RT.godUserAction = function (id, action) { if (RT.role !== 'god') { toast('God of Power permission required'); return; } var reason = prompt('Reason for '+action+' (required):'); if (!reason) return; parent.VoxRoom.godUserAction(String(id), action, reason).then(function(){toast('Official moderation action completed');},rtFail); };
RT.leave = function () { RT.ready = false; try { parent.VoxRoom.leave(); parent.VoxRoom.detach(); } catch (e) { /* ignore */ } };
RT.seatMenu = function (i) {
  var s = S.seats[i], it = [], mod = RT.canMod();
  if (s.user) { vxCard(i, false); return; }
  if (s.user) {
    it.push(['Leave mic', leaveSeat]);
    it.push([micOn ? 'Mute mic' : 'Unmute mic', function () { if (s.muted) { toast('Your seat is muted'); return; } micOn = !micOn; syncBar(); renderSeats(); toast(micOn ? 'Mic on' : 'Mic muted'); }]);
  } else if (s.locked) {
    if (!mod) { toast('This seat is locked'); return; }
    it.push(['Take mic', function () { takeSeat(i); }]);
    it.push(['Unlock seat', function () { parent.VoxRoom.seatLock(i, false).then(function () { toast('Seat ' + (i + 1) + ' unlocked'); }, rtFail); }]);
  } else {
    it.push(['Take mic', function () { takeSeat(i); }]);
    if (mod) {
      it.push([s.muted ? 'Unmute seat' : 'Mute seat', function () { parent.VoxRoom.seatMute(i, !s.muted).then(function () { toast(s.muted ? 'Seat unmuted' : 'Seat muted'); }, rtFail); }]);
      it.push(['Lock seat', function () { parent.VoxRoom.seatLock(i, true).then(function () { toast('Seat ' + (i + 1) + ' locked'); }, rtFail); }]);
    }
  }
  menu('Seat No.' + (i + 1), it);
};
try { if (parent && parent !== window && parent.VoxRoom && parent.VOX_ROOM_ID) { setTimeout(function () { parent.VoxRoom.attach(rtAdapter); RT.cgRefresh(true); }, 0); } } catch (e) { /* standalone: original local behaviour */ }

// ---- private messages (server-backed; peers' text is NEVER treated as an image or HTML) ----
var RTDM = {};
function rtDmText(t) { t = String(t); return t.indexOf('img:') === 0 ? '\u200b' + t : t; } // original dmBubble would turn "img:..." into an <img src> — never for server text
function dmBubbleIn(t, u, inner) {
  var av = u.photo ? '@@LT@@img src="' + u.photo + '">' : esc(String(u.name || '?').charAt(0));
  return '@@LT@@div style="display:flex;justify-content:flex-start;align-items:flex-start;gap:24px;margin:30px 48px 0">@@LT@@div class="rkAv" style="width:136px;height:136px;border-radius:50%;overflow:hidden;flex:none;background:' + esc(u.color || '#888') + ';display:flex;align-items:center;justify-content:center;color:#fff;font-size:68px">' + av + '@@LT@@/div>@@LT@@div style="background:#fff;border-radius:30px;padding:' + (inner ? '14px 20px' : '26px 32px') + ';font-size:46px;line-height:1.35;color:#222;max-width:760px;word-break:break-word">' + (inner || esc(rtDmText(t))) + '@@LT@@/div>@@LT@@/div>';
}
RT.loadConvs = function (cb) {
  parent.VoxRoom.dmList().then(function (r) {
    CONVS = (r.conversations || []).map(function (c) {
      var p = c.peer || {}, d = new Date(c.last && c.last.createdAt);
      return { id: String(p.id), name: p.displayName || 'User', date: isNaN(d.getTime()) ? '' : d.toLocaleDateString(), col: rtColor(p.id), photo: rtPhoto(p), prev: (c.last && c.last.body) || '', unread: c.unread || 0 };
    });
  }, function () { CONVS = []; }).then(function () { cb(); });
};
RT.dmAttach = function (u, ov, $o) {
  var pid = String(u.pid), box = $o('#ucMsgs'), body = $o('#ucBody');
  function add(m) { var inner = rtMsgInner(m); box.insertAdjacentHTML('beforeend', m.from === 'me' ? (inner ? rtBubbleMe(inner, m.kind === 'image' ? '12px' : '22px 30px') : dmBubble(rtDmText(m.body))) : dmBubbleIn(m.body, u, inner)); body.scrollTop = body.scrollHeight; }
  box.addEventListener('click', function (e) { var v = e.target && e.target.closest && e.target.closest('.rtVoice'); if (v) rtPlay(v); });
  RTDM[pid] = function (m) { if (!ov.isConnected) { delete RTDM[pid]; return false; } add(m); parent.VoxRoom.dmRead(pid).catch(function () { /* ignore */ }); return true; };
  box.innerHTML = '';
  parent.VoxRoom.dmThread(pid).then(function (r) { (r.messages || []).forEach(add); parent.VoxRoom.dmRead(pid).catch(function () { /* ignore */ }); }, rtFail);
};
// Photo / voice bubbles: only server-issued /uploads/<hash>.<ext> URLs are ever used as a media source.
var RT_UP = /^\/uploads\/[0-9a-f]{32}\.(jpg|png|webp|gif|webm|ogg|m4a|mp3|wav)$/;
function rtMsgInner(m) {
  if (!m || !RT_UP.test(m.mediaUrl || '')) return null;
  if (m.kind === 'image') return '@@LT@@img src="' + m.mediaUrl + '" style="max-width:560px;max-height:700px;border-radius:20px;display:block">';
  if (m.kind === 'voice') { var sec = Math.max(1, Math.round((Number(m.durationMs) || 0) / 1000)); return '@@LT@@div class="rtVoice" data-src="' + m.mediaUrl + '" style="display:flex;align-items:center;gap:24px;font-size:46px;min-width:360px;cursor:pointer">@@LT@@span class="rtVp" style="font-size:56px">\u25B6@@LT@@/span>@@LT@@span>' + sec + '\u2033@@LT@@/span>@@LT@@/div>'; }
  return null;
}
function rtBubbleMe(inner, pad) {
  return '@@LT@@div style="display:flex;justify-content:flex-end;align-items:flex-start;gap:24px;margin:30px 48px 0">@@LT@@div style="background:#cdf5e6;border-radius:30px;padding:' + pad + ';font-size:46px;line-height:1.35;color:#222;max-width:760px;word-break:break-word">' + inner + '@@LT@@/div>@@LT@@div class="rkAv" style="width:136px;height:136px;border-radius:50%;overflow:hidden;flex:none">' + (S.hostPhoto ? '@@LT@@img src="' + S.hostPhoto + '">' : DEF_AV) + '@@LT@@/div>@@LT@@/div>';
}
var rtAud = null, rtAudEl = null;
function rtPlay(v) {
  try {
    var same = rtAudEl === v;
    if (rtAud) { rtAud.pause(); if (rtAudEl) rtAudEl.querySelector('.rtVp').textContent = '\u25B6'; rtAud = null; rtAudEl = null; }
    if (same) return;
    var a = new parent.Audio(v.dataset.src); rtAud = a; rtAudEl = v; v.querySelector('.rtVp').textContent = '\u275A\u275A';
    a.onended = function () { v.querySelector('.rtVp').textContent = '\u25B6'; rtAud = null; rtAudEl = null; };
    a.play().catch(function () { v.querySelector('.rtVp').textContent = '\u25B6'; rtAud = null; rtAudEl = null; toast('Cannot play this voice message'); });
  } catch (e) { toast('Cannot play this voice message'); }
}
RT.dmImage = function (u) {
  var inp = parent.document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = function () {
    var f = inp.files && inp.files[0]; if (!f) return; toast('Sending photo\u2026');
    parent.VoxRoom.dmSendMedia(String(u.pid), 'image', f).then(function (m) { var fn = RTDM[String(u.pid)]; if (fn) fn(m); }, rtFail);
  };
  inp.click();
};
var rtRec = null;
RT.dmVoice = function (u, $o) {
  if (rtRec) { try { rtRec.stop(); } catch (e) { /* already stopped */ } return; }
  var P = parent, mic = $o('#ucMic'), ic = mic && mic.querySelector('svg');
  if (!P.navigator.mediaDevices || !P.MediaRecorder) { toast('Voice messages are not supported on this device'); return; }
  P.navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
    var chunks = [], t0 = Date.now(), mime = '';
    ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].some(function (c) { if (P.MediaRecorder.isTypeSupported(c)) { mime = c; return true; } return false; });
    var rec = mime ? new P.MediaRecorder(stream, { mimeType: mime }) : new P.MediaRecorder(stream);
    var timer = setTimeout(function () { if (rtRec === rec) { try { rec.stop(); } catch (e) { /* ignore */ } } }, 60000);
    if (ic) ic.setAttribute('stroke', '#e53935');
    toast('Recording\u2026 tap the mic again to send');
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = function () {
      clearTimeout(timer); rtRec = null; stream.getTracks().forEach(function (t) { t.stop(); }); if (ic) ic.setAttribute('stroke', '#222');
      var dur = Date.now() - t0; if (dur < 1000) { toast('Hold a little longer to record a voice message'); return; }
      var blob = new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' });
      parent.VoxRoom.dmSendMedia(String(u.pid), 'voice', blob, dur).then(function (m) { var fn = RTDM[String(u.pid)]; if (fn) fn(m); }, rtFail);
    };
    rtRec = rec; rec.start();
  }, function () { toast('Microphone permission is needed to record'); });
};
RT.userBlock = function (pid, name) {
  var V = parent.VoxRoom;
  V.blockStatus(pid).then(function (s) {
    if (s.blocked) { if (!confirm('Unblock ' + name + '?')) return; return V.userUnblock(pid).then(function () { toast(name + ' unblocked'); }); }
    if (!confirm('Block ' + name + '? They will not be able to enter your rooms or message you until you unblock them.')) return;
    return V.userBlock(pid).then(function () { toast(name + ' blocked'); });
  }).catch(rtFail);
};

// ---- ping: real round trip to the server (median of the last few probes); "--ms" while offline ----
(function () {
  var samples = [];
  function paint(ms) {
    var el = document.getElementById('pingMs'); if (!el) return;
    if (ms == null) { el.textContent = '--ms'; el.style.color = '#8a8a8a'; return; }
    el.textContent = ms + 'ms'; el.style.color = ms <= 80 ? '#38d672' : ms <= 200 ? '#ffb02e' : '#ff5a4f';
  }
  function tick() {
    var V = null; try { V = parent && parent.VoxRoom; } catch (e) { V = null; }
    if (!V || !V.ping) return;
    V.ping().then(function (ms) { samples.push(ms); if (samples.length > 5) samples.shift(); var a = samples.slice().sort(function (x, y) { return x - y; }); paint(a[Math.floor(a.length / 2)]); }, function () { samples = []; paint(null); });
  }
  setInterval(tick, 3000); setTimeout(tick, 800);
})();
RT.openSupport = function (cb) {
  parent.VoxRoom.support().then(function (r) {
    if (!r.configured) { toast('Customer service is not available yet'); return; }
    var p = r.user;
    cb({ id: String(p.id), name: p.displayName || 'Customer service', photo: rtPhoto(p), col: rtColor(p.id) });
  }, rtFail);
};
RT.dmSend = function (u, t, ok) { parent.VoxRoom.dmSend(String(u.pid), t).then(function (r) { ok(r.message); }, rtFail); };

// ---- voice: the room only reports seat/mic/speaker state; the parent's LiveKit client does the audio ----
var rtVoicePrev = '';
setInterval(function () {
  if (!RT.ready) return;
  var seated = mySeat() >= 0 || RT.onTop();
  var musicOn = false; try { musicOn = !!(MU && MU.cur >= 0 && !MU.a.paused); } catch (e) { /* no music player */ }
  if (musicOn && !seated && !RT.musicHint) { RT.musicHint = 1; toast('Take a mic seat so everyone in the room can hear the music'); } if (!musicOn) RT.musicHint = 0;
  try { var micLive = !!(micOn && seated); $('#btnMic').classList.toggle('on', micLive); $('#btnMic').classList.toggle('off', !micLive); } catch (e) { /* UI may not be mounted yet */ } // owner seat is not a numbered seat: it must still show on/off correctly
  var frameFx = false; try { var fs = parent.VoxFrame && parent.VoxFrame._store; frameFx = !!(fs && fs.loaded && fs.byId && fs.byId[rtMyId()]); } catch (e) { frameFx = false; }
  var st = (seated ? 1 : 0) + ':' + ((micOn && seated) ? 1 : 0) + ':' + (speakerOn ? 1 : 0) + ':' + ((musicOn && seated) ? 1 : 0) + ':' + (frameFx ? 1 : 0);
  if (st === rtVoicePrev) return; rtVoicePrev = st;
  try { rtMusicHook(); parent.VoxVoice.sync({ roomId: String(parent.VOX_ROOM_ID), seated: seated, mic: micOn && seated, listen: speakerOn, music: musicOn && seated, frameFx: frameFx }); } catch (e) { /* voice client not loaded */ }
}, 400);
try { parent.VoxVoice.onError = function (m) { toast(m); }; } catch (e) { /* ignore */ }

// ---- YouTube room video: ONE shared state kept by the server. Owner/admins drive it; everybody sees/hears the same video ----
var rtVid = { rev: 0, sig: '', seek: 0, off: 0, server: null, t: null };
function rtVidSig(v) { return JSON.stringify([!!v.on, v.cur, !!v.loop, (v.list || []).map(function (x) { return x.t + x.id + '|' + x.title; })]); }
function rtVidState() { vidInit(); return { on: !!S.vid.on, list: (S.vid.list || []).map(function (x) { return { t: x.t, id: x.id, title: x.title }; }), cur: S.vid.cur, loop: !!S.vid.loop }; }
function rtApplyVideo(v, snapshot) {
  if (!v) return;
  if (!snapshot && v.rev && v.rev <= rtVid.rev) return;                 // stale / duplicate push
  rtVid.rev = v.rev || 0; rtVid.server = v;
  rtVid.off = Number(v.serverNow) ? Number(v.serverNow) - Date.now() : 0;  // server clock offset
  S.vid = { on: !!v.on, list: (v.list || []).map(function (x) { return { t: x.t, id: x.id, title: x.title, thumb: x.thumb || '' }; }), cur: typeof v.cur === 'number' ? v.cur : -1, loop: !!v.loop };
  rtVid.sig = rtVidSig(S.vid);
  vidAuto = !!(v.on && v.playing);
  // Someone joining late (or reconnecting) starts where the room is, not at 0:00
  var secs = v.playing && v.startedAt ? Math.floor((Date.now() + rtVid.off - Number(v.startedAt)) / 1000) : 0;
  rtVid.seek = secs > 3 ? Math.min(secs, 21600) : 0;
  if (!snapshot) { renderAll(); rtVid.seek = 0; } else setTimeout(function () { rtVid.seek = 0; }, 0);
}
function rtVidPush() {
  if (!RT.ready || !S.vid) return;
  var sig = rtVidSig(S.vid); if (sig === rtVid.sig) return;
  if (!RT.canMod()) {   // viewers cannot change the shared video: put the room's state back
    toast('Only the owner or admins can control the video');
    rtApplyVideo(Object.assign({}, rtVid.server || { on: false, list: [], cur: -1, loop: false, playing: false }, { rev: 0 }), true); renderAll(); return;
  }
  rtVid.sig = sig; clearTimeout(rtVid.t);
  rtVid.t = setTimeout(function () { parent.VoxRoom.videoSet(rtVidState()).catch(rtFail); }, 80);
}
var _rtSave = save;
save = function () { _rtSave.apply(this, arguments); try { rtVidPush(); } catch (e) { /* never block saving */ } };

// ---- music: the player's audio is mixed into the room voice stream so EVERYONE hears it (needs a mic seat) ----
function rtMusicHook() {
  if (RT.musicHooked) return; RT.musicHooked = 1;
  try {
    var AC = window.AudioContext || window.webkitAudioContext; if (!AC || !MU || !MU.a) return;
    var ac = new AC(), src = ac.createMediaElementSource(MU.a), dest = ac.createMediaStreamDestination();
    src.connect(ac.destination); src.connect(dest);
    var wake = function () { if (ac.state === 'suspended') { try { ac.resume().catch(function () { /* ignore */ }); } catch (e) { /* ignore */ } } };
    MU.a.addEventListener('play', wake); document.addEventListener('pointerdown', wake, true); document.addEventListener('touchend', wake, true); wake();
    RT.musicCtx = ac; parent.VoxVoice.setMusicStream(dest.stream);
  } catch (e) { /* the music keeps playing locally only */ }
}

(function () {
  var ytFails = 0;
  // The player lives in a real same-origin page (/yt.html): YouTube refuses many embeds that are nested in a srcdoc document.
  vidSrc = function (v) { return '/yt.html?' + (v.t === 'pl' ? 'list=' : 'v=') + encodeURIComponent(v.id) + '&a=' + (vidAuto ? 1 : 0) + '&l=' + ((S.vid && S.vid.loop) ? 1 : 0) + '&s=' + (rtVid.seek || 0); };
  var _vidAdd = vidAdd, _vidOpen = vidOpen;
  var deny = function () { toast('Only the owner or admins can control the video'); return false; };
  vidOpen = function () { if (RT.ready && !RT.canMod()) return deny(); return _vidOpen.apply(this, arguments); };
  function addNow(txt, title) {
    var ok = _vidAdd(txt);
    var l = S.vid && S.vid.list; if (ok && title && l && l.length) { l[l.length - 1].title = String(title).slice(0, 120); save(); }
    return ok;
  }
  vidAdd = function (txt) {
    if (RT.ready && !RT.canMod()) return deny();
    var p = vidParse(txt);
    if (!p || p.t !== 'v') return _vidAdd(txt);
    try {
      fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + p.id)).then(function (r) {
        if (r.status === 401 || r.status === 403 || r.status === 404) { toast('This video cannot be played in the room (embedding disabled or unavailable). Try another one.'); return; }
        return r.json().then(function (j) { addNow(txt, j && j.title); }, function () { addNow(txt); });
      }, function () { addNow(txt); });
    } catch (e) { return addNow(txt); }
    return true;
  };
  function hook(f) {
    f.addEventListener('load', function () {
      try {
        f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'vox', channel: 'widget' }), '*');
        f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onError'] }), '*');
      } catch (e) { /* ignore */ }
    });
  }
  window.addEventListener('message', function (e) {
    if (typeof e.data !== 'string' || (e.origin.indexOf('youtube') < 0 && e.origin !== location.origin)) return;
    var d; try { d = JSON.parse(e.data); } catch (x) { return; }
    if (!d) return;
    if (d.event === 'onEnded') {   // next item of the shared list (only a moderator's device decides, everybody follows)
      if (RT.ready && RT.canMod() && S.vid && !S.vid.loop && S.vid.list && S.vid.cur + 1 < S.vid.list.length) setTimeout(function () { vidPlay(S.vid.cur + 1); }, 600);
      return;
    }
    if (d.event !== 'onError') return;
    ytFails++;
    toast('This video cannot be played in the room (the owner disabled embedding)');
    if ((!RT.ready || RT.canMod()) && S.vid && S.vid.list && S.vid.cur + 1 < S.vid.list.length && ytFails < 5) { setTimeout(function () { vidPlay(S.vid.cur + 1); }, 1200); }
  });
  var box = $('#vidBox');
  if (box && window.MutationObserver) {
    new MutationObserver(function () { var f = $('#vidFrame'); if (f && !f.__vx) { f.__vx = 1; ytFails = 0; hook(f); } }).observe(box, { childList: true });
  }
})();

// Entry-effect sound: a touch inside the room screen also unlocks audio on the parent page (where the effect plays).
document.addEventListener('pointerdown', function () { try { parent.VoxVehicle.unlockAudio(); } catch (e) { /* standalone */ } }, true);

// The owner tapping the own hot seat gets no pop-up at all (neither the card nor the menu). Other people still see the owner's card.
var rtOwnerCard = typeof openOwnerCard === 'function' ? openOwnerCard : null;
if (rtOwnerCard) openOwnerCard = function () {
  if (!(window.__rt && __rt.ready)) { rtOwnerCard(); return; }
  if (__rt.role === 'owner' || RT.throne || !RT.owner) return;   // hostTap() already handles these
  var u = rtUser(RT.owner); u.role = 'owner';   // the OWNER's own name, level and tags, read from the server
  rpFetch(u, true).then(function () { vxWho = u; try { vxCard(-1, true); } finally { vxWho = null; } }, rtFail);
};

// ---- Live speaking: "Royal Inferno" fire ring around whoever is talking OR playing music; every user in the room sees it ----
var SPKX = {};   // public user id -> time until which that user counts as speaking (refreshed by the server relay)
function spkLive(id) { return !!id && (SPKX[String(id)] || 0) > Date.now(); }
function spkMusicOn() { try { return !!(MU && MU.cur >= 0 && MU.a && !MU.a.paused); } catch (e) { return false; } }
// Me: the mic really picks up voice (vad), or my music player is playing. Only while I hold a seat and am not muted by the room.
function spkMeActive() {
  try {
    var me = mySeat(), top = RT.onTop();
    if (me < 0 && !top) return false;
    if (me >= 0 && S.seats[me].muted) return false;
    var voice = false; try { voice = !!(micOn && vadState === 2 && Date.now() < vadHold); } catch (e) { /* voice detector not ready */ }
    return !!(voice || spkMusicOn());
  } catch (e) { return false; }
}
function spkSeat(i) {
  var s = S.seats[i]; if (!s || !s.user) return false;
  return s.user.me ? spkMeActive() : spkLive(s.user.id);
}
function spkHost() {
  if (!S.ownerOn) return false;
  if (S.ownerMe) return spkMeActive();
  return !!(RT.throne && spkLive(RT.throne.id));
}
(function () {
  // Receive: one parent-level listener, pointed at the newest room page (the room iframe can be re-created).
  try {
    parent.__vxSpkTarget = SPKX;
    if (parent.VoxRoom && parent.VoxRoom.on && parent.VoxRoom.off) {
      var room = parent.VoxRoom, onEvt = function (d) { var m = parent.__vxSpkTarget; if (m && d && d.userId != null) m[String(d.userId)] = d.speaking ? Date.now() + 2600 : 0; };
      room.on('voice:speaking', onEvt);
      window.addEventListener('pagehide', function () { room.off('voice:speaking', onEvt); });
    }
  } catch (e) { /* standalone page */ }
  // Send: on start, then a heartbeat while it lasts, then one "stopped" (receivers also time out by themselves).
  var sent = false, beat = 0;
  setInterval(function () {
    try {
      var on = spkMeActive(), t = Date.now();
      if (on && (!sent || t - beat > 1200)) { sent = true; beat = t; parent.VoxRoom.speaking(true); }
      else if (!on && sent) { sent = false; parent.VoxRoom.speaking(false); }
    } catch (e) { /* cosmetic only */ }
  }, 250);

  // Look: replaces the old green halo.
  if (document.getElementById('vx-fire-css')) return;
  var css = document.createElement('style'); css.id = 'vx-fire-css';
  css.textContent = '@media(prefers-reduced-motion:no-preference){html body .seat.speak,html body #hostAv.speak{animation:none!important;filter:none!important;box-shadow:none!important}}' +
    'canvas.vx-fire{position:absolute;left:-47px;top:-47px;width:250px;height:250px;pointer-events:none;z-index:0}' +
    '@media(prefers-reduced-motion:reduce){canvas.vx-fire{display:none}}';
  document.head.appendChild(css);

  var CX = 350, CY = 350, R = 205, K = 256 / 700, PT = 180;
  function rnd() { return Math.random(); }
  function make(cv) {
    var f = { t: rnd() * 6, sp: [], em: [] }, i;
    for (i = 0; i < 70; i++) f.sp.push({ a: rnd() * 6.283, r: 220 + rnd() * 120, s: (.003 + rnd() * .014) * (rnd() < .5 ? 1 : -1), z: 1.2 + rnd() * 4, l: rnd() * 6.28 });
    for (i = 0; i < 24; i++) f.em.push({ a: rnd() * 6.283, r: 190 + rnd() * 100, s: .01 + rnd() * .02, z: 2 + rnd() * 5 });
    cv._f = f;
  }
  function ring(ctx, f, off, amp, freq) {
    ctx.beginPath();
    for (var i = 0; i <= PT; i++) {
      var a = i * 6.2832 / PT, w = Math.sin(a * freq + f.t * 4 + off) * amp + Math.cos(a * 17 - f.t * 3 + off) * 5 + Math.sin(a * 6 + f.t * 2) * 4, r = R + w + off * 2;
      var x = CX + Math.cos(a) * r, y = CY + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  function glow(ctx, f, col, lw, blur, off, amp, spd) {
    ctx.save(); ctx.translate(CX, CY); ctx.rotate(f.t * spd); ctx.translate(-CX, -CY);
    ring(ctx, f, off, amp, 12 + off);
    ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.shadowColor = col; ctx.shadowBlur = blur * K; ctx.stroke(); ctx.restore();
  }
  function tongues(ctx, f) {
    var cols = ['rgba(255,110,10,.7)', 'rgba(255,165,15,.7)', 'rgba(255,210,45,.65)'];
    ctx.save(); ctx.lineCap = 'round'; ctx.shadowColor = '#ff6500'; ctx.shadowBlur = 20 * K;
    for (var b = 0; b < 3; b++) {
      ctx.beginPath();
      for (var i = b; i < 66; i += 3) {
        var a = i * 6.2832 / 66, len = 12 + Math.abs(Math.sin(f.t * 5 + i * .8)) * 27 + rnd() * 6, r = R + Math.sin(f.t * 3 + i) * 8;
        ctx.moveTo(CX + Math.cos(a) * r, CY + Math.sin(a) * r);
        ctx.quadraticCurveTo(CX + Math.cos(a + .08) * r, CY + Math.sin(a + .08) * r, CX + Math.cos(a) * (r + len), CY + Math.sin(a) * (r + len));
      }
      ctx.strokeStyle = cols[b]; ctx.lineWidth = 3 + b * .8 + rnd() * 1.5; ctx.stroke();
    }
    ctx.restore();
  }
  function sparks(ctx, f, dt) {
    var m = dt / .016, i, p, x, y, al;
    ctx.shadowBlur = 0;
    for (i = 0; i < f.sp.length; i++) {
      p = f.sp[i]; p.a += p.s * m; x = CX + Math.cos(p.a) * p.r; y = CY + Math.sin(p.a) * p.r; al = .25 + .75 * Math.abs(Math.sin(f.t * 4 + p.l));
      ctx.fillStyle = 'rgba(255,' + (120 + Math.floor(al * 120)) + ',25,' + al.toFixed(2) + ')'; ctx.beginPath(); ctx.arc(x, y, p.z, 0, 6.2832); ctx.fill();
    }
    ctx.fillStyle = '#ffd35a';
    for (i = 0; i < f.em.length; i++) {
      p = f.em[i]; p.a += p.s * m; p.r -= .08 * m; if (p.r < 180) p.r = 280;
      ctx.beginPath(); ctx.arc(CX + Math.cos(p.a) * p.r, CY + Math.sin(p.a) * p.r, p.z * .6, 0, 6.2832); ctx.fill();
    }
  }
  function draw(cv, dt) {
    var f = cv._f, ctx = cv.getContext('2d'); f.t += dt;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.setTransform(K, 0, 0, K, 0, 0);
    glow(ctx, f, '#ff2600', 24, 45, 1, 10, .35); glow(ctx, f, '#ff6500', 17, 40, 2, 8, -.55); glow(ctx, f, '#ffae00', 10, 35, 3, 6, .8);
    glow(ctx, f, '#ffe05a', 5, 30, 4, 4, -.7); glow(ctx, f, '#fff6bd', 2, 25, 5, 2, .45);
    tongues(ctx, f); sparks(ctx, f, dt);
  }
  function sync() {
    var els = [].slice.call(document.querySelectorAll('#seats .seat.speak')), h = document.getElementById('hostAv');
    if (h && h.classList.contains('speak')) els.push(h);
    els.forEach(function (el) {
      if (el.querySelector('canvas.vx-fire')) return;
      var cv = document.createElement('canvas'); cv.className = 'vx-fire'; cv.width = 256; cv.height = 256; make(cv); el.insertBefore(cv, el.firstChild);
    });
    [].slice.call(document.querySelectorAll('canvas.vx-fire')).forEach(function (cv) { var p = cv.parentNode; if (!p || !p.classList.contains('speak')) cv.remove(); });
  }
  var last = 0;
  function loop(ts) {
    requestAnimationFrame(loop);
    if (ts - last < 33) return;
    var dt = Math.min(.05, (ts - last) / 1000); last = ts;
    try { sync(); [].slice.call(document.querySelectorAll('canvas.vx-fire')).forEach(function (cv) { draw(cv, dt); }); } catch (e) { /* never break the room */ }
  }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(loop);
})();

// ---- Animated seat emoji (Lottie) ----
// Replaces the old text-emoji picker. Only a user who sits on a seat (numbered seat or the owner's top seat) can send one; everybody in the
// room sees the animation on top of THAT user's avatar for a few seconds (the sender sees it too). Animations: /assets/emoji/<code>.json
var VXE_CODES = ['anxious-with-sweat', 'biting-lip', 'broken-heart', 'concerned', 'cry', 'dizzy-face', 'exhale', 'flushed', 'grin', 'grinning', 'heart-eyes', 'heart-face', 'holding-back-tears', 'hot-face', 'kissing-heart', 'kissing-smiling-eyes', 'laughing', 'loudly-crying', 'money-face', 'monocle', 'mouth-open', 'partying-face', 'peeking', 'pensive', 'pleading', 'rage', 'red-heart', 'rofl', 'rolling-eyes', 'screaming', 'sleep', 'sleepy', 'smile', 'smiling-eyes-with-hand-over-mouth', 'smirk', 'sneeze', 'squinting-tongue', 'stuck-out-tongue', 'sunglasses-face', 'thinking-face', 'vomit', 'warm-smile', 'yawn', 'zany-face'];
var VXE_MS = 3800, VXE_MAX = 8;
var vxeLib = null, vxeCache = {}, vxeLive = [];
function vxeLoadLib() {
  if (window.lottie && window.lottie.loadAnimation) return Promise.resolve(window.lottie);
  if (vxeLib) return vxeLib;
  var srcs = ['/js/lottie.min.js', 'https://cdn.jsdelivr.net/npm/lottie-web@5.12.2/build/player/lottie.min.js'];
  function one(i) {
    return new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = srcs[i]; s.async = true;
      s.onload = function () { window.lottie && window.lottie.loadAnimation ? ok(window.lottie) : no(new Error('lottie missing')); };
      s.onerror = function () { no(new Error('load failed')); }; document.head.appendChild(s);
    }).catch(function (e) { if (i + 1 < srcs.length) return one(i + 1); throw e; });
  }
  vxeLib = one(0).catch(function (e) { vxeLib = null; throw e; });
  return vxeLib;
}
function vxeData(code) {
  if (!vxeCache[code]) vxeCache[code] = fetch('/assets/emoji/' + encodeURIComponent(code) + '.json').then(function (r) { if (!r.ok) throw new Error('emoji ' + r.status); return r.json(); }).catch(function (e) { delete vxeCache[code]; throw e; });
  return vxeCache[code];
}
function vxeCss() {
  if (document.getElementById('vxe-css')) return;
  var st = document.createElement('style'); st.id = 'vxe-css';
  st.textContent = '.vxe-ov{position:fixed;pointer-events:none;z-index:60;transition:opacity .35s;will-change:left,top}.vxe-ov.out{opacity:0}' +
    '.vxe-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:14px;max-height:760px;overflow-y:auto;padding:6px 4px 20px;-webkit-overflow-scrolling:touch}' +
    '.vxe-cell{aspect-ratio:1/1;border-radius:26px;background:rgba(255,255,255,.07);display:flex;align-items:center;justify-content:center;cursor:pointer;padding:8px;transition:transform .12s,background .12s}' +
    '.vxe-cell:active{transform:scale(.92);background:rgba(255,255,255,.18)}.vxe-cell>div{width:100%;height:100%;pointer-events:none}' +
    '.vxe-note{text-align:center;opacity:.75;font-size:30px;padding:30px 10px}';
  document.head.appendChild(st);
}
// Which avatar element belongs to this user: a numbered seat, or the owner's top seat.
function vxeTarget(uid) {
  uid = String(uid); var el = null;
  try {
    if (RT.throne && String(RT.throne.id) === uid) el = document.getElementById('hostAv');
    if (!el) for (var i = 0; i < S.seats.length; i++) { var u = S.seats[i].user; if (u && (String(u.id) === uid || (u.me && uid === rtMyId()))) { el = document.querySelector('#seats .seat[data-i="' + i + '"]'); break; } }
  } catch (e) { el = null; }
  return el;
}
function vxeRect(el) { var a = el.querySelector('.sav') || el, r = a.getBoundingClientRect(); return r.width > 4 ? r : el.getBoundingClientRect(); }
function vxeStop(h) { try { h.anim && h.anim.destroy(); } catch (e) { /* already gone */ } if (h.ov && h.ov.parentNode) h.ov.parentNode.removeChild(h.ov); var k = vxeLive.indexOf(h); if (k >= 0) vxeLive.splice(k, 1); }
function vxeShow(uid, code) {
  if (VXE_CODES.indexOf(code) < 0 || !vxeTarget(uid)) return;
  uid = String(uid);
  vxeLive.filter(function (h) { return h.uid === uid; }).forEach(vxeStop);          // a new emoji replaces the user's previous one
  while (vxeLive.length >= VXE_MAX) vxeStop(vxeLive[0]);
  vxeCss();
  Promise.all([vxeLoadLib(), vxeData(code)]).then(function (r) {
    var el = vxeTarget(uid); if (!el) return;
    vxeLive.filter(function (h) { return h.uid === uid; }).forEach(vxeStop);
    var ov = document.createElement('div'); ov.className = 'vxe-ov'; document.body.appendChild(ov);
    var h = { uid: uid, ov: ov, anim: null, t0: Date.now() };
    try { h.anim = r[0].loadAnimation({ container: ov, renderer: 'svg', loop: true, autoplay: true, animationData: JSON.parse(JSON.stringify(r[1])), rendererSettings: { preserveAspectRatio: 'xMidYMid meet', progressiveLoad: true } }); }
    catch (e) { vxeStop(h); return; }
    vxeLive.push(h);
    (function follow() {                    // seats re-render / move (PK, video mode): keep the emoji glued to the avatar
      if (vxeLive.indexOf(h) < 0) return;
      var age = Date.now() - h.t0; if (age > VXE_MS) { vxeStop(h); return; }
      if (age > VXE_MS - 350) ov.classList.add('out');
      var t = vxeTarget(uid); if (!t) { vxeStop(h); return; }
      var q = vxeRect(t), size = Math.round(q.width * 1.12);
      ov.style.width = ov.style.height = size + 'px'; ov.style.left = Math.round(q.left + q.width / 2 - size / 2) + 'px'; ov.style.top = Math.round(q.top + q.height / 2 - size / 2) + 'px';
      requestAnimationFrame(follow);
    })();
  }).catch(function () { /* cosmetic only: no animation player / file, nothing else breaks */ });
}
function vxeIAmSeated() { try { return mySeat() >= 0 || !!(RT.throne && RT.throne.me); } catch (e) { return false; } }
function vxeSend(code) {
  if (!vxeIAmSeated()) { toast('ইমোজি দেখাতে আগে সিটে বসুন'); return; }
  if (window.__rt && __rt.ready) {
    parent.VoxRoom.emoji(code).then(null, function (e) { toast((e && e.code === 'not_seated') ? 'ইমোজি দেখাতে আগে সিটে বসুন' : ((e && e.code === 'rate_limited') ? 'একটু পরে আবার চেষ্টা করুন' : 'ইমোজি পাঠানো যায়নি')); });
  } else vxeShow(rtMyId() || '0', code);   // offline preview of my own seat
}
function vxeOpen() {
  if (!vxeIAmSeated()) { toast('ইমোজি দেখাতে আগে সিটে বসুন'); return; }
  vxeCss();
  openSheet('<h2>Emoji</h2><div class="vxe-grid" id="vxeGrid"></div>', function (sh) {
    var grid = sh.querySelector('#vxeGrid'), cells = [];
    VXE_CODES.forEach(function (c) {
      var d = document.createElement('div'); d.className = 'vxe-cell'; d.setAttribute('data-c', c); var box = document.createElement('div'); d.appendChild(box); grid.appendChild(d); cells.push(d);
      d.onclick = function () { closeSheet(); vxeSend(c); };
    });
    // Previews animate only while visible (44 live animations at once would be heavy on phones); they are created lazily.
    vxeLoadLib().then(function (lib) {
      var made = {};
      function ensure(d) {
        var c = d.getAttribute('data-c'); if (made[c]) return made[c];
        made[c] = { anim: null }; vxeData(c).then(function (j) { if (!d.isConnected) return; made[c].anim = lib.loadAnimation({ container: d.firstChild, renderer: 'svg', loop: true, autoplay: true, animationData: JSON.parse(JSON.stringify(j)) }); }).catch(function () { /* preview only */ });
        return made[c];
      }
      if (typeof IntersectionObserver === 'function') {
        var io = new IntersectionObserver(function (es) { es.forEach(function (e) { var m = ensure(e.target); if (m.anim) { e.isIntersecting ? m.anim.play() : m.anim.pause(); } }); }, { root: grid, threshold: .05 });
        cells.forEach(function (d) { io.observe(d); });
      } else cells.slice(0, 15).forEach(ensure);
    }).catch(function () { grid.insertAdjacentHTML('beforebegin', '<div class="vxe-note">অ্যানিমেশন প্লেয়ার লোড হয়নি — ইমোজি বাছাই করে পাঠানো যাবে</div>'); cells.forEach(function (d) { d.firstChild.textContent = d.getAttribute('data-c').slice(0, 2); }); });
  });
}
(function () {
  // Receive: ONE listener on the parent connection, pointed at the newest room page (the room iframe can be re-created).
  try {
    parent.__vxEmoTarget = vxeShow;
    if (parent.VoxRoom && parent.VoxRoom.on && parent.VoxRoom.off) {
      var room = parent.VoxRoom, onEvt = function (d) { var f = parent.__vxEmoTarget; if (f && d && d.userId != null && d.code) try { f(d.userId, String(d.code)); } catch (e) { /* cosmetic */ } };
      room.on('voice:emoji', onEvt);
      window.addEventListener('pagehide', function () { room.off('voice:emoji', onEvt); });
    }
  } catch (e) { /* standalone page */ }
})();
