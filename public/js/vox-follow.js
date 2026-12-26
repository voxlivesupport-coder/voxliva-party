/* VoxLiva: real Followers + Following lists, real counts, and real profile rows (Frame / Medal / Gift). Server data only. */
(function (w) {
  'use strict';
  var d = document, tab = 'following', fers = [], fersTotal = null, loadedRows = null, rowsLive = false, giftCat = null, returnView = 'me', historyGuard = false;
  var $ = function (id) { return d.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var okPhoto = function (u) { return typeof u === 'string' && /^\/uploads\/[A-Za-z0-9_.\-\/]+$/.test(u); };
  var api = function (p, o) { return w.VoxApi.api(p, o || {}); };
  var live = function () { return !!(w.VoxApi && w.VoxApi.hasSession && w.VoxApi.hasSession()); };

  /* ---------- counts ---------- */
  function setCounts(p) {
    if (!p) return;
    d.querySelectorAll('#v-me .st > div, #v-prof .stt > div').forEach(function (box) {
      var l = box.querySelector('span'), b = box.querySelector('b'); if (!l || !b) return;
      var t = l.textContent.trim().toLowerCase();
      if (t === 'followers') b.textContent = String(p.followers || 0);
      else if (t === 'following') b.textContent = String(p.following || 0);
    });
  }
  function refreshCounts() { if (!live()) return Promise.resolve(); return api('/api/users/me').then(function (r) { setCounts(r.profile); return r.profile; }).catch(function () {}); }

  /* ---------- followers / following screen ---------- */
  function rowHtml(u, btn, sub) {
    var p = okPhoto(u.photoUrl || u.photo) ? ' style="background-image:url(\'' + esc(u.photoUrl || u.photo) + '\')"' : '';
    return '<div class="vs-u" data-u="' + esc(u.id) + '"><div class="vs-av"' + p + '>' + (p ? '' : '🧑') + '</div><div style="flex:1;min-width:0"><b>' + esc(u.displayName || u.name || u.id) + '</b><span class="vs-id">' + esc(sub != null ? sub : 'Id: ' + u.id) + '</span></div>' + (btn || '') + '</div>';
  }
  // Design of the Followers / Following screens: big round photo, name, grey bio line, yellow "+ Follow" pill, "- N Followers -" band.
  function injectStyle() {
    if ($('vx-fl-style')) return; var st = d.createElement('style'); st.id = 'vx-fl-style';
    st.textContent = '#v-following #vx-band{background:#f4f4f4;color:#8a8a8a;text-align:center;font-size:15px;line-height:32px;margin:0}' +
      '#v-following .vs-u,#v-following .vs-fl .vs-u{background:#fff;border-radius:0;padding:10px 16px;margin:0;gap:12px}' +
      '#v-following .vs-av{width:64px;height:64px;border-radius:50%}' +
      '#v-following .vs-u b{font-size:18px;font-weight:500;color:#222;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '#v-following .vs-u span.vs-id{font-size:15px;color:#a0a0a0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:6px}' +
      '#v-following .vx-pill{border:0;flex:none;min-width:70px;padding:0 14px;height:32px;border-radius:16px;font-size:15px;font-weight:600;white-space:nowrap;background:linear-gradient(90deg,#ffe83d,#ffd400);color:#222}' +
      '#v-following .vx-pill.on{background:#f1f1f1;color:#999}';
    d.head.appendChild(st);
  }
  function followingSet() { var s = {}; try { Object.keys(JSON.parse(localStorage.getItem(fkey())).users || {}).forEach(function (k) { s[k] = 1; }); } catch (e) {} return s; }
  function fkey() { return 'voxliva_follow_v1'; }
  function ui() {
    var v = $('v-following'); if (!v) return null;
    var bar = $('vx-tabs');
    if (!bar) {
      bar = d.createElement('div'); bar.id = 'vx-tabs';
      bar.style.cssText = 'display:none';   /* the count you tap already picks the list; the screen shows ONE list like the design */
      injectStyle();
      bar.innerHTML = '<button type="button" data-t="following"></button><button type="button" data-t="followers"></button>';
      bar.querySelectorAll('button').forEach(function (b) {
        b.style.cssText = 'flex:1;padding:10px 0;border-radius:22px;border:0;font-size:16px;font-weight:700;background:#ececf4;color:#444';
        b.onclick = function () { tab = b.dataset.t; paint(); };
      });
      var sh = v.querySelector('.sh'); sh.parentNode.insertBefore(bar, sh.nextSibling);
      var band = d.createElement('div'); band.id = 'vx-band'; sh.parentNode.insertBefore(band, bar.nextSibling);
      var box = d.createElement('div'); box.id = 'vx-fers'; box.className = 'vs-fl'; box.style.display = 'none'; v.appendChild(box);
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-fb]'); if (!b) return; e.stopPropagation();
        var id = b.dataset.fb, on = b.dataset.on !== '1'; b.disabled = true;
        w.VoxApi.setFollow(id, on).then(function () { return Promise.all([w.VoxApi.syncFollows(), loadFollowers()]); }).then(function () { paint(); return refreshCounts(); }).catch(function () { b.disabled = false; });
      }, true);
    }
    return v;
  }
  function paint() {
    var v = ui(); if (!v) return;
    var fg = (function () { try { return Object.keys(JSON.parse(localStorage.getItem(fkey())).users || {}).length; } catch (e) { return 0; } })();
    var bt = v.querySelectorAll('#vx-tabs button');
    bt[0].textContent = 'Following ' + (w.__vxFgn != null ? w.__vxFgn : fg); bt[1].textContent = 'Followers ' + fers.length;
    bt.forEach(function (b) { var on = b.dataset.t === tab; b.style.background = on ? '#6a2bb0' : '#ececf4'; b.style.color = on ? '#fff' : '#444'; });
    var h2 = v.querySelector('.sh h2'); if (h2) h2.textContent = tab === 'followers' ? 'Followers' : 'Following';
    var band = $('vx-band'); if (band) band.textContent = tab === 'followers' ? '- ' + (fersTotal != null ? fersTotal : fers.length) + ' Followers -' : '- ' + (w.__vxFgn != null ? w.__vxFgn : fg) + ' Following -';
    var orig = $('vs-fl'), empty = $('following-empty'), box = $('vx-fers');
    if (tab === 'followers') {
      if (orig) orig.style.display = 'none'; if (empty) empty.style.display = 'none'; box.style.display = '';
      var mine = followingSet();
      box.innerHTML = fers.length ? fers.map(function (u) { var on = (u.isFollowing != null) ? !!u.isFollowing : !!mine[u.id]; return rowHtml(u, '<button type="button" class="vx-pill' + (on ? ' on' : '') + '" data-fb="' + esc(u.id) + '" data-on="' + (on ? 1 : 0) + '">' + (on ? 'Following' : '+ Follow') + '</button>', u.bio ? u.bio : 'Adding Information can gain more followers'); }).join('') : '<div class="vs-empty" style="padding:30px;text-align:center;color:#888">No followers yet.</div>';
    } else { if (orig) orig.style.display = ''; box.style.display = 'none'; if (empty && w.VoxSearch && w.VoxSearch.refreshFollow) w.VoxSearch.refreshFollow(); }
  }
  function loadFollowers() {
    var all = [];
    function page(off) { return api('/api/users/me/followers?limit=50&offset=' + off).then(function (r) { all = all.concat(r.users || []); if (r.total != null) fersTotal = r.total; if ((r.users || []).length === 50 && off < 950) return page(off + 50); }); }
    return page(0).then(function () { fers = all; });
  }
  function onOpen() {
    if (!live()) return; paint();
    Promise.all([loadFollowers().catch(function () {}), w.VoxApi.syncFollows().catch(function () {}), refreshCounts()]).then(function () { paint(); });
  }
  function currentView() {
    var names = ['home','msg','me','wallet','ex','rec','set','svip','lang','help','acc','prof','mod','vis','cp','lvl','medal','rank','following','inv','search','user'];
    for (var i = 0; i < names.length; i++) { var el = $('v-' + names[i]); if (el && w.getComputedStyle(el).display !== 'none') return names[i]; }
    return 'me';
  }
  function leaveFollowing() {
    var dest = returnView || 'me';
    if (typeof w.show === 'function') w.show(dest);
  }
  function openTab(t) {
    var here = currentView();
    if (here !== 'following') returnView = here;
    tab = t;
    if (!historyGuard) {
      try { w.history.pushState({ voxFollowScreen: true }, '', w.location.href); historyGuard = true; } catch (e) { historyGuard = false; }
    }
    if (typeof w.show === 'function') w.show('following');
  }
  function bindFollowingBack() {
    var back = d.querySelector('#v-following .sh .bk');
    if (back && !back.__voxBackBound) {
      back.__voxBackBound = true;
      back.addEventListener('click', function (e) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (historyGuard) { try { w.history.replaceState({ voxApp: true }, '', w.location.href); } catch (err) {} historyGuard = false; }
        leaveFollowing();
      }, true);
    }
  }
  w.addEventListener('popstate', function () {
    if (currentView() === 'following' && historyGuard) {
      historyGuard = false; leaveFollowing();
      /* Keep the WebView on the app URL after handling Android/browser Back. */
      try { w.history.pushState({ voxApp: true }, '', w.location.href); } catch (e) {}
    }
  });

  /* ---------- profile rows: Frame / Medal / Gift from the server ---------- */
  function catalog() { if (giftCat) return Promise.resolve(giftCat); return api('/api/gifts').then(function (r) { giftCat = {}; (r.gifts || []).forEach(function (g) { giftCat[g.id] = g; }); return giftCat; }).catch(function () { return {}; }); }
  function loadRows() {
    if (!live()) return Promise.resolve();
    return Promise.all([
      api('/api/gifts/history?direction=received&limit=100').catch(function () { return { gifts: [] }; }),
      catalog(),
      api('/api/store/frames').catch(function () { return { catalog: [], owned: [] }; })
    ]).then(function (r) {
      var agg = {}; (r[0].gifts || []).forEach(function (g) { if (g.status && g.status !== 'completed') return; agg[g.giftId] = (agg[g.giftId] || 0) + (Number(g.quantity) || 1); });
      var names = {}; var allFr = (r[2].catalog || []).concat(r[2].ownedArt || []); allFr.forEach(function (c) { names[c.id] = c.name; }); if (w.VoxFrame && w.VoxFrame.register) w.VoxFrame.register(allFr);
      var now = Date.now();
      var frames = (r[2].owned || []).filter(function (f) { return new Date(f.expiresAt).getTime() > now; }).map(function (f) { return { id: f.frameId, name: names[f.frameId] || f.frameId, perm: new Date(f.expiresAt).getTime() >= Date.UTC(9999, 0, 1), days: Math.max(1, Math.ceil((new Date(f.expiresAt).getTime() - now) / 86400000)), eq: !!f.equipped }; });
      loadedRows = { gifts: agg, cat: r[1], frames: frames }; rowsLive = true; renderRows();
    });
  }
  function item(img, name, sub) { return '<div class="pi-it"><div class="im">' + img + '</div><div style="margin-top:6px">' + esc(name) + '</div>' + (sub ? '<b>' + esc(sub) + '</b>' : '') + '</div>'; }
  function renderRows() {
    if (!loadedRows) return;
    var g = $('piGft'), f = $('piFrm'), m = $('piMed'), ve = $('piVeh'); if (!g || !f || !m) return;
    var ico = (w.GIFT_ICO && typeof w.GIFT_ICO === 'object') ? w.GIFT_ICO : {};
    g.innerHTML = Object.keys(loadedRows.gifts).map(function (id) {
      var c = loadedRows.cat[id] || {}, src = c.thumbnailUrl && okPhoto(c.thumbnailUrl) ? c.thumbnailUrl : (typeof ico[id] === 'string' && /^data:image\//.test(ico[id]) ? ico[id] : '');
      return item(src ? '<img alt="" src="' + esc(src) + '">' : '<span style="font-size:34px">🎁</span>', c.name || id, 'x' + loadedRows.gifts[id]);
    }).join('');
    f.innerHTML = loadedRows.frames.map(function (x) { return '<div class="pi-it"><div class="im" style="position:relative;overflow:visible;background:transparent"><div data-vx-mount="'+esc(x.id)+'" aria-label="'+esc(x.name)+' animated frame preview" style="position:absolute;inset:0;width:100%;height:100%"></div></div><div style="margin-top:6px">'+esc(x.name)+'</div><b>'+(x.eq ? 'Worn · ' : '')+(x.perm ? 'Permanent' : x.days+'d left')+'</b></div>'; }).join('');
    if (w.VoxFrame) f.querySelectorAll('[data-vx-mount]').forEach(function (el) { w.VoxFrame.mount(el, el.getAttribute('data-vx-mount')); });
    if (ve) ve.innerHTML = '';
    try { if (typeof w.ppMedalPage === 'function') w.ppMedalPage(); } catch (e) {}
    var s = $('mdSlots'), h = '';
    if (s) s.querySelectorAll('.mds[data-id]').forEach(function (x) { h += '<div class="pi-it"><div class="im" style="display:grid;place-items:center">' + x.innerHTML + '</div></div>'; });
    m.innerHTML = h;
  }

  function watch(id, fn) { var el = $(id); if (!el || !w.MutationObserver) return; new MutationObserver(function () { if (el.style.display !== 'none' && el.offsetParent !== null) fn(); }).observe(el, { attributes: true, attributeFilter: ['style', 'class'] }); }
  function init() {
    bindFollowingBack(); watch('v-following', function () { bindFollowingBack(); onOpen(); }); watch('v-prof', function () { loadRows(); refreshCounts(); }); watch('v-me', refreshCounts);
    d.addEventListener('click', function (e) {
      var box = e.target.closest && e.target.closest('#v-me .st > div, #v-prof .stt > div'); if (!box) return;
      var l = box.querySelector('span'); var t = l && l.textContent.trim().toLowerCase();
      if (t === 'followers' || t === 'following') { e.stopImmediatePropagation(); e.preventDefault(); openTab(t); }
    }, true);
    if (w.VoxApi) {
      var sf = w.VoxApi.setFollow; w.VoxApi.setFollow = function () { return sf.apply(this, arguments).then(function (r) { refreshCounts(); return r; }); };
      var ap = w.VoxApi.applyProfileToDom; w.VoxApi.applyProfileToDom = function (p) { ap.apply(this, arguments); setCounts(p); };
    }
    setTimeout(function () { refreshCounts(); }, 1500);
    setInterval(function () { if (!d.hidden && live()) refreshCounts(); }, 30000);
  }
  /* ---------- real time: the server says "something changed", the screens re-read the real numbers ---------- */
  var watching = null, timer = null, wired = false;
  function otherOpen() { var el = $('v-user'), id = $('vu-id'); if (!el || !id || w.getComputedStyle(el).display === 'none') return null; var m = /(\d+)/.exec(id.textContent); return m ? m[1] : null; }
  function watchProfile(force) { var id = otherOpen(); if (!w.VoxRoom || (!force && id === watching)) return; watching = id; w.VoxRoom.emit('profile:watch', { userId: id }).catch(function () {}); }
  function onChange() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      refreshCounts();
      if (currentView() === 'following') onOpen();
      else if (w.VoxApi.syncFollows) w.VoxApi.syncFollows().catch(function () {});
      var id = otherOpen();
      if (id) api('/api/users/' + id).then(function (r) { if (otherOpen() !== id || !r.profile) return; var a = $('vu-fers'), b = $('vu-fing'); if (a) a.textContent = r.profile.followers || 0; if (b) b.textContent = r.profile.following || 0; }).catch(function () {});
    }, 150);
  }
  function realtime() {
    if (!live() || !w.VoxRoom) return;
    if (!wired) {
      wired = true;
      w.VoxRoom.on('follow:changed', onChange);
      w.VoxRoom.on('connect', function () { watching = null; watchProfile(true); onChange(); });
      watchProfile(true);
    } else watchProfile(false);
  }
  setInterval(realtime, 1000);
  w.VoxProfileRows = { live: function () { return rowsLive; }, render: renderRows };
  w.VoxFollow = { openTab: openTab, refreshCounts: refreshCounts };
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', function () { setTimeout(init, 0); }); else init();
})(window);
