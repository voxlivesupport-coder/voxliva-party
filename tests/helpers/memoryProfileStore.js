'use strict';
// In-memory profile store (tests only). Shares the users array with the auth memory store.
function createMemoryProfileStore(base, now = Date.now) {
  const follows = [], visits = [], rooms = [], roomFollows = [];
  const conflict = (field) => { const e = new Error('conflict'); e.code = 'conflict'; e.field = field; return e; };
  const like = (s, prefix) => String(s || '').toLowerCase().startsWith(prefix.replace(/\\(.)/g, '$1').replace(/%$/, ''));
  return {
    _follows: follows, _visits: visits, _rooms: rooms,
    findByPublicId: base.findByPublicId,
    async updateProfile(id, patch) {
      const u = base._users.find((x) => x.id === id);
      if (patch.username && base._users.some((x) => x.id !== id && x.username === patch.username)) throw conflict('username');
      Object.assign(u, patch); return u;
    },
    async getCounts(id) { return { followers: follows.filter((f) => f.b === id).length, following: follows.filter((f) => f.a === id).length, visitors: new Set(visits.filter((x) => x.to === id).map((x) => x.from)).size }; },
    async followingAmong(viewer, ids) { return new Set(follows.filter((f) => f.a === viewer && ids.includes(f.b)).map((f) => String(f.b))); },
    async isFollowing(a, b) { return follows.some((f) => f.a === a && f.b === b); },
    async follow(a, b) { if (follows.some((f) => f.a === a && f.b === b)) return false; follows.push({ a, b, t: now() }); return true; },
    async unfollow(a, b) { const i = follows.findIndex((f) => f.a === a && f.b === b); if (i < 0) return false; follows.splice(i, 1); return true; },
    async listFollowing(id, l, o) { return follows.filter((f) => f.a === id).slice(o, o + l).map((f) => base._users.find((u) => u.id === f.b)).filter((u) => !u.banned); },
    async listFollowers(id, l, o) { return follows.filter((f) => f.b === id).slice(o, o + l).map((f) => base._users.find((u) => u.id === f.a)).filter((u) => !u.banned); },
    async listVisitors(id, l, o) { return visits.filter((x) => x.to === id).slice(o, o + l).map((x) => ({ user: base._users.find((u) => u.id === x.from), visited_at: new Date(x.t) })); },
    async recordVisit(from, to) { if (!visits.some((x) => x.from === from && x.to === to && now() - x.t < 3600000)) visits.push({ from, to, t: now() }); },
    async searchUsers({ exactId, prefix, limit }) { return base._users.filter((u) => u.public_id === exactId || like(u.username, prefix) || like(u.display_name, prefix)).slice(0, limit); },
    _roomFollows: roomFollows,
    async findRoomByPublicId(pid) { return rooms.find((r) => r.public_id === pid) || null; },
    async followRoom(u, r) { if (roomFollows.some((f) => f.u === u && f.r === r)) return false; roomFollows.push({ u, r, t: now() }); return true; },
    async unfollowRoom(u, r) { const i = roomFollows.findIndex((f) => f.u === u && f.r === r); if (i < 0) return false; roomFollows.splice(i, 1); return true; },
    async listFollowedRooms(u, l, o) { return roomFollows.filter((f) => f.u === u).slice(o, o + l).map((f) => rooms.find((r) => r.id === f.r)).filter((r) => r && !r.closed_at); },
    async searchRooms({ exactId, prefix, limit }) { return rooms.filter((r) => !r.closed_at && (r.public_id === exactId || r.owner_public_id === exactId || like(r.name, prefix))).slice(0, limit); }
  };
}
module.exports = { createMemoryProfileStore };
