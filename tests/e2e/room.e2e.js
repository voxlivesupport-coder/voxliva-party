'use strict';
// Browser test of the PATCHED page: embedded room <-> realtime bridge, against a MOCK API and a FAKE Socket.IO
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
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

const FAKE_LK = `window.__lk = { connects: [], mic: [], disc: 0, attached: 0, opts: [] };
window.LivekitClient = { Room: function (opts) { var self = this; __lk.opts.push(opts); this.h = {}; this.localParticipant = { setMicrophoneEnabled: function (v) { __lk.mic.push(v); return Promise.resolve(); }, publishTrack: function () { __lk.mic.push(true); return Promise.resolve(); }, unpublishTrack: function () { return Promise.resolve(); } };
  this.on = function (e, f) { this.h[e] = f; return this; }; this.connect = function (url, token, o) { __lk.connects.push({ url: url, token: token, opts: o }); return Promise.resolve(); }; this.disconnect = function () { __lk.disc++; }; },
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
    if (u === '/vendor/livekit-client.umd.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(FAKE_LK); }
    if (u === '/socket.io/socket.io.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(FAKE_IO); }
    if (u.startsWith('/api/')) {
      const j = body ? JSON.parse(body) : {}; const authed = req.headers.authorization === 'Bearer ' + db.tok;
      if (u === '/api/auth/firebase') { db.user = { id: ME, displayName: 'Mira', bio: '', level: 1, country: 'BD', gender: 'female' }; return send(res, 200, { success: true, user: db.user, accessToken: db.tok, refreshToken: db.rt }); }
      if (u === '/api/auth/refresh') return send(res, 200, { success: true, accessToken: db.tok, refreshToken: db.rt });
      if (!authed) return send(res, 401, { success: false, error: 'unauthorized', message: 'Unauthorized' });
      if (u === '/api/auth/me') return send(res, 200, { success: true, user: db.user });
      if (u === '/api/games/red-packet' && req.method === 'POST') { db.calls.push(u); if (db.rpClaimed) return send(res, 409, { success: false, error: 'already_claimed', message: 'Come back tomorrow for the next red packet' }); db.rpClaimed = true; db.diamonds += 77; return send(res, 200, { success: true, amount: 77, balance: { diamonds: db.diamonds, beans: 0 } }); }
      if (u === '/api/games/race' && req.method === 'POST') { db.calls.push(u); db.raceKey = j.idempotencyKey; if (!/^race-[0-9a-f]{24}$/.test(j.idempotencyKey || '')) return send(res, 400, { success: false, error: 'bad_idempotency_key', message: 'bad key' }); db.diamonds += 40; return send(res, 200, { success: true, replayed: false, win: 50, balance: { diamonds: db.diamonds, beans: 0 } }); }
      if (u === '/api/store/frames' && req.method === 'GET') return send(res, 200, { success: true, catalog: [], owned: Object.keys(db.frames).map((id) => ({ frameId: id, expiresAt: new Date(db.frames[id]).toISOString(), equipped: db.equipped === id })) });
      if (u === '/api/store/frames/equip' && req.method === 'POST') { db.calls.push(u); if (j.frameId !== null && !db.frames[j.frameId]) return send(res, 403, { success: false, error: 'frame_not_owned', message: 'You do not own this frame' }); db.equipped = j.frameId; return send(res, 200, { success: true, equipped: j.frameId }); }
      const bm = u.match(/^\/api\/store\/frames\/([a-z_]+)\/buy$/);
      if (bm && req.method === 'POST') { db.calls.push(u); db.frameKey = j.idempotencyKey; const price = { golden_fire_swirl: 2000 }[bm[1]]; if (!price) return send(res, 404, { success: false, error: 'frame_not_found', message: 'Unknown frame' }); if (db.diamonds < price) return send(res, 402, { success: false, error: 'insufficient_balance', message: 'Not enough diamonds' }); db.diamonds -= price; db.frames[bm[1]] = Date.now() + 7 * 864e5; return send(res, 200, { success: true, replayed: false, expiresAt: new Date(db.frames[bm[1]]).toISOString(), balance: { diamonds: db.diamonds, beans: 0 } }); }
      if (u === '/api/games/fruitwheel' && req.method === 'GET') return send(res, 200, fwView());
      if (u === '/api/games/fruitwheel/bet' && req.method === 'POST') {
        fwd.betCalls.push(j); for (const b of j.bets) { db.diamonds -= b.chip; fwd.bets[b.food] += b.chip; } return send(res, 200, fwView());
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
      if (u === '/api/users/me') return send(res, 200, { success: true, profile: { id: ME, displayName: db.user.displayName, bio: '', photoUrl: null, country: 'BD', level: 1, followers: 0, following: 0, visitors: 0 } });
      if (u === '/api/users/me/following') return send(res, 200, { success: true, users: [] });
      if (u === '/api/rooms' && req.method === 'GET') return send(res, 200, { success: true, rooms: [{ id: '555001', name: 'Night Talk', announcement: 'hi all', photoUrl: null, badge: '18', theme: 'castle', owner: { id: '22222222', displayName: 'Bob', photoUrl: null }, online: 3, seated: 1 }] });
      return send(res, 404, { success: false, error: 'not_found' });
    }
    const f = path.join(pub, u === '/' ? 'index.html' : u);
    if (!f.startsWith(pub) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); res.end(fs.readFileSync(f));
  });
});

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }); const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] }); await ctx.addInitScript(require('./google-stub')('Mira')); await ctx.route(/cdn\.tailwindcss\.com/, (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.tailwind={};' })); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  const results = [];
  const check = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' -> ' + e.message]); } };
  const wait = (ms) => page.waitForTimeout(ms);

  await page.goto(base + '/'); await wait(800);
  await page.click('#vx-gbtn'); await page.click('#vx-gpick'); await wait(1500);
  await page.evaluate(() => { show('home'); return VoxApi.refreshRooms(); }); await wait(400);

  const roomFrame = () => page.frames().find((f) => f !== page.mainFrame() && f.url() !== 'about:blank' || (f !== page.mainFrame()));
  const openRoom = async () => { await page.click('#tabs button:has-text("Popular")'); await wait(200); await page.click('#vox-popular-list .vox-popular-card:has-text("Night Talk")'); await wait(1500); roomFr = await (await page.$('#room-frame')).contentFrame(); };
  let roomFr = null; const rf = () => roomFr;
  const emits = () => page.evaluate(() => window.__fakeSrv.emits.map((e) => e.evt));
  const menuItems = async () => rf().evaluate(() => Array.from(document.querySelectorAll('#sheet .item')).map((e) => e.textContent.trim()));
  const tapSeat = async (i) => { await rf().evaluate((n) => document.querySelector('.seat[data-i="' + n + '"]').click(), i); await wait(200); };
  const pickItem = async (t) => { await rf().evaluate((txt) => { const e = Array.from(document.querySelectorAll('#sheet .item')).find((x) => x.textContent.trim() === txt); e.click(); }, t); await wait(300); };

  await openRoom();
  await check('opening the room joins THAT room id on the server', async () => { const e = await page.evaluate(() => window.__fakeSrv.emits.filter((x) => x.evt === 'room:join').map((x) => x.p.roomId)); assert.deepEqual(e, ['555001']); });
  await check('header/host/name come from the server, not from my own profile', async () => {
    const t = await rf().evaluate(() => ({ name: document.querySelector('#roomName').textContent, id: document.querySelector('#roomIdTxt').textContent, host: document.querySelector('#hostName').textContent, mem: document.querySelector('#memCount').textContent }));
    assert.equal(t.name, 'Night Talk'); assert.equal(t.id, 'ID:555001'); assert.equal(t.host, ''); /* owner name shows only while the owner really sits on the top seat (2026-12-01 change) */ assert.equal(t.mem, '3');
  });
  await check('room wallpaper picture saved on the server (/uploads/...) is applied as the background and hides the built-in decoration; a preset brings it back', async () => {
    const U = '/uploads/' + 'a'.repeat(32) + '.jpg';
    await page.evaluate((u) => window.__fakeSrv.fire('room:updated', { id: '555001', name: 'Night Talk', theme: u, badge: '18' }), U); await wait(400);
    const a = await rf().evaluate(() => ({ bg: document.querySelector('#bg').style.background, deco: document.querySelector('#deco').style.visibility }));
    assert.ok(a.bg.includes(U), 'background is the server picture: ' + a.bg); assert.equal(a.deco, 'hidden');
    await page.evaluate(() => window.__fakeSrv.fire('room:updated', { id: '555001', name: 'Night Talk', theme: 'night', badge: '18' })); await wait(400);
    const b = await rf().evaluate(() => ({ bg: document.querySelector('#bg').style.background, deco: document.querySelector('#deco').style.visibility }));
    assert.ok(!b.bg.includes('/uploads/') && b.deco !== 'hidden', 'preset theme restored: ' + JSON.stringify(b));
  });
  await check('real seated user shown; no invented demo users', async () => {
    const labels = await rf().evaluate(() => Array.from(document.querySelectorAll('#seats .lab')).map((e) => e.textContent));
    assert.equal(labels[3], 'Cara'); assert.equal(labels[0], 'No.1');
    assert.ok(!labels.some((l) => ['Riya', 'Arjun', 'Sneha', 'Rahul', 'Priya', 'Aman', 'Neha', 'Kabir'].includes(l)));
  });
  await check('member sees only Take mic on a free seat (no lock/mute)', async () => { await tapSeat(1); assert.deepEqual(await menuItems(), ['Take mic', 'Cancel']); });
  const micBeforeSeat = await page.evaluate(() => window.__lk.mic.filter(Boolean).length);
  await check('Take mic goes to the server and the seat shows my name', async () => {
    await pickItem('Take mic');
    assert.ok((await emits()).includes('seat:take'));
    const labels = await rf().evaluate(() => Array.from(document.querySelectorAll('#seats .lab')).map((e) => e.textContent)); assert.equal(labels[1], 'Mira');
  });
  await check('a locked seat is refused for a member (client hint, no server call)', async () => {
    const before = (await emits()).filter((e) => e === 'seat:take').length; await tapSeat(7);
    assert.equal((await emits()).filter((e) => e === 'seat:take').length, before);
    assert.ok(await rf().evaluate(() => document.querySelector('#toast').textContent.includes('locked')));
  });
  await check('server rejects a forged lock from a member (permission is server-side)', async () => {
    const r = await page.evaluate(() => VoxRoom.seatLock(2, true).then(() => 'ok', (e) => e.code)); assert.equal(r, 'forbidden');
  });
  await check('chat goes to the server and is NOT echoed locally first', async () => {
    const n0 = await rf().evaluate(() => document.querySelectorAll('#chat .cm').length);
    await rf().evaluate(() => { document.querySelector('#btnChat').click(); document.querySelector('#msgIn').value = 'hello room'; });
    await page.evaluate(() => { window.__fakeSrv.hold = true; });
    await rf().evaluate(() => document.querySelector('#msgSend').click()); await wait(300);
    assert.ok((await emits()).includes('chat:send'));
    const txt = await rf().evaluate(() => document.querySelector('#chat').textContent); assert.ok(txt.includes('Mira') && txt.includes('hello room'));
    assert.equal(await rf().evaluate(() => document.querySelectorAll('#chat .cm').length), n0 + 1, 'exactly one line (server echo), not two');
  });
  await check('chat from another user is rendered as TEXT (no HTML injection)', async () => {
    // The original UI already contains some <img>/<b> in #chat (welcome block); compare against the baseline, not zero.
    const base = await rf().evaluate(() => ({ imgs: document.querySelectorAll('#chat img').length, bold: document.querySelectorAll('#chat b').length }));
    await page.evaluate(() => window.__fakeSrv.fire('chat:message', { id: '99', text: '<img src=x onerror=window.__pwn=1>', at: new Date().toISOString(), from: { id: '33333333', displayName: '<b>Cara</b>', photoUrl: null } })); await wait(300);
    const r = await rf().evaluate(() => ({ imgs: document.querySelectorAll('#chat img').length, bold: document.querySelectorAll('#chat b').length, pwn: !!window.__pwn, txt: document.querySelector('#chat').textContent }));
    assert.equal(r.imgs, base.imgs, 'no new <img> created from message text'); assert.equal(r.bold, base.bold, 'no new <b> created from the sender name'); assert.equal(r.pwn, false); assert.ok(r.txt.includes('<img src=x') && r.txt.includes('<b>Cara</b>'));
  });
  await check('live seat update from the server (another user leaves) is shown', async () => {
    await page.evaluate(() => window.__fakeSrv.fire('seat:update', { index: 3, locked: false, muted: false, user: null })); await wait(250);
    const labels = await rf().evaluate(() => Array.from(document.querySelectorAll('#seats .lab')).map((e) => e.textContent)); assert.equal(labels[3], 'No.4');
  });
  await check('members sheet lists real members with roles; no Remove for a non-moderator', async () => {
    await page.evaluate(() => window.__fakeSrv.fire('room:member-joined', { user: { id: '44444444', displayName: 'Dina', photoUrl: null, level: 1 } })); await wait(200);
    await rf().evaluate(() => document.querySelector('#hitMem').click()); await wait(300);
    const r = await rf().evaluate(() => ({ rows: Array.from(document.querySelectorAll('#sheet .mrow')).map((e) => e.textContent.replace(/\s+/g, ' ').trim()), rm: document.querySelectorAll('#sheet [data-r]').length }));
    assert.equal(r.rows.length, 4); assert.ok(r.rows.some((x) => /Bob.*Owner/.test(x))); assert.ok(r.rows.some((x) => /Mira.*On mic \(No\.2\)/.test(x))); assert.ok(r.rows.some((x) => /Dina.*In room/.test(x))); assert.equal(r.rm, 0);
    await rf().evaluate(() => document.querySelector('#mask').click());
  });
  await check('gift: the client only names gift/qty/receiver; server key is attached; no local charge', async () => {
    await page.evaluate(() => { window.__fakeSrv.emits = []; });
    const before = await page.evaluate(() => PP.diamonds);
    await rf().evaluate(() => document.querySelector('#gift').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(300);
    await rf().evaluate(() => document.querySelector('#bSend').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(500);
    const em = await page.evaluate(() => window.__fakeSrv.emits.filter((e) => e.evt === 'gift:send'));
    assert.equal(em.length, 1); assert.equal(em[0].p.giftId, 'lips'); assert.equal(em[0].p.to, 'all'); assert.equal(em[0].p.quantity, 1);
    assert.match(em[0].p.idempotencyKey, /^gift-[0-9a-f]{24}$/); assert.equal(Object.keys(em[0].p).sort().join(), 'giftId,idempotencyKey,quantity,to');
    assert.equal(await page.evaluate(() => PP.diamonds), before, 'balance is not changed by the client');
  });
  await check('gift: the chat line + effect come from the server broadcast (sender name rendered as text)', async () => {
    const txt = await rf().evaluate(() => document.querySelector('#chat').textContent); assert.ok(txt.includes('Mira') && txt.includes('Glossy Pink Lips') && txt.includes('everyone'));
    const base = await rf().evaluate(() => document.querySelectorAll('#chat i').length);
    await page.evaluate(() => window.__fakeSrv.fire('gift:sent', { giftId: 'angel', quantity: 2, from: { id: '33333333', displayName: '<i>evil</i>', photoUrl: null }, to: 'all', receivers: [], at: new Date().toISOString() })); await wait(300);
    assert.equal(await rf().evaluate(() => document.querySelectorAll('#chat i').length), base, 'no markup from names');
    assert.ok((await rf().evaluate(() => document.querySelector('#chat').textContent)).includes('<i>evil</i>'));
  });
  await check('gift: server refusals reach the user (insufficient balance / unknown gift)', async () => {
    const a = await page.evaluate(() => VoxRoom.giftSend('dragon', 1, 'all').then(() => 'ok', (e) => e.code)); assert.equal(a, 'insufficient_balance');
    const b = await page.evaluate(() => VoxRoom.giftSend('nope', 1, 'all').then(() => 'ok', (e) => e.code)); assert.equal(b, 'gift_not_found');
    const c = await page.evaluate(() => VoxRoom.giftSend('lips', 1, '99999999').then(() => 'ok', (e) => e.code)); assert.equal(c, 'receiver_not_in_room');
  });
  await check('wallet: S.coins cannot be raised from the client inside a live room', async () => {
    const r = await rf().evaluate(() => { S.coins = 999999; S.coins += 5000; return parent.PP.diamonds; }); assert.equal(r, 100);
  });
  await check('red packet: the server draws and credits it; the client only shows the result', async () => {
    await rf().evaluate(() => document.querySelector('#env').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(300);
    await rf().evaluate(() => document.querySelector('#bOpen').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(700);
    assert.equal(db.calls.filter((c) => c === '/api/games/red-packet').length, 1);
    assert.equal(await page.evaluate(() => PP.diamonds), 177, 'balance comes from the server');
    const txt = await rf().evaluate(() => document.querySelector('#chat').textContent + document.querySelector('#sheet').textContent); assert.ok(txt.includes('77'));
  });
  await check('red packet: a second claim is refused by the server and nothing is credited locally', async () => {
    await rf().evaluate(() => document.querySelector('#bOpen').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(500);
    assert.equal(db.calls.filter((c) => c === '/api/games/red-packet').length, 2);
    assert.equal(await page.evaluate(() => PP.diamonds), 177);
    assert.ok((await rf().evaluate(() => document.querySelector('#toast').textContent)).includes('Come back tomorrow'));
    await rf().evaluate(() => document.querySelector('#mask').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(200);
  });
  await check('racing: result and payout come from the server (idempotency key sent, no local RNG)', async () => {
    await rf().evaluate(() => document.querySelector('#btnGrid').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(400);
    await rf().evaluate(() => document.querySelector('[data-a="g"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(400);
    await rf().evaluate(() => document.querySelector('#bRace').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(700);
    assert.equal(db.calls.filter((c) => c === '/api/games/race').length, 1); assert.match(db.raceKey, /^race-[0-9a-f]{24}$/);
    assert.equal(await page.evaluate(() => PP.diamonds), 217);
    assert.ok((await rf().evaluate(() => document.querySelector('#sheet').textContent)).includes('You won'));
    await rf().evaluate(() => document.querySelector('#mask').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(200);
  });
  await check('lucky bag: server refuses (no balance) -> nothing is deducted or shown locally', async () => {
    await page.evaluate(() => { window.__fakeSrv.lbBroke = true; });
    await rf().evaluate(() => document.querySelector('#btnGrid').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(400);
    await rf().evaluate(() => document.querySelector('[data-a="bag"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(500);
    const before = await rf().evaluate(() => document.querySelector('#chat').textContent.length);
    await rf().evaluate(() => document.querySelector('#lbSend').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(700);
    const sent = await page.evaluate(() => window.__fakeSrv.emits.filter((x) => x.evt === 'luckybag:send').map((x) => x.p));
    assert.equal(sent.length, 1); assert.equal(sent[0].amount, 60000); assert.equal(sent[0].users, 10); assert.match(sent[0].idempotencyKey, /^lb-[0-9a-f]{24}$/);
    assert.equal(await page.evaluate(() => PP.diamonds), 217);
    assert.ok((await rf().evaluate(() => document.querySelector('#toast').textContent)).includes('Not enough diamonds'));
    assert.equal(await rf().evaluate(() => document.querySelector('#chat').textContent.length), before, 'no local chat/echo');
  });
  await check('lucky bag: success -> outcome comes only from the server event (names as text), balance from the server', async () => {
    await page.evaluate(() => { window.__fakeSrv.lbBroke = false; }); db.diamonds = 20217; // mock server balance after the bag
    await rf().evaluate(() => document.querySelector('#lbSend').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(2200);
    const txt = await rf().evaluate(() => document.querySelector('#chat').textContent);
    assert.ok(txt.includes('sent a Lucky Bag') && txt.includes('grabbed') && txt.includes('40,000') && txt.includes('refunded'));
    assert.ok(txt.includes('<b>Cara</b>'), 'name rendered as literal text, not HTML');
    assert.equal(await page.evaluate(() => PP.diamonds), 20217);
    assert.equal(await rf().evaluate(() => S.lb && S.lb[0] && S.lb[0].amt), 60000);
  });
  const click = (sel) => rf().evaluate((q) => document.querySelector(q).dispatchEvent(new MouseEvent('click', { bubbles: true })), sel);
  db.diamonds = 217; await page.evaluate(() => VoxRoom.refreshWallet()); await wait(300); // reset mock balance for the store tests
  await check('store: a purchase the server refuses (not enough diamonds) grants nothing locally', async () => {
    await click('#btnGrid'); await wait(400); await click('[data-a="store"]'); await wait(500);
    await click('#storeOv [data-f="golden_fire_swirl"]'); await wait(400); await click('#dvBuy'); await wait(700);
    assert.equal(db.calls.filter((c) => c.endsWith('/golden_fire_swirl/buy')).length, 1);
    assert.deepEqual(db.frames, {}); assert.equal(await page.evaluate(() => PP.diamonds), 217);
    assert.equal(await rf().evaluate(() => !!document.querySelector('#dvUse')), false, 'no Use button without ownership');
    assert.ok((await rf().evaluate(() => document.querySelector('#toast').textContent)).includes('Not enough diamonds'));
  });
  await check('store: buy with enough diamonds -> server charges, ownership comes back from the server', async () => {
    db.diamonds = 5000; await page.evaluate(() => VoxRoom.refreshWallet()); await wait(300);
    await click('#dvBuy'); await wait(900);
    assert.match(db.frameKey, /^frame-[0-9a-f]{24}$/); assert.ok(db.frames.golden_fire_swirl > Date.now());
    assert.equal(await page.evaluate(() => PP.diamonds), 3000);
    assert.equal(await rf().evaluate(() => !!document.querySelector('#dvUse')), true, 'Use button appears after the server reports ownership');
  });
  await check('store: equip goes to the server (ownership checked there)', async () => {
    assert.equal(db.equipped, 'golden_fire_swirl', 'buying equips at once');
    await click('#dvUse'); await wait(700); assert.equal(db.equipped, null, 'second tap removes');
    await click('#dvUse'); await wait(700);
    assert.equal(db.equipped, 'golden_fire_swirl'); assert.ok(db.calls.includes('/api/store/frames/equip'));
  });
  let gf = null; const gframe = async () => { gf = await (await rf().$('#gbFr')).contentFrame(); return gf; };
  await check('Greedy wheel: opens in the room and reads the round from the server', async () => {
    db.diamonds = 100000; await page.evaluate(() => VoxRoom.refreshWallet()); await wait(300);
    await rf().evaluate(() => { const so = document.getElementById('storeOv'); if (so) so.remove(); });
    await click('#btnGrid'); await wait(400); await click('[data-a="gb"]'); await wait(2500);
    await gframe(); assert.ok(db.calls.includes('/api/games/fruitwheel') || await gf.evaluate(() => !!document.querySelector('[data-item="apple"]')));
  });
  await check('Greedy wheel: a tap is sent to the server and charged there (batched, with a key)', async () => {
    await gf.evaluate(() => document.querySelector('.market-item-btn[data-item="apple"]').click()); await wait(1200);
    assert.equal(fwd.betCalls.length, 1); const bet = fwd.betCalls[0].bets[0]; assert.equal(bet.food, 0); assert.match(bet.idempotencyKey, /^gfw-[0-9a-f]{32}$/);
    assert.equal(db.diamonds, 100000 - bet.chip); assert.equal(await page.evaluate(() => PP.diamonds), db.diamonds);
  });
  await check('Greedy wheel: clear tells the server, which refunds the open bets', async () => {
    await gf.evaluate(() => document.querySelector('#premium-clear').click()); await wait(1200);
    assert.ok(fwd.leaveCalls >= 1); assert.equal(db.diamonds, 100000);
  });
  await check('host tap shows the OWNER card or note, never my level under the owner name', async () => {
    await page.evaluate(() => { PP.gifted = 999999999; });
    await rf().evaluate(() => { document.querySelectorAll('#storeOv').forEach((e) => e.remove()); document.querySelector('#hostAv').click(); }); await wait(900);
    const mine = await rf().evaluate(() => ({ mine: parent.ppLvBadgeG(999999999, 68), box: (document.querySelector('#vcTags') || {}).innerHTML || '', old: !!document.querySelector('#ownProfAct') }));
    assert.equal(mine.old, false, 'old owner card must not open'); assert.ok(!mine.box.includes(mine.mine));
    await page.screenshot({ path: '/tmp/card.png' });
  });
  let tf = null; const tframe = async () => { tf = await (await rf().$('#tpFr')).contentFrame(); return tf; };
  await check('Teen Patti: opens in server mode; pots, timer, top bettor and online count come from the server (no demo bots/pots)', async () => {
    db.diamonds = 20000; await page.evaluate(() => VoxRoom.refreshWallet()); await wait(300);
    await click('#btnGrid'); await wait(400); await click('[data-a="tp"]'); await wait(3000);
    await tframe();
    const t = () => tf.evaluate(() => ({ potA: document.getElementById('potA').innerText, potB: document.getElementById('potB').innerText, status: document.getElementById('statusBanner').innerText, tm: Number(document.getElementById('timerCircle').innerText), top: document.getElementById('userName1').innerText, online: document.getElementById('onlineCount').innerText, bal: document.getElementById('userDiamondVal').innerText }));
    const a = await t(); assert.equal(a.potA, '1.5K'); assert.equal(a.potB, '0'); assert.equal(a.top, 'Bob'); assert.ok(a.tm > 10 && a.tm <= 18, 'tm=' + a.tm); assert.equal(a.bal, '20,000'); const members = String(await rf().evaluate(() => __rt.mem.length)); assert.equal(a.online, members, 'online = real member count');
    await wait(3600); const b = await t(); assert.equal(b.potA, '1.5K'); assert.equal(b.top, 'Bob', 'no bot took the top place');
  });
  await check('Teen Patti: a bet is charged by the server (key attached); no local charge or local record', async () => {
    await page.evaluate(() => { window.__recCalls = 0; const o = window.ppAddRecord; window.ppAddRecord = function () { window.__recCalls++; return o && o.apply(this, arguments); }; });
    await tf.evaluate(() => { selectChip(1000, document.querySelectorAll('.chip')[0]); placeBet('A'); }); await wait(900);
    assert.equal(tpd.betCalls.length, 1); assert.equal(tpd.betCalls[0].side, 'A'); assert.equal(tpd.betCalls[0].amount, 1000); assert.equal(tpd.keyOk, true);
    assert.equal(db.diamonds, 19000); assert.equal(await page.evaluate(() => PP.diamonds), 19000);
    assert.equal(await tf.evaluate(() => document.getElementById('betA').innerText), '1K'); assert.equal(await tf.evaluate(() => document.getElementById('potA').innerText), '2.5K');
    assert.equal(await page.evaluate(() => window.__recCalls), 0, 'no client-made wallet record');
  });
  await check('Teen Patti: the result (cards, winner, payout) is the SERVER result', async () => {
    const C = (r, v, s, j, red) => ({ r, v, s, j, red });
    tpd.phase = 'result'; tpd.winner = 'B'; db.diamonds += 0;
    tpd.cards = { A: [C('2', 2, '♠', 0, false), C('5', 5, '♦', 3, true), C('9', 9, '♣', 2, false)], B: [C('A', 14, '♠', 0, false), C('A', 14, '♥', 1, true), C('A', 14, '♦', 3, true)], C: [C('3', 3, '♣', 2, false), C('4', 4, '♣', 2, false), C('J', 11, '♥', 1, true)] };
    tpd.handNames = { A: 'High Card', B: 'Trail', C: 'High Card' };
    await wait(5200);
    const r = await tf.evaluate(() => ({ status: document.getElementById('statusBanner').innerText, face: document.querySelector('#hB .cd .front .r').innerText, rib: document.getElementById('ribB').innerText, win: document.querySelectorAll('.cols .col')[1].classList.contains('win') }));
    assert.equal(r.status, 'WINNER: B · Trail'); assert.equal(r.face, 'A'); assert.equal(r.rib, 'Trail'); assert.equal(r.win, true);
  });
  await check('Teen Patti: closing the game works', async () => {
    await tf.evaluate(() => window.exitGame()); await wait(500);
    assert.equal(await rf().evaluate(() => document.getElementById('tpOv').style.display), 'none');
  });
  await check('leaving the room tells the server', async () => {
    await rf().evaluate(() => document.querySelector('#btnPower').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await wait(200); await pickItem('Leave room'); await wait(400);
    assert.ok((await emits()).includes('room:leave'));
  });

  // ---- moderator scenario ----
  await page.evaluate(() => { ppCloseRoom(); }); await wait(300);
  await page.evaluate(() => { const s = window.__fakeSrv; s.role = 'owner'; s.emits = []; s.seats.forEach((x) => { if (x.user && x.user.id === '48151623') x.user = null; }); }); await wait(200);
  await page.evaluate(() => { show('home'); return VoxApi.refreshRooms(); }); await wait(300);
  await openRoom();
  await check('moderator sees Lock/Mute on a free seat and Lock goes to the server', async () => {
    await tapSeat(4); assert.deepEqual(await menuItems(), ['Take mic', 'Mute seat', 'Lock seat', 'Cancel']);
    await pickItem('Lock seat'); assert.ok((await emits()).includes('seat:lock'));
    assert.equal(await page.evaluate(() => window.__fakeSrv.seats[4].locked), true);
  });
  await check('moderator can take a locked seat; Unlock offered', async () => { await tapSeat(4); const m = await menuItems(); assert.ok(m.includes('Unlock seat') && m.includes('Take mic')); await rf().evaluate(() => document.querySelector('#mask').click()); });
  await check('PK: opening goes to the server (host/admin); the mode appears only from the server update', async () => {
    await click('#btnGrid'); await wait(400); await click('[data-a="pk"]'); await wait(500);
    await click('[data-m="10"]'); await click('#pkSend'); await wait(600);
    assert.ok((await emits()).includes('pk:open'));
    assert.equal(await rf().evaluate(() => S.pk && S.pk.on && S.pk.mins), 10);
  });
  await check('PK: Start goes to the server and the countdown uses the server end time', async () => {
    await click('#pkStart'); await wait(600);
    assert.ok((await emits()).includes('pk:start'));
    const r = await rf().evaluate(() => ({ run: S.pk.run, left: S.pk.end - Date.now(), msg: document.querySelector('#chat').textContent.includes('started') }));
    assert.equal(r.run, true); assert.ok(r.left > 9 * 60000 && r.left <= 10 * 60000 + 1000, 'left=' + r.left); assert.equal(r.msg, true);
  });
  await check('PK: scores come only from the server broadcast', async () => {
    await page.evaluate(() => { const s = window.__fakeSrv; s.pk.scores[3] = 5000; s.pk.teams[1] = 5000; s.fire('pk:update', s.pkSnap()); }); await wait(400);
    assert.equal(await rf().evaluate(() => S.pk.sc[3]), 5000);
    assert.equal(await rf().evaluate(() => S.pk.t[1]), 5000);
  });
  await check('PK: the client never ends the match by its own clock (server decides)', async () => {
    await page.evaluate(() => { const s = window.__fakeSrv; s.pk.endsAt = Date.now() - 3000; s.fire('pk:update', s.pkSnap()); }); await wait(900);
    const r = await rf().evaluate(() => ({ run: S.pk.run, res: S.pk.res })); assert.equal(r.run, true); assert.equal(r.res, null);
    await page.evaluate(() => { const s = window.__fakeSrv; s.pk.running = false; s.pk.endsAt = 0; s.pk.result = { winner: 1, a: 0, b: 5000 }; s.fire('pk:update', s.pkSnap()); }); await wait(400);
    const e = await rf().evaluate(() => ({ run: S.pk.run, w: S.pk.res && S.pk.res.w, msg: document.querySelector('#chat').textContent.includes('PK ended') }));
    assert.equal(e.run, false); assert.equal(e.w, 1); assert.equal(e.msg, true);
  });
  await check('PK: closing the mode goes to the server', async () => {
    await click('#pkX'); await wait(300); await pickItem('End PK'); await wait(600);
    assert.ok((await emits()).includes('pk:close'));
    assert.equal(await rf().evaluate(() => S.pk), null);
  });
  await check('Rocket: bar and reward come from the server; no client RNG and no local credit', async () => {
    await page.evaluate(() => window.__fakeSrv.fire('rocket:bar', { bar: 1000000, target: 2000000 })); await wait(300);
    assert.equal(await rf().evaluate(() => document.querySelector('#rkBar').style.width), '50%');
    const before = await page.evaluate(() => PP.diamonds);
    await page.evaluate(() => window.__fakeSrv.fire('rocket:launch', { events: [{ id: 'rkTEST0001', amount: 20000, winner: { id: '33333333', displayName: '<i>Cara</i>' } }] })); await wait(400);
    const q = await rf().evaluate(() => S.rkP.map((e) => ({ id: e.id, n: e.w[0].n, a: e.w[0].a, me: e.w[0].me })));
    assert.deepEqual(q, [{ id: 'rkTEST0001', n: '<i>Cara</i>', a: 20000, me: false }]);
    assert.equal(await page.evaluate(() => PP.diamonds), before, 'balance untouched by the client');
  });
  await check('VOICE: LiveKit client connects with the server token; mic is published only for a seated user; leaving disconnects', async () => {
    const lk = await page.evaluate(() => window.__lk);
    assert.ok(lk.connects.length >= 2, 'expected an initial connect and a re-connect after taking a seat, got ' + lk.connects.length);
    assert.equal(lk.connects[0].url, 'wss://lk.test'); assert.match(lk.connects[0].token, /^tok1$/);
    assert.deepEqual(lk.connects[0].opts.rtcConfig.iceServers, [{ urls: ['stun:s.test'] }]);
    assert.ok(lk.mic.includes(true), 'mic was never enabled after taking a seat'); assert.equal(micBeforeSeat, 0, 'nothing is published before taking a seat');
    assert.ok(lk.disc >= 1, 'leaving must disconnect from voice');
  });
  await check('DM: inbox + thread + send come from the server; peer text is escaped; no local-only send', async () => {
    await roomFr.click('#btnMail'); await wait(700);
    const row = await roomFr.$('[data-c="33333333"]'); assert.ok(row, 'server conversation row missing');
    const rowText = await row.innerText(); assert.ok(rowText.includes('Cara') && rowText.includes('hello <b>there</b>'), rowText);
    assert.ok(!rowText.includes('Receive Bd Reward'));
    await row.click(); await wait(700);
    const html = await roomFr.$eval('#ucMsgs', (e) => e.innerHTML);
    assert.ok(html.includes('hello &lt;b&gt;there&lt;/b&gt;') && !html.includes('<b>there</b>'), 'peer text must be escaped');
    assert.equal(await roomFr.$eval('#ucMsgs', (e) => e.querySelectorAll('img[src^="data:"]').length), 0, 'server text must never become an image');
    await roomFr.fill('#ucIn', 'hi Cara'); await roomFr.click('#ucSend'); await wait(500);
    assert.deepEqual(db.dmBodies, ['hi Cara']);
    assert.ok((await roomFr.$eval('#ucMsgs', (e) => e.textContent)).includes('hi Cara'));
    await page.evaluate(() => window.__fakeSrv.fire('dm:message', { from: { id: '33333333', displayName: 'Cara', photoUrl: null }, message: { body: '<i>yo</i>' } })); await wait(400);
    const h2 = await roomFr.$eval('#ucMsgs', (e) => e.innerHTML); assert.ok(h2.includes('&lt;i&gt;yo&lt;/i&gt;'));
    await roomFr.click('#ucImg'); await wait(200); assert.ok(!(db.dmBodies || []).some((b) => String(b).startsWith('img:')), 'image DM must not be sent/faked');
  });
  await check('Profile inside the room opens the app\'s full profile page; Back returns to the same live room', async () => {
    if (await page.locator('#vu-back').isVisible()) { await page.click('#vu-back'); await wait(400); }
    assert.ok(await page.evaluate(() => window.vxRoomProfile('30002'))); await wait(900);
    assert.ok(await page.locator('#v-user').isVisible(), 'full profile page shown');
    assert.equal(await page.evaluate(() => document.getElementById('room-view').style.visibility), 'hidden');
    await page.screenshot({ path: '/tmp/roomprof.png' });
    await page.click('#vu-back'); await wait(500);
    assert.equal(await page.evaluate(() => document.getElementById('room-view').style.visibility + '|' + window.ROOM_ALIVE), 'visible|true');
  });
  await check('Customer service: row opens a chat with the server-configured support account; unconfigured shows a message, not a fake agent', async () => {
    await roomFr.click('#ucBack').catch(() => {}); await wait(200);
    db.supportOff = true;
    await roomFr.click('#btnMail'); await wait(700);
    await roomFr.click('[data-cs]'); await wait(500);
    assert.ok(!(await roomFr.$('#ucMsgs')), 'no chat may open when support is not configured');
    assert.ok((await roomFr.innerText('body')).includes('Customer service is not available yet'), 'toast for unconfigured support missing');
    db.supportOff = false;
    // the inbox sheet stays open after the 'not available' message, so the row is clicked again
    await roomFr.click('[data-cs]'); await wait(700);
    assert.ok(await roomFr.$('#ucMsgs'), 'support chat did not open');
    assert.ok((await roomFr.innerText('body')).includes('Support Desk'), 'support account name not shown');
  });
  await check('no uncaught page errors', async () => assert.deepEqual(errors, []));

  for (const [s, n] of results) console.log(s, n);
  const fails = results.filter((r) => r[0] === 'FAIL').length; console.log(`\n${results.length - fails}/${results.length} passed (MOCK API + FAKE Socket.IO)`);
  await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})();
