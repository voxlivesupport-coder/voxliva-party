/* VoxLiva: other user's profile page (#v-user). Everything shown comes from the SERVER (GET /api/users/:id?peek=1, /api/cp/user/:id).
   The header and the Follow/Chat bar are fixed; only #vu-scroll scrolls. Nothing here invents or caches user data. */
(function (w) {
  'use strict';
  var d = document, $ = function (id) { return d.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var okPath = function (u) { return typeof u === 'string' && /^\/(uploads|assets)\/[A-Za-z0-9_.\-\/]+$/.test(u); };
  var shown = function (el) { return !!el && w.getComputedStyle(el).display !== 'none'; };
  var current = null, timer = null, seq = 0, compact = false;

  function otherId() { var id = $('vu-id'); if (!shown($('v-user')) || !id) return null; var m = /(\d{8})/.exec(id.textContent); return m ? m[1] : null; }

  function medalHtml(id) {
    try { if (typeof w.mdList === 'function') { var hit = w.mdList().filter(function (x) { return x.id === id; })[0]; if (hit && hit.h) return { html: hit.h(), stars: hit.st || 0 }; } } catch (e) { /* medal art unavailable */ }
    return null;
  }
  function paintMedals(ids) {
    var head = $('vu-medals'), row = $('vu-med'), hh = '', rr = '';
    (ids || []).forEach(function (id) {
      var m = medalHtml(id); if (!m) return;
      hh += m.html;
      rr += '<div class="vu-it"><div class="im">' + m.html + '</div>' + (m.stars ? '<div class="st">' + '★'.repeat(Math.min(5, m.stars)) + '</div>' : '') + '</div>';
    });
    if (head) head.innerHTML = hh;
    if (row) row.innerHTML = rr || '<div class="vu-empty" style="width:100%">No medals yet</div>';
  }
  function giftImg(g) {
    var ico = (w.GIFT_ICO && typeof w.GIFT_ICO === 'object') ? w.GIFT_ICO : {};
    var src = okPath(g.thumbnailUrl) ? g.thumbnailUrl : (typeof ico[g.giftId] === 'string' && /^data:image\//.test(ico[g.giftId]) ? ico[g.giftId] : '');
    return src ? '<img alt="" src="' + esc(src) + '">' : '<span style="font-size:34px">🎁</span>';
  }
  function paintGifts(list) {
    var row = $('vu-gft'); if (!row) return;
    row.innerHTML = (list && list.length) ? list.map(function (g) { return '<div class="vu-it"><div class="im">' + giftImg(g) + '</div><div style="margin-top:6px">' + esc(g.name) + '</div><b>x' + esc(g.quantity) + '</b></div>'; }).join('')
      : '<div class="vu-empty" style="width:100%">No gifts yet</div>';
  }
  function paintVehicle(v) {
    var box = $('vu-veh'); if (!box) return;
    box.innerHTML = v ? '<div class="vu-row"><div class="vu-it"><div class="im">' + (okPath(v.asset) && !/\.svga$/i.test(v.asset) ? '<img alt="" src="' + esc(v.asset) + '">' : '<span style="font-size:34px">🚗</span>') + '</div><div style="margin-top:6px">' + esc(v.name) + '</div></div></div>'
      : '<div class="vu-empty">No Vehicle yet</div>';
  }
  function paintFrame(f) {
    var box = $('vu-frm'); if (!box) return;
    if (!f || !f.frameId) { box.innerHTML = '<div class="vu-empty">No Frame yet</div>'; return; }
    if (w.VoxFrame && f.asset) w.VoxFrame.register([{ id: f.frameId, asset: f.asset, kind: f.kind, fit: f.fit }]);
    box.innerHTML = '<div class="vu-row"><div class="vu-it"><div class="im" style="overflow:visible"><div data-vx-mount="' + esc(f.frameId) + '" style="position:absolute;left:0;top:0;right:0;bottom:0"></div></div></div></div>';
    if (w.VoxFrame) box.querySelectorAll('[data-vx-mount]').forEach(function (el) { w.VoxFrame.mount(el, el.getAttribute('data-vx-mount')); });
  }
  function paintCp(pid) {
    var el = $('vu-cp'); if (!el || !w.VoxApi) return;
    w.VoxApi.api('/api/cp/user/' + encodeURIComponent(pid)).then(function (r) {
      if (current !== pid) return;
      var list = (r && r.list) || [];
      el.style.display = '';
      el.innerHTML = list.length ? list.map(function (c) { var p = c.partner || {}, ph = p.photoUrl || p.photo; return (okPath(ph) ? '<img alt="" src="' + esc(ph) + '">' : '') + '<span>💞 ' + esc(p.displayName || p.name || p.id || '') + '</span>'; }).join('') : 'CP 💚 +';
      el.onclick = function () { try { if (w.VoxCP) w.VoxCP.open(pid); } catch (e) { /* CP screen unavailable */ } };
    }).catch(function () { /* section stays hidden */ });
  }
  function paint(p, pid) {
    if (!p || current !== pid) return;
    var t = $('vu-title'); if (t) { var sip=p.sip; t.textContent=p.displayName||''; t.style.backgroundImage=sip&&sip.animationEnabled?'linear-gradient(90deg,#35d8ff,#c45bff,#ff55a5,#35d8ff)':''; t.style.backgroundSize=sip&&sip.animationEnabled?'250% 100%':''; t.style.webkitBackgroundClip=sip&&sip.animationEnabled?'text':''; t.style.backgroundClip=sip&&sip.animationEnabled?'text':''; t.style.color=sip?(sip.animationEnabled?'transparent':(sip.color||'#f4b52b')):''; t.style.animation=sip&&sip.animationEnabled?'sipNameGradient 3s linear infinite':''; var row=$('vu-meta')&&$('vu-meta').parentNode; var old=d.querySelector('#v-user .vu-sip-badge'); if(old)old.remove(); if(sip&&sip.badgeAsset&&/^\/assets\/sip-badges\/sip-[1-8]\.png$/.test(sip.badgeAsset)){var b=d.createElement('img');b.className='vu-sip-badge';b.src=sip.badgeAsset;b.alt=sip.tagName||('SIP '+sip.level);b.style.cssText='width:64px;height:24px;object-fit:contain;flex:none;margin-left:6px';if(row)row.appendChild(b);} if(p.gifted!=null&&w.ppLvBadgeG&&$('vu-level'))$('vu-level').innerHTML=w.ppLvBadgeG(p.gifted,33); }
    var bio = $('vu-bio'); if (bio) bio.textContent = p.bio ? p.bio : 'No biography provided yet';
    var gd = $('vu-gd'); if (gd) { gd.style.display = p.gender ? 'inline-block' : 'none'; gd.style.background = p.gender === 'female' ? '#f06ab0' : '#3a9cf0'; gd.textContent = p.gender === 'female' ? '\u2640' : p.gender === 'male' ? '\u2642' : ''; }
    var v = $('vu-vis'); if (v) v.textContent = String(p.visitors || 0);
    var fe = $('vu-fers'), fg = $('vu-fing'); if (fe) fe.textContent = String(p.followers || 0); if (fg) fg.textContent = String(p.following || 0);
    var fb = $('vu-follow'); if (fb && !fb.disabled) { fb.textContent = p.isFollowing ? 'Following' : 'Follow'; fb.classList.toggle('on', !!p.isFollowing); }
    paintMedals(p.medals); paintGifts(p.gifts); paintVehicle(p.vehicle); paintFrame(p.frame);
  }
  function load(pid, peek) {
    var my = ++seq;
    return w.VoxApi.api('/api/users/' + encodeURIComponent(pid) + (peek ? '?peek=1' : '')).then(function (r) { if (my === seq) paint(r.profile, pid); }).catch(function () { /* keep what is shown */ });
  }
  function opened(pid) {
    current = pid; compact = false;
    var root = $('v-user'), sc = $('vu-scroll'); if (root) root.classList.remove('vu-compact'); if (sc) sc.scrollTop = 0;
    $('vu-frm') && ($('vu-frm').innerHTML = '<div class="vu-empty">No Frame yet</div>');
    paintMedals([]); paintGifts([]); paintVehicle(null); $('vu-bio') && ($('vu-bio').textContent = 'No biography provided yet');
    var cp = $('vu-cp'); if (cp) { cp.style.display = 'none'; cp.innerHTML = ''; }
    load(pid, true); paintCp(pid);
    clearInterval(timer); timer = setInterval(function () { if (otherId() === pid && !d.hidden) load(pid, true); }, 15000);
  }
  function tick() {
    var pid = otherId();
    if (!pid) { if (current) { current = null; clearInterval(timer); } return; }
    if (pid !== current) opened(pid);
  }
  function bind() {
    var sc = $('vu-scroll'), root = $('v-user'); if (!sc || sc.__vuBound) return; sc.__vuBound = true;
    sc.addEventListener('scroll', function () {   // hysteresis: collapse past 120px, expand only at the very top (no flicker loop)
      var y = sc.scrollTop;
      if (!compact && y > 120) { compact = true; root.classList.add('vu-compact'); }
      else if (compact && y <= 0) { compact = false; root.classList.remove('vu-compact'); }
    }, { passive: true });
    var chat = $('vu-chat');
    if (chat) chat.onclick = function () {
      var pid = current, name = ($('vu-name') && $('vu-name').textContent) || 'User';
      if (!pid) return;
      if (w.VoxDm && w.VoxDm.open) w.VoxDm.open(pid, name); else if (w.toast) w.toast('Chat is not available right now');
    };
  }
  function init() { bind(); setInterval(tick, 400); }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', init); else init();
  w.VoxUserProfile = { reload: function () { if (current) load(current, true); } };
})(window);
