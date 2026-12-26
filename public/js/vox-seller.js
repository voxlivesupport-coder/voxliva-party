/* VoxLiva Seller Center (user app). The row appears in Wallet ONLY when the server says this account is a seller.
   All balances/rates come from the server; the Diamond preview below is display-only — the server recalculates on every recharge. */
(function (w, d) {
  'use strict';
  var V = w.VoxApi; if (!V) return;
  var state = null, busy = false;
  function E(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function N(v) { try { return BigInt(String(v)).toLocaleString('en-US'); } catch (e) { return E(v); } }
  function toast(m) { if (typeof w.toast === 'function') w.toast(m); else w.alert(m); }
  function key() { return 'sc-' + V.rid(); }
  function load() { return V.api('/api/seller/me').then(function (r) { state = r; return r; }); }

  function row() {
    var wallet = d.getElementById('v-wallet'); if (!wallet || d.getElementById('vxSellerRow')) return;
    var r = d.createElement('div'); r.id = 'vxSellerRow'; r.className = 'xr'; r.style.cssText = 'cursor:pointer;margin:12px 16px';
    r.innerHTML = '<span>🛒 Seller Center</span><svg viewbox="0 0 24 24" style="width:18px;height:18px"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2"></path></svg>';
    r.onclick = open; wallet.appendChild(r);
  }
  function check() {
    if (!V.hasSession || !V.hasSession()) return;
    load().then(row, function (e) { if (e && e.code === 'not_seller') { var x = d.getElementById('vxSellerRow'); if (x) x.remove(); } });
  }

  function download(format) {
    V.ensureToken().then(function (t) {
      return fetch('/api/seller/report-file?format=' + format, { headers: { Authorization: 'Bearer ' + t } });
    }).then(function (r) {
      if (!r.ok) return r.json().then(function (j) { throw new Error(j.message || 'Failed'); });
      return r.blob();
    }).then(function (b) { var a = d.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'voxliva-seller-report.' + format; d.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000); })
      .catch(function (e) { toast(e.message || 'Download failed'); });
  }

  function render(o) {
    var s = state.seller, rc = state.recent || [];
    var body = '<div style="background:linear-gradient(135deg,#6a2cff,#c23bff);color:#fff;border-radius:16px;padding:18px;margin-bottom:14px">' +
      '<div style="opacity:.8;font-size:13px">' + E(s.name) + ' · ID ' + E(s.sellerCode || '') + (s.status !== 'active' ? ' · <b>SUSPENDED</b>' : '') + '</div>' +
      '<div style="font-size:12px;margin-top:10px;opacity:.8">Account Balance (Diamonds)</div><div style="font-size:30px;font-weight:800">' + N(s.balance) + ' 💎</div>' +
      '<div style="display:flex;gap:16px;margin-top:10px;font-size:13px"><span>Total recharges: <b>' + N(s.totalRecharges) + '</b></span><span>Total diamonds: <b>' + N(s.totalRechargedDiamonds) + '</b></span></div>' +
      '<div style="font-size:12px;margin-top:8px;opacity:.85">Rate: 100 BDT = ' + N(s.diamondsPer100) + ' diamonds</div></div>' +
      '<div style="border:1px solid #eee;border-radius:14px;padding:14px;margin-bottom:14px"><div style="font-weight:700;margin-bottom:8px">Recharge a user</div>' +
      '<input id="vxScUser" inputmode="numeric" maxlength="8" placeholder="User ID (8 digits)" style="width:100%;box-sizing:border-box;padding:12px;margin-bottom:8px;border:1px solid #ddd;border-radius:10px">' +
      '<input id="vxScAmt" inputmode="numeric" placeholder="Amount (BDT)" style="width:100%;box-sizing:border-box;padding:12px;margin-bottom:6px;border:1px solid #ddd;border-radius:10px">' +
      '<div id="vxScPrev" style="font-size:13px;color:#666;margin-bottom:8px">&nbsp;</div>' +
      '<button id="vxScGo" style="width:100%;padding:13px;border:0;border-radius:12px;background:#7b2cff;color:#fff;font-weight:700;font-size:16px"' + (s.status !== 'active' ? ' disabled' : '') + '>Recharge</button></div>' +
      '<div style="display:flex;gap:8px;margin-bottom:10px"><button id="vxScPdf" style="flex:1;padding:10px;border-radius:10px;border:1px solid #7b2cff;background:#fff;color:#7b2cff;font-weight:600">PDF Report</button><button id="vxScCsv" style="flex:1;padding:10px;border-radius:10px;border:1px solid #7b2cff;background:#fff;color:#7b2cff;font-weight:600">CSV</button></div>' +
      '<div style="font-weight:700;margin:6px 0">Recharge History</div>' +
      (rc.length ? rc.map(function (x) { return '<div style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid #f0f0f0;font-size:14px"><span>' + E(x.target_public_id) + ' <small style="color:#888">' + E(x.target_name || '') + '</small><br><small style="color:#999">' + E(new Date(x.created_at).toLocaleString('en-GB')) + '</small></span><span style="text-align:right">BDT ' + N(x.amount_bdt) + '<br><b>' + N(x.diamonds) + ' 💎</b></span></div>'; }).join('') : '<div style="color:#999;padding:14px 0">No recharges yet.</div>');
    o.querySelector('#vxScBody').innerHTML = body;
    var amt = o.querySelector('#vxScAmt'), prev = o.querySelector('#vxScPrev');
    amt.oninput = function () {
      amt.value = amt.value.replace(/\D/g, '').slice(0, 8);
      if (!amt.value) { prev.innerHTML = '&nbsp;'; return; }
      try { var n = BigInt(amt.value) * BigInt(s.diamondsPer100); prev.textContent = (n % 100n === 0n) ? ('= ' + (n / 100n).toLocaleString('en-US') + ' diamonds') : 'This amount does not give a whole number of diamonds'; } catch (e) { prev.textContent = ''; }
    };
    o.querySelector('#vxScPdf').onclick = function () { download('pdf'); };
    o.querySelector('#vxScCsv').onclick = function () { download('csv'); };
    var rid = key();   // one key per attempt: a double-tap or retry can never charge twice
    o.querySelector('#vxScGo').onclick = function () {
      if (busy) return;
      var uid = o.querySelector('#vxScUser').value.trim(), a = amt.value.trim();
      if (!/^\d{8}$/.test(uid)) return toast('User ID must be 8 digits');
      if (!/^\d+$/.test(a) || a === '0') return toast('Invalid amount');
      if (!w.confirm('Recharge user ' + uid + ' with BDT ' + a + '?')) return;
      busy = true;
      V.api('/api/seller/recharge', { method: 'POST', body: { userId: uid, amountBdt: a, idempotencyKey: rid } }).then(function (r) {
        busy = false; toast(r.duplicate ? 'This recharge was already completed' : (N(r.recharge.diamonds) + ' diamonds sent ✔'));
        return load().then(function () { render(o); });
      }).catch(function (e) { busy = false; toast(e.message || 'Failed'); });   // nothing is shown as success unless the server confirmed it
    };
  }
  function open() {
    var o = d.createElement('div'); o.style.cssText = 'position:fixed;inset:0;z-index:99998;background:#fff;display:flex;flex-direction:column;font-family:inherit';
    o.innerHTML = '<div style="display:flex;align-items:center;gap:12px;padding:16px;border-bottom:1px solid #eee;font-size:20px;font-weight:700"><span id="vxScBack" style="font-size:26px;cursor:pointer;padding:0 8px">\u2039</span>Seller Center</div><div id="vxScBody" style="padding:16px;overflow:auto;flex:1">Loading…</div>';
    d.body.appendChild(o); o.querySelector('#vxScBack').onclick = function () { o.remove(); };
    load().then(function () { render(o); }, function (e) { o.querySelector('#vxScBody').textContent = e.message || 'Failed'; });
  }

  function directoryRow() {
    var wallet = d.getElementById('v-wallet'); if (!wallet || d.getElementById('vxSellerDirectoryRow')) return;
    var r = d.createElement('div'); r.id = 'vxSellerDirectoryRow'; r.className = 'xr'; r.style.cssText = 'cursor:pointer;margin:12px 16px;border:1px solid #f1df77;border-radius:14px;background:#fffdf0;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;font-weight:700;color:#333';
    r.innerHTML = '<span>🏷️ Seller</span><span style="font-size:20px">›</span>';
    r.onclick = openDirectory; var tabs = wallet.querySelector('#wt'); if (tabs && tabs.nextSibling) wallet.insertBefore(r, tabs.nextSibling); else wallet.appendChild(r);
  }
  function dmOpen(pid, name) {
    pid = String(pid);
    var old = d.getElementById('vxSellerDm'); if (old) old.remove();
    var o = d.createElement('div'); o.id = 'vxSellerDm';
    o.style.cssText = 'position:fixed;inset:0;z-index:100001;background:#eceff0;display:flex;flex-direction:column;font-family:inherit;color:#222';
    var ib = 'border:0;background:none;padding:6px;font-size:24px;cursor:pointer;flex:none';
    o.innerHTML = '<div style="display:flex;align-items:center;gap:10px;padding:calc(env(safe-area-inset-top,0px) + 14px) 14px 14px;background:#fff;position:relative">' +
      '<span data-back style="font-size:34px;line-height:28px;cursor:pointer;padding:0 6px">‹</span><b style="font-size:19px;flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">' + E(name) + '</b>' +
      '<button data-follow style="border:1px solid #ccc;border-radius:20px;background:#fff;padding:6px 14px;color:#777;font-size:15px">＋ Follow</button><button data-more style="' + ib + '">•••</button>' +
      '<button data-clear style="display:none;position:absolute;right:12px;top:calc(100% + 52px);background:#fff;border:0;box-shadow:0 4px 18px rgba(0,0,0,.2);padding:14px 28px;font-size:16px;z-index:2">Clear chat</button>' +
      '<button data-block style="display:none;position:absolute;right:12px;top:100%;background:#fff;border:0;box-shadow:0 4px 18px rgba(0,0,0,.2);padding:14px 28px;font-size:16px;z-index:2">Block / Unblock</button></div>' +
      '<div data-box style="overflow:auto;flex:1;padding:14px">' +
      '<div data-ban style="display:none;align-items:center;gap:10px;background:linear-gradient(90deg,#1fcfa0,#7ef0b0);color:#fff;border-radius:12px;padding:12px 16px;margin-bottom:14px;cursor:pointer"><span>▮▯▮</span><span style="flex:1">I\'m having fun in this room</span><span data-banx style="padding:0 6px">✕</span></div>' +
      '<div style="display:flex;align-items:center;gap:14px;background:#fff;border-radius:16px;padding:14px;margin-bottom:12px"><img data-av src="/assets/default-avatar.webp" alt="" style="width:56px;height:56px;border-radius:50%;object-fit:cover"><b style="font-size:18px">' + E(name) + '</b></div>' +
      '<div data-msgs></div></div><div data-emo style="display:none;background:#fff;padding:8px;font-size:28px;text-align:center"></div>' +
      '<div style="display:flex;align-items:center;gap:8px;background:#fff;padding:10px 10px calc(env(safe-area-inset-bottom,0px) + 10px)"><button data-mic style="' + ib + '">🎤</button>' +
      '<input data-in maxlength="500" placeholder="Type a message..." autocomplete="off" style="flex:1;min-width:0;border:0;border-radius:22px;background:#eef1f1;padding:11px 16px;font-size:16px;outline:none">' +
      '<button data-smile style="' + ib + '">🙂</button><button data-img style="' + ib + '">🖼️</button><button data-send style="border:0;border-radius:22px;background:#1fcfa0;color:#fff;padding:10px 14px;font-size:18px">➤</button></div>';
    d.body.appendChild(o);
    var q = function (s) { return o.querySelector('[data-' + s + ']'); }, box = q('box'), list = q('msgs'), input = q('in');
    var url = '/api/messages/' + encodeURIComponent(pid), lastKey = null, following = false, roomId = null, banClosed = false, rec = null, player = null;
    var UP = /^\/uploads\/[0-9a-f]{32}\.(jpg|png|webp|gif|webm|ogg|m4a|mp3|wav)$/;
    var fail = function (e) { toast((e && e.message) || 'Something went wrong'); };
    function bubble(m) {
      var mine = m.from === 'me', src = UP.test(m.mediaUrl || '') ? m.mediaUrl : null, inner = E(m.body);
      if (m.kind === 'image' && src) inner = '<img src="' + src + '" alt="Photo" style="display:block;width:220px;max-width:100%;min-height:80px;border-radius:12px">';
      if (m.kind === 'voice' && src) inner = '<span data-voice="' + src + '" style="display:inline-block;min-width:110px;cursor:pointer">▶ ' + Math.max(1, Math.round((m.durationMs || 0) / 1000)) + '″</span>';
      return '<div style="display:flex;justify-content:' + (mine ? 'flex-end' : 'flex-start') + ';margin:10px 0"><div style="max-width:78%;padding:' + (m.kind === 'image' ? '5px' : '10px 14px') + ';border-radius:16px;word-break:break-word;background:' + (mine ? '#cdf5e6' : '#fff') + '">' + inner + '</div></div>';
    }
    function load() {
      return V.api(url).then(function (r) {
        var ms = r.messages || [], key = ms.length ? String(ms[ms.length - 1].id) : '';
        if (r.peer && /^(\/(uploads|assets)\/|https:\/\/)/.test(r.peer.photoUrl || '')) q('av').src = r.peer.photoUrl;
        if (!o.isConnected || key === lastKey) return;
        lastKey = key; list.innerHTML = ms.map(bubble).join(''); box.scrollTop = box.scrollHeight;
        [].forEach.call(list.querySelectorAll('img'), function (im) { im.onload = function () { box.scrollTop = box.scrollHeight; }; });
        V.api(url + '/read', { method: 'POST', body: {} }).catch(function () {});
      });
    }
    // The room banner is shown only while the other user is really inside a room.
    function status() {
      return V.api('/api/users/' + encodeURIComponent(pid) + '?peek=1').then(function (r) {
        var p = r.profile || {}; roomId = p.roomId || null; following = !!p.isFollowing;
        q('follow').textContent = following ? 'Following' : '＋ Follow';
        q('ban').style.display = roomId && !banClosed ? 'flex' : 'none';
      }).catch(function () {});
    }
    var n = 0, timer = setInterval(function () { if (!o.isConnected) { clearInterval(timer); if (rec) rec.stop(); return; } load().catch(function () {}); if (++n % 2 === 0) status(); }, 3000);
    load().catch(function (e) { list.textContent = e.message || 'Could not load conversation'; }); status();
    function media(kind, file, ms) { toast('Sending…'); w.VoxRoom.dmSendMedia(pid, kind, file, ms).then(load).catch(fail); }
    function send() {
      var body = input.value.trim(); if (!body || input.disabled) return; input.disabled = true;
      V.api(url, { method: 'POST', body: { body: body } }).then(function () { input.value = ''; return load(); }).catch(fail).then(function () { input.disabled = false; });
    }
    q('back').onclick = function () { o.remove(); };
    q('send').onclick = send; input.onkeydown = function (e) { if (e.key === 'Enter') send(); };
    q('follow').onclick = function () { V.api('/api/users/' + encodeURIComponent(pid) + '/follow', { method: following ? 'DELETE' : 'POST' }).then(status).catch(fail); };
    q('more').onclick = function () { q('clear').style.display = q('block').style.display = q('block').style.display === 'none' ? 'block' : 'none'; };
    q('clear').onclick = function () {
      q('clear').style.display = q('block').style.display = 'none';
      if (w.confirm('Clear this chat for BOTH of you? It cannot be undone.')) V.api(url + '/clear', { method: 'POST', body: {} }).then(function () { lastKey = null; return load(); }).catch(fail);
    };
    q('block').onclick = function () {
      q('clear').style.display = q('block').style.display = 'none';
      w.VoxRoom.blockStatus(pid).then(function (s) {
        if (!w.confirm((s.blocked ? 'Unblock ' : 'Block ') + name + '?')) return;
        return w.VoxRoom[s.blocked ? 'userUnblock' : 'userBlock'](pid).then(function () { toast(s.blocked ? 'Unblocked' : 'Blocked'); });
      }).catch(fail);
    };
    q('banx').onclick = function (e) { e.stopPropagation(); banClosed = true; q('ban').style.display = 'none'; };
    q('ban').onclick = function () { if (roomId && w.ppOpenRoom) { var id = roomId; o.remove(); w.ppOpenRoom(id); } };
    ['😊', '😂', '😍', '😘', '😢', '😎', '👍', '❤️', '🌹', '🎉'].forEach(function (x) { var b = d.createElement('span'); b.textContent = x; b.style.cssText = 'cursor:pointer;padding:4px'; b.onclick = function () { input.value += x; }; q('emo').appendChild(b); });
    q('smile').onclick = function () { q('emo').style.display = q('emo').style.display === 'none' ? 'block' : 'none'; };
    q('img').onclick = function () { var f = d.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.onchange = function () { if (f.files[0]) media('image', f.files[0]); }; f.click(); };
    list.onclick = function (e) {
      var v = e.target.closest('[data-voice]'); if (!v) return;
      if (player) player.pause();
      player = new w.Audio(v.getAttribute('data-voice')); player.play().catch(function () { toast('Cannot play this voice message'); });
    };
    q('mic').onclick = function () {
      if (rec) { rec.stop(); return; }
      if (!w.navigator.mediaDevices || !w.MediaRecorder) return toast('Voice messages are not supported on this device');
      w.navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        var chunks = [], t0 = Date.now(), r = new w.MediaRecorder(stream), limit = setTimeout(function () { if (r.state === 'recording') r.stop(); }, 60000);
        rec = r; q('mic').textContent = '⏹️'; toast('Recording… tap again to send');
        r.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
        r.onstop = function () {
          clearTimeout(limit); rec = null; q('mic').textContent = '🎤'; stream.getTracks().forEach(function (t) { t.stop(); });
          var dur = Date.now() - t0; if (o.isConnected && dur >= 1000) media('voice', new w.Blob(chunks, { type: r.mimeType || 'audio/webm' }), dur);
        };
        r.start();
      }, function () { toast('Microphone permission is needed to record'); });
    };
  }
  w.VoxDm = { open: dmOpen };
  function openDirectory(){
    var o=d.createElement('div');o.style.cssText='position:fixed;inset:0;z-index:99999;background:#fff;display:flex;flex-direction:column;font-family:inherit;color:#222';
    o.innerHTML='<div style="display:flex;align-items:center;gap:12px;padding:16px;border-bottom:1px solid #eee;font-size:20px;font-weight:800"><span id="vxSdBack" style="font-size:28px;cursor:pointer">‹</span>Seller</div><div id="vxSdBody" style="padding:14px;overflow:auto;flex:1;background:#fff">Loading…</div>';
    d.body.appendChild(o);o.querySelector('#vxSdBack').onclick=function(){o.remove()};
    V.api('/api/sellers/directory').then(function(r){var list=r.sellers||[],body=o.querySelector('#vxSdBody');body.innerHTML=list.map(function(s){var wa=String(s.whatsappNumber||'').replace(/\D/g,''), photo=(/^https:\/\//i.test(String(s.photoUrl||''))||/^\/uploads\//.test(String(s.photoUrl||'')))?String(s.photoUrl):'';return '<article style="display:flex;align-items:center;gap:12px;padding:15px 12px;margin:0 0 12px;background:#f4f5f6;border-radius:16px;min-height:112px"><div style="width:66px;flex:none;text-align:center"><img src="'+E(photo)+'" onerror="this.style.display=\'none\'" style="width:66px;height:66px;object-fit:cover;border-radius:50%;background:#ddd"><div style="font-size:11px;color:#fff;background:'+(s.online?'#38b64a':'#999')+';border-radius:14px;padding:2px 8px;margin-top:-2px;position:relative">'+(s.online?'Online':'Offline')+'</div></div><div style="flex:1;min-width:0"><div style="font-size:16px;font-weight:700;overflow-wrap:anywhere">'+(s.isOfficial?'⭐ ':'')+E(s.name)+'</div><div style="font-size:13px;color:#888;margin-top:5px">ID: '+E(s.userPublicId)+'</div>'+(s.sellerCode?'<div style="font-size:12px;color:#777">Seller: '+E(s.sellerCode)+'</div>':'')+'</div><div style="display:flex;flex-direction:column;gap:8px;flex:none"><button data-chat="'+E(s.userPublicId)+'" data-name="'+E(s.name)+'" style="background:#ffdf22;border:0;border-radius:24px;padding:10px 20px;font-weight:800;color:#222">Chat</button><button data-wa="'+E(wa)+'" style="background:#78c83e;border:0;border-radius:24px;padding:10px 14px;font-weight:800;color:#fff" '+(!wa?'disabled':'')+'>WhatsApp</button></div></article>'}).join('')||'<div style="text-align:center;color:#999;padding:35px">No active sellers available.</div>';body.addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;if(b.dataset.chat)dmOpen(b.dataset.chat,b.dataset.name||'Seller');if(b.dataset.wa){var n=b.dataset.wa;if(n)w.open('https://wa.me/'+n,'_blank','noopener')}});}).catch(function(e){o.querySelector('#vxSdBody').textContent=e.message||'Could not load seller list'});
  }

  function init() {
    check(); directoryRow();
    var wl = d.getElementById('v-wallet');
    if (wl && w.MutationObserver) new MutationObserver(function () { if (wl.style.display === 'block') { check(); directoryRow(); } }).observe(wl, { attributes: true, attributeFilter: ['style'] });
    w.addEventListener('wallet:changed', check);
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', init); else init();
}(window, document));

/* Rocket launch banners: the server sets each 10 s window, at most two at a time. */
(function (w, d) {
  'use strict';
  var bound = null, seen = {}, box;
  function show(n, offset) {
    var el = d.createElement('div');
    el.style.cssText = 'pointer-events:auto;display:flex;align-items:center;gap:8px;margin-bottom:8px;padding:6px 10px;border-radius:40px;border:2px solid #ffd45a;box-shadow:0 0 16px #a86bff;background:linear-gradient(90deg,#3a1cc4,#8b2fe0,#2456e8);color:#fff;font:700 14px sans-serif';
    el.innerHTML = '<img data-p alt="" style="width:44px;height:44px;border-radius:50%;object-fit:cover;border:2px solid #ffd45a"><span style="flex:1;min-width:0">Rocket is launching!</span>' +
      '<span data-t style="width:34px;height:34px;border-radius:50%;display:grid;place-items:center"></span><img src="/assets/rocket-notice.webp" alt="" data-r style="height:52px">' +
      '<button style="border:0;border-radius:20px;padding:8px 18px;font-weight:800;background:linear-gradient(#ffe680,#ffb800);color:#3a2000">Go</button>';
    el.querySelector('[data-p]').src = /^(\/(uploads|assets)\/|https:\/\/)/.test(n.photo || '') ? n.photo : '/assets/default-avatar.webp';
    el.querySelector('button').onclick = function () { el.remove(); if (w.ppOpenRoom) w.ppOpenRoom(n.roomId); };
    var r = el.querySelector('[data-r]'); if (r.animate) r.animate([{ transform: 'translateY(3px)' }, { transform: 'translateY(-3px)' }], { duration: 500, iterations: Infinity, direction: 'alternate' });
    box.appendChild(el);
    var t = el.querySelector('[data-t]');
    (function tick() {
      var left = n.endsAt - (Date.now() + offset);
      if (left <= 0 || !el.isConnected) { el.remove(); return; }
      t.textContent = Math.ceil(left / 1000);
      t.style.background = 'radial-gradient(#241066 58%,transparent 60%),conic-gradient(#ffd45a ' + (left / 100) + '%,#ffffff33 0)';
      setTimeout(tick, 200);
    })();
  }
  setInterval(function () {
    if (!w.VoxApi || !w.VoxApi.hasSession() || !w.VoxRoom) return;
    w.VoxRoom.connect().then(function (s) { if (s && s !== bound) { bound = s; s.on('rocket:notice', onNotice); } }, function () {});
  }, 1500);
  function onNotice(n) {
      if (seen[n.id]) return; seen[n.id] = 1;
      if (!box) { box = d.createElement('div'); box.style.cssText = 'position:fixed;left:8px;right:8px;top:calc(env(safe-area-inset-top,0px) + 56px);z-index:100002;pointer-events:none'; d.body.appendChild(box); }
      var offset = n.serverNow - Date.now();
      setTimeout(function () { show(n, offset); }, Math.max(0, n.startsAt - n.serverNow));
  }
})(window, document);

/* Weekly Target Policy: full-screen page, opened from the room banner. */
(function (w, d) {
  'use strict';
  w.VoxPolicy = { open: function () {
    if (d.getElementById('vxPolicy')) return;
    var o = d.createElement('div'); o.id = 'vxPolicy';
    o.style.cssText = 'position:fixed;inset:0;z-index:100003;background:#050819;display:flex;flex-direction:column;padding-top:env(safe-area-inset-top,0px)';
    o.innerHTML = '<button type="button" style="align-self:flex-end;border:0;background:none;color:#fff;font-size:26px;padding:6px 16px">✕</button><iframe title="Weekly Target Policy" style="flex:1;border:0;width:100%"></iframe>';
    o.querySelector('button').onclick = function () { o.remove(); };
    d.body.appendChild(o);
    w.fetch('/policy/weekly-target.html').then(function (r) { if (!r.ok) throw new Error(); return r.text(); }).then(function (t) { o.querySelector('iframe').srcdoc = t; })
      .catch(function () { o.remove(); if (w.toast) w.toast('Could not load the policy page'); });
  } };
})(window, document);
