/* Admin panel: Custom ID (inside User Management) */
window.VoxSpecialIdAdmin = function (el) {
  'use strict';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function call(path, body) {
    return fetch('/api/admin/special-ids' + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + sessionStorage.getItem('vox_admin_token'), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.message || j.error || 'Request failed'); return j; }); });
  }
  var box = document.createElement('div'); box.style.cssText = 'margin:14px 0;padding:14px;border:1px solid #e0a020;border-radius:12px';
  box.innerHTML = '<h3>⭐ Custom ID</h3><p><input id="siU" inputmode="numeric" placeholder="User ID (8 digits)"> <input id="siN" inputmode="numeric" maxlength="12" placeholder="New number"> <button class="btn" id="siG">Give</button></p><div id="siL"></div>';
  el.appendChild(box); el.insertBefore(box, el.children[1] || null);
  var q = function (s) { return box.querySelector(s); }, oops = function (e) { alert(e.message); };
  function show(d) {
    q('#siL').innerHTML = d.items.map(function (x) { return '<div style="padding:4px 0"><b>' + esc(x.number) + '</b> → ' + esc(x.display_name || 'deleted user') + ' (' + esc(x.public_id || '-') + ') ' + (x.active ? '<button class="btn" data-n="' + esc(x.number) + '">Remove</button>' : '<i>removed (stays reserved)</i>') + '</div>'; }).join('');
    [].forEach.call(box.querySelectorAll('[data-n]'), function (b) { b.onclick = function () { if (confirm('Remove custom ID ' + b.dataset.n + '?')) call('/remove', { number: b.dataset.n }).then(show, oops); }; });
  }
  q('#siG').onclick = function () { call('', { userId: q('#siU').value, number: q('#siN').value }).then(function (d) { q('#siN').value = ''; show(d); alert('Custom ID given'); }, oops); };
  call('').then(show, oops);
};
