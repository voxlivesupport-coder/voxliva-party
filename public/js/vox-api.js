/* VoxLiva API bridge. Loaded by the patched index.html; it contains NO UI. The server is the only authority for
   identity and balances: this file only calls authenticated REST endpoints and maps responses to the page's `PP` object. */
(function (w) {
  'use strict';
  var RT_KEY = 'vox_refresh_v1', accessToken = null, refreshing = null;

  var CC = { 'Bangladesh': 'BD', 'India': 'IN', 'Pakistan': 'PK', 'Saudi Arabia': 'SA', 'United Arab Emirates': 'AE', 'Qatar': 'QA', 'Kuwait': 'KW', 'Oman': 'OM', 'Tunisia': 'TN', 'Djibouti': 'DJ', 'Iran': 'IR', 'Indonesia': 'ID', 'Philippines': 'PH', 'Malaysia': 'MY', 'Vietnam': 'VN', 'Thailand': 'TH', 'United Kingdom': 'GB', 'Spain': 'ES', 'Germany': 'DE', 'United States': 'US' };
  var CN = {}; Object.keys(CC).forEach(function (k) { CN[CC[k]] = k; });

  function errText(e) { return (e && e.message) ? e.message : 'Network error'; }
  function rid() { var a = new Uint8Array(12); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function getRT() { try { return localStorage.getItem(RT_KEY) || ''; } catch (e) { return ''; } }
  function setRT(v) { try { if (v) localStorage.setItem(RT_KEY, v); else localStorage.removeItem(RT_KEY); } catch (e) { /* ignore */ } }

  function raw(path, opts) {
    opts = opts || {};
    var headers = {};
    headers['Content-Type'] = opts.blob ? (opts.blob.type || 'image/jpeg') : 'application/json';
    if (opts.auth !== false && accessToken) headers.Authorization = 'Bearer ' + accessToken;
    return fetch(path, { method: opts.method || 'GET', headers: headers, body: opts.blob ? opts.blob : (opts.body ? JSON.stringify(opts.body) : undefined), credentials: 'same-origin' })
      .then(function (r) { return r.json().catch(function () { return { success: false, error: 'bad_response', message: 'Bad server response' }; }).then(function (d) { return { status: r.status, data: d }; }); });
  }
  function fail(d, status) { var e = new Error((d && d.message || 'Request failed') + (d && d.detail ? ' (' + d.detail + ')' : '')); e.code = d && d.error; e.status = status; return e; }

  // One refresh at a time; refresh tokens rotate, so concurrent refreshes would revoke the session.
  function refreshSession() {
    if (refreshing) return refreshing;
    var rt = getRT(); if (!rt) return Promise.reject(Object.assign(new Error('Not signed in'), { code: 'no_session' }));
    refreshing = raw('/api/auth/refresh', { method: 'POST', auth: false, body: { refreshToken: rt } }).then(function (o) {
      if (o.status === 200 && o.data.success) { accessToken = o.data.accessToken; setRT(o.data.refreshToken); return true; }
      if (o.status === 401 || o.status === 403) setRT('');
      throw fail(o.data, o.status);
    }).then(function (v) { refreshing = null; return v; }, function (e) { refreshing = null; throw e; });
    return refreshing;
  }
  function api(path, opts) {
    var run = function () { return raw(path, opts); };
    var first = accessToken ? run() : refreshSession().then(run);
    return first.then(function (o) {
      if (o.status === 401 && (opts || {}).auth !== false) return refreshSession().then(run);
      return o;
    }).then(function (o) { if (o.status >= 200 && o.status < 300 && o.data.success !== false) { if (/^\/api\/games\//.test(path)) syncDiamonds(o.data.balance); return o.data; } throw fail(o.data, o.status); });
  }

  function syncDiamonds(b) {
    var n = b && typeof b === 'object' ? b.diamonds : b;
    if (typeof n !== 'number' || !w.PP || w.PP.diamonds === n) return;
    w.PP.diamonds = n;
    try { w.ppSave(); w.renderAll(); } catch (e) { /* ignore */ }
  }

  // ---- mapping server data -> the page's PP object (display only; the server stays authoritative) ----
  function ledgerToRecords(entries) {
    return (entries || []).map(function (l) {
      var n = Math.abs(l.delta).toLocaleString('en-US'), cur = l.currency === 'beans' ? 'Beans' : 'Diamonds';
      return { t: Date.parse(l.at) || Date.now(), type: String(l.kind).replace(/_/g, ' '), detail: (l.delta > 0 ? '+' : '-') + n + ' ' + cur };
    });
  }
  var activated = false;
  // Runs after every successful load(): shows real counts/photo and routes search + follow through the server (once).
  function activate(p) {
    try { w.VoxApi.applyProfileToDom(p); } catch (e) { /* ignore */ }
    if (activated) return; activated = true;
    if (w.VoxSearch) w.VoxSearch.provider = function (q) { return w.VoxApi.searchProvider(q); };
    w.VoxApi.syncFollows().catch(function () { /* keep cache; every action still needs the server */ });
    if (w.VoxSearch) w.VoxSearch.onEnterRoom = function (u) { if (u && u.roomId && w.ppOpenRoom) { try { w.show('home'); } catch (e) { /* ignore */ } w.ppOpenRoom(u.roomId); } };
    w.VoxApi.startRoomPolling();
    if (w.VoxRoom && w.VoxRoom.connect) w.VoxRoom.connect().catch(function () { /* the Home page retries on its next refresh */ });   // online presence for followers
    w.VoxApi.loadPrivacy().catch(function () { /* toggles stay off until the server answers */ });
  }
  function hasSession() { return !!getRT(); }
  // ---- per-account device caches: nothing remembered on this phone may follow a DIFFERENT account ----
  var UID_KEY = 'vox_uid_v1';
  var USER_CACHE_KEYS = ['vr_state_v2', 'pingpongProfilePhoto', 'pingpong_open_room_v1', 'voxliva_follow_v1', 'vl_gifts'];
  function purgeUserCaches() {
    try {
      USER_CACHE_KEYS.forEach(function (k) { localStorage.removeItem(k); });
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf('vr_state_v3:') === 0 || k.indexOf('vl_gifts:') === 0) localStorage.removeItem(k); });
    } catch (e) { /* ignore */ }
  }
  // Returns true when this device was last used by another account (its caches were just cleared).
  function scopeToUser(id) {
    try {
      var prev = localStorage.getItem(UID_KEY), cur = String(id);
      if (prev === cur) return false;
      purgeUserCaches(); localStorage.setItem(UID_KEY, cur); return true;
    } catch (e) { return false; }
  }
  function load() {
    return Promise.all([api('/api/auth/me'), api('/api/wallet'), api('/api/wallet/ledger?limit=100'), api('/api/users/me'), api('/api/users/me/settings').catch(function () { return null; })]).then(function (r) {
      var u = r[0].user, b = r[1].balance, st = r[1].stats || {}, pr = r[3].profile || {};
      var out = { id: u.id, name: u.displayName, bio: u.bio || '', beans: b.beans, diamonds: b.diamonds, records: ledgerToRecords(r[2].entries),
        gifted: Number(st.gifted) || 0, rcvd: Number(st.received) || 0, photoUrl: u.photoUrl || null, countryCode: u.country || null, country: CN[u.country] || u.country || null, gender: u.gender || null, level: u.level, signed: 0, lastSign: '',
        followers: pr.followers || 0, following: pr.following || 0, visitors: pr.visitors || 0,
        medals: r[4] && r[4].settings && Array.isArray(r[4].settings.wornMedals) ? r[4].settings.wornMedals : ((w.PP && w.PP.medals) || []) };
      if (scopeToUser(out.id)) w.__voxSwitched = true;
      activate(out);
      return out;
    });
  }
  function firebaseLogin(idToken, profile) {
    profile = profile || {};
    return raw('/api/auth/firebase', { method: 'POST', auth: false, body: {
      idToken: String(idToken || ''), displayName: profile.displayName || 'VoxLiva User', country: profile.country || (profile.countryName && CC[profile.countryName]) || undefined, deviceId: deviceId()
    } }).then(function (o) {
      if (o.status !== 200 || !o.data.success) throw fail(o.data, o.status);
      accessToken = o.data.accessToken; setRT(o.data.refreshToken);
      return load();
    });
  }

  // Stable per-install id: lets the server give the welcome Diamonds only once per device (never cleared by logout / account switch).
  function deviceId() {
    try {
      var k = 'vox_device_id_v1', v = localStorage.getItem(k);
      if (!v || !/^[A-Za-z0-9_-]{16,80}$/.test(v)) {
        var a = new Uint8Array(24); (w.crypto || w.msCrypto).getRandomValues(a);
        v = Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); localStorage.setItem(k, v);
      }
      return v;
    } catch (e) { return undefined; }
  }
  function createId(name) {
    return raw('/api/auth/device-register', { method: 'POST', auth: false, body: { displayName: name, deviceId: deviceId() } }).then(function (o) {
      if (o.status !== 201 || !o.data.success) throw fail(o.data, o.status);
      accessToken = o.data.accessToken; setRT(o.data.refreshToken); return load();
    });
  }
  // Onboarding: server creates the account (age gate + validation are enforced there); optional photo is uploaded after.
  function onboard(o) {
    var code = CC[o.country];
    if (!code) return Promise.reject(new Error('Please select a supported country'));
    return raw('/api/auth/device-register', { method: 'POST', auth: false, body: { displayName: o.name, country: code, birthday: o.birthday, gender: o.gender, deviceId: deviceId() } }).then(function (r) {
      if (r.status !== 201 || !r.data.success) throw fail(r.data, r.status);
      accessToken = r.data.accessToken; setRT(r.data.refreshToken);
      if (!o.photoData) return;
      // Phone photos are often larger than the 5 MB server cap: downscale first, like the profile-edit upload does.
      return fetch(o.photoData).then(function (x) { return x.blob(); }).then(shrink).then(function (blob) {
        return api('/api/users/me/photo', { method: 'PUT', blob: blob });
      }).catch(function () { /* photo is optional; account already exists */ });
    }).then(function () { return load(); });
  }
  function checkinState() { return api('/api/checkin'); }
  function checkin() {
    return api('/api/checkin', { method: 'POST' }).then(function (res) { return load().then(function (p) { return { p: p, streak: res.streak, reward: res.reward }; }); });
  }
  function exchange(beans) {
    return api('/api/wallet/exchange', { method: 'POST', body: { beans: beans, idempotencyKey: 'ex-' + rid() } }).then(function () { return load(); });
  }
  function logout() {
    var done = function () { accessToken = null; setRT(''); purgeUserCaches(); try { localStorage.removeItem(UID_KEY); } catch (e) { /* ignore */ } };
    return api('/api/auth/logout', { method: 'POST' }).then(done, done);
  }

  // ---- profile edit / photo ----
  function saveProfile(o) {
    return api('/api/users/me', { method: 'PATCH', body: o }).then(function () { return load(); });
  }
  // Phone photos can exceed the 5 MB server cap: downscale to <=1024px JPEG first (falls back to the original file).
  function shrink(file) {
    return new Promise(function (resolve) {
      if (!w.createImageBitmap || !file.type || file.type.indexOf('image/') !== 0 || file.type === 'image/gif') return resolve(file);
      w.createImageBitmap(file).then(function (bmp) {
        var k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        c.toBlob(function (b) { resolve(b || file); }, 'image/jpeg', 0.85);
      }, function () { resolve(file); });
    });
  }
  // Room cover photo: stored on the server (survives leaving the room, restarts and other devices). `src` = data URL or Blob.
  function uploadRoomPhoto(roomId, src, kind) {
    var get = typeof src === 'string' ? fetch(src).then(function (r) { return r.blob(); }) : Promise.resolve(src);
    var q = kind === 'wallpaper' || kind === 'badge' ? '?kind=' + kind : '';
    return get.then(shrink).then(function (blob) { return api('/api/rooms/' + encodeURIComponent(roomId) + '/photo' + q, { method: 'PUT', blob: blob }); }).then(function (d) { return d.photoUrl; });
  }
  function uploadPhoto(file) {
    return shrink(file).then(function (blob) { return api('/api/users/me/photo', { method: 'PUT', blob: blob }); }).then(function (d) { return d.photoUrl; });
  }

  // ---- search / follow (server is authoritative; localStorage voxliva_follow_v1 is only a render cache) ----
  var FK = 'voxliva_follow_v1';
  function readF() { try { var f = JSON.parse(localStorage.getItem(FK)) || {}; f.users = f.users || {}; f.rooms = f.rooms || {}; return f; } catch (e) { return { users: {}, rooms: {} }; } }
  function writeF(f) { try { localStorage.setItem(FK, JSON.stringify(f)); } catch (e) { /* ignore */ } }
  function mapUser(c) { return { id: c.id, name: c.displayName || c.username || c.id, photo: c.photoUrl || '', room: null }; }
  function refreshFollowUi() { if (w.VoxSearch && w.VoxSearch.refreshFollow) w.VoxSearch.refreshFollow(); }
  function searchProvider(q) {
    return api('/api/search?q=' + encodeURIComponent(q)).then(function (d) {
      var by = {}, order = { users: [], rooms: [] };
      (d.users || []).forEach(function (c) { by[c.id] = by[c.id] || mapUser(c); order.users.push(c.id); });
      (d.rooms || []).forEach(function (r) {
        var o = r.owner || {}, id = o.id || r.id;
        var e = by[id] || (by[id] = { id: id, name: o.displayName || r.name, photo: o.photoUrl || '', room: null });
        e.room = { name: r.name, topic: '', members: 0 }; e.roomId = r.id; if (r.photoUrl) e.roomPhoto = r.photoUrl; order.rooms.push(id);
      });
      Object.keys(by).forEach(function (k) { if (w.VoxSearch) w.VoxSearch.register(by[k]); });
      return { users: order.users.map(function (k) { return by[k]; }), rooms: order.rooms.map(function (k) { return by[k]; }) };
    });
  }
  function rankings(type, period) { return api('/api/rankings?type=' + encodeURIComponent(type) + '&period=' + encodeURIComponent(period)); }
  function setRoomFollow(roomId, on) { return api('/api/rooms/' + encodeURIComponent(roomId) + '/follow', { method: on ? 'POST' : 'DELETE' }); }
  function setFollow(id, on) { return api('/api/users/' + encodeURIComponent(id) + '/follow', { method: on ? 'POST' : 'DELETE' }); }
  function syncFollows() {
    var all = [];
    function page(off) {
      return api('/api/users/me/following?limit=50&offset=' + off).then(function (d) {
        all = all.concat(d.users || []);
        if ((d.users || []).length === 50 && off < 950) return page(off + 50);
      });
    }
    return page(0).then(function () {
      var f = readF(); f.users = {};
      all.forEach(function (c) { var u = mapUser(c); f.users[u.id] = { id: u.id, name: u.name, photo: u.photo, followers: 0, room: null }; });
      writeF(f); refreshFollowUi();
    }).then(function () {
      // followed rooms (keyed by the owner's id, the way the search screen stores them)
      return api('/api/users/me/following-rooms?limit=50&offset=0').then(function (d) {
        var f = readF(); f.rooms = {};
        (d.rooms || []).forEach(function (r) { var o = r.owner || {}; if (o.id) f.rooms[o.id] = { id: o.id, name: r.name, roomId: r.id }; });
        writeF(f); refreshFollowUi();
      }).catch(function () { /* keep cache */ });
    });
  }
  // Called when a user's profile is opened: loads real counts (this also records the visit server-side).
  function profileOpened(cur, done) {
    api('/api/users/' + encodeURIComponent(cur.id)).then(function (d) {
      var p = d.profile, f = readF(), has = !!f.users[cur.id];
      paintLive(p); var nm = document.getElementById('vu-name'), idl = document.getElementById('vu-id'); if (nm && p.displayName) nm.textContent = p.displayName; if (idl && p.id) idl.textContent = 'Id: ' + p.id; paintGiftHistory(document.getElementById('vu-scroll'), p.id); paintSvip(document.getElementById('vu-id'), document.querySelector('#v-user .lvr'), p);
      cur.followers = Math.max(0, (p.followers || 0) - (p.isFollowing ? 1 : 0)); cur.following = p.following || 0;
      if (p.isFollowing && !has) f.users[cur.id] = { id: cur.id, name: cur.name, photo: cur.photo || '', followers: cur.followers, room: null };
      if (!p.isFollowing && has) delete f.users[cur.id];
      writeF(f); refreshFollowUi(); done(p);
    }).catch(function () { /* offline/404: keep what the search result showed */ });
  }

  // ---- rooms (server is authoritative; localStorage pingpong_open_room_v1 only caches MY open room for the page's own code) ----
  var ROOM_KEY = 'pingpong_open_room_v1', roomTimer = null;
  function mapRoom(r) { return { id: r.id, name: r.name, topic: r.announcement || '', icon: '🎙', roomPhoto: r.photoUrl || null, photoUrl: r.photoUrl || null, hostId: r.owner && r.owner.id, hostName: r.owner && r.owner.displayName, hostPhoto: (r.owner && r.owner.photoUrl) || null, online: r.online || 0 }; }
  var roomSeq = 0, roomInflight = null;
  function refreshRooms() {
    // One request at a time, and a late (stale) answer can never overwrite a newer list: this is what made rooms flicker / double up.
    if (roomInflight) return roomInflight;
    var seq = ++roomSeq;
    roomInflight = api('/api/rooms?limit=50').then(function (d) {
      roomInflight = null; if (seq !== roomSeq) return w.VoxRoomsList || [];
      var seen = {}, list = [];
      (d.rooms || []).map(mapRoom).forEach(function (r) { var k = String(r.hostId || r.id); if (seen[k] || seen['id:' + r.id]) return; seen[k] = 1; seen['id:' + r.id] = 1; list.push(r); });  // one card per room, one room per host
      w.VoxRoomsList = list;
      var me = w.PP && String(w.PP.id), mine = me ? list.filter(function (r) { return r.hostId === me; })[0] : null;
      try { if (mine) localStorage.setItem(ROOM_KEY, JSON.stringify({ id: mine.id, name: mine.name, topic: mine.topic, icon: '🎙', openedAt: Date.now() })); else localStorage.removeItem(ROOM_KEY); } catch (e) { /* ignore */ }
      if (w.ppRoomRefresh) w.ppRoomRefresh();
      return list;
    }, function (e) { roomInflight = null; throw e; });
    return roomInflight;
  }
  function createRoom(name, topic) {
    return api('/api/rooms', { method: 'POST', body: { name: name, announcement: topic } }).then(function (d) {
      var r = d.room, out = { id: r.id, name: r.name, topic: r.announcement || '', hostName: w.PP && w.PP.name, hostId: w.PP && String(w.PP.id), online: 0 };
      return refreshRooms().then(function () { return out; }, function () { return out; }); // list must include the new room before the page re-renders
    }).catch(function (e) { if (e && e.code === 'room_exists') return refreshRooms().then(function () { throw e; }); throw e; });
  }
  function startRoomPolling() {
    refreshRooms().catch(function () { /* offline: keep last list */ });
    if (roomTimer) return;
    roomTimer = setInterval(function () { if (!document.hidden && hasSession()) refreshRooms().catch(function () { /* ignore */ }); }, 15000);
  }

  // ---- show real server data in existing elements (text only; no markup is added or removed) ----
  function applyProfileToDom(p) {
    var counts = { followers: p.followers, visitors: p.visitors };
    document.querySelectorAll('#v-me .st > div, #v-prof .stt > div').forEach(function (box) {
      var label = box.querySelector('span'), val = box.querySelector('b');
      if (!label || !val) return;
      var k = /followers/i.test(label.textContent) ? 'followers' : /visitors/i.test(label.textContent) ? 'visitors' : null;
      if (k) val.textContent = String(counts[k] || 0);
    });
    var vt = document.querySelector('#v-vis .vtx');
    if (vt) vt.innerHTML = '<b>' + (p.visitors || 0) + (p.visitors === 1 ? ' user' : ' users') + '</b> have visited your profile.';
    paintSvip(document.querySelector('#v-prof .idl'), document.querySelector('#v-prof .lvr'), p);
    if (p.photoUrl && typeof w.applyPhoto === 'function') w.applyPhoto(p.photoUrl);
    var cr = document.querySelector('#v-mod .fl .iv svg.chv');
    if (cr && cr.parentNode && p.country && cr.previousSibling && cr.previousSibling.nodeType === 3) cr.previousSibling.nodeValue = p.country;
    var gc = document.querySelector('#v-mod .gen .gc');
    if (gc && p.gender) { var gd = gc.querySelector('div'), gs = gc.querySelector('#genderLabel'); if (gd) gd.textContent = p.gender === 'female' ? '👧' : '👦'; if (gs) gs.textContent = p.gender === 'female' ? 'Girl' : 'Boy'; }
    var gi = document.getElementById('pfGender'); if (gi) gi.textContent = p.gender === 'female' ? '♀' : '♂';
    var cc = String(p.countryCode || '').toUpperCase(); var flag = cc.length === 2 ? String.fromCodePoint(127462 + cc.charCodeAt(0)-65, 127462 + cc.charCodeAt(1)-65) : '🌐';
    var fi = document.getElementById('pfCountryFlag'), fn = document.getElementById('pfCountryName'); if (fi) fi.textContent = flag; if (fn) fn.textContent = p.country || 'Country not set';
    if (typeof window.editGender !== 'undefined' && p.gender) window.editGender = p.gender;
    document.querySelectorAll('#editGender [data-gender]').forEach(function(b){var on=b.dataset.gender===(p.gender||'male');b.setAttribute('aria-pressed',String(on));b.style.background=on?'#eef5ff':'#fff';b.style.borderColor=on?'#4a90f0':'#ddd'});
  }

  // ---- privacy toggles on the SVIP Settings screen (.tg #1..#3), server-enforced ----
  var PRIV_KEYS = ['hideVisitorRecords', 'avoidDisturbing', 'hideOnlineStatus'];
  function paintPrivacy(st) {
    var tgs = document.querySelectorAll('#v-svip .tg');
    PRIV_KEYS.forEach(function (k, i) { if (tgs[i]) tgs[i].classList.toggle('on', !!st[k]); });
  }
  function loadPrivacy() { return api('/api/users/me/settings').then(function (r) { paintPrivacy(r.settings || {}); return r.settings; }); }
  function setPrivacy(index, on) {
    var k = PRIV_KEYS[index]; if (!k) return Promise.reject(new Error('bad toggle'));
    var body = {}; body[k] = !!on;
    return api('/api/users/me/settings', { method: 'PATCH', body: body }).then(function (r) { paintPrivacy(r.settings || {}); return r.settings; }, function (e) { note((e && e.message) || 'Could not save'); loadPrivacy(); throw e; });
  }

  // ---- worn medals (Medal screen): the selection is saved on the server; ownership rules stay in the UI ----
  function setMedals(list) {
    return api('/api/users/me/settings', { method: 'PATCH', body: { wornMedals: list } }).then(function (r) { return r.settings; });
  }

  // Account page: show which Google address this account signed in with.
  function paintGoogle() {
    var rows = document.querySelectorAll('.ar > span.t'), i, em;
    for (i = 0; i < rows.length; i++) if (rows[i].textContent === 'Google') { em = rows[i].parentNode.querySelector('em'); break; }
    if (!em || em.getAttribute('data-done') || !w.VoxApi.hasSession()) return;
    em.setAttribute('data-done', '1');
    api('/api/auth/me').then(function (r) { var u = (r && r.user) || {}; em.textContent = u.email || (u.googleLinked ? 'Linked' : 'Unbound'); }, function () { em.removeAttribute('data-done'); });
  }
  document.addEventListener('click', function () { setTimeout(paintGoogle, 80); }, true);
  w.VX_NOPIC = 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 100 100%27%3E%3Crect width=%27100%27 height=%27100%27 fill=%27%23e3a3a3%27/%3E%3Ccircle cx=%2750%27 cy=%2737%27 r=%2718%27 fill=%27%23fff%27/%3E%3Cpath d=%27M16 92c2-26 18-34 34-34s32 8 34 34z%27 fill=%27%23fff%27/%3E%3C/svg%3E")';
  // Another user's profile: their real picture, and a live "Room" button only while they are inside a room.
  function paintLive(p) {
    var a = document.getElementById('vu-av'), head = document.getElementById('vu-head');
    if (a) { a.style.backgroundImage = p.photoUrl ? 'url("' + String(p.photoUrl).replace(/["\\\n]/g, '') + '")' : w.VX_NOPIC; a.style.backgroundSize = 'cover'; if (a.firstChild && a.firstChild.nodeType === 3) a.firstChild.textContent = ''; }
    if (!head) return;
    var b = document.getElementById('vx-live');
    if (!b) {
      b = document.createElement('button'); b.id = 'vx-live'; b.type = 'button';
      var st = document.createElement('style'); st.textContent = '#vu-head{position:relative}#vx-live{position:absolute;right:0;top:92px;border:0;border-radius:24px 0 0 24px;background:#1fd6a8;color:#fff;font-weight:800;font-size:17px;padding:10px 18px;display:flex;gap:8px;align-items:center;z-index:5;animation:vxl 1.4s ease-in-out infinite}#vx-live i{display:inline-block;width:4px;height:16px;background:#fff;animation:vxb .7s ease-in-out infinite alternate}#vx-live i+i{animation-delay:.25s}#vx-live i+i+i{animation-delay:.5s}@keyframes vxb{from{height:5px}to{height:17px}}@keyframes vxl{50%{box-shadow:0 0 0 8px rgba(31,214,168,.25)}}';
      document.head.appendChild(st); b.innerHTML = '<span style="display:flex;gap:2px;align-items:flex-end;height:18px"><i></i><i></i><i></i></span>Room'; head.appendChild(b);
    }
    b.style.display = p.roomId ? 'flex' : 'none';
    b.onclick = function () { if (p.roomId && w.ppOpenRoom) w.ppOpenRoom(p.roomId); };
  }
  // A new account fills in name, date of birth and country once. The country is preselected from the phone's time zone.
  function setupProfile(u) {
    if (document.getElementById('vx-setup')) return;
    var box = document.createElement('div'); box.id = 'vx-setup'; box.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#fff;color:#111;padding:40px 24px;overflow:auto;font:16px system-ui';
    var css = 'display:block;width:100%;box-sizing:border-box;margin:6px 0 16px;padding:13px;border:1px solid #ccc;border-radius:12px;font:16px system-ui;background:#fff;color:#111';
    box.innerHTML = '<h2>Create your profile</h2><label>Name<input id="vxs-n" maxlength="30" style="' + css + '"></label><label>Date of birth<input id="vxs-d" type="date" style="' + css + '"></label><label>Country<select id="vxs-c" style="' + css + '"></select></label><p id="vxs-e" style="color:#d93025"></p><button id="vxs-ok" type="button" style="' + css + ';background:#1fd6a8;border:0;color:#fff;font-weight:800">Continue</button>';
    document.body.appendChild(box);
    var sel = box.querySelector('#vxs-c'), names = w.Intl && Intl.DisplayNames ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
    'IN BD PK NP LK AE SA QA KW OM BH MY SG ID PH TH VN MM CN JP KR AF IR IQ JO LB TR EG MA DZ NG KE ZA GB IE FR DE IT ES PT NL BE CH AT SE NO DK FI PL RU UA US CA MX BR AR CO AU NZ'.split(' ').forEach(function (c) {
      var o = document.createElement('option'); o.value = c; o.textContent = String.fromCodePoint(127397 + c.charCodeAt(0), 127397 + c.charCodeAt(1)) + ' ' + (names ? names.of(c) : c); sel.appendChild(o);
    });
    var tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { /* keep the default */ }
    sel.value = /Dhaka/.test(tz) ? 'BD' : /Karachi/.test(tz) ? 'PK' : /Kathmandu/.test(tz) ? 'NP' : /Dubai/.test(tz) ? 'AE' : (u.country && sel.querySelector('option[value="' + String(u.country).replace(/[^A-Z]/g, '') + '"]')) ? u.country : 'IN';
    box.querySelector('#vxs-n').value = u.displayName || '';
    box.querySelector('#vxs-ok').onclick = function () {
      var name = box.querySelector('#vxs-n').value.trim(), dob = box.querySelector('#vxs-d').value, err = box.querySelector('#vxs-e');
      if (!name || !dob) { err.textContent = 'Enter your name and date of birth.'; return; }
      api('/api/users/me', { method: 'PATCH', body: { displayName: name, birthday: dob, country: sel.value } }).then(function () { location.reload(); }, function (e) { err.textContent = (e && e.message) || 'Could not save'; });
    };
  }
  // SVIP5+ : golden animated ID. 1,000,000+ diamonds gifted: M1 badge.
  var goldCss = document.createElement('style');
  goldCss.textContent = '.vx-gid{display:inline-block;font-weight:800;background:linear-gradient(100deg,#b8860b 20%,#fff3b0 40%,#ffc400 55%,#b8860b 80%);background-size:250% 100%;-webkit-background-clip:text;background-clip:text;color:transparent!important;filter:drop-shadow(0 1px 1px rgba(0,0,0,.45));animation:vxgid 2s linear infinite}@keyframes vxgid{to{background-position:-250% 0}}.vx-m1{display:inline-flex;align-items:center;height:26px;padding:0 10px;border-radius:13px;background:linear-gradient(#5fd75a,#1f9a3a);color:#fff;font-weight:800;font-size:13px}';
  document.head.appendChild(goldCss);
  function paintSvip(idEl, row, p) {
    if (idEl) idEl.classList.toggle('vx-gid', p.svip >= 5);
    if (!row) return;
    var m = row.querySelector('.vx-m1');
    if (p.m1 && !m) { m = document.createElement('span'); m.className = 'vx-m1'; m.textContent = '💰 M1'; row.appendChild(m); }
    if (!p.m1 && m) m.remove();
  }
  function note(text) { var d = document.createElement('div'); d.textContent = text; d.style.cssText = 'position:fixed;left:10%;right:10%;bottom:90px;z-index:2147483000;background:#222;color:#fff;padding:12px;border-radius:12px;text-align:center'; document.body.appendChild(d); setTimeout(function () { d.remove(); }, 2500); }
  // Visitor records: who visited, with their ID. Loaded each time the screen is opened.
  var visOpen = false;
  function paintVisitors() {
    var box = document.getElementById('v-vis'), shown = !!(box && box.offsetParent !== null && box.getClientRects().length);
    if (!shown) { visOpen = false; return; }
    if (visOpen || !w.VoxApi.hasSession()) return;
    visOpen = true;
    var list = document.getElementById('vx-vislist');
    if (!list) { list = document.createElement('div'); list.id = 'vx-vislist'; list.style.cssText = 'padding:8px 16px 80px;max-height:65vh;overflow:auto;color:#111'; box.appendChild(list); }
    list.textContent = '';
    api('/api/users/me/visitors').then(function (r) {
      (r.visitors || []).forEach(function (u) {
        var row = document.createElement('div'); row.style.cssText = 'display:flex;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid #eee';
        var pic = document.createElement('span'); pic.style.cssText = 'width:48px;height:48px;border-radius:50%;flex:none;background-size:cover'; pic.style.backgroundImage = u.photoUrl ? 'url("' + String(u.photoUrl).replace(/["\\\n]/g, '') + '")' : w.VX_NOPIC;
        var t = document.createElement('div'), n = document.createElement('b'), id = document.createElement('div'), when = document.createElement('small');
        n.textContent = u.displayName; id.textContent = 'ID: ' + u.id; when.textContent = new Date(u.visitedAt).toLocaleString(); when.style.cssText = 'display:block;color:#888';
        t.append(n, id, when); row.append(pic, t); list.appendChild(row); paintSvip(id, t, u);
      });
    }, function (e) { list.textContent = (e && e.message) || 'Could not load visitors'; });
  }
  document.addEventListener('click', function () { setTimeout(paintVisitors, 150); }, true);
  // Opened from a room seat: show the SAME full profile page over the room. The room (and its voice) keeps running underneath.
  var fromRoom = null;
  function roomLayer(show) { var rv = document.getElementById('room-view'); if (rv) { rv.style.visibility = show ? 'visible' : 'hidden'; rv.style.pointerEvents = show ? 'auto' : 'none'; } }
  function onPage(id) { var el = document.getElementById(id); return !!(el && el.getClientRects().length); }
  w.vxRoomProfile = function (id) {
    var mine = w.PP && String(w.PP.id) === String(id), cur = document.querySelector('section.on, .sub.on, .view.on');
    if (!mine && !(w.VoxSearch && w.VoxSearch.open)) return false;
    fromRoom = { prev: cur && cur.id ? cur.id.replace(/^v-/, '') : 'home' };
    roomLayer(false);
    if (mine) { w.show('prof'); refreshProfile(); } else w.VoxSearch.open(String(id));
    return true;
  };
  document.addEventListener('click', function (e) {
    if (!fromRoom) return;
    var back = e.target.closest && e.target.closest('#vu-back, #v-prof .tb > svg');
    if (back) { e.stopImmediatePropagation(); e.preventDefault(); var p = fromRoom.prev; fromRoom = null; w.show(p); roomLayer(true); return; }
    setTimeout(function () {   // left the profile another way (chat, edit): keep a floating button back to the room
      if (fromRoom && !onPage('v-user') && !onPage('v-prof')) { fromRoom = null; var rv = document.getElementById('room-view'); if (rv && rv.style.visibility === 'hidden' && w.ppMiniShow) w.ppMiniShow(); }
    }, 300);
  }, true);
  function refreshProfile() { api('/api/users/me').then(function (d) { if (d && d.profile) applyProfileToDom(d.profile); }, function () {}); }
  w.VoxApi = { checkin: checkin, checkinState: checkinState, setMedals: setMedals, api: api, load: load, createId: createId, onboard: onboard, firebaseLogin: firebaseLogin, exchange: exchange, logout: logout, errText: errText, hasSession: hasSession, rid: rid, token: function () { return accessToken; },
    ensureToken: function () { return accessToken ? Promise.resolve(accessToken) : refreshSession().then(function () { return accessToken; }); },
    refreshToken: function () { return refreshSession().then(function () { return accessToken; }); },
    saveProfile: saveProfile, uploadPhoto: uploadPhoto, uploadRoomPhoto: uploadRoomPhoto, purgeUserCaches: purgeUserCaches, setFollow: setFollow, setRoomFollow: setRoomFollow, rankings: rankings, profileOpened: profileOpened, syncFollows: syncFollows, applyProfileToDom: applyProfileToDom, searchProvider: searchProvider,
    createRoom: createRoom, refreshRooms: refreshRooms, startRoomPolling: startRoomPolling, loadPrivacy: loadPrivacy, setPrivacy: setPrivacy };
  // On page load: if this device has a session, replace the cached profile with the server's data.
  function boot() {
    if (!w.VoxApi.hasSession()) return;
    api('/api/auth/me').then(function (r) { if (r && r.user && r.user.needsProfile) setupProfile(r.user); }, function () {});
    try { if (sessionStorage.getItem('vox_open_popular')) { sessionStorage.removeItem('vox_open_popular'); var tb = document.querySelectorAll('#tabs button'); if (tb[1]) setTimeout(function () { tb[1].click(); }, 0); } } catch (e) { /* ignore */ }
    load().then(function (p) {
      if (w.__voxSwitched) { w.__voxSwitched = false; location.reload(); return; }   // another account used this phone before: start clean
      w.PP = p; try { w.ppSave(); } catch (e) { /* ignore */ }
      if (w.ppRoomRefresh) { try { w.ppRoomRefresh(); } catch (e) { /* ignore */ } }
      var m = document.getElementById('id-create-modal'); if (m) m.classList.remove('show');
      // Session confirmed by the server: the login wizard (shown while no profile was cached) is no longer needed.
      var ob = document.getElementById('vxob'); if (ob && !ob.classList.contains('vx-off')) { ob.classList.add('vx-off'); document.body.classList.remove('vx-onb'); }
      if (w.renderAll) w.renderAll();

    }).catch(function (e) {
      if (e && (e.code === 'no_session' || e.status === 401 || e.status === 403)) { w.PP = null; try { localStorage.removeItem('pingpong_user_v2'); } catch (x) { /* ignore */ } location.reload(); }
      /* network errors: keep showing the cached view; every action still needs the server */
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(window);
