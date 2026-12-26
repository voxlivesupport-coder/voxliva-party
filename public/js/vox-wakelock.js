/* Keeps the screen on while VoxLiva is visible (browser / PWA / WebView with Screen Wake Lock). */
(function (w, d) {
  'use strict';
  var lock = null, pending = false;
  function acquire() {
    if (lock || pending || d.hidden || !w.navigator.wakeLock) return;
    pending = true;
    w.navigator.wakeLock.request('screen').then(function (l) {
      pending = false; lock = l; l.addEventListener('release', function () { lock = null; });
    }, function () { pending = false; /* refused (e.g. battery saver): retried on the next tap */ });
  }
  function bind(win) { try { win.addEventListener('pointerdown', acquire, { capture: true, passive: true }); } catch (e) { /* cross-origin frame */ } }
  d.addEventListener('visibilitychange', acquire);
  d.addEventListener('load', function (e) { if (e.target && e.target.tagName === 'IFRAME') bind(e.target.contentWindow); }, true);   // room screen is an iframe
  bind(w); acquire();
})(window, document);
/* Animated custom ID badge. The original ID text stays in the page (other scripts read it); it is only hidden. */
(function (w) {
  'use strict';
  var cache = {};
  var CSS = '.vx-sid{display:inline-flex;align-items:center;gap:.35em;cursor:pointer;line-height:1.3}' +
    '.vx-sid i{position:relative;display:inline-flex;align-items:center;justify-content:center;width:1.7em;height:1.7em;border-radius:50%;font:900 .8em sans-serif;color:#fff3c4;background:radial-gradient(circle,#7a2a00 45%,#ffb400 55%,#ff5a00 75%,#ffd54a);animation:vxsGlow 1.4s ease-in-out infinite}' +
    '.vx-sid i:before{content:"";position:absolute;inset:-.18em;border-radius:50%;background:conic-gradient(transparent,#ffe27a,transparent 30%,transparent 50%,#ff8a00,transparent 80%);-webkit-mask:radial-gradient(circle,transparent 62%,#000 65%);mask:radial-gradient(circle,transparent 62%,#000 65%);animation:vxsSpin 2s linear infinite}' +
    '.vx-sid b{font-weight:800;letter-spacing:.04em;background:linear-gradient(100deg,#f08000 30%,#fff2a8 50%,#f08000 70%);background-size:250% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:vxsShine 2s linear infinite}' +
    '.vx-sid:after{content:"✦";color:#ffd54a;font-size:.7em;animation:vxsStar 1.2s ease-in-out infinite}' +
    '@keyframes vxsGlow{50%{box-shadow:0 0 .7em #ffb400}}@keyframes vxsSpin{to{transform:rotate(360deg)}}@keyframes vxsShine{from{background-position:150% 0}to{background-position:-100% 0}}@keyframes vxsStar{50%{opacity:.2;transform:scale(1.5) rotate(90deg)}}';
  function targets(doc) {
    var list = [].slice.call(doc.querySelectorAll('#idcopy,#vu-id')), c = doc.getElementById('pfCopy');
    if (c) list.push(c.parentNode);
    return list;
  }
  function paint(doc, el) {
    var m = /\b(\d{8})\b/.exec(el.textContent), badge = el.nextElementSibling;
    if (badge && !badge.classList.contains('vx-sid')) badge = null;
    var num = m && cache[m[1]] && cache[m[1]].n;
    if (!num) { if (badge) { badge.remove(); el.style.display = el.dataset.vxd || ''; } return m && m[1]; }
    if (!doc.getElementById('vx-sid-css')) { var s = doc.createElement('style'); s.id = 'vx-sid-css'; s.textContent = CSS; doc.head.appendChild(s); }
    if (!badge) {
      var size = doc.defaultView.getComputedStyle(el).fontSize;
      el.dataset.vxd = el.style.display; badge = doc.createElement('span'); badge.className = 'vx-sid'; badge.style.fontSize = size;
      badge.innerHTML = '<i>ID</i><b></b>'; el.parentNode.insertBefore(badge, el.nextSibling); el.style.display = 'none';
    }
    badge.lastChild.textContent = num;
    badge.onclick = function () { var n = badge.lastChild.textContent; try { w.navigator.clipboard.writeText(n); if (w.toast) w.toast('ID copied'); } catch (e) { /* ignore */ } };
    return m[1];
  }
  function tick() {
    if (!w.VoxApi || !w.VoxApi.hasSession()) return;
    var docs = [document], want = {};
    [].forEach.call(document.querySelectorAll('iframe'), function (f) { try { if (f.contentDocument) docs.push(f.contentDocument); } catch (e) { /* cross origin */ } });
    docs.forEach(function (d) {
      targets(d).forEach(function (el) { var id = paint(d, el); if (id && (!cache[id] || Date.now() - cache[id].at > 30000)) want[id] = 1; });
    });
    var ids = Object.keys(want).slice(0, 20); if (!ids.length) return;
    ids.forEach(function (id) { cache[id] = { n: cache[id] && cache[id].n, at: Date.now() }; });
    w.VoxApi.api('/api/special-ids?ids=' + ids.join(',')).then(function (r) { ids.forEach(function (id) { cache[id] = { n: r.ids[id], at: Date.now() }; }); }).catch(function () { /* cosmetic */ });
  }
  setInterval(tick, 700);
})(window);
