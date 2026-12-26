'use strict';
// Room business rules + permissions. Persistence via injected `store`.
const crypto = require('crypto');
const v = require('../auth/validate');

class RoomError extends Error { constructor(code, message, status = 400, extra = {}) { super(message); this.code = code; this.status = status; Object.assign(this, extra); } }

// Seats 0-7 are the numbered mic seats (No.1-No.8). Seat 8 is the owner's top seat ("throne", the big avatar above the grid).
// Because it is a real seat, the owner is on exactly ONE seat at a time: taking a numbered seat frees the throne and vice versa.
const SEATS = 9;
const THRONE = 8;
// Same keys as the client's THEMES list (public/index.html), plus the older ones.
const THEMES = new Set(['voxliva', 'moon', 'crown', 'dragon', 'crystal', 'phoenix', 'pink', 'swan', 'party']);
const svip = require('../sip/privileges');
const svipCheck = (user) => { if (!svip.allowed(user, 'roomPhotoTheme')) throw svip.locked('roomPhotoTheme'); };
const ROOM_PHOTO = /^\/uploads\/[0-9a-f]{32}\.(jpg|png|webp|gif)$/;
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);

function createRoomService({ store, requirePhotoTheme = svipCheck }) {
  async function load(publicId) {
    const room = await store.findByPublicId(String(publicId));
    if (!room || room.closed_at) throw new RoomError('room_not_found', 'Room not found', 404);
    return room;
  }
  async function roleOf(room, user) {
    if (room.owner_id === user.id) return 'owner';
    if (typeof store.isGodOfPower === 'function' && await store.isGodOfPower(user.id)) return 'god';
    if (user.role === 'admin' || (await store.isRoomAdmin(room.id, user.id))) return 'admin';
    return 'member';
  }
  const mod = (r) => r === 'owner' || r === 'admin' || r === 'god';
  async function needMod(room, user) { const r = await roleOf(room, user); if (!mod(r)) throw new RoomError('forbidden', 'Not allowed', 403); return r; }
  // The room owner can never be removed/muted/locked out by anybody else, wherever they sit (owner power never moves to an admin).
  async function guardOwnerSeat(user, room, index) {
    if (user.id === room.owner_id) return;
    if (typeof store.isGodOfPower === 'function' && await store.isGodOfPower(user.id)) return;
    const occ = (await store.getSeats(room.id)).find((x) => x.seat_index === index);
    if (occ && occ.user_id === room.owner_id) throw new RoomError('forbidden', 'The room owner cannot be moderated', 403);
    if (occ && typeof store.isGodOfPower === 'function' && await store.isGodOfPower(occ.user_id)) throw new RoomError('god_protected', 'God of Power is protected from seat removal', 403);
  }
  function idx(i) { const n = Number(i); if (!Number.isInteger(n) || n < 0 || n >= SEATS) throw new RoomError('bad_seat', 'Invalid seat', 400); return n; }

  return {
    SEATS, THRONE, load, roleOf,

    async createRoom(user, body) {
      const name = clean(body.name, 30);
      if (name.length < 1) throw new v.ValidationError('name', 'Room name required (1-30 chars)');
      const existing = await store.findOpenByOwner(user.id);
      if (existing) throw new RoomError('room_exists', 'You already have an open room', 409, { roomId: existing.public_id });
      const ownerPublicId = String(user.public_id || user.publicId || '');
      if (!/^\d{1,20}$/.test(ownerPublicId)) throw new RoomError('invalid_owner_id', 'Owner user ID is unavailable', 409);
      try {
        return { room: await store.createRoom({ ownerId: user.id, publicId: ownerPublicId, name, announcement: clean(body.announcement, 200) }) };
      } catch (e) {
        if (e.code === 'conflict' && e.field === 'owner') { const again = await store.findOpenByOwner(user.id); throw new RoomError('room_exists', 'You already have an open room', 409, again ? { roomId: again.public_id } : {}); }
        if (e.code === 'conflict' && e.field === 'public_id') throw new RoomError('room_id_conflict', 'This user ID is already used by another room. Contact support.', 409);
        throw e;
      }
    },

    async listRooms(q) { return store.listRooms({ limit: Math.min(Math.max(parseInt(q.limit, 10) || 30, 1), 50), offset: Math.min(Math.max(parseInt(q.offset, 10) || 0, 0), 1000) }); },

    async snapshot(publicId) {
      const room = await load(publicId);
      return { room, seats: await store.getSeats(room.id) };
    },

    async setRoomLock(user, publicId, enabled, pin) {
      const room = await load(publicId);
      if (room.owner_id !== user.id && !(typeof store.isGodOfPower === 'function' && await store.isGodOfPower(user.id))) throw new RoomError('forbidden', 'Only the room owner or God of Power can change the room lock', 403);
      if (enabled) {
        const code = String(pin == null ? '' : pin);
        if (!/^\d{4}$/.test(code)) throw new RoomError('bad_room_pin', 'Room PIN must be exactly 4 digits');
        const salt = crypto.randomBytes(16);
        const hash = crypto.scryptSync(code, salt, 32);
        await store.setRoomLock(room.id, true, salt.toString('hex') + ':' + hash.toString('hex'));
      } else { await store.setRoomLock(room.id, false, null); }
      return { locked: !!enabled };
    },
    async canEnter(user, room, pin) {
      if (room.owner_id === user.id) return true;
      if (typeof store.isGodOfPower === 'function' && await store.isGodOfPower(user.id)) return true;
      if (await store.isBanned(room.id, user.id)) throw new RoomError('room_blocked', 'You are blocked from this room', 403);
      // The owner blocked this person (profile / chat block): they stay out of every room of that owner until unblocked.
      if (typeof store.isBlockedByOwner === 'function' && await store.isBlockedByOwner(room.owner_id, user.id)) throw new RoomError('room_blocked', 'You are blocked from this room', 403);
      const kickedUntil = await store.isTempKicked(room.id, user.id);
      if (kickedUntil) throw new RoomError('room_kicked', 'You were kicked. Try again after ' + new Date(kickedUntil).toISOString(), 403, { kickedUntil });
      if (room.room_lock_enabled || room.is_locked) {
        const raw = String(room.room_pin_hash || '');
        const parts = raw.split(':');
        const code = String(pin == null ? '' : pin);
        if (!/^\d{4}$/.test(code) || parts.length !== 2) throw new RoomError('room_locked', 'This room is locked. Enter the 4-digit PIN.', 403);
        try { const salt=Buffer.from(parts[0],'hex'), expected=Buffer.from(parts[1],'hex'), actual=crypto.scryptSync(code,salt,32); if (expected.length!==actual.length || !crypto.timingSafeEqual(expected,actual)) throw new Error('bad pin'); } catch (_) { throw new RoomError('room_locked', 'Incorrect room PIN', 403); }
      }
      return true;
    },

    requirePhotoTheme: async (user) => requirePhotoTheme(user),

    async updateRoom(user, publicId, body) {
      const room = await load(publicId); await needMod(room, user);
      const patch = {};
      if (body.name !== undefined) { patch.name = clean(body.name, 30); if (!patch.name) throw new v.ValidationError('name', 'Room name required'); }
      if (body.announcement !== undefined) patch.announcement = clean(body.announcement, 200);
      if (body.badge !== undefined) {
        // A short preset (emoji / '18') or an uploaded picture badge (/uploads/<hex>.jpg|png|webp|gif saved by the image route).
        patch.badge = ROOM_PHOTO.test(String(body.badge)) ? String(body.badge) : clean(body.badge, 4);
        if (!patch.badge) throw new v.ValidationError('badge', 'Badge required');
      }
      if (body.theme !== undefined) {
        // A preset theme key, or the owner's own wallpaper picture stored on the server (survives leaving / rejoining / restarts).
        if (!THEMES.has(body.theme) && !ROOM_PHOTO.test(String(body.theme))) throw new v.ValidationError('theme', 'Unknown theme');
        if (THEMES.has(body.theme) && typeof store.isThemeBanned === 'function' && await store.isThemeBanned(body.theme)) throw new RoomError('theme_banned', 'This room theme is blocked by platform moderation', 403);
        // Your own picture as the room theme is for SVIP members; the built-in pictures are for everyone.
        if (!THEMES.has(body.theme) && body.theme !== room.theme) await requirePhotoTheme(user);
        patch.theme = body.theme;
      }
      for (const [field, col] of [['chatWho', 'chat_who'], ['micWho', 'mic_who']]) {
        if (body[field] === undefined) continue;
        if (room.owner_id !== user.id) throw new RoomError('forbidden', 'Only the room owner can change this', 403);
        if (body[field] !== 'anyone' && body[field] !== 'admins') throw new v.ValidationError(field, 'Must be anyone or admins');
        patch[col] = body[field];
      }
      if (body.photoUrl !== undefined) {
        if (body.photoUrl !== null && !ROOM_PHOTO.test(String(body.photoUrl))) throw new v.ValidationError('photoUrl', 'Invalid room photo');
        patch.photo_url = body.photoUrl;
      }
      if (!Object.keys(patch).length) throw new v.ValidationError('body', 'Nothing to update');
      return { room: await store.updateRoom(room.id, patch) };
    },

    async closeRoom(user, publicId) {
      const room = await load(publicId);
      const role = await roleOf(room, user);
      // Closing a room is an OWNER power: room admins cannot do it (site admins can, for platform moderation).
      if (role !== 'owner' && role !== 'god' && user.role !== 'admin') throw new RoomError('forbidden', 'Only the room owner or God of Power can close the room', 403);
      await store.closeRoom(room.id); return { closed: true, room };
    },

    async takeSeat(user, room, i) {
      const index = idx(i); const role = await roleOf(room, user);
      // The top seat belongs to the room owner only (room admins and site admins cannot occupy it).
      if (index === THRONE && role !== 'owner' && role !== 'god') throw new RoomError('owner_seat_only', 'Only the room owner or God of Power can sit in the owner seat', 403);
      if (room.mic_who === 'admins' && !mod(role)) throw new RoomError('mic_admins_only', 'Only the owner and admins can take the mic in this room', 403);
      const r = await store.takeSeat(room.id, index, user.id, mod(role));
      if (r !== true) throw new RoomError(r === 'locked' ? 'seat_locked' : 'seat_taken', r === 'locked' ? 'Seat is locked' : 'Seat is taken', 409);
      return { index };
    },
    async leaveSeat(user, room) { return { index: await store.leaveSeat(room.id, user.id) }; },

    async setSeatLocked(user, room, i, locked) {
      await needMod(room, user); const index = idx(i);
      if (index === THRONE) throw new RoomError('owner_seat_only', 'The owner seat cannot be locked', 400);
      await guardOwnerSeat(user, room, index);
      const kicked = await store.setSeatLocked(room.id, index, !!locked); // locking kicks occupant
      return { index, locked: !!locked, kickedUserId: kicked };
    },
    async setSeatMuted(user, room, i, muted) { await needMod(room, user); const index = idx(i); if (index === THRONE) throw new RoomError('owner_seat_only', 'The owner seat cannot be muted by others', 403); await guardOwnerSeat(user, room, index); await store.setSeatMuted(room.id, index, !!muted); return { index, muted: !!muted }; },
    async kickFromSeat(user, room, i) {
      await needMod(room, user); const index = idx(i);
      if (index === THRONE) throw new RoomError('owner_seat_only', 'The owner seat cannot be removed', 403);
      await guardOwnerSeat(user, room, index);
      const uid = await store.clearSeat(room.id, index);
      return { index, kickedUserId: uid };
    },

    async kickUser(actor, room, targetUserId) {
      const ar = await needMod(room, actor);
      if (targetUserId === actor.id) throw new RoomError('forbidden', 'Cannot kick yourself', 403);
      const actorRole = await roleOf(room, actor);
      const targetIsGod = typeof store.isGodOfPower === 'function' && await store.isGodOfPower(targetUserId);
      if (targetUserId === room.owner_id && actorRole !== 'god') throw new RoomError('forbidden', 'Only God of Power can kick the room owner', 403);
      if (targetIsGod && actorRole !== 'god') throw new RoomError('god_protected', 'God of Power is protected from kick actions', 403);
      if (ar !== 'owner' && ar !== 'god' && (await store.isRoomAdmin(room.id, targetUserId))) throw new RoomError('forbidden', 'Only owner or God of Power can kick admins', 403);
      const until = new Date(Date.now() + 60 * 60 * 1000);
      await store.tempKick(room.id, targetUserId, actor.id, until);
      await store.leaveSeat(room.id, targetUserId);
      return { kicked: true, kickedUntil: until.toISOString() };
    },
    async unblockUser(actor, room, targetUserId) { await needMod(room, actor); if (room.owner_id === targetUserId) throw new RoomError('forbidden', 'Cannot unblock owner', 403); await store.unbanUser(room.id, targetUserId); return { unblocked: true }; },
    async banUser(actor, room, targetUserId) {
      const ar = await needMod(room, actor);
      if (targetUserId === room.owner_id) throw new RoomError('forbidden', 'Cannot ban the owner', 403);
      if (ar !== 'owner' && ar !== 'god' && (await store.isRoomAdmin(room.id, targetUserId))) throw new RoomError('forbidden', 'Only owner or God of Power can ban admins', 403);
      await store.banUser(room.id, targetUserId, actor.id); await store.leaveSeat(room.id, targetUserId); return { banned: true };
    },
    async moderationLists(actor, room) { await needMod(room, actor); return store.moderationLists(room.id); },
    async isBanned(room, userId) { return store.isBanned(room.id, userId); },
    // Chat ban: moderators only (owner / room admin / site admin); the owner can never be chat-banned and only the owner can chat-ban an admin.
    async setChatBan(actor, room, targetUserId, on) {
      const ar = await needMod(room, actor);
      if (targetUserId === room.owner_id) throw new RoomError('forbidden', 'Cannot chat-ban the owner', 403);
      if (targetUserId === actor.id) throw new RoomError('bad_target', 'You cannot chat-ban yourself', 400);
      if (ar !== 'owner' && actor.role !== 'admin' && (await store.isRoomAdmin(room.id, targetUserId))) throw new RoomError('forbidden', 'Only owner can chat-ban admins', 403);
      await store.setChatBan(room.id, targetUserId, !!on, actor.id); return { chatBanned: !!on };
    },
    async isChatBanned(room, userId) { return store.isChatBanned(room.id, userId); },
    async setAdmin(owner, room, targetUserId, on) {
      if (room.owner_id !== owner.id && !(typeof store.isGodOfPower === 'function' && await store.isGodOfPower(owner.id))) throw new RoomError('forbidden', 'Only the owner or God of Power can manage admins', 403);
      if (targetUserId === owner.id) throw new RoomError('bad_target', 'Owner is already owner');
      const alreadyAdmin = await store.isRoomAdmin(room.id, targetUserId);
      if (on && !alreadyAdmin && (await store.countAdmins(room.id)) >= 10) throw new RoomError('too_many_admins', 'Max 10 admins', 400);
      await store.setRoomAdmin(room.id, targetUserId, !!on); return { admin: !!on };
    },

    async postMessage(user, room, text) {
      const body = clean(text, 300);
      if (!body) throw new v.ValidationError('text', 'Message is empty');
      if (await store.isChatBanned(room.id, user.id)) throw new RoomError('chat_banned', 'You are banned from chatting in this room', 403);
      if (room.chat_who === 'admins' && !mod(await roleOf(room, user))) throw new RoomError('chat_admins_only', 'Only the owner and admins can chat in this room', 403);
      return { message: await store.insertMessage(room.id, user.id, body) };
    },
    async history(room, { beforeId = null, limit = 50 } = {}) { return store.listMessages(room.id, beforeId, Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100)); }
  };
}
module.exports = { createRoomService, RoomError, SEATS, THRONE };
