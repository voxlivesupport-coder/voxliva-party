/* ---------- REAL profiles inside the room (seat tap, ranking tap, followers / following lists) ----------
   Everything here reads and writes the SERVER (parent.VoxApi -> /api/users/...). Nothing is invented on the phone: no hash-based
   follower / following / visitor numbers, no local-only follow flags. Runs inside the room iframe, same scope as the original room code. */
var RP = { refreshers: [], bound: false };
function rpApi(path, opts) { return parent.VoxApi.api(path, opts || {}); }
function rpPhotoOk(p) { return (typeof p === 'string' && /^\/uploads\/[A-Za-z0-9_.\-\/]+$/.test(p)) ? p : null; }
function rpErr(e) { try { return parent.VoxApi.errText(e); } catch (x) { return 'Something went wrong'; } }
// The user's REAL photo when there is one, otherwise the first letter (same look as before).
function rpAvatar(u, fs) {
  var p = rpPhotoOk(u && u.photo);
  if (p) return '<img src="' + esc(p) + '" alt="">';
  return '<div class="gav" style="background:' + ((u && u.color) || '#7a6cc8') + ';font-size:' + fs + 'px">' + esc(String((u && u.name) || '?').charAt(0)) + '</div>';
}
function rpIsMe(u) { return !!(u && (u.me || u.isMe || String(u.pid || u.id) === rtMyId())); }
function rpGender(u) {
  if (u && u.gender === 'female') return { sym: '\u2640', bg: '#f06ab0', show: true };
  if (u && u.gender === 'male') return { sym: '\u2642', bg: '#3a9cf0', show: true };
  return { sym: '', bg: '#3a9cf0', show: false };
}
// Copy the server profile onto the room's user object.
function rpApply(u, p) {
  u.name = p.displayName || u.name; u.photo = rpPhotoOk(p.photoUrl); u.bio = p.bio || ''; u.gender = p.gender || null;
  u.fol = Number(p.followers) || 0; u.fng = Number(p.following) || 0; u.vis = Number(p.visitors) || 0;
  u.liveRoom = p.roomId || null; u.isFol = !!p.isFollowing; u.isMe = !!p.isMe; if (p.level) u.level = p.level; if (p.gifted != null) { u.gifted = p.gifted; u.rcvd = p.received || 0; } u.tags = Array.isArray(p.tags) ? p.tags : [];
}
// peek=true: read only, never counts as a profile visit (live refreshes, list buttons, the small seat popup).
function rpFetch(u, peek) {
  return rpApi('/api/users/' + encodeURIComponent(u.pid) + (peek ? '?peek=1' : '')).then(function (d) { rpApply(u, d.profile); return u; });
}
// Follow / unfollow on the SERVER, then re-read the real counts. done() runs when it is finished (success or not).
function rpFollowToggle(u, done) {
  if (rpIsMe(u)) { toast('You cannot follow yourself'); if (done) done(); return; }
  if (u._rpBusy) return; u._rpBusy = true;
  var on = !u.isFol;
  parent.VoxApi.setFollow(u.pid, on).then(function () {
    u.isFol = on; u.fol = Math.max(0, (Number(u.fol) || 0) + (on ? 1 : -1));
    try { parent.VoxApi.syncFollows(); } catch (e) { /* the parent's own lists catch up on their next open */ }
    return rpFetch(u, true).catch(function () { /* the optimistic number above stays until the next refresh */ });
  }).catch(function (e) { toast(rpErr(e)); }).then(function () { u._rpBusy = false; if (done) done(); });
}
// Real-time: when anybody follows / unfollows, every open profile / list in this room re-reads the server.
function rpWatch(pid) {
  try {
    if (!RP.bound && parent.VoxRoom && parent.VoxRoom.on) {
      var room = parent.VoxRoom, onFollow = function () { try { rpRefreshAll(); } catch (e) { /* this room screen was closed */ } };
      room.on('follow:changed', onFollow);
      window.addEventListener('pagehide', function () { if (room.off) room.off('follow:changed', onFollow); RP.bound = false; });
      RP.bound = true;
    }
    if (parent.VoxRoom && parent.VoxRoom.emit) parent.VoxRoom.emit('profile:watch', { userId: String(pid || '') }).catch(function () { /* realtime is a bonus; the screen still works */ });
  } catch (e) { /* ignore */ }
}
function rpRegister(ov, fn) { RP.refreshers = RP.refreshers.filter(function (r) { return r.ov.isConnected; }); RP.refreshers.push({ ov: ov, fn: fn }); }
function rpRefreshAll() { RP.refreshers = RP.refreshers.filter(function (r) { return r.ov.isConnected; }); RP.refreshers.forEach(function (r) { r.fn(); }); }

// Profile / list screens: newest on top, never twice, and Android/browser Back closes only the top one (the room stays).
var rpStack = [], rpSkip = 0, rpZ = 90, rpNav = false;
function rpLayer(ov, key) {
  var old = rpStack.filter(function (x) { return x.key === key; })[0];
  if (old) { rpStack.splice(rpStack.indexOf(old), 1); old.ov.remove(); }
  ov.style.zIndex = ++rpZ; rpStack.push({ ov: ov, key: key });
  try {
    if (!old) parent.history.pushState({ voxLayer: rpStack.length }, '');
    if (rpNav) return; rpNav = true;
    var pop = function () { if (rpSkip) { rpSkip--; return; } var t = rpStack.pop(); if (t) t.ov.remove(); };
    parent.addEventListener('popstate', pop);
    window.addEventListener('pagehide', function () { parent.removeEventListener('popstate', pop); });
    new MutationObserver(function () {      // closed with the on-screen arrow: drop its history entry too
      rpStack.slice().forEach(function (x) { if (!x.ov.isConnected) { rpStack.splice(rpStack.indexOf(x), 1); rpSkip++; parent.history.back(); } });
    }).observe(document.getElementById('wrap'), { childList: true });
  } catch (e) { /* no history access: the on-screen arrow still works */ }
}

// Full profile screen (the original design) for ANY user id: from the ranking, from a followers list, ...
function openProfileByPid(pid, name, photo) {
  pid = String(pid || '');
  if (!/^\d{8}$/.test(pid)) return;
  openProfileUser({ id: pid, pid: pid, name: name || 'User', photo: rpPhotoOk(photo), me: pid === rtMyId(), color: rtColor(pid), role: 'member', fol: null, level: 1 });
}

// Called by the original openProfile once its screen is built: loads the real data and keeps it live.
function rpHydrate(u, ov, $o, fol) {
  var uid = u.pid;
  rpLayer(ov, 'profile:' + uid);
  function paint() {
    fol();
    var n = $o('#pfFng'); if (n) n.textContent = (u.fng == null ? '\u2013' : u.fng);
    var v = $o('#pfVis'); if (v) v.textContent = (u.vis == null ? '\u2013' : u.vis);
    var av = $o('.rkAv'); if (av) av.innerHTML = rpAvatar(u, 110);
    var nm = $o('#pfNm'); if (nm) nm.textContent = u.name;
    var g = rpGender(u), gd = $o('#pfGd'); if (gd) { gd.style.display = g.show ? '' : 'none'; gd.style.background = g.bg; gd.textContent = g.sym; }
    var rb = $o('#pfRoom'); if (rb) { rb.style.display = u.liveRoom ? 'flex' : 'none'; if (u.liveRoom && rb.animate && !rb._vxa) { rb._vxa = 1; rb.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 1200, iterations: Infinity }); }
      rb.onclick = function () { var id = u.liveRoom, back = $o('#pfBack'); if (back) back.click(); if (id && window.parent && window.parent.ppOpenRoom) window.parent.ppOpenRoom(id); }; }
    var bio = $o('#pfBio'); if (bio) bio.textContent = u.bio ? u.bio : 'No biography provided yet';
    var mine = rpIsMe(u), f = $o('#pfFollow'), c = $o('#pfChat');
    if (f) f.style.display = mine ? 'none' : '';
    if (c && mine) c.style.display = 'none';
  }
  function load(peek) { rpFetch(u, peek === true).then(paint).catch(function (e) { paint(); if (u.fol == null) toast(rpErr(e)); }); }
  [['#pfFol', 'followers'], ['#pfFng', 'following']].forEach(function (x) {
    var el = $o(x[0]); if (!el || !el.parentNode) return;
    el.parentNode.style.cursor = 'pointer';
    el.parentNode.onclick = function (e) { e.stopPropagation(); openFollowList(u, x[1]); };
  });
  paint(); load(false); rpWatch(uid); rpRegister(ov, function () { load(true); });
}

// The seat popup (small sheet): real follower number and real follow button.
function rpHydrateCard(u, sh) {
  function paint() {
    var n = sh.querySelector('#pcFolN'); if (n) n.textContent = (u.fol == null ? '\u2013' : u.fol) + ' Followers';
    var b = sh.querySelector('#pcFol'); if (!b) return;
    if (rpIsMe(u)) { b.style.display = 'none'; return; }
    var on = !!u.isFol; b.style.display = '';
    b.textContent = on ? 'Following' : 'Follow';
    b.style.background = on ? '#f1f1f1' : ''; b.style.color = on ? '#999' : '#f5b400'; b.style.border = '4px solid ' + (on ? '#f1f1f1' : '#fcc419');
  }
  paint();
  rpFetch(u, true).then(function () { if (sh.isConnected) paint(); }).catch(function () { /* keeps the 0 / Follow shown */ });
  rpWatch(u.pid); rpRegister(sh, function () { rpFetch(u, true).then(function () { if (sh.isConnected) paint(); }).catch(function () {}); });
}

/* ---------- Followers / Following list (design: title, "- N Followers -" band, big avatar rows, yellow "+ Follow") ---------- */
function openFollowList(owner, tab) {
  var kind = tab === 'following' ? 'following' : 'followers';
  var label = kind === 'following' ? 'Following' : 'Followers';
  var ov = document.createElement('div');
  ov.style.cssText = 'position:absolute;left:0;top:0;width:1080px;height:2400px;z-index:90;background:#fff;color:#222;overflow:hidden';
  ov.innerHTML =
    '<div style="position:absolute;left:0;top:0;width:1080px;height:278px;background:#fff;border-bottom:2px solid #e6e6e6">' +
      '<div id="flBack" style="position:absolute;left:46px;top:150px;cursor:pointer"><svg width="60" height="90" viewBox="0 0 60 90" fill="none" stroke="#222" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path d="M46 12L14 45l32 33"/></svg></div>' +
      '<div style="position:absolute;left:0;right:0;top:150px;text-align:center;font-size:62px;line-height:90px;color:#222">' + label + '</div></div>' +
    '<div id="flBand" style="position:absolute;left:0;top:280px;width:1080px;height:90px;background:#f4f4f4;text-align:center;font-size:44px;line-height:90px;color:#8a8a8a">- 0 ' + label + ' -</div>' +
    '<div id="flBody" style="position:absolute;left:0;top:370px;width:1080px;height:2030px;overflow-y:auto"></div>';
  $('#wrap').appendChild(ov);
  rpLayer(ov, kind + ':' + owner.pid);
  var $o = function (q) { return ov.querySelector(q); };
  var rows = [], total = 0, loading = false, done = false, FALLBACK = kind === 'following' ? 'Adding Information can gain more followers' : 'Adding Information can gain more followers';
  $o('#flBack').onclick = function () { ov.remove(); };
  function rowHtml(r) {
    var btn = '';
    if (!r.isMe) btn = r.isFollowing
      ? '<div data-f="' + esc(r.id) + '" style="flex:none;min-width:190px;box-sizing:border-box;padding:0 26px;height:90px;border-radius:45px;background:#f1f1f1;color:#999;font-size:42px;font-weight:600;text-align:center;line-height:90px;white-space:nowrap;cursor:pointer">Following</div>'
      : '<div data-f="' + esc(r.id) + '" style="flex:none;min-width:190px;box-sizing:border-box;padding:0 26px;height:90px;border-radius:45px;background:linear-gradient(90deg,#ffe83d,#ffd400);color:#222;font-size:42px;font-weight:600;text-align:center;line-height:90px;white-space:nowrap;cursor:pointer">+ Follow</div>';
    return '<div data-p="' + esc(r.id) + '" style="display:flex;align-items:center;height:243px;padding:0 45px;box-sizing:border-box;cursor:pointer">' +
      '<div class="rkAv" style="width:178px;height:178px;border-radius:50%;overflow:hidden;flex:none">' + rpAvatar({ photo: r.photoUrl, name: r.displayName, color: rtColor(r.id) }, 90) + '</div>' +
      '<div style="flex:1;min-width:0;margin:0 28px 0 32px"><div style="font-size:52px;line-height:64px;color:#222;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(r.displayName || r.id) + '</div>' +
      '<div style="font-size:46px;line-height:60px;color:#a0a0a0;margin-top:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(r.bio ? r.bio : FALLBACK) + '</div></div>' + btn + '</div>';
  }
  function paint() {
    $o('#flBand').textContent = '- ' + total + ' ' + label + ' -';
    var b = $o('#flBody');
    b.innerHTML = rows.length ? rows.map(rowHtml).join('') :
      '<div style="text-align:center;padding-top:420px;font-size:52px;color:#9a9a9a">' + (kind === 'following' ? 'Not following anyone yet' : 'No followers yet') + '</div>';
  }
  function load(reset) {
    if (loading || (done && !reset)) return; loading = true;
    var off = reset ? 0 : rows.length;
    rpApi('/api/users/' + encodeURIComponent(owner.pid) + '/' + kind + '?limit=50&offset=' + off).then(function (d) {
      var got = d.users || [];
      rows = reset ? got : rows.concat(got); total = Number(d.total) || rows.length; done = got.length < 50;
      paint();
    }).catch(function (e) { toast(rpErr(e)); }).then(function () { loading = false; });
  }
  var body = $o('#flBody');
  body.addEventListener('scroll', function () { if (body.scrollTop + body.clientHeight > body.scrollHeight - 700) load(false); });
  body.addEventListener('click', function (e) {
    var f = e.target.closest('[data-f]');
    if (f) {
      e.stopPropagation();
      var r = rows.filter(function (x) { return x.id === f.getAttribute('data-f'); })[0]; if (!r) return;
      var u = { pid: r.id, id: r.id, name: r.displayName, isFol: r.isFollowing, fol: 0, me: false };
      rpFollowToggle(u, function () { load(true); });     // re-read the list: an unfollowed person leaves the "Following" list
      return;
    }
    var row = e.target.closest('[data-p]'); if (!row) return;
    var r2 = rows.filter(function (x) { return x.id === row.getAttribute('data-p'); })[0];
    if (r2) openProfileByPid(r2.id, r2.displayName, r2.photoUrl);
  });
  rpWatch(owner.pid); rpRegister(ov, function () { load(true); });
  load(true);
}

// Room ranking: the id and photo travel with every contribution, so a row can open that person's real profile.
function rpRankRows(k) { return rankData(k); }

/* In the live app every profile opened inside the room is the app's full profile page (owner request). */
if (typeof openProfileUser === 'function') {
  var rpOldProfile = openProfileUser;
  openProfileUser = function (u) {
    var pid = u && String(u.pid || (u.me ? rtMyId() : u.id) || '');
    if (window.__rt && __rt.ready && /^\d{8}$/.test(pid) && window.parent !== window && window.parent.vxRoomProfile && window.parent.vxRoomProfile(pid)) return;
    return rpOldProfile.apply(this, arguments);
  };
}
