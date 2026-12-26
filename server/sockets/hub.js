'use strict';
// RoomHub: real-time room logic, independent of the Socket.IO library (sockets/io are injected) so it is unit-testable.
const { createLimiter } = require('../middleware/rateLimit');
const { errorBody } = require('../routes/adapter');
const { createPk } = require('../games/pk');
const { createRoomMedia } = require('../media/roomMedia');
const { EMOJI_SET } = require('../config/emojiCatalog');

const { levelFields } = require('../services/level');
const key = (publicId) => `room:${publicId}`;
const card = (u) => ({ id: u.public_id, displayName: u.display_name, photoUrl: u.photo_url, ...levelFields(u), sip: u.sip_level ? { level:Number(u.sip_level), tagName:u.sip_tag_name, color:u.sip_color, animationEnabled:!!u.sip_animation_enabled, badgeAsset:u.sip_badge_asset } : null });
const seatDto = (s, role) => ({ index: s.seat_index, locked: s.locked, muted: s.muted, user: s.user_id ? { id: s.user_public_id, displayName: s.display_name, photoUrl: s.photo_url, ...levelFields(s), sip: s.sip_level ? { level:Number(s.sip_level), tagName:s.sip_tag_name, color:s.sip_color, animationEnabled:!!s.sip_animation_enabled, badgeAsset:s.sip_badge_asset } : null, frame: s.frame_id || null, role: role || undefined } : null });
const roomDto = (r, role) => ({ id: r.public_id, name: r.name, announcement: r.announcement, photoUrl: r.photo_url, badge: r.badge, theme: r.theme, locked: !!(r.room_lock_enabled || r.is_locked), chatWho: r.chat_who || 'anyone', micWho: r.mic_who || 'anyone', ownerId: r.owner_public_id || undefined, owner: r.owner_public_id ? { id: r.owner_public_id, displayName: r.owner_name || '', photoUrl: r.owner_photo || null } : undefined, role });
const msgDto = (m) => ({ id: String(m.id), text: m.body, at: m.created_at, from: { id: m.sender_public_id, displayName: m.display_name, photoUrl: m.photo_url, level: m.level } });

function createHub({ rooms, store, findUserByPublicId, home = null, presenceTimers = { setTimeout, clearTimeout }, authService = null, wallet = null, voice = null, game = null, vehicles = null, io = null, graceMs = 15000, rosterDelayMs = 60, limiterFactory = null, timers = { setTimeout, clearTimeout }, now = Date.now }) {
  const presence = new Map();   // publicRoomId -> Map(userId -> {user, sockets:Set, timer})
  const userRoom = new Map();   // userId -> publicRoomId
  const sockets = new Map();    // socketId -> socket
  // Home page presence. A user is ONLINE while at least one authenticated socket of theirs is connected (also when they are only looking at the
  // Home page, not in a room). A short grace period hides network blips / app switches, so followers do not see offline-online flicker.
  const conns = new Map();      // userId -> { sockets:Set, timer }
  const OFFLINE_GRACE_MS = 6000;
  const presenceOf = (userId) => { const c = conns.get(userId); return { online: !!c, roomId: c ? (userRoom.get(userId) || null) : null }; };
  // Tell everyone who FOLLOWS this user (they joined the 'fu:<publicId>' channel when they connected): one event, no database query.
  function emitPresence(user) {
    if (!ioRef || !user) return;
    const p = presenceOf(user.id), hidden = !!user.hide_online_status;
    ioRef.to('fu:' + user.public_id).emit('home:presence', { userId: String(user.public_id), online: hidden ? false : p.online, roomId: hidden ? null : p.roomId });
  }
  const chatLimiters = new Map();
  const pks = new Map();         // publicRoomId -> PK state machine
  const pkTimers = new Map();    // publicRoomId -> end timer
  const media = createRoomMedia({ now });
  const roomCache = new Map();  // publicRoomId -> { room, at }  (short-lived: avoids one DB read per socket event)
  const ROOM_TTL = 4000;
  let ioRef = io;

  const emitRoom = (pid, evt, payload) => ioRef && ioRef.to(key(pid)).emit(evt, payload);
  // Rocket banners: two server-timed slots of 10 s. Further launches queue behind them; one notice per event id.
  const noticeSlots = [0, 0], noticed = new Set();
  function rocketNotice(room, eventId) {
    if (!ioRef || typeof ioRef.emit !== 'function' || noticed.has(eventId)) return;
    noticed.add(eventId); if (noticed.size > 500) noticed.delete(noticed.values().next().value);
    const i = noticeSlots[0] <= noticeSlots[1] ? 0 : 1, startsAt = Math.max(now(), noticeSlots[i]), endsAt = startsAt + 10000;
    noticeSlots[i] = endsAt;
    ioRef.emit('rocket:notice', { id: eventId, roomId: room.public_id, photo: room.photo_url || null, startsAt, endsAt, serverNow: now() });
  }
  // The visible room feed lives for 30 s; database records are untouched.
  const fresh = (r) => !r.created_at || now() - new Date(r.created_at).getTime() < 30000;
  const members = (pid, viewerId) => [...(presence.get(pid) || new Map()).values()].filter((e) => !e.user.hide_online_status || e.user.id === viewerId).map((e) => Object.assign(card(e.user), { role: e.role || 'member' }));
  const entry = (pid, userId) => (presence.get(pid) || new Map()).get(userId);
  const speakerCache = new Map();
  const voiceLimiters = new Map();
  const emojiLimiters = new Map();
  const emojiLimiter = (uid) => { if (!emojiLimiters.has(uid)) emojiLimiters.set(uid, createLimiter({ windowMs: 10000, max: 6, now, sweep: false })); return emojiLimiters.get(uid); };
  const voiceLimiter = (uid) => { if (!voiceLimiters.has(uid)) voiceLimiters.set(uid, createLimiter({ windowMs: 10000, max: 120, now, sweep: false })); return voiceLimiters.get(uid); };
  const limiter = (uid) => { if (!chatLimiters.has(uid)) chatLimiters.set(uid, createLimiter({ windowMs: 3000, max: 5, now, sweep: false })); return chatLimiters.get(uid); };
  // Room PIN guessing (only 10,000 possible PINs) and event-flood protection. Entering WITHOUT a PIN is not a guess and is never counted.
  const makeLimiter = limiterFactory || createLimiter;   // Redis-backed (shared by all instances) when REDIS_URL is set; PIN brute force must not multiply by instance count
  const pinFailUser = makeLimiter({ windowMs: 15 * 60 * 1000, max: 5, now, name: 'pinuser' });    // per user + room
  const pinFailRoom = makeLimiter({ windowMs: 15 * 60 * 1000, max: 60, now, name: 'pinroom' });   // per room: stops one person using many accounts
  const eventLimiters = new Map();                                                  // userId -> limiter over EVERY socket event
  const eventLimiter = (uid) => { if (!eventLimiters.has(uid)) eventLimiters.set(uid, createLimiter({ windowMs: 10000, max: 400, now, sweep: false })); return eventLimiters.get(uid); };
  // Per-user limiters have no timers of their own; this one unref'd sweep drops the idle ones so memory does not grow with every user that ever connected.
  const sweepLimiters = () => { for (const m of [chatLimiters, voiceLimiters, eventLimiters]) for (const [k, l] of m) if (l.isIdle()) m.delete(k); };
  const limiterSweep = setInterval(sweepLimiters, 5 * 60 * 1000); if (limiterSweep.unref) limiterSweep.unref();
  const isGloballyMuted = (user) => !!(user && user.muted_until && new Date(user.muted_until).getTime() > now());

  // One card refresh per user at a time; gifts arriving meanwhile ask for just ONE more run, so a burst cannot pile up database work.
  const refreshing = new Map();   // userId -> true when another run is needed
  function refreshLater(id) {
    if (refreshing.has(id)) { refreshing.set(id, true); return; }
    refreshing.set(id, false);
    hubApi.userUpdated(id).catch((e) => console.error('[level] refresh failed:', e && e.message))
      .then(() => { const again = refreshing.get(id); refreshing.delete(id); if (again) refreshLater(id); });
  }
  const roleIn = (pid, userId) => { const e = entry(pid, userId); return e ? e.role : undefined; };
  async function seatsOf(room) { return (await store.getSeats(room.id)).map((s) => seatDto(s, s.user_id ? roleIn(room.public_id, s.user_id) : undefined)); }
  // Voice roster: computed ONCE here and pushed to everybody (listeners no longer each hit the DB after every seat change).
  async function rosterOf(room) {
    const pid = room.public_id; const present = presence.get(pid) || new Map();
    const speakers = (await store.getSeats(room.id)).filter((x) => x.user_id && !x.muted && present.has(x.user_id) && !isGloballyMuted(present.get(x.user_id).user)).map((x) => x.user_public_id);
    return { members: [...present.values()].map((e) => e.user.public_id), speakers };
  }
  const rosterTimers = new Map();
  // Coalesced: a burst of seat/join events produces ONE roster push (≈60 ms later) instead of one per event.
  const rosterChanged = (pid) => {
    speakerCache.delete(pid);   // seat/mute/join changed: the speaking-ring permission list is stale
    if (rosterTimers.has(pid)) return;
    const t = setTimeout(async () => { rosterTimers.delete(pid); try { const room = await rooms.load(pid); emitRoom(pid, 'voice:roster-changed', await rosterOf(room)); } catch (_) { /* room closed meanwhile */ } }, rosterDelayMs);
    if (t && t.unref) t.unref(); rosterTimers.set(pid, t);
  };
  async function pushSeat(room, index) { const s = (await seatsOf(room)).find((x) => x.index === index); emitRoom(room.public_id, 'seat:update', s); rosterChanged(room.public_id); }

  const pkOf = (pid) => { if (!pks.has(pid)) pks.set(pid, createPk()); return pks.get(pid); };
  const pkSnap = (pid) => Object.assign({}, pkOf(pid).snapshot(), { serverNow: now() });
  const pkPush = (pid) => emitRoom(pid, 'pk:update', pkSnap(pid));
  // A battle is finished ONLY by the server clock. If the timer fires while gifts that arrived BEFORE the deadline are still being
  // charged, finishing waits (max 3 s) so those gifts are scored; gifts that arrive after the deadline are never scored.
  const pkBusy = new Map();      // publicRoomId -> gifts in flight that started before the deadline
  const pkRoomIds = new Map();   // publicRoomId -> { id (db), battleId }
  const pkLog = (e) => { try { (hub_log || console.error)('[pk]', e && e.message ? e.message : e); } catch (_) { /* ignore */ } };
  const hub_log = null;
  const hasPkStore = () => store && typeof store.pkBegin === 'function';
  async function pkFinish(pid) {
    if (pkTimers.has(pid)) { timers.clearTimeout(pkTimers.get(pid)); pkTimers.delete(pid); }
    const snap = pkOf(pid).end(now()); if (!snap) return null;
    pkPush(pid);
    const meta = pkRoomIds.get(pid);
    if (hasPkStore() && meta && meta.battleId) { try { await store.pkFinish({ battleId: meta.battleId, a: snap.result.a, b: snap.result.b, winner: snap.result.winner }); } catch (e) { pkLog(e); } }
    pkRoomIds.delete(pid);
    return snap;
  }
  function pkSchedule(room) {
    const pid = room.public_id; if (pkTimers.has(pid)) timers.clearTimeout(pkTimers.get(pid));
    const wait = Math.max(0, pkOf(pid).endsAt() - now());
    const t = timers.setTimeout(() => {
      pkTimers.delete(pid);
      if (!pkOf(pid).isRunning()) return;
      if ((pkBusy.get(pid) || 0) > 0) { const g = timers.setTimeout(() => { pkFinish(pid).catch(pkLog); }, 3000); if (g && g.unref) g.unref(); pkTimers.set(pid, g); return; }
      pkFinish(pid).catch(pkLog);
    }, wait); if (t && t.unref) t.unref(); pkTimers.set(pid, t);
  }
  // After a restart the running battle (and every scored gift) is rebuilt from the DB the first time someone joins the room.
  async function pkHydrate(room) {
    const pid = room.public_id; if (!hasPkStore() || typeof store.pkActive !== 'function' || pkOf(pid).snapshot().on) return;
    try {
      const a = await store.pkActive(room.id); if (!a) return;
      pkOf(pid).restore({ mins: a.mins, endsAt: a.endsAt, battleId: a.battleId, events: a.events });
      pkRoomIds.set(pid, { id: room.id, battleId: a.battleId });
      if (a.endsAt <= now()) await pkFinish(pid); else pkSchedule(room);
    } catch (e) { pkLog(e); }
  }
  const needMod = async (socket, room) => { const role = await rooms.roleOf(room, socket.data.user); if (role !== 'owner' && role !== 'admin' && role !== 'god') throw Object.assign(new Error('Not allowed'), { status: 403, code: 'forbidden' }); };
  const notifyWallets = (pid, userIds) => { for (const id of new Set(userIds)) { const e = entry(pid, id); if (e) for (const sid of e.sockets) { const sk = sockets.get(sid); if (sk) sk.emit('wallet:changed', {}); } } };

  // Keep live voice permission in step with seat state (best-effort; tokens are also seat-derived and short-lived).
  const setPublish = (room, publicUserId, can) => { if (voice && voice.setPublish && publicUserId) { const e = [...(presence.get(room.public_id) || new Map()).values()].find(x => x.user.public_id === publicUserId); voice.setPublish(room.public_id, publicUserId, !!can && !(e && isGloballyMuted(e.user))).catch(() => {}); } };
  async function publicIdOf(room, userId) { const e = entry(room.public_id, userId); if (e) return e.user.public_id; const u = (await store.getSeats(room.id)).find((x) => x.user_id === userId); return u ? u.user_public_id : null; }

  // Fully remove a user from a room (explicit leave, grace expiry, kick, room switch).
  async function removeUser(room, userId, reason) {
    const pe = presence.get(room.public_id); const e = pe && pe.get(userId);
    if (e) {
      if (e.timer) timers.clearTimeout(e.timer);
      for (const sid of e.sockets) { const s = sockets.get(sid); if (s) { s.leave(key(room.public_id)); if (s.data) s.data.roomId = null; } }
      pe.delete(userId); if (!pe.size) presence.delete(room.public_id);
      if (userRoom.get(userId) === room.public_id) userRoom.delete(userId);
    }
    const seat = await rooms.leaveSeat({ id: userId }, room);
    if (seat.index !== null) { await pushSeat(room, seat.index); if (e) setPublish(room, e.user.public_id, false); }
    // Socket membership and LiveKit membership are separate transports. A room kick/ban/leave
    // must revoke the SFU participant too; otherwise a stale client could keep receiving audio.
    if (e && voice && typeof voice.removeParticipant === 'function') {
      voice.removeParticipant(room.public_id, e.user.public_id).catch((err) => pkLog(err));
    }
    if (e && reason !== 'switched') emitPresence(e.user);
    if (e && !e.user.hide_online_status) emitRoom(room.public_id, 'room:member-left', { userId: card(e.user).id, reason });
    if (e) rosterChanged(room.public_id);
  }

  // Seats whose occupant is NOT connected to this room (left behind by a crash / restart / lost socket) are emptied in the DB and
  // everybody is told. A user inside the reconnect grace period is still in `presence`, so they keep their seat.
  async function reconcileSeats(room) {
    const present = presence.get(room.public_id) || new Map();
    for (const s of await store.getSeats(room.id)) {
      if (!s.user_id || present.has(s.user_id)) continue;
      await store.clearSeat(room.id, s.seat_index);
      await pushSeat(room, s.seat_index);
      setPublish(room, s.user_public_id, false);
    }
  }
  // Completed gifts of the room as the same events the live room receives (one per gift, an "everyone" gift groups its receiver rows).
  async function giftSnapshot(room) {
    if (!wallet || typeof wallet.roomGifts !== 'function') return [];
    try {
      const groups = new Map();
      for (const r of (await wallet.roomGifts(room.id, 120)).filter(fresh).slice().reverse()) {   // oldest -> newest
        const k = r.sender_public_id + '|' + (r.idempotency_key ? String(r.idempotency_key).split('#')[0] : 'tx:' + r.id);
        let g = groups.get(k);
        if (!g) { g = { id: String(r.id), giftId: String(r.gift_id), quantity: Number(r.quantity), from: { id: r.sender_public_id, displayName: r.sender_name, photoUrl: r.sender_photo || null, level: r.sender_level }, receivers: [], at: new Date(r.created_at).toISOString() }; groups.set(k, g); }
        g.receivers.push({ id: r.receiver_public_id, displayName: r.receiver_name, photoUrl: r.receiver_photo || null, level: r.receiver_level });
      }
      return [...groups.values()].slice(-60).map((g) => Object.assign(g, { to: g.receivers.length > 1 ? 'all' : g.receivers[0] }));
    } catch (e) { pkLog(e); return []; }
  }

  // Gift contribution rows (sender name, diamonds, time) of the last 31 days: the room's day/week/month ranking is rebuilt from the database on every join.
  async function contribSnapshot(room) {
    if (!wallet || typeof wallet.roomContrib !== 'function') return [];
    try { return (await wallet.roomContrib(room.id, 5000)).slice().reverse().map((r) => [String(r.sender_name || 'User'), Number(r.diamonds_spent) || 0, new Date(r.created_at).getTime(), r.sender_public_id ? String(r.sender_public_id) : null, (typeof r.sender_photo === 'string' && /^(\/uploads\/|https:\/\/)[A-Za-z0-9_.\-\/=%?&~:]+$/.test(r.sender_photo)) ? r.sender_photo : null]); }   // [name, diamonds, time, publicId, photo] - the id/photo let the ranking open the sender's profile
    // undefined, not []: an empty list would tell the app "no gifts this month" and reset its trophy to 0.
    catch (e) { console.error('[room-ranking] could not read gift totals:', e && e.message); return undefined; }
  }

  const handlers = {
    async 'room:join'(socket, { roomId, pin }) {
      const user = socket.data.user;
      const room = await rooms.load(roomId);
      const role = await rooms.roleOf(room, user);
      // Owner alone bypasses the four-digit room PIN. Site admins and room admins do not bypass it.
      const pinKey = user.id + '|' + room.public_id;
      const pinU = await pinFailUser.check(pinKey), pinR = await pinFailRoom.check(room.public_id);
      if (!pinU.allowed || !pinR.allowed) throw Object.assign(new Error('Too many wrong PIN attempts. Try again later.'), { status: 429, code: 'rate_limited', retryAfterMs: Math.max(pinU.retryAfterMs || 0, pinR.retryAfterMs || 0) });
      try { await rooms.canEnter(user, room, pin); await pinFailUser.reset(pinKey); }
      catch (e) { if (e && e.code === 'room_locked' && /^\d{4}$/.test(String(pin == null ? '' : pin))) { await pinFailUser.hit(pinKey); await pinFailRoom.hit(room.public_id); } throw e; }
      const prev = userRoom.get(user.id);
      if (prev && prev !== room.public_id) { const pr = await rooms.load(prev).catch(() => null); if (pr) await removeUser(pr, user.id, 'switched'); }
      await pkHydrate(room);
      await reconcileSeats(room);
      let pe = presence.get(room.public_id); if (!pe) { pe = new Map(); presence.set(room.public_id, pe); }
      let e = pe.get(user.id); const first = !e;
      if (!e) { e = { user, sockets: new Set(), timer: null, role }; pe.set(user.id, e); }
      if (e.timer) { timers.clearTimeout(e.timer); e.timer = null; } // reconnect within grace: keep seat, no leave/join noise
      e.user = user; e.role = role; e.sockets.add(socket.id);
      userRoom.set(user.id, room.public_id); socket.data.roomId = room.public_id; socket.join(key(room.public_id));
      if (first) {
        emitPresence(user);   // followers see which room he is in now (also covers switching rooms)
        // Recent history: only a REAL entry (not a reconnect inside the grace period, not a refresh / background request).
        if (home && typeof home.recordRecent === 'function') Promise.resolve().then(() => home.recordRecent(user.id, room.id)).catch((err) => console.error('[recent] not saved:', err && err.message));
      }
      if (first && !user.hide_online_status) emitRoom(room.public_id, 'room:member-joined', { user: Object.assign(card(user), { role }) });
      if (first) rosterChanged(room.public_id);
      // Entry effect: the equipped vehicle of someone who really walks in (not a reconnect). The joiner gets it inside the join answer (reliable, no timing
      // race with the room screen), everybody else already in the room gets the 'vehicle:entry' event. A failure here never blocks joining.
      let entryEffect = null;
      if (first && vehicles && !user.hide_online_status) {
        try {
          entryEffect = await vehicles.entryEffectOf(user.id);
          if (entryEffect) socket.to(key(room.public_id)).emit('vehicle:entry', { user: card(user), vehicle: entryEffect });
        } catch (err) { console.error('[vehicle] entry effect lookup failed:', err && err.message); entryEffect = null; }
      }
      return { entryEffect, room: roomDto(room, role), seats: await seatsOf(room), members: members(room.public_id, user.id), history: (await rooms.history(room, { limit: 50 })).filter(fresh).map(msgDto), pk: pkSnap(room.public_id), rocket: game ? await game.rocketState(room.id) : undefined, video: media.snapshot(room.public_id), gifts: await giftSnapshot(room), giftTotal: wallet && wallet.roomGiftTotal ? await wallet.roomGiftTotal(room.id).catch(() => undefined) : undefined, contrib: await contribSnapshot(room) };
    },

    async 'room:leave'(socket) { const room = await current(socket); await removeUser(room, socket.data.user.id, 'left'); return {}; },

    async 'seat:take'(socket, { index }) { const room = await current(socket); const r = await rooms.takeSeat(socket.data.user, room, index); await pushSeatsAfterMove(room); const seat = (await store.getSeats(room.id)).find((x) => x.user_id === socket.data.user.id); setPublish(room, socket.data.user.public_id, !!(seat && !seat.muted)); return r; },
    async 'seat:leave'(socket) { const room = await current(socket); const r = await rooms.leaveSeat(socket.data.user, room); if (r.index !== null) { await pushSeat(room, r.index); setPublish(room, socket.data.user.public_id, false); } return r; },
    async 'seat:lock'(socket, { index, locked }) { const room = await current(socket); const pre = (await store.getSeats(room.id)).find((x) => x.seat_index === Number(index)); let r; try { r = await rooms.setSeatLocked(socket.data.user, room, index, locked); } catch (err) { if (err && err.code === 'god_protected' && pre) { const ge=entry(room.public_id,pre.user_id); if (ge) for (const sid of ge.sockets) { const sk=sockets.get(sid); if(sk) sk.emit('official:notice',{type:'god_power_protected',title:'Official Notice',message:'A seat removal attempt against your God of Power account was blocked.'}); } } throw err; } await pushSeat(room, r.index); if (r.kickedUserId && pre) setPublish(room, pre.user_public_id, false); return r; },
    async 'seat:mute'(socket, { index, muted }) { const room = await current(socket); const r = await rooms.setSeatMuted(socket.data.user, room, index, muted); await pushSeat(room, r.index); const occ = (await store.getSeats(room.id)).find((x) => x.seat_index === r.index); if (occ && occ.user_id) setPublish(room, occ.user_public_id, !r.muted); return r; },
    async 'seat:kick'(socket, { index }) { const room = await current(socket); const pre = (await store.getSeats(room.id)).find((x) => x.seat_index === Number(index)); let r; try { r = await rooms.kickFromSeat(socket.data.user, room, index); } catch (err) { if (err && err.code === 'god_protected' && pre) { const ge=entry(room.public_id,pre.user_id); if (ge) for (const sid of ge.sockets) { const sk=sockets.get(sid); if(sk) sk.emit('official:notice',{type:'god_power_protected',title:'Official Notice',message:'A seat removal attempt against your God of Power account was blocked.'}); } } throw err; } await pushSeat(room, r.index); if (pre && pre.user_id) setPublish(room, pre.user_public_id, false); return r; },

    async 'chat:send'(socket, { text }) {
      const room = await current(socket); const user = socket.data.user;
      if (isGloballyMuted(user)) throw Object.assign(new Error('Your account is muted until the restriction expires'), { status: 403, code: 'user_muted' });
      const l = limiter(user.id).hit('m');
      if (!l.allowed) throw Object.assign(new Error('You are sending messages too fast'), { status: 429, code: 'rate_limited', retryAfterMs: l.retryAfterMs });
      const { message } = await rooms.postMessage(user, room, text);
      emitRoom(room.public_id, 'chat:message', msgDto(message));
      return { id: String(message.id) };
    },
    async 'chat:history'(socket, { beforeId }) { const room = await current(socket); return { messages: (await rooms.history(room, { beforeId: beforeId || null })).map(msgDto) }; },

    // Gift: charge is done by the wallet service (atomic, idempotent); the client only asks, never decides amounts.
    async 'gift:send'(socket, { giftId, quantity, to, idempotencyKey }) {
      if (!wallet) throw Object.assign(new Error('Gifts unavailable'), { status: 503, code: 'gifts_unavailable' });
      const receivedAt = now(); const room = await current(socket); const user = socket.data.user; const idemKey = String(idempotencyKey || '');
      const l = limiter('gift:' + user.id).hit('g');
      if (!l.allowed) throw Object.assign(new Error('Too many gifts, slow down'), { status: 429, code: 'rate_limited', retryAfterMs: l.retryAfterMs });
      let targets = [];
      if (to === 'all') {
        targets = (await store.getSeats(room.id)).filter((s) => s.user_id && s.user_id !== user.id).map((s) => s.user_id);
        if (!targets.length) throw Object.assign(new Error('No one on the seats to receive the gift'), { status: 409, code: 'no_receivers' });
      } else {
        const t = await findUserByPublicId(String(to || ''));
        if (!t) throw Object.assign(new Error('User not found'), { status: 404, code: 'not_found' });
        if (!entry(room.public_id, t.id)) throw Object.assign(new Error('Receiver is not in this room'), { status: 409, code: 'receiver_not_in_room' });
        targets = [t.id];
      }
      const present = [...(presence.get(room.public_id) || new Map()).keys()];
      const hooks = game ? [game.rocketHook({ roomId: room.id, presentUserIds: present })] : [];
      const r = await wallet.sendGift({ senderId: user.id, receiverIds: targets, giftId: String(giftId || ''), quantity, roomId: room.id, idempotencyKey, hooks });
      if (!r.replayed) {
        const cards = targets.map((id) => { const e = entry(room.public_id, id); return e ? card(e.user) : null; }).filter(Boolean);
        // Custom video gifts carry their video, so every device in the room can play it without having the catalog loaded.
        let video, svg, svga; if (String(giftId).startsWith('sg_') && typeof wallet.giftInfo === 'function') { try { const gi = await wallet.giftInfo(String(giftId)); if (gi && gi.media_kind === 'svga' && gi.svg_url) svga = { url: gi.svg_url, durationMs: Number(gi.duration_ms) || 5000, name: gi.name, thumbnailUrl: gi.thumbnail_url || null, unitPrice: Math.round(Number(r.diamondsSpent) / Math.max(1, Number(quantity) || 1)) }; else if (gi && gi.media_kind === 'svg' && gi.svg_url) svg = { url: gi.svg_url, durationMs: Number(gi.duration_ms) || 5000, name: gi.name, unitPrice: Math.round(Number(r.diamondsSpent) / Math.max(1, Number(quantity) || 1)) }; } catch (_) { /* charged and shown as text */ } }
        if (String(giftId).startsWith('cg_') && typeof wallet.giftInfo === 'function') { try { const gi = await wallet.giftInfo(String(giftId)); if (gi && gi.is_custom && gi.video_url) video = { url: gi.video_url, thumbnailUrl: gi.thumbnail_url || null, durationMs: Number(gi.duration_ms) || 8000, name: gi.name, unitPrice: Math.round(Number(r.diamondsSpent) / Math.max(1, Number(quantity) || 1)) }; } catch (_) { /* the gift is still charged and shown as text */ } }
        emitRoom(room.public_id, 'gift:sent', { id: r.transactionIds && r.transactionIds[0] != null ? String(r.transactionIds[0]) : undefined, giftId: String(giftId), quantity: Number(quantity), from: card(user), to: to === 'all' ? 'all' : cards[0] || null, receivers: cards, at: new Date(now()).toISOString(), ...(video ? { video } : {}), ...(svg ? { svg } : {}), ...(svga ? { svga } : {}) });
        notifyWallets(room.public_id, [user.id, ...targets]);
        // Sender's and receivers' level changed: push their fresh cards to everyone. Never fails a paid gift.
        for (const id of new Set([user.id, ...targets])) refreshLater(id);   // not awaited: the sender gets the reply at once, even in a burst of gifts
        // PK scoring: only server-verified gift transactions count; the seat of each receiver decides the team.
        // Counted at most once per transaction id, and never if the gift arrived after the deadline.
        if (pkOf(room.public_id).isRunning()) {
          const seatRows = await store.getSeats(room.id); const seatOf = new Map(seatRows.filter((x) => x.user_id).map((x) => [String(x.user_id), Number(x.seat_index)]));   // pg returns BIGINT as text; wallet shares carry numbers -> compare as text
          const meta = pkRoomIds.get(room.public_id); let changed = false;
          for (let i = 0; i < r.shares.length; i++) {
            const sh = r.shares[i]; if (!seatOf.has(String(sh.userId))) continue;
            const txId = r.transactionIds && r.transactionIds[i] != null ? String(r.transactionIds[i]) : `${user.id}:${idemKey}:${sh.userId}`;
            const counted = pkOf(room.public_id).add([{ seat: seatOf.get(String(sh.userId)), diamonds: sh.diamonds }], { at: receivedAt, eventId: txId, sender: { id: user.public_id, n: user.display_name } });
            if (!counted.length) continue; changed = true;
            if (hasPkStore() && meta && meta.battleId) { try { await store.pkScore({ battleId: meta.battleId, giftTxId: txId, senderId: user.id, receiverId: sh.userId, seat: counted[0].seat, team: counted[0].team, diamonds: counted[0].diamonds }); } catch (e) { pkLog(e); } }
          }
          if (changed) pkPush(room.public_id);
        }
        // Rocket: bar progress lives in the DB; a full bar queues a reward that is paid exactly once.
        const rk = r.extra && r.extra[0];
        if (game && rk && rk.rocketTarget) emitRoom(room.public_id, 'rocket:bar', { bar: rk.launches > 0 ? 0 : rk.rocketBar, target: rk.rocketTarget });
        if (game && rk && rk.launches > 0) {
          const paid = await game.payRockets(room.id);
          if (paid.length) {
            const ev = paid.map((p) => { const e = entry(room.public_id, p.winnerId); return { id: p.id, amount: p.amount, winner: e ? card(e.user) : null }; });
            emitRoom(room.public_id, 'rocket:launch', { events: ev }); for (const p of paid) rocketNotice(room, p.id); notifyWallets(room.public_id, paid.map((p) => p.winnerId));
          }
        }
      }
      return { replayed: !!r.replayed, diamondsSpent: r.diamondsSpent, balance: r.senderBalance, rocket: r.extra && r.extra[0] ? { bar: r.extra[0].rocketBar, target: r.extra[0].rocketTarget } : undefined };
    },

    async 'rocket:price'(socket) { const room = await current(socket); return game.rocketPrice(room.id); },
    async 'rocket:open'(socket, { idempotencyKey }) {
      const room = await current(socket); const user = socket.data.user;
      const r = await game.openRocket({ userId: user.id, roomId: room.id, presentUserIds: [...presence.get(room.public_id).keys()], idempotencyKey });
      notifyWallets(room.public_id, [user.id]);
      const paid = await game.payRockets(room.id);
      if (paid.length) {
        const ev = paid.map((p) => { const e = presence.get(room.public_id) && presence.get(room.public_id).get(p.winnerId); return { id: p.id, amount: p.amount, winner: e ? card(e.user) : null }; });
        emitRoom(room.public_id, 'rocket:launch', { events: ev }); for (const p of paid) rocketNotice(room, p.id); notifyWallets(room.public_id, paid.map((p) => p.winnerId));
      }
      return { openingNo: r.openingNo, replayed: r.replayed };
    },

    async 'luckybag:send'(socket, { amount, users, idempotencyKey }) {
      if (!game) throw Object.assign(new Error('Games unavailable'), { status: 503, code: 'games_unavailable' });
      const room = await current(socket); const user = socket.data.user;
      const l = limiter('lb:' + user.id).hit('b');
      if (!l.allowed) throw Object.assign(new Error('Too fast'), { status: 429, code: 'rate_limited', retryAfterMs: l.retryAfterMs });
      const seated = (await store.getSeats(room.id)).filter((x) => x.user_id).map((x) => x.user_id);
      const r = await game.sendLuckyBag({ senderId: user.id, roomId: room.id, seatedUserIds: seated, amount: Number(amount), users: Number(users), idempotencyKey });
      if (!r.replayed) {
        const claims = r.claims.map((c) => { const e = entry(room.public_id, c.userId); return { user: e ? card(e.user) : null, amount: c.amount }; });
        emitRoom(room.public_id, 'luckybag:sent', { from: card(user), amount: Number(amount), users: Number(users), claims, refunded: r.refunded, at: new Date(now()).toISOString() });
        notifyWallets(room.public_id, [user.id, ...r.claims.map((c) => c.userId)]);
      }
      return { replayed: !!r.replayed, refunded: r.refunded, balance: r.balance };
    },
    async 'pk:open'(socket, { mins }) { const room = await current(socket); await needMod(socket, room); const s = pkOf(room.public_id).open(Number(mins)); pkPush(room.public_id); return { pk: s }; },
    async 'pk:start'(socket) {
      const room = await current(socket); await needMod(socket, room); const pid = room.public_id;
      const s0 = pkOf(pid).start(now()); pkSchedule(room);
      let battleId = null;
      if (hasPkStore()) { try { battleId = String(await store.pkBegin({ roomId: room.id, startedBy: socket.data.user.id, mins: s0.mins, endsAtMs: s0.endsAt })); pkOf(pid).setBattleId(battleId); } catch (e) { pkLog(e); } }
      pkRoomIds.set(pid, { id: room.id, battleId });
      pkPush(pid); return { pk: pkSnap(pid) };
    },
    async 'pk:end'(socket) { const room = await current(socket); await needMod(socket, room); const pid = room.public_id; const s = await pkFinish(pid); if (!s) pkPush(pid); return { pk: s || pkOf(pid).snapshot() }; },
    async 'pk:close'(socket) { const room = await current(socket); await needMod(socket, room); if (pkOf(room.public_id).isRunning()) throw Object.assign(new Error('End the PK first'), { status: 409, code: 'pk_running' }); pkOf(room.public_id).close(); pkPush(room.public_id); return {}; },

    // Built-in mesh voice. Roster = everyone present + who may speak (seated AND un-muted). Computed on the server, never trusted from clients.
    async 'voice:roster'(socket) { const room = await current(socket); return Object.assign({ me: socket.data.user.public_id }, await rosterOf(room)); },
    // Relays WebRTC offer/answer/ICE to ONE target in the same room (personal channel). Sender id comes from the socket, never the body.
    async 'voice:signal'(socket, { to, data }) {
      const room = await current(socket); const user = socket.data.user;
      if (!data || typeof data !== 'object' || Array.isArray(data) || JSON.stringify(data).length > 12000) throw Object.assign(new Error('Bad signalling payload'), { status: 400, code: 'bad_request' });
      const target = await findUserByPublicId(String(to || ''));
      if (!target || target.id === user.id || !entry(room.public_id, target.id)) throw Object.assign(new Error('Receiver is not in this room'), { status: 409, code: 'receiver_not_in_room' });
      if (!voiceLimiter(user.id).hit('s').allowed) throw Object.assign(new Error('Too many voice signals'), { status: 429, code: 'rate_limited' });
      if (ioRef) ioRef.to('u:' + target.id).emit('voice:signal', { from: user.public_id, roomId: room.public_id, data });
      return {};
    },

    // Live speaking ring: the speaker's own client reports "my mic is picking up voice / my music is playing"; the server only relays it
    // when that user really holds an un-muted seat, so nobody can light up somebody else's avatar.
    async 'voice:speaking'(socket, body) {
      const room = await current(socket); const user = socket.data.user;
      if (!voiceLimiter(user.id).hit('sp').allowed) return {};
      const on = !!(body && body.speaking === true);
      if (on) {
        const pid = room.public_id; const t = now(); let c = speakerCache.get(pid);
        if (!c || t - c.at > 1500) { const r = await rosterOf(room); c = { at: t, set: new Set(r.speakers) }; if (speakerCache.size > 500) speakerCache.clear(); speakerCache.set(pid, c); }
        if (!c.set.has(user.public_id)) return {};
      }
      emitRoom(room.public_id, 'voice:speaking', { userId: user.public_id, speaking: on });
      return {};
    },

    // Animated seat emoji: only a user who really sits on a seat (numbered seat or the owner's top seat, muted or not) can send one;
    // the server relays it with the id taken from the socket, so nobody can show an emoji on somebody else's avatar.
    async 'voice:emoji'(socket, body) {
      const room = await current(socket); const user = socket.data.user;
      const code = String(body && body.code || '');
      if (!EMOJI_SET.has(code)) throw Object.assign(new Error('Unknown emoji'), { status: 400, code: 'bad_emoji' });
      if (!emojiLimiter(user.id).hit('em').allowed) throw Object.assign(new Error('Too many emojis, wait a moment'), { status: 429, code: 'rate_limited' });
      const seated = (await store.getSeats(room.id)).some((x) => x.user_id === user.id);
      if (!seated) throw Object.assign(new Error('Take a seat to send an emoji'), { status: 403, code: 'not_seated' });
      emitRoom(room.public_id, 'voice:emoji', { userId: user.public_id, code });
      return {};
    },

    // Shared room video (YouTube). Only the owner/admins change it; everybody receives the same state from the server.
    async 'media:video:set'(socket, state) {
      const room = await current(socket); await needMod(socket, room);
      if (!limiter('media:' + socket.data.user.id).hit('v').allowed) throw Object.assign(new Error('Too many video changes'), { status: 429, code: 'rate_limited' });
      const v = media.set(room.public_id, state); emitRoom(room.public_id, 'media:video', v); return { video: v };
    },
    async 'media:video:get'(socket) { const room = await current(socket); return { video: media.snapshot(room.public_id) }; },

    async 'room:update'(socket, patch) { const room = await current(socket); const r = await rooms.updateRoom(socket.data.user, room.public_id, patch || {}); roomCache.delete(room.public_id); emitRoom(room.public_id, 'room:updated', roomDto(r.room)); return {}; },
    async 'room:lock:set'(socket, { enabled, pin }) { const room = await current(socket); const r = await rooms.setRoomLock(socket.data.user, room.public_id, !!enabled, pin); roomCache.delete(room.public_id); emitRoom(room.public_id, 'room:updated', roomDto(await rooms.load(room.public_id))); return r; },
    async 'god:user:action'(socket, { userId, action, reason }) {
      const actor=socket.data.user;
      if (!(await store.isGodOfPower(actor.id))) throw Object.assign(new Error('God of Power permission required'),{status:403,code:'forbidden'});
      const target=await findUserByPublicId(String(userId||''));
      if (!target) throw Object.assign(new Error('User not found'),{status:404,code:'not_found'});
      if (target.id===actor.id || target.role==='admin') throw Object.assign(new Error('This account is protected from God of Power user actions'),{status:403,code:'protected_user'});
      let result;
      if(action==='ban'||action==='unban') result=await store.setGlobalUserBan(target.id,action==='ban');
      else if(action==='dp_ban'||action==='dp_unban') result=await store.setGlobalDpBan(target.id,action==='dp_ban');
      else throw Object.assign(new Error('Unsupported user action'),{status:400,code:'invalid_action'});
      if(typeof store.auditGodAction==='function') await store.auditGodAction(actor.id,target.id,'user.'+action,{reason:String(reason||'').slice(0,300)});
      if(action==='ban') { await hubApi.evictUser(target.id); await revalidateAll(); }
      if(action==='dp_ban'||action==='dp_unban') { if(hubApi.userUpdated) await hubApi.userUpdated(target.id); }
      return { user: result };
    },
    async 'god:theme:action'(socket, { theme, action, reason }) {
      const actor=socket.data.user;
      if (!(await store.isGodOfPower(actor.id))) throw Object.assign(new Error('God of Power permission required'),{status:403,code:'forbidden'});
      const key=String(theme||'');
      if(!['voxliva','moon','crown','dragon','crystal','phoenix','pink','swan','party'].includes(key)||!['ban','unban'].includes(action)) throw Object.assign(new Error('Invalid theme action'),{status:400,code:'invalid_action'});
      await store.setThemeBanned(key,action==='ban',actor.id,String(reason||'').slice(0,300));
      if(typeof store.auditGodAction==='function') await store.auditGodAction(actor.id,null,'theme.'+action,{theme:key,reason:String(reason||'').slice(0,300)});
      return { theme:key,banned:action==='ban' };
    },
    async 'room:admin:set'(socket, { userId, admin }) {
      const room = await current(socket); const target = await findUserByPublicId(String(userId || ''));
      if (!target) throw Object.assign(new Error('User not found'), { status: 404, code: 'not_found' });
      await rooms.setAdmin(socket.data.user, room, target.id, !!admin);
      const e = entry(room.public_id, target.id);
      if (e) { e.role = await rooms.roleOf(room, target); if (!target.hide_online_status) emitRoom(room.public_id, 'member:updated', { user: Object.assign(card(e.user), { role: e.role }) }); }
      const seated = (await store.getSeats(room.id)).find((x) => x.user_id === target.id);
      if (seated) await pushSeat(room, seated.seat_index);
      return { admin: !!admin };
    },

    async 'room:kick'(socket, { userId }) {
      const room = await current(socket); const target = await findUserByPublicId(String(userId));
      if (!target) throw Object.assign(new Error('User not found'), { status: 404, code: 'not_found' });
      let kickResult;
      try { kickResult = await rooms.kickUser(socket.data.user, room, target.id); }
      catch (err) {
        if (err && err.code === 'god_protected') {
          const godEntry = entry(room.public_id, target.id);
          if (godEntry) for (const sid of godEntry.sockets) { const sk = sockets.get(sid); if (sk) sk.emit('official:notice', { type: 'god_power_protected', title: 'Official Notice', message: 'A user attempted to remove your protected God of Power account. The action was blocked.' }); }
        }
        throw err;
      }
      const e = entry(room.public_id, target.id);
      if (e) for (const sid of e.sockets) { const s = sockets.get(sid); if (s) s.emit('room:kicked', { roomId: room.public_id }); }
      await removeUser(room, target.id, 'kicked'); return kickResult;
    },
    async 'room:block'(socket, { userId }) {
      const room = await current(socket); const target = await findUserByPublicId(String(userId || ''));
      if (!target) throw Object.assign(new Error('User not found'), { status: 404, code: 'not_found' });
      await rooms.banUser(socket.data.user, room, target.id);
      const e = entry(room.public_id, target.id);
      if (e) for (const sid of e.sockets) { const sk=sockets.get(sid); if (sk) sk.emit('room:kicked', { roomId: room.public_id, blocked: true }); }
      await removeUser(room, target.id, 'blocked'); return { blocked: true };
    },
    async 'room:unblock'(socket, { userId }) {
      const room = await current(socket); const target = await findUserByPublicId(String(userId || ''));
      if (!target) throw Object.assign(new Error('User not found'), { status: 404, code: 'not_found' });
      return rooms.unblockUser(socket.data.user, room, target.id);
    },
    async 'room:lists'(socket) { const room = await current(socket); return { lists: await rooms.moderationLists(socket.data.user, room) }; },
    async 'chat:ban'(socket, { userId, banned }) {
      const room = await current(socket); const target = await findUserByPublicId(String(userId || ''));
      if (!target) throw Object.assign(new Error('User not found'), { status: 404, code: 'not_found' });
      const want = (banned === undefined || banned === null) ? !(await rooms.isChatBanned(room, target.id)) : !!banned; // no flag = toggle
      await rooms.setChatBan(socket.data.user, room, target.id, want);
      const e = entry(room.public_id, target.id);
      if (e) for (const sid of e.sockets) { const s = sockets.get(sid); if (s) s.emit('chat:ban:update', { roomId: room.public_id, banned: want }); }
      return { banned: want };
    },
    async 'room:close'(socket) {
      const room = await current(socket); await rooms.closeRoom(socket.data.user, room.public_id);
      emitRoom(room.public_id, 'room:closed', { roomId: room.public_id }); media.drop(room.public_id); roomCache.delete(room.public_id);
      pks.delete(room.public_id); pkRoomIds.delete(room.public_id); pkBusy.delete(room.public_id); if (pkTimers.has(room.public_id)) { timers.clearTimeout(pkTimers.get(room.public_id)); pkTimers.delete(room.public_id); }
      for (const uid of [...(presence.get(room.public_id) || new Map()).keys()]) await removeUser(room, uid, 'closed');
      return {};
    }
  };
  // In-flight accounting for PK: a gift received before the deadline is scored even if the timer fires while it is being charged.
  const giftInner = handlers['gift:send'];
  handlers['gift:send'] = async function (socket, body) {
    const pid = socket.data && socket.data.roomId; const track = !!pid && pkOf(pid).isRunning() && now() < pkOf(pid).endsAt();
    if (track) pkBusy.set(pid, (pkBusy.get(pid) || 0) + 1);
    try { return await giftInner.call(this, socket, body); }
    finally {
      if (track) {
        const n = (pkBusy.get(pid) || 1) - 1; if (n > 0) pkBusy.set(pid, n); else { pkBusy.delete(pid); if (pkOf(pid).isRunning() && pkOf(pid).endsAt() <= now()) { if (pkTimers.has(pid)) { timers.clearTimeout(pkTimers.get(pid)); pkTimers.delete(pid); } pkFinish(pid).catch(pkLog); } }
      }
    }
  };

  async function pushSeatsAfterMove(room) { emitRoom(room.public_id, 'seats:sync', await seatsOf(room)); rosterChanged(room.public_id); } // a take may free the user's previous seat too

  async function current(socket) {
    const pid = socket.data.roomId;
    if (!pid || !entry(pid, socket.data.user.id)) throw Object.assign(new Error('Join the room first'), { status: 409, code: 'not_in_room' });
    const c = roomCache.get(pid); const t = now();
    if (c && t - c.at < ROOM_TTL) return c.room;
    const room = await rooms.load(pid); roomCache.set(pid, { room, at: t }); return room;
  }

  function onConnection(socket) {
    sockets.set(socket.id, socket);
    const me = socket.data && socket.data.user;
    if (me) {
      let c = conns.get(me.id);
      if (c) { if (c.timer) { presenceTimers.clearTimeout(c.timer); c.timer = null; } }          // back within the grace period: still online, nothing to announce
      else { c = { sockets: new Set(), timer: null }; conns.set(me.id, c); emitPresence(me); }   // came online
      c.sockets.add(socket.id);
      if (home && typeof home.followeePublicIds === 'function') {
        // Subscribe to the people I follow, then tell the client it is safe to read the list (no event can slip between its read and the subscription).
        Promise.resolve().then(() => home.followeePublicIds(me.id)).then((ids) => { for (const pid of ids || []) socket.join('fu:' + pid); if (typeof socket.emit === 'function') socket.emit('home:ready', {}); })
          .catch((err) => console.error('[home] subscribe failed:', err && err.message));
      }
    }
    // Latency probe: answered straight away, outside the per-user flood cap (the client measures the round trip = the ping shown in the room).
    socket.on('net:ping', (_payload, ack) => { if (typeof ack === 'function') ack({ ok: true, t: Date.now() }); });
    for (const [evt, fn] of Object.entries(handlers)) {
      socket.on(evt, async (payload, ack) => {
        const done = typeof ack === 'function' ? ack : () => {};
        try {
          const gl = eventLimiter(socket.data.user.id).hit('e');   // one flood cap over all events (per-event caps below stay as they are)
          if (!gl.allowed) throw Object.assign(new Error('Too many requests'), { status: 429, code: 'rate_limited', retryAfterMs: gl.retryAfterMs });
          done({ ok: true, ...(await fn(socket, payload && typeof payload === 'object' ? payload : {})) });
        }
        catch (e) { const r = errorBody(e); done({ ok: false, error: r.body.error, message: r.body.message, retryAfterSeconds: r.body.retryAfterSeconds }); }
      });
    }
    socket.on('disconnect', () => onDisconnect(socket));
  }

  function onDisconnect(socket) {
    sockets.delete(socket.id);
    const me = socket.data && socket.data.user, c = me && conns.get(me.id);
    if (c) {
      c.sockets.delete(socket.id);
      if (!c.sockets.size && !c.timer) {
        c.timer = presenceTimers.setTimeout(() => { const cur = conns.get(me.id); if (cur && !cur.sockets.size) { conns.delete(me.id); emitPresence(me); } }, OFFLINE_GRACE_MS);
        if (c.timer && c.timer.unref) c.timer.unref();
      }
    }
    const pid = socket.data && socket.data.roomId; if (!pid) return;
    const e = entry(pid, socket.data.user.id); if (!e) return;
    e.sockets.delete(socket.id);
    if (e.sockets.size) return; // another tab/device still connected
    // Network drop: keep seat for graceMs so a reconnect resumes seamlessly.
    e.timer = timers.setTimeout(async () => {
      try { const room = await rooms.load(pid); await removeUser(room, socket.data.user.id, 'disconnected'); } catch (_) { /* room already closed */ }
    }, graceMs);
    if (e.timer && e.timer.unref) e.timer.unref();
  }

  // Re-check sessions of connected sockets (logout on another device ends realtime access).
  function tellOtherInstances(kind, userId) {
    try { if (ioRef && typeof ioRef.serverSideEmit === 'function') ioRef.serverSideEmit('vox:moderation', { kind, userId }); } catch (e) { pkLog(e); }
  }
  async function revalidateAll() {
    if (!authService) return 0; let dropped = 0;
    for (const s of [...sockets.values()]) {
      try { await authService.authenticate(s.data.token); } catch (_) { s.emit('auth:expired', {}); s.disconnect(true); dropped++; }
    }
    return dropped;
  }

  const hubApi = {
    bind(newIo) { ioRef = newIo; },
    onConnection, revalidateAll,
    // A moderation action taken on another server instance (delivered through the Socket.IO Redis adapter).
    async applyRemote(msg) {
      if (!msg || msg.userId == null) return;
      if (msg.kind === 'evict') { await hubApi.evictUser(msg.userId, { remote: true }); await revalidateAll(); }
      else if (msg.kind === 'refresh') await hubApi.refreshUser(msg.userId, { remote: true });
    },
    // Ban / suspend: free the seat and cut voice now instead of after the reconnect grace period.
    async evictUser(userId, { remote = false } = {}) {
      if (!remote) tellOtherInstances('evict', userId);
      for (const [uid, pid] of [...userRoom]) {
        if (String(uid) !== String(userId)) continue;
        try { await removeUser(await rooms.load(pid), uid, 'banned'); } catch (e) { pkLog(e); }
      }
    },
    async handleVoiceWebhook(event) {
      const roomName = String(event && event.room && event.room.name || '');
      const pid = roomName.startsWith('room-') ? roomName.slice(5) : '';
      if (!/^\d{1,12}$/.test(pid) || !['participant_joined', 'participant_left', 'track_published', 'track_unpublished'].includes(event.event)) return false;
      const participant = event.participant || {};
      const userId = String(participant.identity || '');
      if (!/^\d{1,12}$/.test(userId)) return false;
      // A token issued while seated stays valid until it expires, so re-check the seat whenever somebody starts publishing.
      if (event.event === 'track_published' && voice && voice.setPublish) {
        try {
          const room = await rooms.load(pid);
          const seat = (await store.getSeats(room.id)).find((x) => x.user_public_id === userId);
          const user = await findUserByPublicId(userId);
          if (!user || user.banned) await voice.removeParticipant(pid, userId);
          else if (!seat || seat.muted || isGloballyMuted(user)) await voice.setPublish(pid, userId, false);
        } catch (e) { pkLog(e); }
      }
      if (event.event === 'participant_left') {
        speakerCache.delete(pid);
        emitRoom(pid, 'voice:speaking', { userId, speaking: false });
      }
      emitRoom(pid, 'voice:participant-event', { event: event.event, userId });
      return true;
    },
    onlineCount: (pid) => (presence.get(pid) || new Map()).size,
    onlineCounts: () => Object.fromEntries([...presence.entries()].map(([k, v]) => [k, v.size])),
    async adminCloseRoom(pid) {
      const room = await rooms.load(pid);
      await rooms.closeRoom({ id: 0, role: 'admin' }, pid);
      emitRoom(room.public_id, 'room:closed', { roomId: room.public_id });
      media.drop(room.public_id); roomCache.delete(room.public_id);
      pks.delete(room.public_id); pkRoomIds.delete(room.public_id); pkBusy.delete(room.public_id);
      if (pkTimers.has(room.public_id)) { timers.clearTimeout(pkTimers.get(room.public_id)); pkTimers.delete(room.public_id); }
      for (const uid of [...(presence.get(room.public_id) || new Map()).keys()]) await removeUser(room, uid, 'closed');
      return true;
    },
    // Tell every device of one user to re-read the server balance (admin wallet adjustments).
    // Followers / following changed: tell the person's own devices and anyone currently looking at their profile.
    pushFollow(internalId, publicId) { if (ioRef) ioRef.to('u:' + internalId).to('pf:' + publicId).emit('follow:changed', { userId: publicId }); },
    async pushFollowTo(publicId) { const u = await findUserByPublicId(publicId); if (u) this.pushFollow(u.id, u.public_id); },
    pushWallet(userId) { if (ioRef) ioRef.to('u:' + userId).emit('wallet:changed', {}); },
    // A blocked B: B leaves every room A owns right now (the join check keeps B out afterwards).
    async evictFromOwnedRooms(ownerId, targetId) {
      for (const [pid, members] of [...presence.entries()]) {
        if (!members.has(targetId)) continue;
        const rc = roomCache.get(pid), room = rc && rc.room;
        if (!room || Number(room.owner_id) !== Number(ownerId)) continue;
        const e = entry(pid, targetId);
        if (e) for (const sid of e.sockets) { const sk = sockets.get(sid); if (sk) sk.emit('room:kicked', { roomId: pid, blocked: true }); }
        await removeUser(room, targetId, 'blocked');
      }
    },
    // The gift catalog changed (admin published / edited / disabled / deleted a gift): every open app re-reads it.
    broadcastGifts() { if (ioRef) ioRef.emit('gifts:changed', {}); },
    // A user's profile changed (DP upload, DP ban/unban): replace ONLY that user's card in the room they are in. Returns false if they are in no room.
    async userUpdated(userId, change = null) {
      const pid = userRoom.get(userId); const e = pid && entry(pid, userId);
      // A SIP tier went UP (new recharge target reached): the person gets the celebration even outside a room; the room gets it below, after the fresh card.
      const up = !!(change && ['upgraded', 'activated', 'renewed'].includes(change.action) && Number(change.level) > Number(change.previousLevel || 0));
      if (!e) { if (up && ioRef) ioRef.to('u:' + userId).emit('sip:levelup', { level: Number(change.level), previousLevel: Number(change.previousLevel || 0) }); return false; }
      const fresh = await findUserByPublicId(e.user.public_id); if (!fresh) return false;
      e.user = fresh; for (const sid of e.sockets) { const sk = sockets.get(sid); if (sk && sk.data) sk.data.user = fresh; }
      const room = await rooms.load(pid).catch(() => null); if (!room) return false;
      roomCache.delete(pid);
      if (!fresh.hide_online_status) emitRoom(pid, 'member:updated', { user: Object.assign(card(fresh), { role: e.role || 'member' }) });
      const seat = (await store.getSeats(room.id)).find((s) => s.user_id === userId);
      if (seat) await pushSeat(room, seat.seat_index);
      if (room.owner_id === userId) emitRoom(pid, 'room:updated', roomDto(room));   // owner DP changed: refresh the host card, never the room cover
      if (up) emitRoom(pid, 'sip:levelup', { user: Object.assign(card(fresh), { role: e.role || 'member' }), level: Number(change.level), previousLevel: Number(change.previousLevel || 0) });
      return true;
    },
    // Room settings (cover photo, name, ...) changed through the REST upload: push the saved room to everybody inside.
    async roomUpdated(publicId) {
      roomCache.delete(publicId);
      const room = await rooms.load(publicId).catch(() => null); if (!room) return false;
      emitRoom(publicId, 'room:updated', roomDto(room)); return true;
    },
    // The account row changed (global mute / unmute): every live socket of that user gets the fresh row, so chat + voice rules apply at once
    // WITHOUT ending the session. Returns how many sockets were refreshed.
    async refreshUser(userId, { remote = false } = {}) {
      if (!remote) tellOtherInstances('refresh', userId);
      const want = String(userId); let n = 0; const rooms_ = new Set();
      for (const sk of [...sockets.values()]) {
        if (!sk.data || !sk.data.user || String(sk.data.user.id) !== want) continue;
        const fresh = await findUserByPublicId(sk.data.user.public_id); if (!fresh) continue;
        sk.data.user = fresh; n++;
        const pid = sk.data.roomId; const e = pid && entry(pid, fresh.id);
        if (e) { e.user = fresh; rooms_.add(pid); }
      }
      for (const pid of rooms_) {
        const room = await rooms.load(pid).catch(() => null); if (!room) continue;
        const seat = (await store.getSeats(room.id)).find((x) => String(x.user_id) === want);
        if (seat) setPublish(room, seat.user_public_id, !seat.muted);   // setPublish also applies the (fresh) global-mute state
        rosterChanged(pid);
      }
      if (n) { const u0 = [...sockets.values()].map((x) => x.data && x.data.user).find((x) => x && String(x.id) === want); if (u0) emitPresence(u0); }
      return n;
    },
    presenceOf,
    // Follow / unfollow: the actor's live sockets start / stop receiving that person's presence at once (works across instances with the Redis adapter).
    followChanged(actorId, targetPublicId, on) {
      const pid = String(targetPublicId || ''); if (!/^\d{1,12}$/.test(pid)) return;
      if (ioRef && typeof ioRef.in === 'function') { try { ioRef.in('u:' + actorId)[on ? 'socketsJoin' : 'socketsLeave']('fu:' + pid); return; } catch (_) { /* fall back below */ } }
      for (const sk of sockets.values()) if (sk.data && sk.data.user && String(sk.data.user.id) === String(actorId)) { if (on) sk.join('fu:' + pid); else sk.leave('fu:' + pid); }
    },
    _onlineUsers: () => conns.size,
    _sweepLimiters: sweepLimiters, _limiterCount: () => chatLimiters.size + voiceLimiters.size + eventLimiters.size,
    isPresent: (pid, userId) => !!entry(pid, userId),
    seatHolder: async (room, userId) => (await seatsOf(room)).find((s) => s.user && s.user.id === userId) || null,
    _handlers: handlers
  };
  return hubApi;
}
module.exports = { createHub, key, seatDto, msgDto, roomDto };
