'use strict';
// Home tabs: Recent / Followed Rooms / Followed Users. Pure logic over an injected store + the hub's live presence (authoritative "online" and
// "which room is he in right now"). Nothing is invented: no row = no entry.
const clampLimit = (n, d = 50) => Math.min(Math.max(parseInt(n, 10) || d, 1), 50);
const clampOffset = (n) => Math.min(Math.max(parseInt(n, 10) || 0, 0), 1000);

function createHomeService({ store, hub }) {
  const counts = () => (hub && typeof hub.onlineCounts === 'function' ? hub.onlineCounts() : {});
  const roomItem = (r, online) => ({
    id: String(r.public_id), name: r.name, announcement: r.announcement || '', photoUrl: r.photo_url || null, badge: r.badge || null, locked: !!r.locked,
    owner: { id: String(r.owner_public_id), displayName: r.owner_name, photoUrl: r.owner_photo || null },
    online: (online && online[r.public_id]) || 0
  });
  const frameOf = (u) => (u.frame_id && u.frame_asset
    ? { frameId: u.frame_id, asset: u.frame_asset, kind: u.frame_kind, fitSize: u.fit_size, fitCx: u.fit_cx, fitCy: u.fit_cy, nativePx: u.native_px } : null);
  const presenceOf = (id) => (hub && typeof hub.presenceOf === 'function' ? hub.presenceOf(id) : { online: false, roomId: null });

  return {
    // Rooms the viewer really entered, newest first.
    async recent(viewer, q = {}) {
      const rows = await store.listRecent(viewer.id, clampLimit(q.limit, 30));
      const online = counts();
      return { rooms: rows.map((r) => roomItem(r, online)) };
    },
    // Everybody the viewer follows, with live status, and the rooms those people are in / own. Plus the rooms the viewer followed directly.
    // A person with "hide online status" looks offline and in no room (their own open room, which is public in the room list anyway, stays visible).
    async followed(viewer, q = {}) {
      const users = await store.listFollowedUsers(viewer.id, clampLimit(q.limit), clampOffset(q.offset));
      const live = users.map((u) => { const p = presenceOf(u.id); const hidden = !!u.hide_online_status; return { u, online: hidden ? false : !!p.online, roomId: hidden ? null : (p.roomId || null) }; });
      const roomRows = await store.roomsFor({ publicIds: live.map((x) => x.roomId).filter(Boolean), ownerIds: users.map((u) => u.id) }, viewer.id);
      const online = counts();
      const byPid = new Map(roomRows.map((r) => [String(r.public_id), r]));
      const byOwner = new Map(roomRows.map((r) => [String(r.owner_id), r]));
      const out = live.map(({ u, online: on, roomId }) => {
        const cur = roomId ? byPid.get(roomId) : null, own = byOwner.get(String(u.id));
        return { id: String(u.public_id), displayName: u.display_name, photoUrl: u.photo_url || null, level: u.level || 1, frame: frameOf(u),
          online: on, room: cur ? roomItem(cur, online) : null, ownRoom: own ? roomItem(own, online) : null };
      });
      const explicit = (await store.listFollowedRooms(viewer.id, 50)).map((r) => roomItem(r, online));
      return { users: out, rooms: explicit };
    }
  };
}
module.exports = { createHomeService };
