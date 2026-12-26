'use strict';
// PostgreSQL persistence for rooms/seats/chat. UNVERIFIED in the build sandbox (no Postgres).
const { getPool, withTx } = require('../db');
const q = (t, p) => getPool().query(t, p);
const one = async (t, p) => (await q(t, p)).rows[0] || null;
const ROLLBACK = Symbol('rollback');

module.exports = {
  findByPublicId: (id) => one('SELECT r.*, u.public_id AS owner_public_id, u.display_name AS owner_name, u.photo_url AS owner_photo FROM rooms r JOIN users u ON u.id=r.owner_id WHERE r.public_id=$1', [id]),
  findOpenByOwner: (ownerId) => one('SELECT r.*, u.public_id AS owner_public_id FROM rooms r JOIN users u ON u.id=r.owner_id WHERE r.owner_id=$1 AND r.closed_at IS NULL', [ownerId]),
  async createRoom({ ownerId, publicId, name, announcement }) {
    try {
      const created = await withTx(async (c) => {
        // Room public ID is the owner's public VoxLiva ID. Reuse that owner's closed room row
        // so closing/reopening never forces a different room ID or violates the unique key.
        const old = (await c.query('SELECT id FROM rooms WHERE owner_id=$1 AND closed_at IS NOT NULL ORDER BY id DESC LIMIT 1 FOR UPDATE', [ownerId])).rows[0];
        let r;
        if (old) {
          r = (await c.query(`UPDATE rooms SET public_id=$2,name=$3,announcement=$4,closed_at=NULL,updated_at=now() WHERE id=$1 RETURNING *`, [old.id, publicId, name, announcement])).rows[0];
          await c.query('UPDATE room_seats SET user_id=NULL,locked=(seat_index>0 AND seat_index<8),muted=false WHERE room_id=$1', [r.id]);
        } else {
          r = (await c.query('INSERT INTO rooms(public_id, owner_id, name, announcement) VALUES ($1,$2,$3,$4) RETURNING *', [publicId, ownerId, name, announcement])).rows[0];
          // Seat 0 open, seats 1-7 locked by default (matches VoxLiva room defaults). Seat 8 = owner top seat, never locked.
          for (let i = 0; i < 9; i++) await c.query('INSERT INTO room_seats(room_id, seat_index, locked) VALUES ($1,$2,$3)', [r.id, i, i > 0 && i < 8]);
        }
        return r;
      });
      return (await one('SELECT r.*, u.public_id AS owner_public_id FROM rooms r JOIN users u ON u.id=r.owner_id WHERE r.id=$1', [created.id]));
    } catch (e) {
      if (e.code === '23505') { const err = new Error('conflict'); err.code = 'conflict'; err.field = /owner/.test(e.constraint || '') ? 'owner' : 'public_id'; throw err; }
      throw e;
    }
  },
  async updateRoom(id, patch) {
    const allowed = ['name', 'announcement', 'badge', 'theme', 'photo_url', 'chat_who', 'mic_who'];
    const keys = Object.keys(patch).filter((k) => allowed.includes(k));
    const sets = keys.map((k, i) => `${k}=$${i + 2}`).join(', ');
    return (await q(`UPDATE rooms SET ${sets}, updated_at=now() WHERE id=$1 RETURNING *`, [id, ...keys.map((k) => patch[k])])).rows[0];
  },
  async closeRoom(id) { await withTx(async (c) => { await c.query('SELECT id FROM rooms WHERE id=$1 FOR UPDATE', [id]); await c.query('UPDATE rooms SET closed_at=now() WHERE id=$1', [id]); await c.query('UPDATE room_seats SET user_id=NULL WHERE room_id=$1', [id]); }); },
  async listRooms({ limit, offset }) {
    return (await q(`SELECT r.*, u.public_id AS owner_public_id, u.display_name AS owner_name, u.photo_url AS owner_photo,
      (SELECT count(*) FROM room_seats s WHERE s.room_id=r.id AND s.user_id IS NOT NULL)::int AS seated
      FROM rooms r JOIN users u ON u.id=r.owner_id WHERE r.closed_at IS NULL AND r.id = (SELECT max(r2.id) FROM rooms r2 WHERE r2.owner_id=r.owner_id AND r2.closed_at IS NULL) ORDER BY seated DESC, r.id DESC LIMIT $1 OFFSET $2`, [limit, offset])).rows;
  },
  async getSeats(roomId) {
    return (await q(`SELECT s.seat_index, s.locked, s.muted, s.user_id, u.public_id AS user_public_id, u.display_name, u.photo_url, u.level, COALESCE(us.gifted,0) AS gifted, COALESCE(us.received,0) AS received, sm.level AS sip_level, sl.tag_name AS sip_tag_name, sl.username_color AS sip_color, sl.animation_enabled AS sip_animation_enabled, sl.badge_asset AS sip_badge_asset,
      (SELECT f.frame_id FROM user_frames f WHERE f.user_id=s.user_id AND f.frame_id=u.equipped_frame AND f.expires_at>now()) AS frame_id
      FROM room_seats s LEFT JOIN users u ON u.id=s.user_id LEFT JOIN user_stats us ON us.user_id=u.id LEFT JOIN sip_memberships sm ON sm.user_id=u.id AND sm.status='active' AND sm.expires_at>now() LEFT JOIN sip_levels sl ON sl.level=sm.level AND sl.enabled=TRUE AND EXISTS (SELECT 1 FROM sip_settings ss WHERE ss.singleton=TRUE AND ss.enabled=TRUE) WHERE s.room_id=$1 ORDER BY s.seat_index`, [roomId])).rows;
  },
  async takeSeat(roomId, index, userId, canUseLocked) {
    try {
      return await withTx(async (c) => {
        // Serialize all seat mutations for this room. The conditional UPDATE remains the final
        // winner check; the parent-row lock also prevents two concurrent requests by one user
        // from racing across different seat rows and tripping the unique user-per-room index.
        const roomLock = await c.query('SELECT id, closed_at FROM rooms WHERE id=$1 FOR UPDATE', [roomId]);
        if (!roomLock.rowCount) { const err = new Error('room_not_found'); err.code = 'room_not_found'; err.status = 404; throw err; }
        if (roomLock.rows[0].closed_at) { const err = new Error('room_closed'); err.code = 'room_closed'; err.status = 409; throw err; }
        await c.query('UPDATE room_seats SET user_id=NULL WHERE room_id=$1 AND user_id=$2', [roomId, userId]);
        const r = await c.query('UPDATE room_seats SET user_id=$2 WHERE room_id=$1 AND seat_index=$3 AND user_id IS NULL AND (NOT locked OR $4) RETURNING seat_index', [roomId, userId, index, canUseLocked]);
        if (r.rowCount === 1) return true;
        const s = (await c.query('SELECT locked FROM room_seats WHERE room_id=$1 AND seat_index=$2', [roomId, index])).rows[0];
        const err = new Error('rollback'); err[ROLLBACK] = s && s.locked ? 'locked' : 'taken'; throw err; // rollback keeps previous seat
      });
    } catch (e) { if (e[ROLLBACK]) return e[ROLLBACK]; throw e; }
  },
  async leaveSeat(roomId, userId) { return withTx(async (c) => { await c.query('SELECT id FROM rooms WHERE id=$1 FOR UPDATE', [roomId]); const r = await c.query('UPDATE room_seats SET user_id=NULL WHERE room_id=$1 AND user_id=$2 RETURNING seat_index', [roomId, userId]); return r.rowCount ? r.rows[0].seat_index : null; }); },
  async setSeatLocked(roomId, index, locked) {
    return withTx(async (c) => {
      const roomLock = await c.query('SELECT id, closed_at FROM rooms WHERE id=$1 FOR UPDATE', [roomId]);
      if (!roomLock.rowCount || roomLock.rows[0].closed_at) { const err = new Error('room_closed'); err.code = 'room_closed'; err.status = 409; throw err; }
      const prev = (await c.query('SELECT user_id FROM room_seats WHERE room_id=$1 AND seat_index=$2 FOR UPDATE', [roomId, index])).rows[0];
      await c.query('UPDATE room_seats SET locked=$3, user_id=CASE WHEN $3 THEN NULL ELSE user_id END WHERE room_id=$1 AND seat_index=$2', [roomId, index, locked]);
      return locked && prev ? prev.user_id : null;
    });
  },
  async setSeatMuted(roomId, index, muted) { await withTx(async (c) => { const r = await c.query('SELECT id, closed_at FROM rooms WHERE id=$1 FOR UPDATE', [roomId]); if (!r.rowCount || r.rows[0].closed_at) { const err = new Error('room_closed'); err.code = 'room_closed'; err.status = 409; throw err; } await c.query('UPDATE room_seats SET muted=$3 WHERE room_id=$1 AND seat_index=$2', [roomId, index, muted]); }); },
  async clearSeat(roomId, index) {
    return withTx(async (c) => { const r = await c.query('SELECT id, closed_at FROM rooms WHERE id=$1 FOR UPDATE', [roomId]); if (!r.rowCount || r.rows[0].closed_at) { const err = new Error('room_closed'); err.code = 'room_closed'; err.status = 409; throw err; } const prev = (await c.query('SELECT user_id FROM room_seats WHERE room_id=$1 AND seat_index=$2 FOR UPDATE', [roomId, index])).rows[0]; await c.query('UPDATE room_seats SET user_id=NULL WHERE room_id=$1 AND seat_index=$2', [roomId, index]); return prev ? prev.user_id : null; });
  },
  async isGodOfPower(userId) { return (await q('SELECT 1 FROM god_of_power_grants WHERE user_id=$1', [userId])).rowCount === 1; },
  async auditGodAction(actorId,targetId,action,details={}) { await q('INSERT INTO god_of_power_audit(actor_id,target_id,action,details) VALUES($1,$2,$3,$4::jsonb)',[actorId,targetId,action,JSON.stringify(details)]); },
  async isThemeBanned(themeKey) { return (await q('SELECT 1 FROM god_of_power_theme_bans WHERE theme_key=$1', [themeKey])).rowCount === 1; },
  async setThemeBanned(themeKey, on, actorId, reason='') { if(on) await q('INSERT INTO god_of_power_theme_bans(theme_key,banned_by,reason) VALUES($1,$2,$3) ON CONFLICT(theme_key) DO UPDATE SET banned_by=EXCLUDED.banned_by,reason=EXCLUDED.reason',[themeKey,actorId,reason]); else await q('DELETE FROM god_of_power_theme_bans WHERE theme_key=$1',[themeKey]); },
  async setGlobalUserBan(userId, on) { return (await q('UPDATE users SET banned=$2,updated_at=now() WHERE id=$1 RETURNING public_id,banned',[userId,!!on])).rows[0] || null; },
  async setGlobalDpBan(userId, on) { return (await q(`UPDATE users SET dp_banned=$2,photo_url=CASE WHEN $2 THEN '/assets/banned-avatar.webp' WHEN photo_url='/assets/banned-avatar.webp' OR photo_url IS NULL THEN '/assets/default-avatar.webp' ELSE photo_url END,updated_at=now() WHERE id=$1 RETURNING public_id,dp_banned`,[userId,!!on])).rows[0] || null; },
  async isRoomAdmin(roomId, userId) { return (await q('SELECT 1 FROM room_admins WHERE room_id=$1 AND user_id=$2', [roomId, userId])).rowCount === 1; },
  async countAdmins(roomId) { return (await one('SELECT count(*)::int AS n FROM room_admins WHERE room_id=$1', [roomId])).n; },
  async setRoomAdmin(roomId, userId, on) { if (on) await q('INSERT INTO room_admins VALUES ($1,$2) ON CONFLICT DO NOTHING', [roomId, userId]); else await q('DELETE FROM room_admins WHERE room_id=$1 AND user_id=$2', [roomId, userId]); },
  async banUser(roomId, userId, by) { await q('INSERT INTO room_bans(room_id,user_id,banned_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [roomId, userId, by]); },
  async unbanUser(roomId, userId) { await q('DELETE FROM room_bans WHERE room_id=$1 AND user_id=$2', [roomId, userId]); },
  async moderationLists(roomId) {
    const cols = 'u.public_id AS id, u.display_name AS "displayName", u.photo_url AS "photoUrl"';
    const rows = async (sql) => (await q(sql, [roomId])).rows;
    return {
      blocked: await rows(`SELECT ${cols} FROM room_bans b JOIN users u ON u.id=b.user_id WHERE b.room_id=$1 ORDER BY u.display_name LIMIT 100`),
      kicks: await rows(`SELECT ${cols}, k.created_at AS at, k.kicked_until AS until, m.display_name AS "by" FROM room_temp_kicks k JOIN users u ON u.id=k.user_id LEFT JOIN users m ON m.id=k.kicked_by WHERE k.room_id=$1 ORDER BY k.created_at DESC LIMIT 50`),
      admins: await rows(`SELECT ${cols} FROM room_admins a JOIN users u ON u.id=a.user_id WHERE a.room_id=$1 ORDER BY u.display_name`)
    };
  },
  async isBlockedByOwner(ownerId, userId) { return (await q('SELECT 1 FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2', [ownerId, userId])).rowCount === 1; },
  async isBanned(roomId, userId) { return (await q('SELECT 1 FROM room_bans WHERE room_id=$1 AND user_id=$2', [roomId, userId])).rowCount === 1; },
  async tempKick(roomId, userId, by, until) { await q(`INSERT INTO room_temp_kicks(room_id,user_id,kicked_by,kicked_until) VALUES ($1,$2,$3,$4) ON CONFLICT(room_id,user_id) DO UPDATE SET kicked_by=EXCLUDED.kicked_by,kicked_until=EXCLUDED.kicked_until,created_at=now()`, [roomId,userId,by,until]); },
  async isTempKicked(roomId, userId) { const r=await one('SELECT kicked_until FROM room_temp_kicks WHERE room_id=$1 AND user_id=$2 AND kicked_until>now()', [roomId,userId]); return r ? r.kicked_until : null; },
  async clearTempKick(roomId, userId) { await q('DELETE FROM room_temp_kicks WHERE room_id=$1 AND user_id=$2', [roomId,userId]); },
  async setRoomLock(roomId, enabled, pinHash) { await q('UPDATE rooms SET room_lock_enabled=$2, is_locked=$2, room_pin_hash=$3, updated_at=now() WHERE id=$1', [roomId,enabled,pinHash]); },
  async setChatBan(roomId, userId, on, by) { if (on) await q('INSERT INTO room_chat_bans(room_id,user_id,banned_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [roomId, userId, by]); else await q('DELETE FROM room_chat_bans WHERE room_id=$1 AND user_id=$2', [roomId, userId]); },
  async isChatBanned(roomId, userId) { return (await q('SELECT 1 FROM room_chat_bans WHERE room_id=$1 AND user_id=$2', [roomId, userId])).rowCount === 1; },
  // ---- PK battles (migration 010). All optional for the hub: a DB failure never blocks the live battle. ----
  async pkBegin({ roomId, startedBy, mins, endsAtMs }) {
    return (await one(`INSERT INTO pk_battles(room_id, started_by, mins, ends_at) VALUES ($1,$2,$3,to_timestamp($4/1000.0)) RETURNING id`, [roomId, startedBy, mins, endsAtMs])).id;
  },
  // Idempotent: ON CONFLICT (gift_tx_id) means a retry/replay can never score the same gift transaction twice.
  async pkScore({ battleId, giftTxId, senderId, receiverId, seat, team, diamonds }) {
    return (await q(`INSERT INTO pk_gift_scores(battle_id, gift_tx_id, sender_id, receiver_id, seat_index, team, diamonds) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (gift_tx_id) DO NOTHING`, [battleId, giftTxId, senderId, receiverId, seat, team, diamonds])).rowCount === 1;
  },
  async pkFinish({ battleId, a, b, winner }) {
    await q(`UPDATE pk_battles SET status='finished', ended_at=now(), team1_score=$2, team2_score=$3, winner=$4 WHERE id=$1 AND status='running'`, [battleId, a, b, winner]);
  },
  // Running battle of a room (survives a server restart) + its scored events.
  async pkActive(roomId) {
    const b = await one(`SELECT id, mins, (extract(epoch from ends_at)*1000)::bigint AS ends_at_ms FROM pk_battles WHERE room_id=$1 AND status='running'`, [roomId]);
    if (!b) return null;
    const ev = (await q(`SELECT g.gift_tx_id::text AS key, g.seat_index AS seat, g.diamonds, u.public_id AS sender_id, u.display_name AS sender_name FROM pk_gift_scores g JOIN users u ON u.id=g.sender_id WHERE g.battle_id=$1 ORDER BY g.id`, [b.id])).rows;
    return { battleId: String(b.id), mins: b.mins, endsAt: Number(b.ends_at_ms), events: ev.map((e) => ({ key: e.key, seat: e.seat, diamonds: Number(e.diamonds), sender: { id: e.sender_id, n: e.sender_name } })) };
  },
  async insertMessage(roomId, senderId, body) {
    return (await q(`WITH m AS (INSERT INTO room_messages(room_id, sender_id, body) VALUES ($1,$2,$3) RETURNING *)
      SELECT m.id, m.body, m.created_at, u.public_id AS sender_public_id, u.display_name, u.photo_url, u.level FROM m JOIN users u ON u.id=m.sender_id`, [roomId, senderId, body])).rows[0];
  },
  async listMessages(roomId, beforeId, limit) {
    const rows = (await q(`SELECT m.id, m.body, m.created_at, u.public_id AS sender_public_id, u.display_name, u.photo_url, u.level FROM room_messages m JOIN users u ON u.id=m.sender_id
      WHERE m.room_id=$1 AND ($2::bigint IS NULL OR m.id < $2) ORDER BY m.id DESC LIMIT $3`, [roomId, beforeId, limit])).rows;
    return rows.reverse();
  }
};
