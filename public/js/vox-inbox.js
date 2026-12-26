/* VoxLiva Message box (outside rooms) + incoming-message banner with quick reply (works inside rooms too).
   Server is authoritative: GET /api/messages (conversations), POST /api/messages/:id (send), POST /api/messages/:id/read.
   Peer text is always escaped; nothing here is HTML from another user. */
(function (w, d) {
  'use strict';
  var seen = {};            // peerId -> id of the last message already announced (banner) / listed
  var primed = false, busy = false, banner = null, bannerTimer = 0;
  var DEF = '/assets/default-avatar.webp';
  function V() { return w.VoxApi; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function photo(p) { var u = String((p && p.photoUrl) || ''); return (/^\/(uploads|assets)\//.test(u) || /^https:\/\//i.test(u)) ? u : DEF; }
  function preview(m) { if (!m) return ''; if (m.kind === 'image') return '[Photo]'; if (m.kind === 'voice') return '[Voice message]'; return String(m.body || ''); }
  function when(iso) {
    var t = new Date(iso); if (isNaN(t.getTime())) return '';
    var n = new Date(), p = function (x) { return ('0' + x).slice(-2); };
    if (t.toDateString() === n.toDateString()) return p(t.getHours()) + ':' + p(t.getMinutes());
    return p(t.getDate()) + '/' + p(t.getMonth() + 1) + '/' + t.getFullYear();
  }
  function openChat(peer) { if (w.VoxDm && w.VoxDm.open) w.VoxDm.open(String(peer.id), peer.displayName || 'User'); }
  function msgVisible() { var v = d.getElementById('v-msg'); return !!(v && w.getComputedStyle(v).display !== 'none'); }

  // ---------- Message tab list ----------
  function render(list) {
    var v = d.getElementById('v-msg'); if (!v) return;
    var box = d.getElementById('vx-inbox');
    if (!box) { box = d.createElement('div'); box.id = 'vx-inbox'; box.style.cssText = 'background:#edf0ef;color:#222'; var mh = v.querySelector('.mh'); v.insertBefore(box, mh ? mh.nextSibling : v.firstChild); box.onclick = function (e) { var r = e.target.closest && e.target.closest('[data-pid]'); if (r) openChat({ id: r.getAttribute('data-pid'), displayName: r.getAttribute('data-name') }); }; }
    var empty = v.querySelector('.messages-empty'); if (empty) empty.style.display = list.length ? 'none' : '';
    var html = list.map(function (c) {
      var p = c.peer || {}, u = c.unread || 0;
      return '<div data-pid="' + esc(p.id) + '" data-name="' + esc(p.displayName) + '" style="display:flex;align-items:center;gap:14px;padding:14px 16px;background:#edf0ef;border-bottom:1px solid #dde2e0;cursor:pointer">' +
        '<img src="' + esc(photo(p)) + '" alt="" style="width:52px;height:52px;border-radius:50%;object-fit:cover;flex:none;background:#fff" onerror="this.onerror=null;this.src=\'' + DEF + '\'">' +
        '<div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><b style="font-size:16px;color:#222;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(p.displayName || 'User') + '</b><span style="font-size:12px;color:#9aa3a0;flex:none">' + esc(when(c.last && c.last.createdAt)) + '</span></div>' +
        '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-top:4px"><span style="font-size:14px;color:#7b8581;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + (c.last && c.last.from === 'me' ? 'You: ' : '') + esc(preview(c.last)) + '</span>' +
        (u ? '<span style="flex:none;min-width:20px;height:20px;border-radius:10px;background:#f0443a;color:#fff;font-size:12px;font-weight:700;line-height:20px;text-align:center;padding:0 6px">' + (u > 99 ? '99+' : u) + '</span>' : '') + '</div></div></div>';
    }).join('');
    if (box.innerHTML !== html) box.innerHTML = html;
  }

  // ---------- banner with quick reply ----------
  function hideBanner() { if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = 0; } if (banner) { banner.remove(); banner = null; } }
  function incoming(dto) {
    var f = (dto && dto.from) || {}, m = (dto && dto.message) || {}; if (!f.id) return;
    if (m.id) seen[String(f.id)] = String(m.id);
    if (d.getElementById('vxSellerDm')) return;           // that chat is open on screen: it shows the message itself
    hideBanner();
    var b = d.createElement('div'); banner = b; b.id = 'vx-dm-banner';
    b.style.cssText = 'position:fixed;left:8px;right:8px;top:calc(env(safe-area-inset-top,0px) + 8px);z-index:100002;background:#fff;color:#222;border-radius:16px;box-shadow:0 6px 24px rgba(0,0,0,.28);padding:10px 12px;font-family:inherit';
    b.innerHTML = '<div data-open style="display:flex;align-items:center;gap:10px;cursor:pointer"><img src="' + esc(photo(f)) + '" alt="" style="width:44px;height:44px;border-radius:50%;object-fit:cover;flex:none" onerror="this.onerror=null;this.src=\'' + DEF + '\'">' +
      '<div style="flex:1;min-width:0"><b style="font-size:15px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(f.displayName || 'User') + '</b><span style="font-size:14px;color:#6b7470;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(preview(m)) + '</span></div>' +
      '<span data-x style="font-size:22px;color:#999;padding:4px 8px">×</span></div>' +
      '<div style="display:flex;gap:8px;margin-top:8px"><input data-in maxlength="500" placeholder="Reply…" style="flex:1;min-width:0;border:1px solid #d7dcda;border-radius:18px;padding:8px 12px;font-size:15px;outline:none"><button data-send style="border:0;background:#1fcfa0;color:#fff;border-radius:18px;padding:0 16px;font-weight:700;font-size:15px">Send</button></div>';
    d.body.appendChild(b);
    var input = b.querySelector('[data-in]');
    function arm() { if (bannerTimer) clearTimeout(bannerTimer); bannerTimer = setTimeout(function () { if (banner === b && d.activeElement !== input) hideBanner(); else if (banner === b) arm(); }, 9000); }
    arm(); input.addEventListener('input', arm);
    b.querySelector('[data-x]').onclick = function (e) { e.stopPropagation(); hideBanner(); };
    b.querySelector('[data-open]').onclick = function () { hideBanner(); openChat(f); };
    function send() {
      var t = input.value.trim(); if (!t || input.disabled) return; input.disabled = true;
      V().api('/api/messages/' + encodeURIComponent(f.id), { method: 'POST', body: { body: t } }).then(function () {
        V().api('/api/messages/' + encodeURIComponent(f.id) + '/read', { method: 'POST', body: {} }).catch(function () { /* ignore */ });
        hideBanner(); poll(true);
      }).catch(function (e) { input.disabled = false; arm(); try { w.alert(V().errText ? V().errText(e) : ((e && e.message) || 'Message not sent')); } catch (x) { /* ignore */ } });
    }
    b.querySelector('[data-send]').onclick = send;
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') send(); });
  }

  // ---------- polling (outside rooms the socket is not connected, so the server list is the source) ----------
  function poll(force) {
    var Vx = V(); if (busy || d.hidden || !Vx || !Vx.hasSession || !Vx.hasSession()) return;
    busy = true;
    Vx.api('/api/messages').then(function (r) {
      var list = (r && r.conversations) || [];
      list.forEach(function (c) {
        var id = String(c.peer && c.peer.id), lid = c.last && String(c.last.id);
        if (primed && c.unread > 0 && c.last && c.last.from === 'them' && seen[id] !== lid && !msgVisible()) incoming({ from: c.peer, message: c.last });
        seen[id] = lid;
      });
      primed = true;
      if (force || msgVisible()) render(list);
    }).catch(function () { /* offline: try again next tick */ }).then(function () { busy = false; });
  }
  w.VoxInbox = { incoming: incoming, refresh: function () { poll(true); } };
  w.setInterval(poll, 4000);
  d.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a[data-v="msg"]')) setTimeout(function () { poll(true); }, 50); }, true);
  w.setTimeout(function () { poll(true); }, 1500);
})(window, document);
