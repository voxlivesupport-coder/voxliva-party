/* In-app notices that reach ONE user (e.g. "an admin sent you a frame"). Server is the only source; shown as a toast, then marked read. */
(function (w, d) {
  'use strict';
  if (w.VoxNotify) return;
  var busy = false;
  function toast(t, kind) {
    var el = d.createElement('div'); el.textContent = t;
    el.style.cssText = 'position:fixed;left:50%;top:max(14px,env(safe-area-inset-top));transform:translateX(-50%);max-width:88vw;z-index:100000;background:#1f1b3a;color:#fff;padding:10px 16px;border-radius:14px;font:14px system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35);text-align:center';
    if (/^cp_/.test(kind)) el.onclick = function () { if (w.VoxCP) w.VoxCP.open(); };
    if (/^weekly_salary/.test(kind)) el.onclick = function () { if (w.VoxSalary) w.VoxSalary.open(); };
    d.body.appendChild(el); setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 5000);
  }
  function poll() {
    var V = w.VoxApi; if (busy || !V || !V.hasSession || !V.hasSession() || d.hidden) return;
    busy = true;
    V.api('/api/notifications').then(function (r) {
      var list = (r && r.notifications) || []; if (!list.length) return;
      list.slice().reverse().forEach(function (n, i) { setTimeout(function () { toast((n.title ? n.title + ': ' : '') + (n.body || ''), n.kind); }, i * 1500); });
      if (list.some(function (n) { return /^frame_/.test(n.kind); }) && w.VoxFrame && w.VoxFrame.refresh) w.VoxFrame.refresh();
      return V.api('/api/notifications/read', { method: 'POST', body: { ids: list.map(function (n) { return Number(n.id); }) } });
    }).catch(function () { /* offline / signed out: try again later */ }).then(function () { busy = false; });
  }
  w.VoxNotify = { poll: poll };
  w.setInterval(poll, 30000); w.setTimeout(poll, 4000);
})(window, document);
