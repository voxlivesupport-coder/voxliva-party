/* VoxLiva animated avatar frames (client). Draws the REAL .svga animation around every avatar whose owner currently has a valid
   equipped frame. Frame ownership is decided by the SERVER (GET /api/store/frames/active, server clock); nothing here reads
   browser storage or the viewer's own inventory. Runs in the parent page AND inside the room iframe (shares the parent's data).
   Avatars are matched by their public photo URL (unique per upload) or by an explicit data-vx-frame attribute. */
(function (w) {
  'use strict';
  if (w.VoxFrame) return;

  // GEOMETRY (measured from the real .svga: 413x413 canvas, 15fps, 45 frames). The transparent opening that holds the profile photo is
// centred at x=206.5, y=198 of 413 and is ~0.41-0.50 of the canvas wide (170px tall, 204px wide); the photo is set to 0.45. So the photo circle (diameter P) must sit at that opening:
//   frame box size = P * size (413 / (0.45*413) = 2.22), photo centre = (cx, cy) as fractions of the frame box (0.5, 0.479).
var VERSION = '2026-12-19-shared-frames';
// ROOT-CAUSE FIX (Emerald/Golden Ring not showing on seats after rejoining a room): the room runs in an iframe with its OWN copy of this script.
// Dynamic (catalog) frames used to be registered only in the window that fetched the server list, so the iframe's FRAMES knew only the built-in
// frame and silently skipped every other equipped frame until the shop was opened inside the room. The iframe now SHARES the parent's FRAMES object.
var parentFrames = null;
try { if (w.parent && w.parent !== w && w.parent.VoxFrame && w.parent.VoxFrame.FRAMES) parentFrames = w.parent.VoxFrame.FRAMES; } catch (e) { parentFrames = null; }
var FRAMES = parentFrames || { golden_fire_swirl: { asset: '/assets/golden_fire_swirl_frame.svga', native: 413, size: 2.22, cx: 0.5, cy: 0.479 } };
  // Frames come from the admin-managed catalog. The built-in SVGA above is the only hard-coded one; every other frame is registered at runtime from server data
  // ({id|frameId, asset, kind:'svg'|'svga', fit:{size,cx,cy,native}}). Unknown/unsafe asset URLs are ignored (only /assets/... on this origin).
  function register(rows) {
    (rows || []).forEach(function (x) {
      var id = x && (x.id || x.frameId), a = x && x.asset; if (!id || typeof a !== 'string' || !/^\/assets\/[A-Za-z0-9_./-]+$/.test(a) || a.indexOf('..') >= 0) return;
      var f = x.fit || {}, kind = x.kind === 'svg' ? 'svg' : 'svga', cur = FRAMES[id];
      if (cur && !cur.dynamic) return;   // built-in geometry is never overwritten
      FRAMES[id] = { asset: a, kind: kind, dynamic: true, native: Number(f.native) || 512, size: Number(f.size) || 1.35, cx: f.cx == null ? 0.5 : Number(f.cx), cy: f.cy == null ? 0.5 : Number(f.cy) };
    });
  }
  // Seat photo size (layout px, base .sav = 140). Rings get a BIG frame (outer >= 204px, like the reference app) and the photo fills the ring's hole;
  // very large decorative frames (e.g. Golden Fire Swirl) cap at 270px so neighbouring seats never collide. photo = outer / frame.size.
  function seatPhoto(frameId) {
    var g = FRAMES[frameId]; if (!g || !(g.size > 0)) return 120;
    var outer = Math.min(270, Math.max(204, g.size * 136)), p = Math.min(152, outer / g.size);
    return Math.round(p * 10) / 10;
  }
  var MAX_PLAYERS = 24, POLL_MS = 15000, MIN_PX = 16, MAX_PX = 420;
  var SVGA_SRC = ['/js/svga.min.js', 'https://cdn.jsdelivr.net/npm/svgaplayerweb@2.3.2/build/svga.min.js'];
  var doc = w.document;
  var SEAT_SEL = ['.seat', '#hostRow'];

  var parentStore = null;
  try { if (w.parent && w.parent !== w && w.parent.VoxFrame && w.parent.VoxFrame._store) parentStore = w.parent.VoxFrame._store; } catch (e) { parentStore = null; }
  var store = parentStore || { map: {}, byId: {}, listeners: [], refresh: null, loaded: false };
  var reg = new Map(); // avatar element -> { ov, player, frameId }
  var scheduled = false, tickTimer = null, svgaPromise = null, items = {};

  function norm(u) {
    if (typeof u !== 'string' || !u) return null;
    var s = u.replace(/^url\((['"]?)(.*)\1\)$/, '$2').replace(/^https?:\/\/[^/]+/i, '').split('#')[0].split('?')[0];
    try { s = decodeURI(s); } catch (e) { /* keep raw */ }
    return s.indexOf('/uploads/') === 0 ? s : null;
  }
  function bgUrl(el) {
    var st = el.getAttribute && el.getAttribute('style'); if (!st || st.indexOf('/uploads/') < 0) return null;
    var m = /url\(\s*(['"]?)([^'")]+)\1\s*\)/.exec(st); return m ? norm(m[2]) : null;
  }
  function frameFor(el) {
    var ex = el.getAttribute && el.getAttribute('data-vx-frame'); if (ex) return FRAMES[ex] ? ex : null;
    var key = el.tagName === 'IMG' ? norm(el.getAttribute('src')) : bgUrl(el);
    var id = key && store.map[key]; return id && FRAMES[id] ? id : null;
  }

  function css() {
    if (doc.getElementById('vx-frame-css')) return;
    var s = doc.createElement('style'); s.id = 'vx-frame-css';
    s.textContent = '.seat+.lab,#hostRow{z-index:7}.vx-frame-ov{position:absolute;pointer-events:none;z-index:6;overflow:visible;contain:layout style}.vx-stage{position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none}.vx-stage canvas{display:block;max-width:none}.seat.vx-fr .sav{transform:scale(var(--vxk,.857142857))}';
    (doc.head || doc.documentElement).appendChild(s);
  }

  function loadScript(src) { return new Promise(function (ok, no) { var s = doc.createElement('script'); s.src = src; s.async = true; s.onload = ok; s.onerror = function () { no(new Error('load failed: ' + src)); }; doc.head.appendChild(s); }); }
  function ensureSVGA() {
    if (w.SVGA && w.SVGA.Player && w.SVGA.Parser) return Promise.resolve(w.SVGA);
    if (svgaPromise) return svgaPromise;
    var i = 0;
    function next() {
      if (i >= SVGA_SRC.length) return Promise.reject(new Error('SVGA player library could not be loaded (tried ' + SVGA_SRC.join(', ') + ')'));
      return loadScript(SVGA_SRC[i++]).then(function () { if (!(w.SVGA && w.SVGA.Player)) throw new Error('SVGA global missing'); return w.SVGA; }, next);
    }
    svgaPromise = next(); svgaPromise.catch(function (e) { if (w.console) console.error('[VoxFrame]', e.message); svgaPromise = null; });
    return svgaPromise;
  }
  function loadItem(frameId) { // parse each asset once per document, share the parsed movie between players
    if (FRAMES[frameId] && FRAMES[frameId].kind === 'svg') return Promise.resolve(null);   // SVG frames are plain images: nothing to parse
    if (items[frameId]) return items[frameId];
    items[frameId] = ensureSVGA().then(function (S) { return new Promise(function (ok, no) { new S.Parser().load(FRAMES[frameId].asset, ok, function (e) { no(new Error('SVGA parse failed: ' + (e && e.message || e))); }); }); });
    items[frameId].catch(function (e) { if (w.console) console.error('[VoxFrame]', e.message); delete items[frameId]; });
    return items[frameId];
  }

  // The SVGA player renders the movie into its container with its OWN transform (AspectFit = canvas scaled from the top-left). Forcing the
  // canvas to width/height:100% on top of that scaled the art TWICE (frame ~0.57x too small and pulled to the top-left in a live room).
  // So the player always gets a stage of the movie's NATIVE size (scale 1, nothing for it to rescale) and WE scale the stage with one CSS transform.
  function makeStage(parent, frameId) {
    var n = FRAMES[frameId].native, st = doc.createElement('div'); st.className = 'vx-stage'; st.style.width = n + 'px'; st.style.height = n + 'px'; parent.appendChild(st); return st;
  }
  // Self-correcting fit. Different SVGA player builds size/scale their canvas differently (some read the container's layout size, some its
  // TRANSFORMED rect, which then gets scaled a second time by our CSS transform). So after the player has drawn we MEASURE the canvas on
  // screen and adjust our scale until the artwork box equals the frame box exactly. A player that already behaves needs no correction (fix = 1).
  function fitStage(parent, st, frameId) {
    var W = parent.offsetWidth, H = parent.offsetHeight, n = FRAMES[frameId].native; if (!W || !H) return;
    var side = Math.min(W, H), base = side / n, cv = st.querySelector('canvas');
    var pr = parent.getBoundingClientRect(), sc = (pr.width / W) || 1, fix = st.__vxFix || 1;
    for (var i = 0; i < 4; i++) {
      var k = base * fix, cw = (cv && cv.offsetWidth) || n, ch = (cv && cv.offsetHeight) || n;
      st.style.transform = 'scale(' + k + ')'; st.style.left = ((W - cw * k) / 2) + 'px'; st.style.top = ((H - ch * k) / 2) + 'px';
      if (!cv) break;
      var cr = cv.getBoundingClientRect(), cur = cr.width, want = side * sc; // x axis only: the page scale can be non-uniform (sx != sy)
      if (!(cur > 1) || Math.abs(cur / want - 1) < 0.01) break;
      fix = Math.max(0.05, Math.min(20, fix * want / cur));
    }
    st.__vxFix = fix;
  }
  function refit(fn) { try { w.requestAnimationFrame(fn); } catch (e) { /* ignore */ } setTimeout(fn, 80); setTimeout(fn, 400); setTimeout(fn, 1200); }
  function destroy(t) {
    var r = reg.get(t); if (!r) return; reg.delete(t);
    r.dead = true;
    try { if (r.seat) { r.seat.classList.remove('vx-fr'); r.seat.style.removeProperty('--vxk'); } } catch (e) { /* ignore */ }
    try { if (r.player) { r.player.stopAnimation(); if (r.player.clear) r.player.clear(); if (r.player.setVideoItem) r.player.setVideoItem(null); } } catch (e) { /* already gone */ }
    try { if (r.ro) r.ro.disconnect(); } catch (e) { /* ignore */ }
    if (r.ov && r.ov.parentNode) r.ov.parentNode.removeChild(r.ov);
  }
  function destroyAll() { Array.from(reg.keys()).forEach(destroy); }

  // The app draws a fixed 1080x2400 canvas and shrinks it with CSS transform:scale(sx,sy) (see fit()). getBoundingClientRect() returns
  // SCREEN pixels, but left/top/width/height of the overlay are LAYOUT pixels inside the (scaled) parent. Converting with the parent's
  // own scale factor (rect / offset size) puts the frame on the photo at every viewport size, for uniform and non-uniform scale.
  // The overlay must live in the nearest ancestor that does NOT clip: avatar wrappers such as .sav use overflow:hidden + border-radius
  // to make the photo round, and anything appended there (the decorative frame) would be cut off at the circle.
  function hostOf(t) {
    var h = t.parentElement;
    while (h && h !== doc.body && h !== doc.documentElement) {
      var cs = w.getComputedStyle(h);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') break;
      h = h.parentElement;
    }
    return h || t.parentElement;
  }
  function scaleOf(h, hr) { return { x: (h.offsetWidth ? hr.width / h.offsetWidth : 1) || 1, y: (h.offsetHeight ? hr.height / h.offsetHeight : 1) || 1 }; }
  function layoutDiameter(t, tr, k) { return Math.min(tr.width / k.x, tr.height / k.y); } // from the on-screen rect so a seat avatar shrunk by .seat.vx-fr .sav is followed exactly
  function place(t, r) {
    var h = r.h || t.parentElement; if (!h || !r.ov) return false;
    var tr = t.getBoundingClientRect(); if (tr.width < 1 || tr.height < 1) return false;
    var hr = h.getBoundingClientRect(), k = scaleOf(h, hr), g = FRAMES[r.frameId];
    var d = layoutDiameter(t, tr, k), size = d * g.size;
    var cx = (tr.left - hr.left + tr.width / 2) / k.x - h.clientLeft + h.scrollLeft, cy = (tr.top - hr.top + tr.height / 2) / k.y - h.clientTop + h.scrollTop;
    var s = r.ov.style; s.width = size + 'px'; s.height = size + 'px'; s.left = (cx - size * g.cx) + 'px'; s.top = (cy - size * g.cy) + 'px';
    if (r.box) fitStage(r.ov, r.box, r.frameId);
    return true;
  }
  function overlapsOther(t) { // never decorate the same visible avatar twice (e.g. wrapper + inner <img>)
    var tr = t.getBoundingClientRect(), found = false;
    reg.forEach(function (r, o) {
      if (found || o === t) return;
      if (!(o.contains(t) || t.contains(o))) return;
      var or = o.getBoundingClientRect();
      if (Math.abs(or.left - tr.left) < 6 && Math.abs(or.top - tr.top) < 6 && Math.abs(or.width - tr.width) < 8) found = true;
    });
    return found;
  }
  function create(t, frameId) {
    var h = hostOf(t); if (!h || reg.size >= MAX_PLAYERS) return;
    var tr = t.getBoundingClientRect(), explicit = t.hasAttribute('data-vx-frame'), kk = scaleOf(h, h.getBoundingClientRect());
    var lw = (t.offsetWidth || tr.width / kk.x), lh = (t.offsetHeight || tr.height / kk.y); // layout px: the 1080-wide canvas is scaled down on phones
    if (tr.width < 1 || tr.height < 1 || lw < MIN_PX) return;
    if (!explicit && (lw > MAX_PX || lw / lh < 0.8 || lw / lh > 1.25)) return; // avatars are small and round/square
    if (overlapsOther(t)) return;
    if (Array.prototype.some.call(h.querySelectorAll('[data-vx-mount]'), function (m) { // an in-place preview already animates this avatar
      var mr = m.getBoundingClientRect(), cx = mr.left + mr.width / 2, cy = mr.top + mr.height / 2;
      return cx >= tr.left - 2 && cx <= tr.right + 2 && cy >= tr.top - 2 && cy <= tr.bottom + 2;
    })) return;
    css();
    var pos = w.getComputedStyle(h).position; if (pos === 'static') h.style.position = 'relative';
    var ov = doc.createElement('div'); ov.className = 'vx-frame-ov'; ov.setAttribute('aria-hidden', 'true');
    var box = makeStage(ov, frameId);
    if (t.parentElement === h && t.nextSibling) h.insertBefore(ov, t.nextSibling); else h.appendChild(ov);
    var r = { ov: ov, box: box, h: h, player: null, frameId: frameId, dead: false }; reg.set(t, r);
    var seatEl = t.closest && t.closest('.seat'); if (seatEl) { seatEl.classList.add('vx-fr'); seatEl.style.setProperty('--vxk', String(seatPhoto(frameId) / 140)); r.seat = seatEl; } // seat avatar is enlarged to 120px (from 115px) and remains centred inside the slightly larger frame
    if (!place(t, r)) { destroy(t); return; }
    if (typeof w.ResizeObserver === 'function') { r.ro = new w.ResizeObserver(function () { if (!r.dead) place(t, r); }); r.ro.observe(t); }
    if (FRAMES[frameId].kind === 'svg') { svgImg(box, frameId, function () { if (!r.dead) destroy(t); }); r.player = null; return; }
    loadItem(frameId).then(function (item) {
      if (r.dead) return;
      var S = w.SVGA, p = new S.Player(box);
      p.loops = 0; p.clearsAfterStop = false; if (p.setContentMode) p.setContentMode('AspectFit');
      p.setVideoItem(item); p.startAnimation(); r.player = p; // real SVGA playback, looping forever
      refit(function () { if (!r.dead && r.box) fitStage(r.ov, r.box, r.frameId); });
    }, function () { destroy(t); });
  }

  // SVG frame: an <img> of the sanitized file inside the native-size stage (the stage is scaled exactly like an SVGA canvas). An <img> can never run scripts.
  function svgImg(stage, frameId, onFail) {
    var n = FRAMES[frameId].native, im = doc.createElement('img'); im.alt = ''; im.decoding = 'async'; im.draggable = false;
    im.style.cssText = 'display:block;width:' + n + 'px;height:' + n + 'px;max-width:none;pointer-events:none';
    im.onerror = function () { try { onFail(); } catch (e) { /* ignore */ } };
    im.src = FRAMES[frameId].asset; stage.appendChild(im);
  }
  var mounts = new Set();
  function mount(el, frameId) { // animate directly inside `el` (shop preview / own seat); cleaned up when el leaves the DOM
    if (!el || el.__vxm || !FRAMES[frameId]) return; css();
    var st = makeStage(el, frameId), m = el.__vxm = { dead: false, player: null, stage: st, frameId: frameId }; mounts.add(el); fitStage(el, st, frameId);
    if (typeof w.ResizeObserver === 'function') { m.ro = new w.ResizeObserver(function () { if (!m.dead) fitStage(el, st, frameId); }); m.ro.observe(el); }
    if (FRAMES[frameId].kind === 'svg') { svgImg(st, frameId, function () { unmount(el); }); return; }
    loadItem(frameId).then(function (item) {
      if (m.dead) return;
      var p = new w.SVGA.Player(st); p.loops = 0; p.clearsAfterStop = false; if (p.setContentMode) p.setContentMode('AspectFit');
      p.setVideoItem(item); p.startAnimation(); m.player = p; fitStage(el, st, frameId);
      refit(function () { if (!m.dead) fitStage(el, st, frameId); });
    }, function () { unmount(el); });
  }
  function unmount(el) {
    var m = el && el.__vxm; mounts.delete(el); if (!m) return; m.dead = true;
    try { if (m.player) { m.player.stopAnimation(); if (m.player.clear) m.player.clear(); m.player.setVideoItem(null); } } catch (e) { /* gone */ }
    try { if (m.ro) m.ro.disconnect(); } catch (e) { /* ignore */ }
    if (m.stage && m.stage.parentNode) m.stage.parentNode.removeChild(m.stage);
    el.__vxm = null;
  }
  function syncMounts() {
    Array.from(mounts).forEach(function (el) { if (!el.isConnected) unmount(el); });
    doc.querySelectorAll('[data-vx-mount]').forEach(function (el) { if (!el.__vxm) mount(el, el.getAttribute('data-vx-mount')); else fitStage(el, el.__vxm.stage, el.__vxm.frameId); });
  }
  function candidates(root) {
    var list = [], seen = new Set();
    function add(e) { if (!seen.has(e)) { seen.add(e); list.push(e); } }
    // Frames are shown ONLY on voice-room seats (.seat / #hostRow inside the room). Home cards, profile, lists, chat etc. never get one.
    (root || doc).querySelectorAll(SEAT_SEL.map(function (q) { return q + ' img[src*="/uploads/"],' + q + ' [style*="/uploads/"],' + q + ' [data-vx-frame]'; }).join(',')).forEach(function (e) { if (!e.closest('.vx-frame-ov')) add(e); });
    return list;
  }
  function reconcile() {
    scheduled = false; if (!doc.body) return;
    syncMounts();
    var want = new Map();
    candidates().forEach(function (e) { var f = frameFor(e); if (f) want.set(e, f); });
    Array.from(reg.keys()).forEach(function (t) { // frame removed/expired/changed, or avatar left the page
      var r = reg.get(t);
      if (!t.isConnected || want.get(t) !== r.frameId) destroy(t);
      else if (!place(t, r)) destroy(t);
    });
    want.forEach(function (f, t) { if (!reg.has(t)) create(t, f); });
  }
  function schedule() { if (scheduled) return; scheduled = true; (w.requestAnimationFrame || w.setTimeout)(function () { w.setTimeout(reconcile, 60); }); }

  function setActive(rows) { // replace wholesale so unequipped/expired frames vanish everywhere
    var map = {}, byId = {};
    register((rows || []).map(function (x) { return x && { id: x.frameId, asset: x.asset, kind: x.kind, fit: x.fit }; }));
    (rows || []).forEach(function (x) { if (!x || !FRAMES[x.frameId]) return; var k = norm(x.photoUrl); if (k && !/\/assets\/(default|banned)-avatar/.test(k)) map[k] = x.frameId; /* shared default picture must never carry one user's frame to everybody */ if (x.publicId) byId[x.publicId] = x.frameId; });
    store.map = map; store.byId = byId; store.loaded = true;
    store.listeners = store.listeners.filter(function (fn) { try { fn(); return true; } catch (e) { return false; } });
  }
  function fetchActive() {
    var V = w.VoxApi; if (!V || !V.api) return Promise.resolve();
    return V.ensureToken().then(function () { return V.api('/api/store/frames/active'); }).then(function (r) { setActive(r && r.frames); }, function (e) { if (w.console) console.error('[VoxFrame] could not load equipped frames', e && e.message); });
  }

  function start() {
    if (!doc.body) { doc.addEventListener('DOMContentLoaded', start); return; }
    store.listeners.push(schedule);
    // The room iframe shares the parent's store: take our callback out when this page is unloaded, or every room visit stays in memory.
    if (parentStore) w.addEventListener('pagehide', function () { store.listeners = store.listeners.filter(function (fn) { return fn !== schedule; }); });
    try { new w.MutationObserver(function (recs) {
      for (var i = 0; i < recs.length; i++) {
        var rc = recs[i], tg = rc.target;
        if (tg.nodeType === 1 && tg.closest && tg.closest('.vx-frame-ov')) continue;
        if (rc.type === 'childList') { var only = true; Array.prototype.concat.call([], Array.from(rc.addedNodes), Array.from(rc.removedNodes)).forEach(function (n) { if (!(n.nodeType === 1 && n.classList && n.classList.contains('vx-frame-ov'))) only = false; }); if (only) continue; }
        schedule(); return;
      }
    }).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'style', 'data-vx-frame', 'data-vx-mount'] }); } catch (e) { /* no observer: tick still reconciles */ }
    tickTimer = w.setInterval(function () { if (!doc.hidden) schedule(); }, 1000);
    w.addEventListener('resize', schedule); w.addEventListener('pagehide', function () { w.VoxFrame.destroyAll(); });
    doc.addEventListener('visibilitychange', function () { reg.forEach(function (r) { try { if (r.player) (doc.hidden ? r.player.pauseAnimation() : r.player.startAnimation()); } catch (e) { /* ignore */ } }); });
    if (!parentStore) { // the top page owns polling; the room iframe reuses its data
      store.refresh = fetchActive; fetchActive(); w.setInterval(function () { if (!doc.hidden) fetchActive(); }, POLL_MS);
    }
    schedule();
  }

  w.VoxFrame = { version: VERSION,
    _store: store, FRAMES: FRAMES, place: place, seatPhoto: seatPhoto,
    refresh: function () { return (parentStore ? parentStore.refresh : fetchActive) ? (parentStore ? parentStore.refresh() : fetchActive()) : Promise.resolve(); },
    register: register, setActive: setActive, reconcile: reconcile, schedule: schedule, destroyAll: function () { destroyAll(); Array.from(mounts).forEach(unmount); }, mount: mount, unmount: unmount,
    count: function () { return reg.size; },
    normalize: norm
  };
  start();
})(window);
