/* VoxLiva profile tags (client). Admin = animated SVGA, Seller = PNG. Tags are given ONLY from the admin control panel (Seller Tag / Admin Tag
   sections, by user ID); this file just draws what the server says in profile.tags, next to the level badge. Works in the main page and inside
   the room iframe (the room loads this file too). */
(function (w) {
  'use strict';
  if (w.VoxTags) return;
  var ASSET = { admin: { kind: 'svga', src: '/assets/tags/admin_tag.svga', nw: 310, nh: 68 }, seller: { kind: 'img', src: '/assets/tags/seller_tag.png', nw: 2, nh: 1 } };
  var ORDER = ['admin', 'seller'], SVGA_SRC = ['/js/svga.min.js', 'https://cdn.jsdelivr.net/npm/svgaplayerweb@2.3.2/build/svga.min.js'];
  var svgaLib = null, movie = null, timer = null;
  function clean(tags) { var o = []; (Array.isArray(tags) ? tags : []).forEach(function (t) { if (ASSET[t] && o.indexOf(t) < 0) o.push(t); }); return ORDER.filter(function (t) { return o.indexOf(t) >= 0; }); }
  // SIZE RULE (compact tags): h is the REFERENCE height = the level badge height + ~10 %. Every tag is at most as tall as h, and never wider than
  // MAXW x h, so a long ribbon (the Admin tag is 4.56 : 1) shrinks to roughly the width of the level badge instead of being 2x longer than it.
  // Seller (2 : 1) keeps height h; Admin becomes MAXW x h wide and keeps its own aspect (no stretching).
  var MAXW = 5;   // wide enough that every tag keeps the SAME height as the level badge
  function dims(a, h, maxw) {
    var max = maxw || MAXW;
    var wd = Math.round(h * a.nw / a.nh), ht = h;
    if (wd > h * max) { wd = Math.round(h * max); ht = Math.round(wd * a.nh / a.nw); }
    return { w: wd, h: ht };
  }
  // HTML for a row of tags, h = reference height in px (see SIZE RULE). Returns '' when there is nothing to show.
  function html(tags, h, maxw) {
    h = Math.max(12, Number(h) || 33);
    return clean(tags).map(function (t) {
      var a = ASSET[t], d = dims(a, h, maxw);
      if (a.kind === 'img') return '<img class="vx-tag" data-vx-tag="' + t + '" alt="Seller" src="' + a.src + '" style="height:' + d.h + 'px;width:auto;flex:none;object-fit:contain;display:inline-block;vertical-align:middle">';
      return '<span class="vx-tag" data-vx-tag="' + t + '" data-h="' + d.h + '" style="display:inline-block;flex:none;vertical-align:middle;position:relative;overflow:hidden;width:' + d.w + 'px;height:' + d.h + 'px"></span>';
    }).join('');
  }
  function loadScript(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('load ' + src)); }; (document.head || document.documentElement).appendChild(s); }); }
  function lib() {
    if (w.SVGA && w.SVGA.Player && w.SVGA.Parser) return Promise.resolve(w.SVGA);
    if (svgaLib) return svgaLib;
    var i = 0; function next() { if (i >= SVGA_SRC.length) return Promise.reject(new Error('SVGA player unavailable')); return loadScript(SVGA_SRC[i++]).then(function () { if (!(w.SVGA && w.SVGA.Player)) throw new Error('no SVGA'); return w.SVGA; }, next); }
    svgaLib = next(); svgaLib.catch(function () { svgaLib = null; }); return svgaLib;
  }
  function parse() {
    if (movie) return movie;
    movie = lib().then(function (S) { return new Promise(function (ok, no) { new S.Parser().load(ASSET.admin.src, ok, function () { no(new Error('admin tag parse failed')); }); }); });
    movie.catch(function () { movie = null; }); return movie;
  }
  function mountOne(el) {
    el.setAttribute('data-vx-on', '1');
    var h = Number(el.getAttribute('data-h')) || el.offsetHeight || 34, k = h / ASSET.admin.nh;
    var st = document.createElement('div'); st.style.cssText = 'position:absolute;left:0;top:0;width:' + ASSET.admin.nw + 'px;height:' + ASSET.admin.nh + 'px;transform:scale(' + k + ');transform-origin:0 0;pointer-events:none';
    el.appendChild(st);
    Promise.all([lib(), parse()]).then(function (r) {
      if (!el.isConnected) { el.removeAttribute('data-vx-on'); if (st.parentNode) st.parentNode.removeChild(st); return; }
      var p = new r[0].Player(st); p.loops = 0; p.clearsAfterStop = false; if (p.setContentMode) p.setContentMode('AspectFit');
      p.setVideoItem(r[1]); p.startAnimation();
      mounted.push({ el: el, st: st, player: p });
    }).catch(function () { el.removeAttribute('data-vx-on'); if (st.parentNode) st.parentNode.removeChild(st); });
  }
  var mounted = []; // running players: stop them when their tag leaves the page, or they animate (and stay in memory) forever
  function sweep() {
    mounted = mounted.filter(function (m) {
      if (m.el.isConnected) return true;
      try { m.player.stopAnimation(); if (m.player.clear) m.player.clear(); } catch (e) { /* already gone */ }
      if (m.st.parentNode) m.st.parentNode.removeChild(m.st);
      m.el.removeAttribute('data-vx-on'); return false;
    });
  }
  function scan() { sweep(); var n = document.querySelectorAll('[data-vx-tag="admin"]:not([data-vx-on])'); for (var i = 0; i < n.length; i++) mountOne(n[i]); }
  function start() { if (!timer) timer = setInterval(scan, 700); scan(); }
  // Put the tags right after a level element (profile pages). Replaces the tags that were there before.
  function put(levelEl, tags, h) {
    if (!levelEl || !levelEl.parentNode) return;
    var row = levelEl.parentNode, old = row.querySelector(':scope > .vx-tags');
    if (old) old.remove();
    var inner = html(tags, h || 33, 76 / (h || 33));   // never wider than the level badge (76 px)
    if (!inner) return;
    var d = document.createElement('span'); d.className = 'vx-tags'; d.style.cssText = 'display:inline-flex;align-items:center;gap:6px;margin-left:6px;vertical-align:middle'; d.innerHTML = inner;
    levelEl.insertAdjacentElement('afterend', d); start();
  }
  // Own profile: ask the server (cached 20 s).
  var meCache = { t: 0, tags: [] };
  function putMe(levelEl, h) {
    if (!levelEl) return;
    var id = ''; try { id = String(w.PP && w.PP.id || ''); } catch (e) { /* ignore */ }
    if (!/^\d{8}$/.test(id) || !w.VoxApi || !w.VoxApi.api) return;
    if (Date.now() - meCache.t < 20000) { put(levelEl, meCache.tags, h); return; }
    w.VoxApi.api('/api/users/' + id + '?peek=1').then(function (d) { meCache = { t: Date.now(), tags: clean(d && d.profile && d.profile.tags) }; put(levelEl, meCache.tags, h); paintSipLink(levelEl,d&&d.profile&&d.profile.sip); }).catch(function () { /* tags are cosmetic */ });
  }
  function paintSipLink(levelEl,sip){
    if(!levelEl||!levelEl.parentNode)return;var row=levelEl.parentNode,old=row.querySelector(':scope > .vx-sip-link');if(old)old.remove();
    if(!sip)return;var b=document.createElement('button');b.type='button';b.className='vx-sip-link';var badge=sip&&typeof sip.badgeAsset==='string'&&/^\/assets\/sip-badges\/sip-[1-8]\.png$/.test(sip.badgeAsset)?'<img alt="" src="'+sip.badgeAsset+'" style="height:26px;width:auto;max-width:76px;object-fit:contain;display:block">':'';var has=!!badge;b.innerHTML=has?badge:'<span></span>';if(!has)b.firstChild.textContent=sip.tagName||('SIP '+sip.level);else b.setAttribute('aria-label',sip.tagName||('SIP '+sip.level));
    b.style.cssText=has?'border:0;background:none;padding:0':'border:1px solid #38cdb0;border-radius:13px;background:#101827;color:#38cdb0;font-size:11px;font-weight:800';
    b.onclick=function(){openMembership();};levelEl.insertAdjacentElement('afterend',b);
  }
  function openMembership(){
    if(!w.VoxApi||!w.VoxApi.api)return;var old=document.getElementById('voxSipMembership');if(old)old.remove();
    var m=document.createElement('div');m.id='voxSipMembership';m.style.cssText='position:fixed;inset:0;z-index:100000;background:#000b;display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit';m.innerHTML='<div style="width:min(520px,100%);max-height:85vh;overflow:auto;background:#111827;color:#fff;border:1px solid #3b4861;border-radius:18px;padding:18px"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:20px">SIP Membership</b><button id="vxSipClose" style="border:0;background:#263244;color:#fff;border-radius:9px;padding:7px 11px">Close</button></div><div id="vxSipBody" style="padding:14px 0">Loading membership…</div></div>';
    document.body.appendChild(m);m.querySelector('#vxSipClose').onclick=function(){m.remove();};m.addEventListener('click',function(e){if(e.target===m)m.remove();});
    w.VoxApi.api('/api/sip/me').then(function(x){var body=m.querySelector('#vxSipBody');if(!body||!m.isConnected)return;var mm=x.membership||{},n=x.nextLevel||{};var escText=function(v){return String(v==null?'':v).replace(/[&<>\"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[c]})};var tx=(x.recharges||[]).slice(0,8).map(function(r){return '<li>'+escText(r.source_type)+' · '+escText(r.amount_units)+' · '+escText(r.created_at)+'</li>'}).join('')||'<li>No recharge history</li>';var hs=(x.history||[]).slice(0,8).map(function(r){return '<li>'+escText(r.action)+' · SIP '+escText(r.new_level||'—')+' · '+escText(r.created_at)+'</li>'}).join('')||'<li>No membership changes yet</li>';body.innerHTML='<h2 style="margin:0 0 8px;color:'+(mm.color||'#38cdb0')+'">'+escText(mm.tagName||'No active SIP tag')+'</h2><p>Eligible recharge: '+Number(x.eligibleAmount||0).toLocaleString()+'</p><p>Seller amount: '+Number(x.sellerAmount||0).toLocaleString()+' · Online amount: '+Number(x.onlineAmount||0).toLocaleString()+'</p><div style="height:9px;background:#273449;border-radius:9px;overflow:hidden"><div style="height:100%;width:'+Math.max(0,Math.min(100,Number(x.progressPercent)||0))+'%;background:linear-gradient(90deg,#35d8ff,#c45bff,#ff55a5)"></div></div><p>'+(n.level?'Next: '+escText(n.tagName)+' · Remaining '+Number(n.remainingAmount||0).toLocaleString():'Highest configured level reached')+'</p><p style="color:#9ca3af;font-size:12px">Activated: '+(mm.startsAt?new Date(mm.startsAt).toLocaleString():'—')+'<br>Expires: '+(mm.expiresAt?new Date(mm.expiresAt).toLocaleString():'No active membership')+'</p><h4>Recharge history</h4><ul>'+tx+'</ul><h4>Membership history</h4><ul>'+hs+'</ul>';}).catch(function(){var body=m.querySelector('#vxSipBody');if(body)body.textContent='Membership details are temporarily unavailable.';});
  }
  // Profile look: all badges one height, wrapping onto new lines (never clipped); About Me keeps the lines the user typed.
  // Every badge is as small as the level badge (26 px high, at most 76 px wide), keeps its own shape and wraps to the next line.
  var LOOK = '#v-prof .lvr,#v-user .lvr{display:flex!important;flex-wrap:wrap;align-items:center;gap:8px 6px}'
    + '#v-prof .lvr .vx-tags,#v-user .lvr .vx-tags{display:contents!important}'
    + '#v-prof .lvr .vx-tag,#v-user .lvr .vx-tag{margin:0;order:2}'   // level, SIP, then Admin / Seller
    + '#v-prof .lvr .vx-sip-link,#v-user .lvr .vx-sip-link{order:1;flex:none;height:26px;margin:0;display:inline-flex;align-items:center;white-space:nowrap}'
    + '#v-prof .lvr img.vx-tag,#v-user .lvr img.vx-tag{width:auto!important;height:26px!important;object-view-box:inset(8.6% 3.8% 13.3% 5.2%)}'   // trims the empty border of the Seller picture
    + '#v-prof .ph{padding-bottom:18px}'
    + '#v-user #vu-meta{flex-basis:100%;order:3;margin-top:0!important}'
    + '#v-prof .md{flex-wrap:wrap;gap:8px}'
    + '#v-prof #abt{height:auto;min-height:50px;white-space:pre-line;overflow-wrap:anywhere}'
    + '#v-prof #abt:not(:has(svg)){display:block;text-align:left;background:none;padding:0;border-radius:0;line-height:1.55;font-size:15px;color:#222}'
    + '#v-user #vu-bio{display:block;text-align:left;white-space:pre-line;overflow-wrap:anywhere;line-height:1.55;font-size:15px}'
    + '#pfBio{text-align:left!important;white-space:pre-line;overflow-wrap:anywhere;line-height:1.45!important;font-size:40px!important;padding:24px 40px;max-height:210px;overflow-y:auto;box-sizing:border-box}'
    + 'textarea#bio{width:100%;min-height:130px;border:0;outline:0;background:transparent;font:inherit;color:inherit;resize:vertical;line-height:1.5}';
  try { if (!document.getElementById('vx-profile-look')) { var lk = document.createElement('style'); lk.id = 'vx-profile-look'; lk.textContent = LOOK; (document.head || document.documentElement).appendChild(lk); } } catch (e) { /* cosmetic */ }
  w.VoxTags = { openMembership:openMembership, html: html, dims: dims, put: put, putMe: putMe, scan: scan, start: start, clean: clean };
  if (document.readyState !== 'loading') start(); else document.addEventListener('DOMContentLoaded', start);
})(window);
