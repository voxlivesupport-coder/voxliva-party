'use strict';
// Shared room video state (YouTube). The room owner/admins control it; the SERVER keeps one copy per room and pushes it to everybody,
// so all listeners see/hear the same video. Pure module (no I/O) so it is unit-testable.
const ID = /^[A-Za-z0-9_-]{10,64}$/;
const MAX_LIST = 50;
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').slice(0, n);

function emptyState() { return { on: false, list: [], cur: -1, loop: false, playing: false, startedAt: 0, rev: 0 }; }

// Validates a state sent by a moderator. Anything unexpected is dropped; thumbnails are rebuilt from the id (never trusted).
function sanitize(input) {
  const s = input && typeof input === 'object' ? input : {};
  const list = (Array.isArray(s.list) ? s.list : []).slice(0, MAX_LIST).map((v) => {
    if (!v || typeof v !== 'object' || (v.t !== 'v' && v.t !== 'pl') || !ID.test(String(v.id || ''))) return null;
    return { t: v.t, id: String(v.id), title: clip(v.title, 120) || (v.t === 'pl' ? 'YouTube playlist' : 'YouTube video'), thumb: v.t === 'v' ? 'https://img.youtube.com/vi/' + v.id + '/mqdefault.jpg' : '' };
  }).filter(Boolean);
  let cur = Number.isInteger(s.cur) ? s.cur : -1; if (cur < 0 || cur >= list.length) cur = -1;
  return { on: !!s.on, list, cur, loop: !!s.loop };
}

function createRoomMedia({ now = Date.now } = {}) {
  const rooms = new Map(); // publicRoomId -> state
  const get = (pid) => { if (!rooms.has(pid)) rooms.set(pid, emptyState()); return rooms.get(pid); };
  const view = (st) => ({ on: st.on, list: st.list.map((x) => ({ ...x })), cur: st.cur, loop: st.loop, playing: st.playing, startedAt: st.startedAt, rev: st.rev, serverNow: now() });
  return {
    snapshot: (pid) => view(get(pid)),
    // Replace the state with a moderator's new one. `startedAt` restarts whenever the playing item (or loop flag) changes,
    // so a late joiner can start at the right second instead of at 0:00.
    set(pid, input) {
      const prev = get(pid), nx = sanitize(input);
      const itemOf = (st) => (st.cur >= 0 && st.list[st.cur] ? st.list[st.cur].t + st.list[st.cur].id : '');
      const changed = itemOf(prev) !== itemOf(nx) || prev.on !== nx.on || prev.loop !== nx.loop;
      const st = { ...nx, playing: nx.on && nx.cur >= 0, startedAt: changed ? now() : prev.startedAt, rev: prev.rev + 1 };
      if (!st.playing) st.startedAt = 0;
      rooms.set(pid, st); return view(st);
    },
    drop(pid) { rooms.delete(pid); },
    _sanitize: sanitize
  };
}
module.exports = { createRoomMedia, sanitize, MAX_LIST };
