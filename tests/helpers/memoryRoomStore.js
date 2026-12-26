'use strict';
// In-memory room store mirroring pgRoomStore semantics, used for unit tests only.
function createMemoryRoomStore(users) {
  const rooms = []; const seats = new Map(); const admins = new Set(); const bans = new Set(); const chatBans = new Set(); const tempKicks = new Map(); const msgs = [];
  let rid = 1, mid = 1;
  const u = (id) => users.find((x) => x.id === id);
  const S = (roomId) => { if (!seats.has(roomId)) seats.set(roomId, Array.from({ length: 9 }, (_, i) => ({ seat_index: i, locked: i > 0 && i < 8, muted: false, user_id: null }))); return seats.get(roomId); };
  const withOwner = (r) => r && ({ ...r, owner_public_id: u(r.owner_id).public_id, owner_name: u(r.owner_id).display_name, owner_photo: u(r.owner_id).photo_url || null });
  return {
    _rooms: rooms,
    async findByPublicId(id) { return withOwner(rooms.find((r) => r.public_id === id)) || null; },
    async findOpenByOwner(ownerId) { return withOwner(rooms.find((r) => r.owner_id === ownerId && !r.closed_at)) || null; },
    async createRoom({ ownerId, publicId, name, announcement }) {
      if (rooms.some((r) => r.owner_id === ownerId && !r.closed_at)) { const e = new Error('c'); e.code = 'conflict'; e.field = 'owner'; throw e; }
      const old = rooms.filter((r) => r.owner_id === ownerId && r.closed_at).sort((a,b) => b.id-a.id)[0];
      if (old) {
        if (rooms.some((r) => r.public_id === publicId && r.id !== old.id)) { const e = new Error('c'); e.code = 'conflict'; e.field = 'public_id'; throw e; }
        Object.assign(old, { public_id: publicId, name, announcement, closed_at: null });
        S(old.id).forEach((seat) => { seat.user_id = null; seat.locked = seat.seat_index > 0 && seat.seat_index < 8; seat.muted = false; });
        return withOwner(old);
      }
      if (rooms.some((r) => r.public_id === publicId)) { const e = new Error('c'); e.code = 'conflict'; e.field = 'public_id'; throw e; }
      const r = { id: rid++, public_id: publicId, owner_id: ownerId, name, announcement, photo_url: null, badge: '18', theme: 'castle', closed_at: null };
      rooms.push(r); S(r.id); return withOwner(r);
    },
    async updateRoom(id, patch) { const r = rooms.find((x) => x.id === id); Object.assign(r, patch); return withOwner(r); },
    async closeRoom(id) { rooms.find((x) => x.id === id).closed_at = new Date(); S(id).forEach((s) => { s.user_id = null; }); },
    async listRooms() { return rooms.filter((r) => !r.closed_at).map((r) => ({ ...withOwner(r), seated: S(r.id).filter((s) => s.user_id).length })); },
    async getSeats(roomId) { return S(roomId).map((s) => { const x = s.user_id ? u(s.user_id) : null; return { ...s, user_public_id: x && x.public_id, display_name: x && x.display_name, photo_url: x && x.photo_url, level: x && x.level }; }); },
    async takeSeat(roomId, index, userId, canUseLocked) {
      const ss = S(roomId); const t = ss[index]; const prev = ss.find((s) => s.user_id === userId);
      if (t.user_id) return 'taken'; if (t.locked && !canUseLocked) return 'locked';
      if (prev) prev.user_id = null; t.user_id = userId; return true;
    },
    async leaveSeat(roomId, userId) { const s = S(roomId).find((x) => x.user_id === userId); if (!s) return null; s.user_id = null; return s.seat_index; },
    async setSeatLocked(roomId, index, locked) { const s = S(roomId)[index]; const prev = s.user_id; s.locked = locked; if (locked) s.user_id = null; return locked && prev ? prev : null; },
    async setSeatMuted(roomId, index, muted) { S(roomId)[index].muted = muted; },
    async clearSeat(roomId, index) { const s = S(roomId)[index]; const p = s.user_id; s.user_id = null; return p; },
    async isRoomAdmin(roomId, userId) { return admins.has(roomId + ':' + userId); },
    async countAdmins(roomId) { return [...admins].filter((k) => k.startsWith(roomId + ':')).length; },
    async setRoomAdmin(roomId, userId, on) { const k = roomId + ':' + userId; on ? admins.add(k) : admins.delete(k); },
    async banUser(roomId, userId) { bans.add(roomId + ':' + userId); },
    async isBanned(roomId, userId) { return bans.has(roomId + ':' + userId); },
    async unbanUser(roomId, userId) { bans.delete(roomId + ':' + userId); },
    async tempKick(roomId, userId, by, until) { tempKicks.set(roomId + ':' + userId, until); },
    async isTempKicked(roomId, userId) { const k=roomId+':'+userId, v=tempKicks.get(k); if(v && v>Date.now()) return v; if(v) tempKicks.delete(k); return null; },
    async clearTempKick(roomId, userId) { tempKicks.delete(roomId + ':' + userId); },
    async setRoomLock(roomId, enabled, pinHash) { const r=rooms.find(x=>x.id===roomId); r.room_lock_enabled=enabled; r.is_locked=enabled; r.room_pin_hash=pinHash; },
    async setChatBan(roomId, userId, on) { if (on) chatBans.add(roomId + ':' + userId); else chatBans.delete(roomId + ':' + userId); },
    async isChatBanned(roomId, userId) { return chatBans.has(roomId + ':' + userId); },
    async insertMessage(roomId, senderId, body) { const x = u(senderId); const m = { id: mid++, room_id: roomId, body, created_at: new Date(), sender_public_id: x.public_id, display_name: x.display_name, photo_url: x.photo_url, level: x.level }; msgs.push(m); return m; },
    async listMessages(roomId, beforeId, limit) { return msgs.filter((m) => m.room_id === roomId && (!beforeId || m.id < beforeId)).slice(-limit); }
  };
}
module.exports = { createMemoryRoomStore };
