/* Host salary dashboard: opened from the Me page row or by tapping the salary notice. */
(function (w, d) {
  'use strict';
  var n = function (v) { return Number(v || 0).toLocaleString('en-US'); };
  var e = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  function card(k, v) { return '<div style="background:#fff;border-radius:14px;padding:12px 14px;margin:8px 0;display:flex;justify-content:space-between;gap:12px"><span style="color:#777">' + k + '</span><b style="text-align:right">' + v + '</b></div>'; }
  function open() {
    var box = d.getElementById('voxSalary') || d.body.appendChild(d.createElement('div'));
    box.id = 'voxSalary';
    box.style.cssText = 'position:fixed;inset:0;z-index:100001;background:#f4f2fb;color:#1f1b3a;overflow:auto;padding:14px;font:15px system-ui,sans-serif';
    var head = '<button id="vsX" style="border:0;background:none;font-size:22px">‹</button> <b style="font-size:20px">Host Salary</b>';
    var paint = function (html) { box.innerHTML = head + html; box.querySelector('#vsX').onclick = function () { box.remove(); }; };
    paint('<p>Loading…</p>');
    w.VoxApi.api('/api/salary/me').then(function (r) {
      paint((r.isHost ? '' : '<p>Create your own room to become a host.</p>') +
        '<div style="background:linear-gradient(135deg,#6d28d9,#a855f7);color:#fff;border-radius:18px;padding:18px;margin-top:10px"><div>' + e(r.week) + '</div><div style="font-size:28px;font-weight:800">💎 ' + n(r.total) + '</div><div>' + e(r.status) + '</div><div style="background:#ffffff40;border-radius:8px;height:10px;margin-top:10px"><div style="background:#fde047;height:10px;border-radius:8px;width:' + Math.min(r.percent, 100) + '%"></div></div><div>' + r.percent + '%</div></div>' +
        card('Achieved target', r.achieved ? n(r.achieved.target) : '—') + card('Salary tier', r.achieved ? r.achieved.tier : '—') + card('Expected salary', n(r.expectedSalary)) +
        card('Next target', r.next ? n(r.next.target) : '—') + card('Remaining gifts', n(r.remaining)) + card('Last salary', r.last ? n(r.last.salary) : '—') + card('Total salary earned', n(r.totalEarned)) +
        '<h3>Salary history</h3>' + (r.history.map(function (h) { return card('Week #' + h.periodId + ' · Tier ' + h.tier + '<br><small>' + e(h.txnId) + '</small>', n(h.salary) + '<br><small>' + (h.status === 'paid' ? 'Salary Released' : 'Salary Pending') + '</small>'); }).join('') || '<p>No salary yet.</p>'));
    }).catch(function () { paint('<p>Could not load. Check your connection and sign-in.</p>'); });
  }
  function bind() {
    var menu = d.querySelector('#v-me .menu');
    if (!menu || d.getElementById('vsRow')) return;
    var row = d.createElement('div'); row.id = 'vsRow'; row.className = 'mi';
    row.innerHTML = '<span style="font-size:22px;margin-right:10px">💰</span><b>Host Salary</b>';
    row.onclick = open; menu.appendChild(row);
  }
  w.VoxSalary = { open: open };
  w.addEventListener('load', bind); bind();
})(window, document);
