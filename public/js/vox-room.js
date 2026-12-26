/* VoxLiva realtime room bridge (parent page). Owns ONE authenticated Socket.IO connection for the whole app.
   The embedded room UI (iframe) registers an adapter via VoxRoom.attach(); this file never touches markup.
   The server is authoritative for seats, members, chat, roles and balances. */
(function (w) {
  'use strict';
  var extra = {}, sock = null, pendingSock = null, adapter = null, roomId = null, roomPin = null, joining = null, retry = 0, connectedBefore = false;

  function V() { return w.VoxApi; }
  function rid() { var a = new Uint8Array(12); (w.crypto || w.msCrypto).getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function err(ack) { return Object.assign(new Error((ack && ack.message) || 'Request failed'), { code: ack && ack.error }); }

  // ONE shared promise: calls made before the token is ready used to each create their own socket (every listener fired once per socket).
  function ensureSocket() {
    if (sock) return Promise.resolve(sock);
    if (pendingSock) return pendingSock;
    pendingSock = V().ensureToken().then(function () {
      if (sock) return sock;
      if (typeof w.io !== 'function') throw new Error('Realtime connection is unavailable');
      sock = w.io({ auth: function (cb) { cb({ token: V().token() }); }, reconnection: true, transports: ['websocket', 'polling'] });
      wire(sock); return sock;
    }).then(function (s) { pendingSock = null; return s; }, function (e) { pendingSock = null; throw e; });
    return pendingSock;
  }
  function emit(evt, payload) {
    return ensureSocket().then(function (s) {
      return new Promise(function (resolve, reject) {
        var done = false, t = setTimeout(function () { if (!done) { done = true; reject(new Error('Server did not respond')); } }, 10000);
        s.emit(evt, payload || {}, function (ack) { if (done) return; done = true; clearTimeout(t); if (ack && ack.ok) resolve(ack); else reject(err(ack)); });
      });
    });
  }
  // Re-reads the balance from the server (the only source of truth) and repaints. Used after every money-affecting server call.
  function refreshWallet() { return V().load().then(function (p) { w.PP = p; try { w.ppSave(); w.renderAll(); } catch (e) { /* ignore */ } call('onWallet', p); return p; }); }
  function money(path, body) { return V().api(path, { method: 'POST', body: body || {} }).then(function (r) { return refreshWallet().then(function () { return r; }, function () { return r; }); }); }
  // Everyone's avatar frames are re-read from the server right after a purchase/equip so the new state shows immediately.
  function refreshFrames(r) { try { if (w.VoxFrame) w.VoxFrame.refresh(); } catch (e) { /* cosmetic only */ } return r; }
  function call(name) { var a = adapter; if (a && typeof a[name] === 'function') { try { a[name].apply(a, Array.prototype.slice.call(arguments, 1)); } catch (e) { if (w.console) console.error('[VoxRoom]', name, e); } } }

  function refreshAndReconnect(s) {
    var wait = Math.min(15000, 500 * Math.pow(2, retry++));
    V().refreshToken().then(function () { setTimeout(function () { s.connect(); }, wait); }, function () { /* session gone: the page's boot logic handles sign-out */ });
  }
  function wire(s) {
    Object.keys(extra).forEach(function (e) { extra[e].forEach(function (fn) { s.on(e, fn); }); }); // listeners added before the socket existed (voice signalling)
    s.on('connect', function () { retry = 0; var again = connectedBefore; connectedBefore = true; /* first connect: the buffered join is already queued */ if (again && roomId && adapter) doJoin(roomId, true, roomPin).catch(function (e) { call('onKicked', e); }); });
    s.on('connect_error', function (e) { if (e && /unauthorized/i.test(e.message || '')) refreshAndReconnect(s); });
    s.on('auth:expired', function () { V().refreshToken().then(function () { s.disconnect(); s.connect(); }, function () { /* ignore */ }); });
    s.on('seats:sync', function (seats) { call('applySeats', seats); });
    s.on('seat:update', function (seat) { call('applySeat', seat); });
    s.on('chat:message', function (m) { call('onChat', m); });
    s.on('media:video', function (v) { call('onVideo', v); });
    s.on('dm:message', function (d) { call('onDm', d); });
    s.on('gift:sent', function (d) { call('onGift', d); });
    s.on('gifts:changed', function () { call('onGiftsChanged'); });
    s.on('luckybag:sent', function (d) { call('onLuckyBag', d); });
    s.on('pk:update', function (d) { call('onPk', d); });
    s.on('rocket:bar', function (d) { call('onRocketBar', d); });
    s.on('rocket:launch', function (d) { call('onRocket', d); });
    s.on('room:member-joined', function (d) { call('onMemberJoined', d && d.user); });
    s.on('room:member-left', function (d) { call('onMemberLeft', d); });
    s.on('vehicle:entry', function (d) { if (w.VoxVehicle && d && d.vehicle) w.VoxVehicle.play(d.vehicle.asset); });
    s.on('room:updated', function (r) { call('onRoomUpdated', r); });
    s.on('member:updated', function (d) { call('onMemberUpdated', d && d.user); });
    s.on('sip:levelup', function (d) { call('onSipLevelUp', d); });
    s.on('room:closed', function () { roomId = null; if (w.VoxVoice) w.VoxVoice.stop(); call('onRoomClosed'); });
    s.on('room:kicked', function () { roomId = null; roomPin = null; if (w.VoxVoice) w.VoxVoice.stop(); call('onKicked'); });
    s.on('official:notice', function (d) { call('onOfficialNotice', d || {}); });
    if (!w.__voxWalletVis && typeof document !== 'undefined') { w.__voxWalletVis = 1; document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && V().hasSession()) refreshWallet().catch(function () { /* ignore */ }); }); }
    s.on('wallet:changed', function () { refreshWallet().catch(function () { /* ignore */ }); });
  }

  function doJoin(id, rejoin, pin) {
    var usePin = pin || roomPin || undefined;
    return emit('room:join', { roomId: id, pin: usePin }).then(function (ack) { if (pin) roomPin = pin; if (ack && ack.entryEffect && !rejoin && w.VoxVehicle) w.VoxVehicle.play(ack.entryEffect.asset); call('applySnapshot', { room: ack.room, seats: ack.seats, members: ack.members, history: ack.history, pk: ack.pk, rocket: ack.rocket, video: ack.video, gifts: ack.gifts, giftTotal: ack.giftTotal, contrib: ack.contrib, rejoin: !!rejoin }); return ack; });
  }

  // Locked room: a full-screen 4-digit PIN pad covers the room. The room stays hidden until the SERVER accepts the PIN.
  var pinBox = null;
  function closePin() { if (pinBox) { pinBox.remove(); pinBox = null; } }
  function askPin(id) {
    closePin();
    return new Promise(function (done) {
      var d = w.document, code = '', busy = false;
      function make(tag, css, text) { var n = d.createElement(tag); n.style.cssText = css; if (text) n.textContent = text; return n; }
      var box = make('div', 'position:fixed;inset:0;z-index:2147483000;background:#12122a;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:sans-serif;touch-action:manipulation');
      var dots = make('div', 'font-size:36px;letter-spacing:18px;margin:22px 0 6px;padding-left:18px'), msg = make('div', 'min-height:22px;font-size:14px;color:#ff8080;margin-bottom:12px;text-align:center;padding:0 20px');
      var pad = make('div', 'display:grid;grid-template-columns:repeat(3,72px);gap:14px');
      box.append(make('div', 'font-size:48px', '\uD83D\uDD12'), make('div', 'font-size:20px;font-weight:700;margin-top:8px', 'This room is locked'), make('div', 'font-size:14px;opacity:.7;margin-top:4px', 'Enter the 4-digit password'), dots, msg, pad);
      function paint() { dots.textContent = '\u25CF\u25CF\u25CF\u25CF'.slice(0, code.length) + '\u25CB\u25CB\u25CB\u25CB'.slice(code.length); }
      function submit() {
        busy = true; msg.textContent = '';
        doJoin(id, false, code).then(function () { if (pinBox === box) closePin(); done(); }, function (err) {
          if (pinBox !== box) return done();
          busy = false; code = ''; paint();
          if (err && (err.code === 'room_locked' || err.code === 'rate_limited')) { msg.textContent = err.code === 'room_locked' ? 'Wrong password' : err.message; return; }
          closePin(); roomId = null; roomPin = null; call('onJoinFailed', err); done();
        });
      }
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '\u2715', '0', '\u232B'].forEach(function (k) {
        var b = make('button', 'width:72px;height:72px;border-radius:50%;border:0;background:#2a2a4a;color:#fff;font-size:26px', k); b.type = 'button';
        b.onclick = function () {
          if (k === '\u2715') { closePin(); roomId = null; roomPin = null; done(); if (w.ppCloseRoom) w.ppCloseRoom(); return; }
          if (busy) return;
          if (k === '\u232B') code = code.slice(0, -1); else if (code.length < 4) code += k;
          paint(); if (code.length === 4) submit();
        };
        pad.appendChild(b);
      });
      paint(); pinBox = box; d.body.appendChild(box);
    });
  }

  w.VoxRoom = {
    // Called by the room iframe once its closure functions are ready.
    attach: function (a) { adapter = a; var id = w.VOX_ROOM_ID; if (!id) { call('onRoomClosed'); return Promise.resolve(); } roomId = String(id); closePin(); joining = doJoin(roomId).catch(function (e) {
        if (e && e.code === 'room_locked' && w.document) return askPin(roomId);
        roomId = null; roomPin = null; call('onJoinFailed', e); }); return joining; },
    detach: function () { adapter = null; },
    currentRoomId: function () { return roomId; },
    leave: function () { closePin(); var id = roomId; roomId = null; roomPin = null; if (w.VoxVoice) w.VoxVoice.stop(); if (!id || !sock) return Promise.resolve(); return emit('room:leave', {}).catch(function () { /* already gone */ }); },
    rocketPrice: function () { return emit('rocket:price', {}); },
    rocketOpen: function (key) { return emit('rocket:open', { idempotencyKey: key }); },
    seatTake: function (i) { return emit('seat:take', { index: i }); },
    seatLeave: function () { return emit('seat:leave', {}); },
    seatLock: function (i, locked) { return emit('seat:lock', { index: i, locked: !!locked }); },
    seatMute: function (i, muted) { return emit('seat:mute', { index: i, muted: !!muted }); },
    seatKick: function (i) { return emit('seat:kick', { index: i }); },
    chatSend: function (text) { return emit('chat:send', { text: text }); },
    videoSet: function (state) { return emit('media:video:set', state); },
    // The server prices, charges and credits the gift; the client only names the gift, quantity and receiver ('all' or a user id).
    refreshWallet: refreshWallet,
    // Server draws the red packet / race result (crypto RNG) and moves the diamonds; the client only shows the outcome.
    redPacket: function () { return money('/api/games/red-packet'); },
    frames: function () { return V().api('/api/store/frames'); },
    buyFrame: function (id) { return money('/api/store/frames/' + encodeURIComponent(id) + '/buy', { idempotencyKey: 'frame-' + rid() }).then(refreshFrames); },
    equipFrame: function (id) { return V().api('/api/store/frames/equip', { method: 'POST', body: { frameId: id } }).then(refreshFrames); },
    race: function () { return money('/api/games/race', { idempotencyKey: 'race-' + rid() }); },
    // Server picks seated receivers and splits the amount (crypto RNG); refunds the unclaimed rest. Client only names amount/users.
    luckyBag: function (amount, users) { return emit('luckybag:send', { amount: amount, users: users, idempotencyKey: 'lb-' + rid() }).then(function (r) { return refreshWallet().then(function () { return r; }, function () { return r; }); }); },
    // PK: the server owns mode, timer and scores; only room owner/admins may open/start/end/close (checked there).
    pkOpen: function (mins) { return emit('pk:open', { mins: Number(mins) }); },
    pkStart: function () { return emit('pk:start', {}); },
    pkEnd: function () { return emit('pk:end', {}); },
    pkClose: function () { return emit('pk:close', {}); },
    giftCatalog: function () { return V().api('/api/gifts'); },
    giftSend: function (giftId, qty, to) { return emit('gift:send', { giftId: giftId, quantity: qty, to: to, idempotencyKey: 'gift-' + rid() }); },
    chatHistory: function (beforeId) { return emit('chat:history', { beforeId: beforeId || null }); },
    updateRoom: function (patch) { return emit('room:update', patch); },
    // Cosmetic: tells the room that I am talking / playing music (fire ring). Failures are ignored.
    speaking: function (on) { return emit('voice:speaking', { speaking: !!on }).catch(function () { /* cosmetic only */ }); },
    // Animated seat emoji (Lottie). Only works while I hold a seat; the server enforces it.
    emoji: function (code) { return emit('voice:emoji', { code: String(code) }); },
    setAdmin: function (userId, admin) { return emit('room:admin:set', { userId: String(userId), admin: !!admin }); },
    godUserAction: function (userId, action, reason) { return emit('god:user:action', { userId:String(userId), action:String(action), reason:String(reason||'') }); },
    godThemeAction: function (theme, action, reason) { return emit('god:theme:action', { theme:String(theme), action:String(action), reason:String(reason||'') }); },
    closeRoom: function () { return emit('room:close', {}); },
    kickUser: function (userId) { return emit('room:kick', { userId: userId }); },
    blockUser: function (userId) { return emit('room:block', { userId: userId }); },
    unblockUser: function (userId) { return emit('room:unblock', { userId: userId }); },
    setRoomLock: function (enabled, pin) { return emit('room:lock:set', { enabled: !!enabled, pin: pin }); },
    chatBan: function (userId, banned) { return emit('chat:ban', { userId: String(userId), banned: (banned === undefined ? null : !!banned) }); },
    // Private messages (REST; the server derives the sender from the session, never from the request body).
    support: function () { return V().api('/api/support'); },
    dmList: function () { return V().api('/api/messages'); },
    dmThread: function (pid) { return V().api('/api/messages/' + encodeURIComponent(pid)); },
    dmSend: function (pid, body) { return V().api('/api/messages/' + encodeURIComponent(pid), { method: 'POST', body: { body: body } }); },
    dmSendMedia: function (pid, kind, file, durationMs) {
      var prep = (kind === 'image' && w.createImageBitmap && file.type && file.type !== 'image/gif' && file.type.indexOf('image/') === 0) ? w.createImageBitmap(file).then(function (bmp) {
        var k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        return new Promise(function (res) { c.toBlob(function (b) { res(b || file); }, 'image/jpeg', 0.85); });
      }, function () { return file; }) : Promise.resolve(file);
      return prep.then(function (blob) { return V().api('/api/messages/' + encodeURIComponent(pid) + '/media?kind=' + kind + (durationMs ? '&durationMs=' + Math.round(durationMs) : ''), { method: 'POST', blob: blob }); }).then(function (r) { return r.message; });
    },
    blockStatus: function (pid) { return V().api('/api/users/' + encodeURIComponent(pid) + '/block'); },
    userBlock: function (pid) { return V().api('/api/users/' + encodeURIComponent(pid) + '/block', { method: 'POST', body: {} }); },
    userUnblock: function (pid) { return V().api('/api/users/' + encodeURIComponent(pid) + '/block', { method: 'DELETE' }); },
    // Real round trip to the server in ms (rejects while the socket is down).
    ping: function () {
      return new Promise(function (resolve, reject) {
        if (!sock || !sock.connected) return reject(new Error('offline'));
        var t = performance.now(), done = false, to = setTimeout(function () { done = true; reject(new Error('timeout')); }, 5000);
        sock.emit('net:ping', {}, function () { if (done) return; clearTimeout(to); resolve(Math.max(1, Math.round(performance.now() - t))); });
      });
    },
    dmRead: function (pid) { return V().api('/api/messages/' + encodeURIComponent(pid) + '/read', { method: 'POST', body: {} }); },
    // Generic socket listener (used by the built-in voice for voice:signal / voice:roster-changed).
    // Opens the app's ONE socket right after login (it used to open only on the first emit): without it a user sitting on the Home page is invisible, i.e. always OFFLINE to the people who follow them.
    connect: function () { return ensureSocket(); },
    off: function (evt, fn) { if (extra[evt]) extra[evt] = extra[evt].filter(function (x) { return x !== fn; }); if (sock) sock.off(evt, fn); },
    on: function (evt, fn) { (extra[evt] = extra[evt] || []).push(fn); if (sock) sock.on(evt, fn); return Promise.resolve(); },
    emit: emit
  };
})(window);
