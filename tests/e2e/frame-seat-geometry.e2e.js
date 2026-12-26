'use strict';
// [frame-seat-geometry] reuses the room.e2e.js mock API + fake Socket.IO. Browser test of the PATCHED page: embedded room <-> realtime bridge, against a MOCK API and a FAKE Socket.IO
// (an in-page simulation of the room events the real hub emits). Proves bridge wiring/permissions/escaping only;
// the real server, Postgres and real Socket.IO transport are NOT exercised here (see PROJECT_STATUS.md).
const http = require('http'); const fs = require('fs'); const path = require('path'); const assert = require('assert');
const { chromium } = require('playwright');
const pub = path.join(__dirname, '..', '..', 'public');
const ME = '48151623';
const shots = require('path').join(__dirname, 'shots'); require('fs').mkdirSync(shots, { recursive: true });
const fwd = { id: 7, phase: 'betting', endsAt: 0, bets: [0,0,0,0,0,0,0,0], winner: null, multiplier: null, top3: [], betCalls: [], leaveCalls: 0, keyOk: true };
const fwView = () => ({ success: true, roundId: fwd.id, phase: fwd.phase, endsAt: fwd.endsAt || (fwd.endsAt = Date.now() + 25000), serverNow: Date.now(), foods: [], chips: [], myBets: fwd.bets, winner: fwd.phase === 'result' ? fwd.winner : null, multiplier: fwd.phase === 'result' ? fwd.multiplier : null, history: [{ roundId: 6, winner: 3, multiplier: 5 }], balance: db.diamonds, stats: { totalWon: 0 }, top3: fwd.phase === 'result' ? fwd.top3 : [], winnerCount: fwd.top3.length });
const tpd = { id: 11, phase: 'betting', endsAt: 0, pots: { A: 1500, B: 0, C: 0 }, myBets: { A: 0, B: 0, C: 0 }, winner: null, cards: null, handNames: null, betCalls: [], keyOk: true };
const db = { user: null, tok: 'a1', rt: 'r1', diamonds: 100, calls: [], rpClaimed: false, raceKey: null, frames: {}, equipped: null, frameKey: null };
// SVGA player is STUBBED: it paints frame 0 of the REAL golden_fire_swirl_frame.svga (decoded + composited offline, fixtures/) into a canvas,
// so the browser measures the real artwork opening. The real svgaplayerweb library is not installable offline.
const STUB_MODE = process.env.SVGA_STUB_MODE || 'layout';
const SVGA_STUB = `window.SVGA={Parser:function(){this.load=function(u,ok){setTimeout(function(){ok({url:u})},5)}},
 Player:function(el){var host=(typeof el==='string'?document.querySelector(el):el);var c=document.createElement('canvas');c.width=413;c.height=413;c.setAttribute('data-stub-svga','1');host.appendChild(c);/* like the real svgaplayerweb: AspectFit = canvas scaled by a CSS transform from the top-left of its container */if('${STUB_MODE}'==='rect'){/* worst case seen on a real phone: canvas sized from the TRANSFORMED rect, so our CSS scale is applied a second time */var rw=host.getBoundingClientRect().width;c.style.cssText='position:absolute;left:0;top:0;width:'+rw+'px;height:'+rw+'px';}else{var kk=Math.min(host.clientWidth||413,host.clientHeight||413)/413;c.style.cssText='transform-origin:0 0;transform:scale('+kk+')';}
  var im=new Image();im.onload=function(){c.getContext('2d').drawImage(im,0,0,413,413);c.setAttribute('data-ready','1')};im.src='/fixture/frame0.png';
  this.setVideoItem=function(){};this.startAnimation=function(){};this.stopAnimation=function(){};this.pauseAnimation=function(){};this.clear=function(){};this.setContentMode=function(){}}};`;
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

const FAKE_LK = `window.__lk = { connects: [], mic: [], disc: 0, attached: 0, opts: [] };
window.LivekitClient = { Room: function (opts) { var self = this; __lk.opts.push(opts); this.h = {}; this.localParticipant = { setMicrophoneEnabled: function (v) { __lk.mic.push(v); return Promise.resolve(); } };
  this.on = function (e, f) { this.h[e] = f; return this; }; this.connect = function (url, token) { __lk.connects.push({ url: url, token: token }); return Promise.resolve(); }; this.disconnect = function () { __lk.disc++; }; },
  RoomEvent: { TrackSubscribed: 'ts', TrackUnsubscribed: 'tu', Disconnected: 'dc' }, Track: { Kind: { Audio: 'audio' } } };`;
const FAKE_IO = `(function(){
  var srv = window.__fakeSrv = { role: 'member', emits: [], handlers: {}, me: null, owner: { id: '22222222', displayName: 'Bob', photoUrl: null },
    seats: [0,1,2,3,4,5,6,7].map(function(i){ return { index: i, locked: i===7, muted: false, user: i===3 ? { id: '33333333', displayName: 'Cara', photoUrl: null, level: 2 } : null }; }),
    members: [{ id: '22222222', displayName: 'Bob', photoUrl: null, level: 3 }, { id: '33333333', displayName: 'Cara', photoUrl: null, level: 2 }], chat: [], nextId: 1 };
  function fire(evt, p){ (srv.handlers[evt]||[]).forEach(function(f){ f(p); }); }
  srv.fire = fire;
  function meCard(){ return srv.me; }
  function mod(){ return srv.role === 'owner' || srv.role === 'admin'; }
  function handle(evt, p, ack){
    srv.emits.push({ evt: evt, p: p });
    var ok = function(extra){ ack(Object.assign({ ok: true }, extra||{})); };
    var bad = function(code, msg){ ack({ ok: false, error: code, message: msg }); };
    if (evt === 'room:join') { if (!srv.me) srv.me = { id: parent_id(), displayName: window.PP ? window.PP.name : 'Me', photoUrl: null, level: 1 };
      if (!srv.members.some(function(m){return m.id===srv.me.id})) srv.members.push(srv.me);
      return ok({ room: { id: p.roomId, name: 'Night Talk', announcement: 'hi all', photoUrl: null, badge: '18', theme: 'castle', owner: srv.owner, role: srv.role }, seats: JSON.parse(JSON.stringify(srv.seats)), members: JSON.parse(JSON.stringify(srv.members)), history: srv.chat.slice(), pk: null }); }
    if (evt === 'seat:take') { var s = srv.seats[p.index]; if (!s) return bad('bad_seat','bad seat'); if (s.locked && !mod()) return bad('seat_locked','Seat is locked'); if (s.user) return bad('seat_taken','Seat is taken');
      srv.seats.forEach(function(x){ if (x.user && x.user.id === srv.me.id) x.user = null; }); s.user = srv.me; ok({}); return fire('seat:update', JSON.parse(JSON.stringify(s))); }
    if (evt === 'seat:leave') { srv.seats.forEach(function(x){ if (x.user && x.user.id === srv.me.id) { x.user = null; fire('seat:update', JSON.parse(JSON.stringify(x))); } }); return ok({}); }
    if (evt === 'seat:lock' || evt === 'seat:mute' || evt === 'seat:kick') { if (!mod()) return bad('forbidden','Not allowed'); var t = srv.seats[p.index]; if (evt==='seat:lock') { t.locked = !!p.locked; if (p.locked) t.user = null; } if (evt==='seat:mute') t.muted = !!p.muted; if (evt==='seat:kick') t.user = null; ok({}); return fire('seat:update', JSON.parse(JSON.stringify(t))); }
    if (evt === 'chat:send') { var m = { id: String(srv.nextId++), text: p.text, at: new Date().toISOString(), from: srv.me }; ok({}); return fire('chat:message', m); }
    if (evt === 'gift:send') {
      if (['lips','angel','dragon'].indexOf(p.giftId) < 0) return bad('gift_not_found', 'Gift not available');
      if (p.giftId === 'dragon') return bad('insufficient_balance', 'Not enough diamonds');
      if (!/^gift-[0-9a-f]{24}$/.test(p.idempotencyKey||'')) return bad('bad_idempotency_key', 'bad key');
      var to = p.to === 'all' ? 'all' : (srv.members.filter(function(m){ return m.id === p.to; })[0] || null);
      if (!to) return bad('receiver_not_in_room', 'Receiver is not in this room');
      ok({ diamondsSpent: 100000 });
      fire('gift:sent', { giftId: p.giftId, quantity: p.quantity, from: srv.me, to: to, receivers: [], at: new Date().toISOString() });
      return fire('wallet:changed', {});
    }
    if (evt === 'luckybag:send') {
      if ([60000,150000,210000,300000].indexOf(p.amount) < 0) return bad('bad_amount', 'Unsupported lucky bag amount');
      if (!/^lb-[0-9a-f]{24}$/.test(p.idempotencyKey||'')) return bad('bad_idempotency_key', 'bad key');
      if (srv.lbBroke) return bad('insufficient_balance', 'Insufficient balance');
      ok({ replayed: false, refunded: 20000 });
      fire('luckybag:sent', { from: srv.me, amount: p.amount, users: p.users, claims: [{ user: { id: '33333333', displayName: '<b>Cara</b>', photoUrl: null }, amount: 40000 }], refunded: 20000, at: new Date().toISOString() });
      return fire('wallet:changed', {});
    }
    if (evt.indexOf('pk:') === 0) {
      if (!mod()) return bad('forbidden', 'Not allowed');
      var snap = function(){ return srv.pk ? { on: true, mins: srv.pk.mins, running: srv.pk.running, endsAt: srv.pk.endsAt, scores: srv.pk.scores, teams: srv.pk.teams, result: srv.pk.result, serverNow: Date.now() } : { on: false, serverNow: Date.now() }; };
      srv.pkSnap = snap;
      if (evt === 'pk:open') { srv.pk = { mins: p.mins, running: false, endsAt: 0, scores: [0,0,0,0,0,0,0,0], teams: [0,0], result: null }; ok({}); return fire('pk:update', snap()); }
      if (evt === 'pk:start') { if (!srv.pk) return bad('pk_off', 'PK mode is off'); srv.pk.running = true; srv.pk.endsAt = Date.now() + srv.pk.mins * 60000; ok({}); return fire('pk:update', snap()); }
      if (evt === 'pk:end') { if (srv.pk && srv.pk.running) { srv.pk.running = false; srv.pk.endsAt = 0; var ta = srv.pk.teams[0], tb = srv.pk.teams[1]; srv.pk.result = { winner: ta > tb ? 0 : tb > ta ? 1 : -1, a: ta, b: tb }; fire('pk:update', snap()); } return ok({}); }
      if (evt === 'pk:close') { if (srv.pk && srv.pk.running) return bad('pk_running', 'End the PK first'); srv.pk = null; ok({}); return fire('pk:update', snap()); }
    }
    if (evt === 'room:leave') { return ok({}); }
    return bad('unknown_event', evt);
  }
  function parent_id(){ return window.PP ? String(window.PP.id) : '0'; }
  window.__fire = fire;
  window.io = function(){ var s = { on: function(e,f){ (srv.handlers[e]=srv.handlers[e]||[]).push(f); }, emit: function(evt,p,ack){ setTimeout(function(){ handle(evt,p,ack||function(){}); }, 5); }, connect: function(){}, disconnect: function(){} };
    setTimeout(function(){ fire('connect'); }, 0); return s; };
})();`;

const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0]; const chunks = [];
  req.on('data', (d) => chunks.push(d));
  req.on('end', () => {
    const raw = Buffer.concat(chunks); const body = (req.headers['content-type'] || '').includes('json') ? raw.toString('utf8') : '';
    if (u.startsWith('/uploads/') && u.endsWith('.png')) { const names = ['bob', 'cara', 'mira']; let h = 0; for (const c of u) h += c.charCodeAt(0); res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(fs.readFileSync(path.join(__dirname, 'fixtures', 'avatar_' + names[h % 3] + '.png'))); }
    if (u === '/fixture/frame0.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(fs.readFileSync(path.join(__dirname, 'fixtures', 'golden_fire_swirl_frame0.png'))); }
    if (u === '/js/svga.min.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(SVGA_STUB); }
    if (u === '/vendor/livekit-client.umd.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(FAKE_LK); }
    if (u === '/socket.io/socket.io.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(FAKE_IO); }
    if (u.startsWith('/api/')) {
      const j = body ? JSON.parse(body) : {}; const authed = req.headers.authorization === 'Bearer ' + db.tok;
      if (u === '/api/auth/device-register') { db.user = { id: ME, displayName: j.displayName, bio: '', level: 1, country: j.country, gender: j.gender }; return send(res, 201, { success: true, user: db.user, accessToken: db.tok, refreshToken: db.rt }); }
      if (u === '/api/auth/refresh') return send(res, 200, { success: true, accessToken: db.tok, refreshToken: db.rt });
      if (!authed) return send(res, 401, { success: false, error: 'unauthorized', message: 'Unauthorized' });
      if (u === '/api/store/frames/active') return send(res, 200, { success: true, frames: db.activeFrames || [] });
      if (u === '/api/auth/me') return send(res, 200, { success: true, user: db.user });
      if (u === '/api/games/red-packet' && req.method === 'POST') { db.calls.push(u); if (db.rpClaimed) return send(res, 409, { success: false, error: 'already_claimed', message: 'Come back tomorrow for the next red packet' }); db.rpClaimed = true; db.diamonds += 77; return send(res, 200, { success: true, amount: 77, balance: { diamonds: db.diamonds, beans: 0 } }); }
      if (u === '/api/games/race' && req.method === 'POST') { db.calls.push(u); db.raceKey = j.idempotencyKey; if (!/^race-[0-9a-f]{24}$/.test(j.idempotencyKey || '')) return send(res, 400, { success: false, error: 'bad_idempotency_key', message: 'bad key' }); db.diamonds += 40; return send(res, 200, { success: true, replayed: false, win: 50, balance: { diamonds: db.diamonds, beans: 0 } }); }
      if (u === '/api/store/frames' && req.method === 'GET') return send(res, 200, { success: true, catalog: [], owned: Object.keys(db.frames).map((id) => ({ frameId: id, expiresAt: new Date(db.frames[id]).toISOString(), equipped: db.equipped === id })) });
      if (u === '/api/store/frames/equip' && req.method === 'POST') { db.calls.push(u); if (j.frameId !== null && !db.frames[j.frameId]) return send(res, 403, { success: false, error: 'frame_not_owned', message: 'You do not own this frame' }); db.equipped = j.frameId; return send(res, 200, { success: true, equipped: j.frameId }); }
      const bm = u.match(/^\/api\/store\/frames\/([a-z]+)\/buy$/);
      if (bm && req.method === 'POST') { db.calls.push(u); db.frameKey = j.idempotencyKey; const price = { gold: 2000 }[bm[1]]; if (!price) return send(res, 404, { success: false, error: 'frame_not_found', message: 'Unknown frame' }); if (db.diamonds < price) return send(res, 402, { success: false, error: 'insufficient_balance', message: 'Not enough diamonds' }); db.diamonds -= price; db.frames[bm[1]] = Date.now() + 7 * 864e5; return send(res, 200, { success: true, replayed: false, expiresAt: new Date(db.frames[bm[1]]).toISOString(), balance: { diamonds: db.diamonds, beans: 0 } }); }
      if (u === '/api/games/fruitwheel' && req.method === 'GET') return send(res, 200, fwView());
      if (u === '/api/games/fruitwheel/bet' && req.method === 'POST') {
        fwd.betCalls.push(j); if (!/^fw-[0-9a-f]{32}$/.test(j.idempotencyKey || '')) { fwd.keyOk = false; return send(res, 400, { success: false, error: 'bad_idempotency_key', message: 'bad key' }); }
        if (fwd.phase !== 'betting') return send(res, 409, { success: false, error: 'betting_closed', message: 'Betting is closed' });
        if (db.diamonds < j.chip) return send(res, 402, { success: false, error: 'insufficient_balance', message: 'Insufficient balance' });
        db.diamonds -= j.chip; fwd.bets[j.food] += j.chip; return send(res, 200, fwView());
      }
      if (u === '/api/games/fruitwheel/leave' && req.method === 'POST') { fwd.leaveCalls++; const back = fwd.bets.reduce((a, b) => a + b, 0); db.diamonds += back; fwd.bets = [0,0,0,0,0,0,0,0]; return send(res, 200, { success: true, refunded: back }); }
      if (u === '/api/games/teenpatti' && req.method === 'GET') return send(res, 200, { success: true, roundId: tpd.id, phase: tpd.phase, endsAt: tpd.endsAt || (tpd.endsAt = Date.now() + 18000), serverNow: Date.now(), pots: tpd.pots, myBets: tpd.myBets, chips: [1000, 100000, 500000, 1000000], payout: 2.9, cards: tpd.phase === 'result' ? tpd.cards : null, winner: tpd.phase === 'result' ? tpd.winner : null, handNames: tpd.phase === 'result' ? tpd.handNames : null, hot: [{ userId: 5, bet: 4000, user: { id: '22222222', name: 'Bob', photo: null } }], history: [{ winner: 'A' }, { winner: 'C' }] });
      if (u === '/api/games/teenpatti/bet' && req.method === 'POST') {
        tpd.betCalls.push(j); if (!/^tp-[0-9a-f]{24}$/.test(j.idempotencyKey || '')) { tpd.keyOk = false; return send(res, 400, { success: false, error: 'bad_idempotency_key', message: 'bad key' }); }
        if (tpd.phase !== 'betting') return send(res, 409, { success: false, error: 'betting_closed', message: 'Betting is closed' });
        if (db.diamonds < j.amount) return send(res, 402, { success: false, error: 'insufficient_balance', message: 'Insufficient balance' });
        db.diamonds -= j.amount; tpd.myBets[j.side] += j.amount; tpd.pots[j.side] += j.amount;
        return send(res, 200, { success: true, roundId: tpd.id, phase: tpd.phase, endsAt: tpd.endsAt, serverNow: Date.now(), pots: tpd.pots, myBets: tpd.myBets, chips: [1000], payout: 2.9, cards: null, winner: null, handNames: null, hot: [], history: [] });
      }
      if (u === '/api/rooms/555001/voice' && req.method === 'POST') { db.voiceCalls = (db.voiceCalls || 0) + 1; return send(res, 200, { success: true, voice: { url: 'wss://lk.test', token: 'tok' + db.voiceCalls, canPublish: db.voiceCalls > 1, expiresIn: 300, iceServers: [{ urls: ['stun:s.test'] }] } }); }
      if (u === '/api/support') return send(res, 200, db.supportOff ? { success: true, configured: false } : { success: true, configured: true, user: { id: '33333333', displayName: 'Support Desk', photoUrl: null } });
      if (u === '/api/messages' && req.method === 'GET') return send(res, 200, { success: true, conversations: [{ peer: { id: '33333333', displayName: 'Cara', photoUrl: null }, last: { body: 'hello <b>there</b>', createdAt: new Date().toISOString() }, unread: 1 }] });
      if (u === '/api/messages/33333333' && req.method === 'GET') return send(res, 200, { success: true, messages: [{ id: '1', from: 'them', body: 'hello <b>there</b>', createdAt: new Date().toISOString() }, { id: '2', from: 'me', body: 'img:data:image/png;base64,AAAA', createdAt: new Date().toISOString() }] });
      if (u === '/api/messages/33333333/read' && req.method === 'POST') { db.calls.push(u); return send(res, 200, { success: true }); }
      if (u === '/api/messages/33333333' && req.method === 'POST') { db.dmBodies = (db.dmBodies || []).concat(j.body); db.calls.push(u); return send(res, 201, { success: true, message: { id: '9', from: 'me', body: j.body, createdAt: new Date().toISOString() } }); }
      if (u === '/api/wallet') return send(res, 200, { success: true, balance: { beans: 0, diamonds: db.diamonds }, stats: { gifted: 0, received: 0 } });
      if (u === '/api/wallet/ledger') return send(res, 200, { success: true, entries: [] });
      if (u === '/api/users/me') return send(res, 200, { success: true, profile: { id: ME, displayName: db.user.displayName, bio: '', photoUrl: '/uploads/me_mira.png', country: 'BD', level: 1, followers: 0, following: 0, visitors: 0 } });
      if (u === '/api/users/me/following') return send(res, 200, { success: true, users: [] });
      if (u === '/api/rooms' && req.method === 'GET') return send(res, 200, { success: true, rooms: [{ id: '555001', name: 'Night Talk', announcement: 'hi all', photoUrl: null, badge: '18', theme: 'castle', owner: { id: '22222222', displayName: 'Bob', photoUrl: null }, online: 3, seated: 1 }] });
      return send(res, 404, { success: false, error: 'not_found' });
    }
    const f = path.join(pub, u === '/' ? 'index.html' : u);
    if (!f.startsWith(pub) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); res.end(fs.readFileSync(f));
  });
});


const assert2 = require('assert');
const GEO = { size: 2.22, cx: 0.5, cy: 0.479 }; // must equal VoxFrame.FRAMES.golden_fire_swirl
const results = []; const shots2 = path.join(__dirname, 'shots'); fs.mkdirSync(shots2, { recursive: true });
const rec = (ok, name, extra) => { results.push([ok ? 'PASS' : 'FAIL', name + (extra ? ' -> ' + extra : '')]); console.log((ok ? 'ok   - ' : 'FAIL - ') + name + (extra ? ' -> ' + extra : '')); };
const check = async (name, fn) => { try { const x = await fn(); rec(true, name, x); } catch (e) { rec(false, name, e.message); } };

// Runs INSIDE the room iframe: measures photo circle vs frame box vs the REAL opening of the artwork (alpha scan of the painted canvas).
const MEASURE = (geo) => {
  function opening(canvas) { // flood fill from the centre over pixels with alpha < 220 -> bbox of the transparent photo opening
    const W = canvas.width, H = canvas.height, d = canvas.getContext('2d').getImageData(0, 0, W, H).data, seen = new Uint8Array(W * H), st = [[Math.round(W * 0.5), Math.round(H * 0.479)]];
    let x0 = W, x1 = 0, y0 = H, y1 = 0;
    while (st.length) { const [x, y] = st.pop(); if (x < 0 || y < 0 || x >= W || y >= H) continue; const k = y * W + x; if (seen[k]) continue; seen[k] = 1; if (d[k * 4 + 3] >= 220) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; st.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]); }
    return { x0, x1, y0, y1, W, H };
  }
  function clipped(el) { const stopAt = document.getElementById('wrap'); for (let a = el.parentElement; a && a !== stopAt && a !== document.body; a = a.parentElement) { const cs = getComputedStyle(a); if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') return a.id || a.className || a.tagName; } return null; }
  const out = [];
  const hosts = [...document.querySelectorAll('.seat[data-i]')].map((e) => ({ key: 'seat' + e.dataset.i, host: e })).concat([{ key: 'top', host: document.querySelector('#hostAv') }]);
  for (const { key, host } of hosts) {
    const sav = host.querySelector('.sav'); const frames = [...host.querySelectorAll('.vx-frame-ov,[data-vx-mount]')];
    const rec = { key, hasPhoto: !!sav, frames: frames.length };
    if (sav && frames.length) {
      const pr = sav.getBoundingClientRect(), fr = frames[0].getBoundingClientRect(), cv = frames[0].querySelector('canvas');
      rec.photo = { cx: pr.left + pr.width / 2, cy: pr.top + pr.height / 2, d: pr.width };
      rec.frame = { w: fr.width, h: fr.height, left: fr.left, top: fr.top };
      rec.dx = (fr.left + fr.width * geo.cx) - rec.photo.cx; rec.dy = (fr.top + fr.height * geo.cy) - rec.photo.cy; rec.ratio = fr.width / pr.width;
      rec.clippedBy = clipped(frames[0], null); rec.pe = getComputedStyle(frames[0]).pointerEvents;
      rec.photoRound = getComputedStyle(sav).borderRadius; rec.imgSrc = (sav.querySelector('img') || {}).src || null;
      if (cv && cv.getAttribute('data-ready')) { const o = opening(cv); const cr = cv.getBoundingClientRect(); rec.canvasRatio = cr.width / fr.width; const k = cr.width / o.W; const ocx = cr.left + (o.x0 + o.x1) / 2 * k, ocy = cr.top + (o.y0 + o.y1) / 2 * (cr.height / o.H);
        rec.opening = { w: (o.x1 - o.x0) * k, h: (o.y1 - o.y0) * k, dx: ocx - rec.photo.cx, dy: ocy - rec.photo.cy, photoInside: pr.width / 2 <= Math.max((o.x1 - o.x0), (o.y1 - o.y0)) * k / 2 + fr.width * 0.06 }; }
    }
    out.push(rec);
  }
  return out;
};

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const VPS = [{ width: 360, height: 740 }, { width: 390, height: 844 }];
  let hadErrors = [];
  for (const vp of VPS) {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2 }); const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
    const wait = (ms) => page.waitForTimeout(ms); const tag = vp.width + 'px: ';
    db.activeFrames = []; db.user = null;
    await page.goto(base + '/'); await wait(800);
    await page.click('#vx-gbtn'); await page.click('#vx-list .vx-row:has-text("Bangladesh")'); await page.click('#vx-next');
    await page.fill('#vx-un', 'Mira'); await page.click('.vx-g[data-g="female"]'); await page.fill('#vx-bd', '2000-05-01'); await page.click('#vx-submit'); await wait(1000);
    await page.click('#vx-cont'); await wait(500);
    await page.evaluate(() => { show('home'); return VoxApi.refreshRooms(); }); await wait(400);

    // 8 numbered seats (7 other users + me later) + owner on the top seat; every one has an equipped Golden Fire Swirl on the server
    const others = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ id: '7000000' + i, displayName: 'U' + i, photoUrl: '/uploads/u' + i + '.png', level: 1 }));
    const bob = { id: '22222222', displayName: 'Bob', photoUrl: '/uploads/bob_top.png', level: 3 };
    await page.evaluate(({ others, bob }) => { const srv = window.__fakeSrv; srv.seats = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ index: i, locked: false, muted: false, user: i < 7 && i !== 5 ? others[i] : null })); srv.seats.push({ index: 8, locked: false, muted: false, user: bob }); srv.members = others.concat([bob]); srv.owner = bob; srv.me = { id: '48151623', displayName: 'Mira', photoUrl: '/uploads/me_mira.png', level: 1 }; }, { others, bob });
    const frameRow = (u) => ({ publicId: u.id, photoUrl: u.photoUrl, frameId: 'golden_fire_swirl' });
    db.activeFrames = others.filter((u) => u.id !== '70000005').map(frameRow).concat([frameRow(bob), { publicId: ME, photoUrl: '/uploads/me_mira.png', frameId: 'golden_fire_swirl' }]);
    await page.evaluate(() => VoxFrame.refresh()); await wait(500);

    await page.click('#tabs button:has-text("Mine")'); await wait(200); await page.click('#other-room-list .vox-room-card:has-text("Night Talk")'); await wait(1800);
    const roomFr = await (await page.$('#room-frame')).contentFrame();
    const measure = async () => roomFr.evaluate(MEASURE, GEO);
    // I take seat No.6 (index 5) like a real user
    await roomFr.evaluate(() => document.querySelector('.seat[data-i="5"]').click()); await wait(250);
    await roomFr.evaluate(() => { const e = [...document.querySelectorAll('#sheet .item')].find((x) => x.textContent.trim() === 'Take mic'); e && e.click(); }); await wait(2200);

    if (process.env.DBG) { console.log(JSON.stringify(await roomFr.evaluate(() => ({ top: document.querySelector('#hostAv').outerHTML.slice(0, 500), s5: document.querySelector('.seat[data-i="5"]').outerHTML.slice(0, 500), map: JSON.stringify(parent.VoxFrame._store.map), emits: parent.__fakeSrv.emits.map((e) => e.evt).join(',') })), null, 1)); }
    let m = await measure();
    await check(tag + 'all 8 numbered seats + owner top seat that have an equipped frame render exactly ONE frame', async () => {
      const bad = m.filter((r) => r.hasPhoto && r.frames !== 1); assert2.equal(bad.length, 0, 'seats with !=1 frame: ' + JSON.stringify(bad.map((b) => [b.key, b.frames])));
      const framed = m.filter((r) => r.frames === 1).map((r) => r.key); return 'framed: ' + framed.join(',');
    });
    await check(tag + 'seat with photo but NO frame on the server (No.6 seat 5 before I sit / empty seats) gets none', async () => { const empty = m.filter((r) => !r.hasPhoto && r.frames > 0); assert2.equal(empty.length, 0); });
    await check(tag + 'frame box centre-of-opening coincides with the photo centre (<=1.5px) on every framed seat', async () => {
      const framed = m.filter((r) => r.frames === 1 && r.photo); assert2.ok(framed.length >= 8, 'framed seats: ' + framed.length);
      framed.forEach((r) => assert2.ok(Math.abs(r.dx) <= 1.5 && Math.abs(r.dy) <= 1.5, r.key + ' off by ' + r.dx.toFixed(2) + ',' + r.dy.toFixed(2))); return framed.length + ' seats, max off ' + Math.max(...framed.map((r) => Math.max(Math.abs(r.dx), Math.abs(r.dy)))).toFixed(2) + 'px';
    });
    await check(tag + 'frame scales proportionally with the photo (box = 2.22 x photo diameter)', async () => { m.filter((r) => r.frames === 1 && r.photo).forEach((r) => assert2.ok(Math.abs(r.ratio - GEO.size) < 0.03, r.key + ' ratio ' + r.ratio.toFixed(3))); });
    await check(tag + 'the painted artwork fills the frame box exactly ONCE (player transform not doubled by CSS)', async () => { const f = m.filter((r) => r.frames === 1 && r.canvasRatio); assert2.ok(f.length >= 8, 'measured ' + f.length); f.forEach((r) => assert2.ok(Math.abs(r.canvasRatio - 1) < 0.03, r.key + ' art/box = ' + r.canvasRatio.toFixed(3))); return 'art/box = ' + f[0].canvasRatio.toFixed(3); });
    await check(tag + 'REAL artwork opening (alpha scan of the SVGA frame) is centred on the photo and the photo fits it', async () => {
      const f = m.filter((r) => r.frames === 1 && r.opening); assert2.ok(f.length >= 8, 'measured ' + f.length);
      f.forEach((r) => { assert2.ok(Math.abs(r.opening.dx) <= 3 && Math.abs(r.opening.dy) <= 3, r.key + ' opening off ' + r.opening.dx.toFixed(1) + ',' + r.opening.dy.toFixed(1)); assert2.ok(r.opening.photoInside, r.key + ' photo bigger than opening'); });
      const o = f[0].opening; return 'opening ' + o.w.toFixed(1) + 'x' + o.h.toFixed(1) + 'px vs photo ' + f[0].photo.d.toFixed(1) + 'px (screen)';
    });
    await check(tag + 'frame is never clipped by an ancestor and never blocks taps', async () => { m.filter((r) => r.frames === 1).forEach((r) => { assert2.equal(r.clippedBy, null, r.key + ' clipped by ' + r.clippedBy); assert2.equal(r.pe, 'none'); }); });
    await check(tag + 'photo stays circular (.sav keeps its round clip, frame is a sibling not a child)', async () => { m.filter((r) => r.frames === 1).forEach((r) => assert2.ok(/50%|\d/.test(r.photoRound))); const bad = await roomFr.evaluate(() => document.querySelectorAll('.sav .vx-frame-ov,.sav [data-vx-mount]').length); assert2.equal(bad, 0); });
    await check(tag + 'my own seat (No.6) is framed by the server-equipped frame, once', async () => { const me = m.find((r) => r.key === 'seat5'); assert2.ok(me && me.frames === 1, JSON.stringify(me && [me.key, me.frames])); });
    await check(tag + 'owner top seat is aligned with the same geometry', async () => { const t = m.find((r) => r.key === 'top'); assert2.ok(t && t.frames === 1, 'top frames=' + (t && t.frames)); assert2.ok(Math.abs(t.dx) <= 1.5 && Math.abs(t.dy) <= 1.5, 'top off ' + t.dx + ',' + t.dy); });
    await page.screenshot({ path: path.join(shots2, 'frame-seats-' + vp.width + 'px.png') });

    // seat updates: someone changes seat / leaves / a different user sits / photo loads late / room list refresh
    await page.evaluate(() => { const s = window.__fakeSrv; s.seats[1].user = null; window.__fire('seat:update', JSON.parse(JSON.stringify(s.seats[1]))); });
    await page.evaluate(() => { const s = window.__fakeSrv; s.seats[4].user = null; s.seats[7].user = { id: '70000004', displayName: 'U4', photoUrl: '/uploads/u4.png', level: 1 }; s.seats[7].locked = false; window.__fire('seat:update', JSON.parse(JSON.stringify(s.seats[4]))); window.__fire('seat:update', JSON.parse(JSON.stringify(s.seats[7]))); });
    await wait(1500); m = await measure();
    await check(tag + 'after leave / change-seat the frame follows the user: old seats lose it, new seat gets exactly one aligned frame', async () => {
      const g = (k) => m.find((r) => r.key === k);
      assert2.equal(g('seat1').frames, 0); assert2.equal(g('seat4').frames, 0); assert2.equal(g('seat7').frames, 1);
      m.filter((r) => r.frames === 1 && r.photo).forEach((r) => assert2.ok(Math.abs(r.dx) <= 1.5 && Math.abs(r.dy) <= 1.5, r.key + ' off ' + r.dx.toFixed(2) + ',' + r.dy.toFixed(2)));
    });
    await page.evaluate(() => { const s = window.__fakeSrv; s.seats[1].user = { id: '70000099', displayName: 'Late', photoUrl: '/uploads/late_one.png', level: 1 }; window.__fire('seat:update', JSON.parse(JSON.stringify(s.seats[1]))); });
    await wait(900); let late = (await measure()).find((r) => r.key === 'seat1'); await check(tag + 'user without equipped frame takes a seat -> no frame', async () => assert2.equal(late.frames, 0));
    db.activeFrames = db.activeFrames.concat([{ publicId: '70000099', photoUrl: '/uploads/late_one.png', frameId: 'golden_fire_swirl' }]); await page.evaluate(() => VoxFrame.refresh()); await wait(1600);
    late = (await measure()).find((r) => r.key === 'seat1');
    await check(tag + 'frame data arriving late (after the photo is already shown) attaches one aligned frame', async () => { assert2.equal(late.frames, 1); assert2.ok(Math.abs(late.dx) <= 1.5 && Math.abs(late.dy) <= 1.5); });
    await page.evaluate(() => { const im = document.querySelector('#room-frame').contentDocument.querySelector('.seat[data-i="2"] .sav img'); im.style.opacity = '0.2'; im.src = '/uploads/u2.png?late=1'; }); await wait(900);
    const swapped = (await measure()).find((r) => r.key === 'seat2'); await check(tag + 'profile image replaced/loaded late keeps one aligned frame', async () => { assert2.equal(swapped.frames, 1); assert2.ok(Math.abs(swapped.dx) <= 1.5 && Math.abs(swapped.dy) <= 1.5); });

    // viewport change (orientation / window resize) -> still aligned
    await page.setViewportSize({ width: vp.width + 52, height: vp.height + 120 }); await wait(1500); m = await measure();
    await check(tag + 'after a viewport/orientation resize every frame is still centred on its photo', async () => { const f = m.filter((r) => r.frames === 1 && r.photo); assert2.ok(f.length >= 8); f.forEach((r) => assert2.ok(Math.abs(r.dx) <= 1.5 && Math.abs(r.dy) <= 1.5 && Math.abs(r.ratio - GEO.size) < 0.03, r.key + ' ' + r.dx.toFixed(2) + ',' + r.dy.toFixed(2) + ' r' + r.ratio.toFixed(2))); });
    await page.setViewportSize(vp); await wait(900);
    await page.screenshot({ path: path.join(shots2, 'frame-seats-' + vp.width + 'px-after-updates.png') });

    // one frame total per avatar in the whole room iframe (no duplicates anywhere)
    const dup = await roomFr.evaluate(() => { const seen = new Map(); document.querySelectorAll('.vx-frame-ov,[data-vx-mount]').forEach((e) => { const h = e.closest('.seat,#hostAv'); const k = h ? (h.dataset.i || 'top') : 'other:' + Math.round(e.getBoundingClientRect().left); seen.set(k, (seen.get(k) || 0) + 1); }); return [...seen.entries()].filter(([, n]) => n > 1); });
    await check(tag + 'no duplicate frames anywhere in the room', async () => assert2.deepEqual(dup, []));
    await check(tag + 'no page errors', async () => assert2.deepEqual(errors, []));
    hadErrors = hadErrors.concat(errors); await ctx.close();
  }
  await browser.close(); server.close();
  const fails = results.filter((r) => r[0] === 'FAIL'); console.log('\n' + results.length + ' checks, ' + fails.length + ' failed'); process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
