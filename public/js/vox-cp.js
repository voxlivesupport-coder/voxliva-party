/* CP screen, profile CP slots and invite. */
(function (w, d) {
  'use strict';
  var e = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var n = function (v) { return Number(v || 0).toLocaleString('en-US'); };
  var badge = function (lv, px) { return '<img src="/assets/cp/lv' + lv + '.webp" alt="LV' + lv + '" style="width:' + px + 'px;height:' + px + 'px">'; };
  var av = function (u, px) { return u.photo ? '<img src="' + e(u.photo) + '" alt="" style="width:' + px + 'px;height:' + px + 'px;border-radius:50%;object-fit:cover">' : '<span style="display:inline-block;width:' + px + 'px;height:' + px + 'px;line-height:' + px + 'px;border-radius:50%;background:#8b5cf6;text-align:center;color:#fff">' + e(String(u.name || '?').charAt(0)) + '</span>'; };
  var BTN = 'border:2px solid #ffe066;border-radius:22px;padding:9px 18px;color:#fff;font:700 15px system-ui;background:linear-gradient(#ff6fb5,#c0267a)';
  var CARD = 'border:2px solid #ffe066;border-radius:20px;background:#6a00bd;padding:14px;margin:14px 0;text-align:center';
  function open(prefill) {
    var box = d.getElementById('voxCp') || d.body.appendChild(d.createElement('div')), tab = 'cp', data;
    box.id = 'voxCp';
    box.style.cssText = 'position:fixed;inset:0;z-index:100002;background:linear-gradient(#2b1085,#6b2f9e);color:#fff;overflow:auto;padding:14px;font:15px system-ui,sans-serif';
    function send(path, body) { w.VoxApi.api(path, { method: 'POST', body: body || {} }).then(function (r) { data = r; paint(); w.VoxApi.load && w.VoxApi.load().catch(function () {}); last = 0; mineCard(); }).catch(function (x) { w.alert(x.message || 'Failed'); }); }
    function item(c) {
      var p = c.partner, head = av(p, 64) + '<div style="font-weight:800">' + e(p.name) + '</div><small>ID ' + e(p.id) + '</small>';
      if (c.status === 'pending') return '<div style="' + CARD + '">' + head + '<p>' + (c.incoming ? 'invites you to be CP' : 'Waiting for reply') + '</p>' +
        (c.incoming ? '<button data-a="yes" data-id="' + c.id + '" style="' + BTN + '">Accept</button> <button data-a="no" data-id="' + c.id + '" style="' + BTN + '">Reject</button>' : '<button data-a="no" data-id="' + c.id + '" style="' + BTN + '">Cancel (refund)</button>') + '</div>';
      var pct = c.next ? Math.min(100, Math.floor(c.exp * 100 / c.next)) : 100;
      return '<div style="' + CARD + '">' + badge(c.level, 130) + '<br>' + head + '<div style="margin:8px 0">Lv.' + c.level + (c.next ? ' → Lv.' + (c.level + 1) : ' (max)') + '</div><div style="background:#0005;border-radius:12px;position:relative;height:22px;overflow:hidden"><div style="background:#ff8a4c;height:22px;width:' + pct + '%"></div><div style="position:absolute;inset:0;line-height:22px;font-size:12px">' + n(c.exp) + (c.next ? ' / ' + n(c.next) : '') + '</div></div><p><b>' + c.days + ' Days</b></p><button data-a="unbind" data-id="' + c.id + '" style="' + BTN + '">Unbind</button></div>';
    }
    function paint() {
      var body = '';
      if (tab === 'rules') body = '<div style="' + CARD + ';text-align:left"><h3>💗 How to become CP?</h3><p>Send an invite. It costs ' + n(data.fee) + ' diamonds; refunded if rejected, cancelled or not answered in 48 hours. Up to ' + data.max + ' CPs.</p><h3>🤔 How to improve CP level?</h3><p>Gifts between you two: 1 diamond = 1 Exp.</p><p>On mic together in one room: every 5 minutes = 120 Exp (max 12,000 a day).</p><h3>💔 How to unbind?</h3><p>Costs ' + n(data.unbindFee) + ' diamonds. Exp and days are cleared.</p></div>';
      else if (tab === 'levels') body = '<div style="display:grid;grid-template-columns:1fr 1fr">' + data.levels.map(function (x, i) { return '<div style="' + CARD + ';margin:6px">' + badge(i + 1, 110) + '<div>' + n(x) + ' Exp</div></div>'; }).join('') + '</div>';
      else body = data.list.map(item).join('') + (data.list.length < data.max ? '<div style="' + CARD + '"><input id="cpId" inputmode="numeric" maxlength="8" placeholder="8-digit user ID" value="' + e(prefill || '') + '" style="width:100%;box-sizing:border-box;padding:12px;border-radius:12px;border:0;font-size:16px;margin-bottom:10px"><button data-a="invite" style="' + BTN + '">Invite (' + n(data.fee) + ' 💎)</button></div>' : '');
      box.innerHTML = '<button data-a="close" style="border:0;background:none;color:#fff;font-size:28px">‹</button> <b style="font-size:20px">CP</b><div style="display:flex;gap:8px;margin-top:8px">' + [['cp', 'CP'], ['levels', 'Badges'], ['rules', 'Rules']].map(function (t) { return '<button data-t="' + t[0] + '" style="' + BTN + ';flex:1;' + (tab === t[0] ? '' : 'background:#3b1a7a') + '">' + t[1] + '</button>'; }).join('') + '</div>' + body;
    }
    box.onclick = function (ev) {
      var b = ev.target.closest('button'); if (!b) return;
      var a = b.dataset.a, id = b.dataset.id;
      if (a === 'close') return box.remove();
      if (b.dataset.t) { tab = b.dataset.t; return paint(); }
      if (a === 'invite') { var to = box.querySelector('#cpId').value.trim(); if (w.confirm('Send CP invite? ' + n(data.fee) + ' diamonds will be taken.')) send('/api/cp/invite', { userId: to }); }
      if (a === 'yes' || a === 'no') send('/api/cp/' + id + '/respond', { accept: a === 'yes' });
      if (a === 'unbind' && w.confirm('Unbind? Costs ' + n(data.unbindFee) + ' diamonds and clears Exp and days.')) send('/api/cp/' + id + '/unbind');
    };
    box.innerHTML = '<p>Loading…</p>';
    w.VoxApi.api('/api/cp').then(function (r) { data = r; paint(); }).catch(function () { box.innerHTML = '<p>Could not load CP.</p>'; setTimeout(function () { box.remove(); }, 1500); });
  }
  // Own profile: the existing pink CP card. One card per CP, plus an empty one until the first CP exists.
  function mineCard() {
    var card = d.querySelector('#v-prof .pbody .cpc:not(.cp2)'), id = w.PP && w.PP.id;
    if (!card || !card.offsetParent || !id) return;
    w.VoxApi.api('/api/cp/user/' + encodeURIComponent(id)).then(function (r) {
      var old = card.parentNode.querySelector('.cp2'); if (old) old.remove();
      var fill = function (box, c) {
        box.querySelector('.hr').innerHTML = c ? badge(c.level, 66) : '💚';
        var p = box.querySelector('.plus');
        p.innerHTML = c ? av(c.partner, 66) : '+';
        p.style.border = c ? '0' : '';
        box.style.cursor = 'pointer';
        box.onclick = function () { open(); };
      };
      fill(card, r.list[0]);
      if (r.list[0]) {
        var two = card.cloneNode(true); two.classList.add('cp2'); two.style.marginTop = '10px';
        var me = two.querySelector('#cpav'); if (me) me.removeAttribute('id');
        card.parentNode.insertBefore(two, card.nextSibling); fill(two, r.list[1]);
      }
    }).catch(function () {});
  }
  // Someone else's profile: a compact CP card below Family; tapping it opens the invite screen.
  function card(el, publicId) {
    w.VoxApi.api('/api/cp/user/' + encodeURIComponent(publicId)).then(function (r) {
      var list = r.list.length ? r.list : [null];
      el.innerHTML = '<div style="display:flex;gap:20px;height:100%">' + list.map(function (c) {
        return '<div style="flex:1;display:flex;align-items:center;justify-content:center;gap:24px;border-radius:40px;background:linear-gradient(120deg,#f68fb5,#e8548a);color:#fff;font-size:46px;font-weight:800;cursor:pointer;min-width:0">' +
          (c ? badge(c.level, 130) + av(c.partner, 110) : 'CP 💚 + Invite') + '</div>';
      }).join('') + '</div>';
      el.onclick = function () { open(publicId); };
    }).catch(function () {});
  }
  w.VoxCP = { open: open, card: card };
  var last = 0;
  d.addEventListener('click', function (ev) {
    var link = ev.target.closest && ev.target.closest('[data-go="cp"]');
    if (link) { ev.preventDefault(); ev.stopPropagation(); open(); return; }
    setTimeout(function () { if (Date.now() - last > 3000) { var c = d.querySelector('#v-prof .pbody .cpc'); if (c && c.offsetParent) { last = Date.now(); mineCard(); } } }, 300);
  }, true);
})(window, document);

/* CP requests inside the Message box: real status, Accept / Reject while pending. */
(function (w, d) {
  var busy = false;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function load() {
    var v = d.getElementById('v-msg'), V = w.VoxApi;
    if (!v || busy || d.hidden || w.getComputedStyle(v).display === 'none' || !V || !V.hasSession()) return;
    V.api('/api/cp/history').then(function (r) {
      var box = d.getElementById('vx-cp-inbox');
      if (!box) { box = d.createElement('div'); box.id = 'vx-cp-inbox'; v.insertBefore(box, v.children[1] || null); box.onclick = answer; }
      var html = r.list.map(function (c) {
        var btn = c.state === 'pending' && !c.outgoing ? '<button data-id="' + c.id + '" data-a="1">Accept</button> <button data-id="' + c.id + '">Reject</button>' : '';
        return '<div style="padding:10px 16px;border-bottom:1px solid #eee;background:#fff;color:#222">💞 CP request ' + (c.outgoing ? 'to ' : 'from ') + '<b>' + esc(c.partner.name) + '</b> · ' + esc(c.state) + ' ' + btn + '</div>';
      }).join('');
      if (box.innerHTML !== html) box.innerHTML = html;
    }).catch(function () {});
  }
  function answer(e) {
    var b = e.target.closest('button'); if (!b || busy) return; busy = true;
    w.VoxApi.api('/api/cp/' + b.dataset.id + '/respond', { method: 'POST', body: { accept: b.dataset.a === '1' } })
      .catch(function (err) { w.alert(w.VoxApi.errText(err)); }).then(function () { busy = false; load(); });
  }
  w.setInterval(load, 4000);
})(window, document);
