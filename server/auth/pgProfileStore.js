'use strict';
// PostgreSQL persistence for profiles/follows/search. UNVERIFIED in the build sandbox (no Postgres).
const { getPool } = require('../db');
const q = (t, p) => getPool().query(t, p);
const one = async (t, p) => (await q(t, p)).rows[0] || null;
const ALLOWED = new Set(['birthday', 'display_name', 'username', 'country_code', 'gender', 'bio', 'photo_url', 'profile_bg_url', 'hide_visitor_records', 'avoid_disturbing', 'hide_online_status', 'worn_medals']);

module.exports = {
  // Public profile showcase (read-only): gifts this user has RECEIVED (completed only, totals per gift) and the vehicle currently equipped.
  giftsReceived: async (userId) => (await q(`SELECT g.gift_id AS "giftId", c.name AS name, c.thumbnail_url AS "thumbnailUrl", SUM(g.quantity)::int AS quantity
      FROM gift_transactions g LEFT JOIN gifts_catalog c ON c.id=g.gift_id WHERE g.receiver_id=$1 AND g.status='completed'
      GROUP BY g.gift_id, c.name, c.thumbnail_url ORDER BY SUM(g.quantity) DESC, g.gift_id LIMIT 12`, [userId])).rows,
  equippedVehicle: async (userId) => one(`SELECT v.id AS "vehicleId", v.name AS name, v.asset_path AS asset FROM users u
      JOIN user_vehicles uv ON uv.user_id=u.id AND uv.vehicle_id=u.equipped_vehicle AND uv.expires_at>now()
      JOIN vehicles_catalog v ON v.id=uv.vehicle_id WHERE u.id=$1`, [userId]),
  userTags: async (userId) => (await q('SELECT tag FROM user_tags WHERE user_id=$1 ORDER BY tag', [userId])).rows.map((r) => r.tag),
  sipMembership: async (userId) => one(`SELECT m.level,m.status,m.starts_at,m.expires_at,l.tag_name,l.username_color,l.animation_enabled,l.badge_asset FROM sip_memberships m JOIN sip_levels l ON l.level=m.level AND l.enabled=TRUE JOIN sip_settings st ON st.singleton=TRUE AND st.enabled=TRUE WHERE m.user_id=$1 AND m.status='active' AND m.expires_at>now()`, [userId]),
  findByPublicId: (id) => one(`SELECT u.*, COALESCE(us.gifted,0) AS gifted, COALESCE(us.received,0) AS received, sm.level AS sip_level, sl.tag_name AS sip_tag_name, sl.username_color AS sip_color, sl.animation_enabled AS sip_animation_enabled, sl.badge_asset AS sip_badge_asset
      FROM users u LEFT JOIN user_stats us ON us.user_id=u.id LEFT JOIN sip_settings ss ON ss.singleton=TRUE AND ss.enabled=TRUE
      LEFT JOIN sip_memberships sm ON ss.singleton IS NOT NULL AND sm.user_id=u.id AND sm.status='active' AND sm.expires_at>now()
      LEFT JOIN sip_levels sl ON sl.level=sm.level AND sl.enabled=TRUE WHERE u.public_id=$1`, [id]),
  profileFrame: async (id) => { await q(`DELETE FROM user_frames WHERE user_id=(SELECT id FROM users WHERE public_id=$1) AND expires_at<=now()`,[id]); await q(`UPDATE users SET equipped_frame=NULL WHERE public_id=$1 AND equipped_frame IS NOT NULL AND NOT EXISTS (SELECT 1 FROM user_frames f WHERE f.user_id=users.id AND f.frame_id=users.equipped_frame AND f.expires_at>now())`,[id]); const r=await q(`SELECT f.frame_id AS "frameId", f.expires_at AS "expiresAt", fc.asset_path AS asset, fc.kind AS kind, fc.fit_size AS "fitSize", fc.fit_cx AS "fitCx", fc.fit_cy AS "fitCy", fc.native_px AS "nativePx" FROM users u JOIN user_frames f ON f.user_id=u.id AND f.frame_id=u.equipped_frame AND f.expires_at>now() LEFT JOIN frames_catalog fc ON fc.id=f.frame_id WHERE u.public_id=$1`,[id]); return r.rows[0] || null; },
  framePurchaseEvents: async (id) => { const r=await q(`SELECT e.frame_id AS "frameId",fc.name AS name,fc.asset_path AS asset,e.price_diamonds AS "priceDiamonds",e.purchased_at AS "purchasedAt",e.expires_at AS "expiresAt" FROM frame_purchase_events e JOIN users u ON u.id=e.user_id LEFT JOIN frames_catalog fc ON fc.id=e.frame_id WHERE e.user_id=$1 ORDER BY e.purchased_at DESC LIMIT 20`,[id]); return r.rows.map(x=>({...x,priceDiamonds:Number(x.priceDiamonds)})); },
  findById: (id) => one('SELECT id, public_id, display_name, photo_url FROM users WHERE id=$1', [id]),
  async updateProfile(userId, patch) {
    const keys = Object.keys(patch).filter((k) => ALLOWED.has(k)); // column names come from a whitelist, values are parameterised
    if (!keys.length) throw new Error('no valid fields');
    const sets = keys.map((k, i) => `${k}=$${i + 2}`).join(', ');
    try { return (await q(`UPDATE users SET ${sets}, updated_at=now() WHERE id=$1 RETURNING *`, [userId, ...keys.map((k) => patch[k])])).rows[0]; }
    catch (e) { if (e.code === '23505') { const err = new Error('conflict'); err.code = 'conflict'; err.field = /username/.test(e.constraint || '') ? 'username' : 'unknown'; throw err; } throw e; }
  },
  async getCounts(userId) {
    const r = await one('SELECT (SELECT count(*) FROM follows WHERE followee_id=$1)::int AS followers, (SELECT count(*) FROM follows WHERE follower_id=$1)::int AS following, (SELECT count(DISTINCT v.visitor_id) FROM profile_visits v JOIN users vu ON vu.id=v.visitor_id WHERE v.visited_id=$1 AND NOT vu.banned)::int AS visitors', [userId]);
    return r;
  },
  // Which of `ids` does `viewer` follow? (one query for a whole list page, so every row can show Follow / Following correctly)
  async followingAmong(viewer, ids) {
    if (!ids || !ids.length) return new Set();
    const r = await q('SELECT followee_id FROM follows WHERE follower_id=$1 AND followee_id = ANY($2::bigint[])', [viewer, ids]);
    return new Set(r.rows.map((x) => String(x.followee_id)));
  },
  async isFollowing(a, b) { return (await q('SELECT 1 FROM follows WHERE follower_id=$1 AND followee_id=$2', [a, b])).rowCount === 1; },
  async follow(a, b) { return (await q('INSERT INTO follows(follower_id, followee_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [a, b])).rowCount === 1; },
  async unfollow(a, b) { return (await q('DELETE FROM follows WHERE follower_id=$1 AND followee_id=$2', [a, b])).rowCount === 1; },
  async listFollowing(id, limit, offset) { return (await q('SELECT u.* FROM follows f JOIN users u ON u.id=f.followee_id WHERE f.follower_id=$1 AND NOT u.banned ORDER BY f.created_at DESC LIMIT $2 OFFSET $3', [id, limit, offset])).rows; },
  async listFollowers(id, limit, offset) { return (await q('SELECT u.* FROM follows f JOIN users u ON u.id=f.follower_id WHERE f.followee_id=$1 AND NOT u.banned ORDER BY f.created_at DESC LIMIT $2 OFFSET $3', [id, limit, offset])).rows; },
  async listVisitors(id, limit, offset) {
    const r = await q(`SELECT u.*, v.last_visit AS visited_at FROM (SELECT visitor_id, max(created_at) AS last_visit FROM profile_visits WHERE visited_id=$1 GROUP BY visitor_id) v
      JOIN users u ON u.id=v.visitor_id WHERE NOT u.banned ORDER BY v.last_visit DESC LIMIT $2 OFFSET $3`, [id, limit, offset]);
    return r.rows.map((row) => ({ user: row, visited_at: row.visited_at }));
  },
  // One row per visitor per hour (stops refresh-spam).
  async recordVisit(visitor, visited) {
    await q(`INSERT INTO profile_visits(visitor_id, visited_id) SELECT $1,$2 WHERE NOT EXISTS
      (SELECT 1 FROM profile_visits WHERE visitor_id=$1 AND visited_id=$2 AND created_at > now() - interval '1 hour')`, [visitor, visited]);
  },
  async searchUsers({ exactId, prefix, limit }) {
    return (await q(`SELECT * FROM users WHERE NOT banned AND (public_id=$1 OR id IN (SELECT user_id FROM special_ids WHERE number=$1 AND active) OR lower(username) LIKE $2 ESCAPE '\\' OR lower(display_name) LIKE $2 ESCAPE '\\') ORDER BY (public_id=$1) DESC, level DESC LIMIT $3`, [exactId, prefix, limit])).rows;
  },
  findRoomByPublicId: (pid) => one('SELECT r.id, r.public_id, r.owner_id, r.name, r.closed_at FROM rooms r WHERE r.public_id=$1', [pid]),
  async followRoom(userId, roomId) { return (await q('INSERT INTO room_follows(user_id, room_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [userId, roomId])).rowCount === 1; },
  async unfollowRoom(userId, roomId) { return (await q('DELETE FROM room_follows WHERE user_id=$1 AND room_id=$2', [userId, roomId])).rowCount === 1; },
  async listFollowedRooms(userId, limit, offset) {
    return (await q(`SELECT r.*, u.public_id AS owner_public_id, u.display_name AS owner_name, u.photo_url AS owner_photo FROM room_follows rf JOIN rooms r ON r.id=rf.room_id JOIN users u ON u.id=r.owner_id WHERE rf.user_id=$1 AND r.closed_at IS NULL AND NOT u.banned ORDER BY rf.created_at DESC LIMIT $2 OFFSET $3`, [userId, limit, offset])).rows;
  },
  async searchRooms({ exactId, prefix, limit }) {
    return (await q(`SELECT r.*, u.public_id AS owner_public_id, u.display_name AS owner_name, u.photo_url AS owner_photo FROM rooms r JOIN users u ON u.id=r.owner_id WHERE r.closed_at IS NULL AND (r.public_id=$1 OR u.public_id=$1 OR lower(r.name) LIKE $2 ESCAPE '\\') ORDER BY (r.public_id=$1 OR u.public_id=$1) DESC, r.id DESC LIMIT $3`, [exactId, prefix, limit])).rows;
  }
};
