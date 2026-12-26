'use strict';
// PostgreSQL queries for the Home tabs (Recent / Followed Rooms / Followed Users). Reuses users, follows, room_follows, rooms, room_bans, user_frames,
// frames_catalog; the only new table is room_recent (migration 023). UNVERIFIED against a real database in the build sandbox (no PostgreSQL there).
const { getPool } = require('../db');
const q = (t, p) => getPool().query(t, p);
const KEEP_RECENT = 50;

const ROOM_COLS = `r.id, r.public_id, r.name, r.announcement, r.photo_url, r.badge, r.owner_id, (r.room_lock_enabled OR r.is_locked) AS locked,
  o.public_id AS owner_public_id, o.display_name AS owner_name, o.photo_url AS owner_photo`;
const NOT_BANNED = (viewerParam) => `NOT EXISTS (SELECT 1 FROM room_bans b WHERE b.room_id=r.id AND b.user_id=${viewerParam})`;

module.exports = {
  // A genuine entry into a room: insert or bump the visit time (never a duplicate row), then trim the history to the newest KEEP_RECENT.
  async recordRecent(userId, roomId) {
    await q(`INSERT INTO room_recent(user_id, room_id, visited_at) VALUES ($1,$2,now()) ON CONFLICT (user_id, room_id) DO UPDATE SET visited_at=now()`, [userId, roomId]);
    await q(`DELETE FROM room_recent WHERE user_id=$1 AND room_id NOT IN (SELECT room_id FROM room_recent WHERE user_id=$1 ORDER BY visited_at DESC LIMIT ${KEEP_RECENT})`, [userId]);
  },
  // Open rooms the user visited, newest first. Own room (shown separately on Home), closed rooms and rooms the user is banned from are left out.
  async listRecent(userId, limit) {
    return (await q(`SELECT ${ROOM_COLS}, rr.visited_at FROM room_recent rr JOIN rooms r ON r.id=rr.room_id JOIN users o ON o.id=r.owner_id
      WHERE rr.user_id=$1 AND r.closed_at IS NULL AND NOT o.banned AND r.owner_id<>$1 AND ${NOT_BANNED('$1')} ORDER BY rr.visited_at DESC LIMIT $2`, [userId, limit])).rows;
  },
  // Public ids of everybody `userId` follows: the socket joins one channel per id so presence events reach followers without a query per event.
  async followeePublicIds(userId) {
    return (await q(`SELECT u.public_id FROM follows f JOIN users u ON u.id=f.followee_id WHERE f.follower_id=$1 AND NOT u.banned ORDER BY f.created_at DESC LIMIT 500`, [userId])).rows.map((r) => String(r.public_id));
  },
  async listFollowedUsers(viewerId, limit, offset) {
    return (await q(`SELECT u.id, u.public_id, u.display_name, u.photo_url, u.level, u.hide_online_status,
        fc.frame_id AS frame_id, fc.asset_path AS frame_asset, fc.kind AS frame_kind, fc.fit_size, fc.fit_cx, fc.fit_cy, fc.native_px
      FROM follows f JOIN users u ON u.id=f.followee_id
      LEFT JOIN LATERAL (SELECT uf.frame_id, c.asset_path, c.kind, c.fit_size, c.fit_cx, c.fit_cy, c.native_px FROM user_frames uf LEFT JOIN frames_catalog c ON c.id=uf.frame_id
        WHERE uf.user_id=u.id AND uf.frame_id=u.equipped_frame AND uf.expires_at>now() LIMIT 1) fc ON true
      WHERE f.follower_id=$1 AND NOT u.banned ORDER BY f.created_at DESC LIMIT $2 OFFSET $3`, [viewerId, limit, offset])).rows;
  },
  // Open rooms by public room id and/or by owner, for one batch of followed users (one query, not one per user). The viewer's own bans are respected.
  async roomsFor({ publicIds, ownerIds }, viewerId) {
    if (!(publicIds && publicIds.length) && !(ownerIds && ownerIds.length)) return [];
    return (await q(`SELECT ${ROOM_COLS} FROM rooms r JOIN users o ON o.id=r.owner_id
      WHERE r.closed_at IS NULL AND NOT o.banned AND (r.public_id = ANY($1::text[]) OR r.owner_id = ANY($2::bigint[])) AND ${NOT_BANNED('$3')}
        AND r.id IN (SELECT max(r2.id) FROM rooms r2 WHERE r2.closed_at IS NULL GROUP BY r2.owner_id)`, [publicIds || [], ownerIds || [], viewerId])).rows;
  },
  async listFollowedRooms(viewerId, limit) {
    return (await q(`SELECT ${ROOM_COLS} FROM room_follows rf JOIN rooms r ON r.id=rf.room_id JOIN users o ON o.id=r.owner_id
      WHERE rf.user_id=$1 AND r.closed_at IS NULL AND NOT o.banned AND ${NOT_BANNED('$1')} ORDER BY rf.created_at DESC LIMIT $2`, [viewerId, limit])).rows;
  }
};
