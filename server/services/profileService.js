'use strict';
// Profile, search, follow, visitors. Persistence via injected `store`.
const v = require('../auth/validate');
const svip = require('../sip/privileges');
const { publicUser } = require('../auth/authService');

class ProfileError extends Error { constructor(code, message, status = 400, extra = {}) { super(message); this.code = code; this.status = status; Object.assign(this, extra); } }

const clampLimit = (n, d = 30) => Math.min(Math.max(parseInt(n, 10) || d, 1), 50);
const clampOffset = (n) => Math.min(Math.max(parseInt(n, 10) || 0, 0), 1000);
const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);
const { levelFields } = require('./level');
const card = (u) => ({ id: u.public_id, username: u.username, displayName: u.display_name, photoUrl: u.photo_url, country: u.country_code, ...levelFields(u) });

const roomCard = (r) => ({ id: r.public_id, name: r.name, photoUrl: r.photo_url, badge: r.badge, owner: r.owner_public_id ? { id: r.owner_public_id, displayName: r.owner_name, photoUrl: r.owner_photo } : null });

const SETTING_COLS = { hideVisitorRecords: 'hide_visitor_records', avoidDisturbing: 'avoid_disturbing', hideOnlineStatus: 'hide_online_status' };
const MEDAL_ID = /^[a-z]{1,8}\d{0,3}$/;
function parseMedals(raw) {
  let a = raw;
  if (typeof a === 'string') { try { a = JSON.parse(a); } catch (_) { a = []; } }
  return Array.isArray(a) ? a.filter((x) => typeof x === 'string' && MEDAL_ID.test(x)).slice(0, 10) : [];
}
function validateMedals(list) {
  if (!Array.isArray(list) || list.length > 10) throw new v.ValidationError('wornMedals', 'wornMedals must be an array of at most 10 ids');
  const seen = new Set();
  for (const id of list) {
    if (typeof id !== 'string' || !MEDAL_ID.test(id) || seen.has(id)) throw new v.ValidationError('wornMedals', 'Invalid or duplicate medal id');
    seen.add(id);
  }
  return list;
}
const settingsDto = (u) => ({ hideVisitorRecords: !!u.hide_visitor_records, avoidDisturbing: !!u.avoid_disturbing, hideOnlineStatus: !!u.hide_online_status, wornMedals: parseMedals(u.worn_medals) });

function createProfileService({ store }) {
  async function target(publicId) {
    if (!/^\d{8}$/.test(String(publicId))) throw new ProfileError('not_found', 'User not found', 404);
    const u = await store.findByPublicId(String(publicId));
    if (!u || u.banned) throw new ProfileError('not_found', 'User not found', 404);
    return u;
  }
  async function roomTarget(pid) {
    if (!/^\d{4,10}$/.test(String(pid))) throw new ProfileError('not_found', 'Room not found', 404);
    const r = await store.findRoomByPublicId(String(pid));
    if (!r || r.closed_at) throw new ProfileError('not_found', 'Room not found', 404);
    return r;
  }
  async function listOf(viewer, publicId, q, kind) {
    const t = await target(publicId);
    const rows = await (kind === 'followers' ? store.listFollowers : store.listFollowing)(t.id, clampLimit(q.limit), clampOffset(q.offset));
    const mine = await store.followingAmong(viewer.id, rows.map((r) => r.id));
    const counts = await store.getCounts(t.id);
    return { users: rows.map((r) => ({ ...card(r), bio: r.bio || '', isFollowing: mine.has(String(r.id)), isMe: String(r.id) === String(viewer.id) })), total: kind === 'followers' ? counts.followers : counts.following };
  }
  return {
    // opts.peek = read without recording a visit (live refreshes, list buttons, the small seat popup). Only opening the full profile counts as a visit.
    async getProfile(viewer, publicId, opts = {}) {
      const u = await target(publicId);
      const [counts, following, frame, frameEvents, tags, gifts, vehicle, sip] = await Promise.all([store.getCounts(u.id), viewer.id === u.id ? false : store.isFollowing(viewer.id, u.id), store.profileFrame ? store.profileFrame(u.public_id) : null, store.framePurchaseEvents ? store.framePurchaseEvents(u.id) : [], store.userTags ? store.userTags(u.id) : [], store.giftsReceived ? store.giftsReceived(u.id) : [], store.equippedVehicle ? store.equippedVehicle(u.id) : null, store.sipMembership ? store.sipMembership(u.id) : null]);
      if (viewer.id !== u.id && !viewer.hide_visitor_records && !opts.peek) await store.recordVisit(viewer.id, u.id);
      return { profile: { ...card(u), svip: Number(u.sip_level) || 0, m1: svip.hasM1(u), roomId: this.presenceOf && !u.hide_online_status ? this.presenceOf(u.id).roomId : null, tags: tags || [], sip: sip ? { level:Number(sip.level), tagName:sip.tag_name, color:sip.username_color, animationEnabled:!!sip.animation_enabled, badgeAsset:sip.badge_asset, expiresAt:sip.expires_at } : null, gender: u.gender || null, backgroundUrl: u.profile_bg_url || null, bio: u.bio, createdAt: u.created_at, followers: counts.followers, following: counts.following, isFollowing: !!following, isMe: viewer.id === u.id, medals: parseMedals(u.worn_medals), gifts: (gifts || []).map((x) => ({ giftId: x.giftId, name: x.name || x.giftId, thumbnailUrl: x.thumbnailUrl || null, quantity: Number(x.quantity) || 0 })), vehicle: vehicle ? { vehicleId: vehicle.vehicleId, name: vehicle.name, asset: vehicle.asset } : null, frame: frame ? { frameId: frame.frameId, asset: frame.asset || '/assets/golden_fire_swirl_frame.svga', kind: frame.kind || 'svga', fit: frame.fitSize == null ? undefined : { size: Number(frame.fitSize), cx: Number(frame.fitCx), cy: Number(frame.fitCy), native: Number(frame.nativePx) } } : null, frameEvents: frameEvents.map(e => ({ frameId:e.frameId, name: e.name || null, priceDiamonds:e.priceDiamonds, purchasedAt:e.purchasedAt, asset: e.asset || '/assets/golden_fire_swirl_frame.svga' })), visitors: counts.visitors } };   // the visitor COUNT is public (a real number from profile_visits); the visitor LIST stays private to the owner
    },

    // Customer service contact: a normal account chosen by the owner (SUPPORT_PUBLIC_ID). Does not record a profile visit.
    async supportContact(publicId) {
      if (!publicId || !/^\d{4,10}$/.test(String(publicId))) return { configured: false };
      const u = await store.findByPublicId(String(publicId));
      if (!u || u.banned) return { configured: false };
      return { configured: true, user: card(u) };
    },

    async updateMe(user, body) {
      const patch = {};
      if (body.displayName !== undefined) patch.display_name = v.displayName(body.displayName);
      if (body.username !== undefined) patch.username = v.username(body.username);
      if (body.country !== undefined) patch.country_code = v.country(body.country);
      if (body.birthday !== undefined && !user.birthday) patch.birthday = v.birthday(body.birthday);   // set once, 13+
      if (body.gender !== undefined) patch.gender = v.gender(body.gender);
      if (body.bio !== undefined) {
        const b = String(body.bio).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f<>]/g, '').replace(/\n{3,}/g, '\n\n').trim();   // keeps the user's line breaks
        if (b.length > 500) throw new v.ValidationError('bio', 'Bio must be at most 500 characters');
        patch.bio = b;
      }
      if (!Object.keys(patch).length) throw new v.ValidationError('body', 'Nothing to update');
      try { return { user: publicUser(await store.updateProfile(user.id, patch)) }; }
      catch (e) { if (e.code === 'conflict') throw new ProfileError('conflict', `${e.field} already in use`, 409, { field: e.field }); throw e; }
    },

    // Privacy toggles shown on the SVIP Settings screen. Enforced server-side (visits, DMs, room presence).
    // OWNER DECISION pending: the original UI labels these SVIP2/SVIP4 privileges but VoxLiva has no way to obtain SVIP, so they are available to everyone for now.
    async getSettings(user) { const u = await store.findByPublicId(user.public_id); return { settings: settingsDto(u) }; },
    // Throws unless the account holds the privilege. enforceSvip is switched on by app.js.
    async requireSvip(user, key) {
      if (!this.enforceSvip) return;
      if (!svip.allowed(await store.findByPublicId(user.public_id), key)) throw new ProfileError('svip_required', 'This feature needs ' + svip.label(key), 403);
    },
    async updateSettings(user, body) {
      for (const k of Object.keys(SETTING_COLS)) if (body && body[k] === true) await this.requireSvip(user, k);   // switching OFF is always allowed
      const patch = {};
      for (const [k, col] of Object.entries(SETTING_COLS)) {
        if (body && body[k] !== undefined) {
          if (typeof body[k] !== 'boolean') throw new v.ValidationError(k, `${k} must be true or false`);
          patch[col] = body[k];
        }
      }
      if (body && body.wornMedals !== undefined) patch.worn_medals = JSON.stringify(validateMedals(body.wornMedals));
      if (!Object.keys(patch).length) throw new v.ValidationError('body', 'Nothing to update');
      return { settings: settingsDto(await store.updateProfile(user.id, patch)) };
    },

    async follow(user, publicId) {
      const u = await target(publicId);
      if (u.id === user.id) throw new ProfileError('self_follow', 'Cannot follow yourself');
      return { following: true, created: await store.follow(user.id, u.id) };
    },
    async followRoom(user, roomPublicId) {
      const r = await roomTarget(roomPublicId);
      if (r.owner_id === user.id) throw new ProfileError('self_follow', 'Cannot follow your own room');
      return { following: true, created: await store.followRoom(user.id, r.id) };
    },
    async unfollowRoom(user, roomPublicId) {
      const r = await roomTarget(roomPublicId);
      return { following: false, removed: await store.unfollowRoom(user.id, r.id) };
    },
    async listFollowedRooms(user, { limit, offset } = {}) {
      return { rooms: (await store.listFollowedRooms(user.id, clampLimit(limit), clampOffset(offset))).map(roomCard) };
    },
    async unfollow(user, publicId) {
      const u = await target(publicId);
      return { following: false, removed: await store.unfollow(user.id, u.id) };
    },
    // Followers / Following of ANY user (a profile opened from a room seat or the ranking). Each row says whether the VIEWER follows that person,
    // so the list can draw "+ Follow" / "Following" correctly. Counts come from the database; nothing is invented.
    async followersOf(viewer, publicId, q = {}) { return listOf(viewer, publicId, q, 'followers'); },
    async followingOf(viewer, publicId, q = {}) { return listOf(viewer, publicId, q, 'following'); },
    async listFollowing(user, q) { return listOf(user, user.public_id, q, 'following'); },
    async listFollowers(user, q) { return listOf(user, user.public_id, q, 'followers'); },
    async listVisitors(user, q) {
      await this.requireSvip(user, 'viewVisitors');
      const rows = await store.listVisitors(user.id, clampLimit(q.limit), clampOffset(q.offset));
      return { visitors: await Promise.all(rows.map(async (r) => { const u = await store.findByPublicId(r.user.public_id); return { ...card(r.user), svip: Number(u && u.sip_level) || 0, m1: svip.hasM1(u), visitedAt: r.visited_at }; })) };
    },

    async search(viewer, { q, type }) {
      const text = String(q || '').trim().toLowerCase();
      if (text.length < 1 || text.length > 40) throw new v.ValidationError('q', 'Query must be 1-40 characters');
      const want = type === 'users' || type === 'rooms' ? [type] : ['users', 'rooms'];
      const out = {};
      if (want.includes('users')) out.users = (await store.searchUsers({ exactId: /^\d{1,12}$/.test(text) ? text : null, prefix: escapeLike(text) + '%', limit: 20 })).filter((u) => !u.banned).map(card);
      if (want.includes('rooms')) out.rooms = (await store.searchRooms({ exactId: /^\d{4,10}$/.test(text) ? text : null, prefix: escapeLike(text) + '%', limit: 20 })).map(roomCard);
      return out;
    }
  };
}
module.exports = { createProfileService, ProfileError, escapeLike };
