'use strict';
// PostgreSQL store for server/assets/assetService.js. UNVERIFIED in the build sandbox (no PostgreSQL there):
// run `node tests/integration/svg-assets.integration.js` against your real database (see README-SVG-ASSETS.md).
const { getPool, withTx } = require('../db');

const num = (v) => (v === null || v === undefined ? v : Number(v));
const ms = (v) => (v ? new Date(v).getTime() : 0);
const frameRow = (r) => r && ({
  id: r.id, name: r.name, kind: r.kind, assetId: r.asset_id, svgaAssetId: r.svga_asset_id || null, assetPath: r.asset_path, originalFilename: r.original_filename,
  price: num(r.diamond_price), durationDays: r.duration_days == null ? null : Number(r.duration_days), isActive: !!r.is_active,
  fitSize: num(r.fit_size), fitCx: num(r.fit_cx), fitCy: num(r.fit_cy), nativePx: num(r.native_px),
  createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at, owners: r.owners === undefined ? undefined : num(r.owners)
});
const giftRow = (r) => r && ({
  id: r.id, name: r.name, description: r.description || '', price: num(r.diamond_cost), beanReward: num(r.bean_reward), svgUrl: r.svg_url, assetId: r.svg_asset_id,
  originalFilename: r.original_filename, durationMs: r.duration_ms == null ? null : Number(r.duration_ms), isActive: !!r.active,
  createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at, sent: r.sent === undefined ? undefined : num(r.sent)
});
const FRAME_COLS = 'id,name,kind,asset_id,svga_asset_id,asset_path,original_filename,diamond_price,duration_days,is_active,fit_size,fit_cx,fit_cy,native_px,created_at,updated_at,deleted_at';
const GIFT_COLS = 'id,name,description,diamond_cost,bean_reward,svg_url,svg_asset_id,original_filename,duration_ms,active,created_at,updated_at,deleted_at';
const FRAME_SET = { name: 'name', price: 'diamond_price', durationDays: 'duration_days', isActive: 'is_active', fitSize: 'fit_size', fitCx: 'fit_cx', fitCy: 'fit_cy' };
const GIFT_SET = { name: 'name', description: 'description', price: 'diamond_cost', beanReward: 'bean_reward', durationMs: 'duration_ms', isActive: 'active' };
const like = (q) => (q ? '%' + String(q).replace(/[\\%_]/g, (c) => '\\' + c) + '%' : null);

function setClause(map, patch, startAt) {
  const sets = [], vals = [];
  for (const [k, v] of Object.entries(patch)) { if (!map[k]) throw new Error('unknown field ' + k); vals.push(v); sets.push(`${map[k]}=$${startAt + vals.length - 1}`); }
  return { sql: sets.join(', '), vals };
}

function txApi(c) {
  return {
    async insertAsset(o) {
      await c.query('INSERT INTO svg_assets(id,kind,original_filename,storage_name,sha256,bytes,content,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [o.id, o.kind, o.originalFilename, o.storageName, o.sha256, o.bytes, o.content, o.createdBy]);
    },
    async insertSvgaAsset(o) {
      const i = o.info || {};
      await c.query('INSERT INTO svga_assets(id,kind,original_filename,storage_name,sha256,bytes,content,width,height,fps,frames,has_audio,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
        [o.id, o.kind, o.originalFilename, o.storageName, o.sha256, o.bytes, o.content, i.width || null, i.height || null, i.fps || null, i.frames || null, !!i.hasAudio, o.createdBy]);
    },
    async insertFrame(o) {
      const r = await c.query(`INSERT INTO frames_catalog(id,name,kind,asset_id,asset_path,original_filename,diamond_price,duration_days,is_active,fit_size,fit_cx,fit_cy,native_px,created_by,svga_asset_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING ${FRAME_COLS}`, [o.id, o.name, o.kind, o.assetId, o.assetPath, o.originalFilename, o.price, o.durationDays, o.isActive, o.fitSize, o.fitCx, o.fitCy, o.nativePx, o.createdBy, o.svgaAssetId || null]);
      return frameRow(r.rows[0]);
    },
    async getFrameRow(id, forUpdate) { const r = await c.query(`SELECT ${FRAME_COLS} FROM frames_catalog WHERE id=$1${forUpdate ? ' FOR UPDATE' : ''}`, [id]); return frameRow(r.rows[0]) || null; },
    async updateFrame(id, patch) { const s = setClause(FRAME_SET, patch, 2); const r = await c.query(`UPDATE frames_catalog SET ${s.sql}, updated_at=now() WHERE id=$1 RETURNING ${FRAME_COLS}`, [id, ...s.vals]); return frameRow(r.rows[0]); },
    async countFrameOwners(id) { return Number((await c.query('SELECT count(*) n FROM user_frames WHERE frame_id=$1 AND expires_at>now()', [id])).rows[0].n); },
    async frameUsage(id) {
      const r = await c.query(`SELECT (SELECT count(*) FROM user_frames WHERE frame_id=$1) owners, (SELECT count(*) FROM frame_purchase_events WHERE frame_id=$1) purchases,
        (SELECT count(*) FROM admin_asset_assignments WHERE asset_type='frame' AND asset_id=$1) assignments`, [id]);
      return { owners: Number(r.rows[0].owners), purchases: Number(r.rows[0].purchases), assignments: Number(r.rows[0].assignments) };
    },
    async softDeleteFrame(id) { await c.query('UPDATE frames_catalog SET is_active=false, deleted_at=now(), updated_at=now() WHERE id=$1', [id]); },
    async deleteFrameHard(id) {
      const a = (await c.query('DELETE FROM frames_catalog WHERE id=$1 RETURNING asset_id, svga_asset_id', [id])).rows[0];
      if (a && a.asset_id) await c.query('DELETE FROM svg_assets WHERE id=$1', [a.asset_id]);
      if (a && a.svga_asset_id) await c.query('DELETE FROM svga_assets WHERE id=$1', [a.svga_asset_id]);
    },
    async findUserByPublicId(pid) { const r = await c.query('SELECT id, public_id, display_name, banned FROM users WHERE public_id=$1', [pid]); return r.rows[0] ? { id: Number(r.rows[0].id), public_id: r.rows[0].public_id, display_name: r.rows[0].display_name, banned: !!r.rows[0].banned } : null; },
    async getFrameExpiry(userId, frameId) { const r = await c.query('SELECT expires_at FROM user_frames WHERE user_id=$1 AND frame_id=$2 FOR UPDATE', [userId, frameId]); return r.rows[0] ? ms(r.rows[0].expires_at) : 0; },
    async setFrameAdmin(userId, frameId, expMs, adminId) {
      await c.query(`INSERT INTO user_frames(user_id,frame_id,expires_at,source,assigned_by) VALUES($1,$2,to_timestamp($3/1000.0),'admin',$4)
        ON CONFLICT (user_id,frame_id) DO UPDATE SET expires_at=EXCLUDED.expires_at`, [userId, frameId, expMs, adminId]);
    },
    async deleteUserFrame(userId, frameId) {
      await c.query('DELETE FROM user_frames WHERE user_id=$1 AND frame_id=$2', [userId, frameId]);
      await c.query('UPDATE users SET equipped_frame=NULL WHERE id=$1 AND equipped_frame=$2', [userId, frameId]);
    },
    async insertAssignment(o) {
      await c.query(`INSERT INTO admin_asset_assignments(admin_id,user_id,asset_type,asset_id,action,duration_days,expires_at,note) VALUES($1,$2,$3,$4,$5,$6,CASE WHEN $7::double precision IS NULL THEN NULL ELSE to_timestamp($7/1000.0) END,$8)`,
        [o.adminId, o.userId, o.assetType, o.assetId, o.action, o.durationDays, o.expiresAt, o.note || '']);
    },
    async insertNotification(userId, n) { await c.query('INSERT INTO user_notifications(user_id,kind,title,body,meta) VALUES($1,$2,$3,$4,$5::jsonb)', [userId, n.kind, n.title, n.body || '', JSON.stringify(n.meta || {})]); },
    async audit(actorId, action, target, details) { await c.query('INSERT INTO audit_log(actor_id,action,target,details) VALUES($1,$2,$3,$4::jsonb)', [actorId, action, String(target), JSON.stringify(details || {})]); },

    async insertGift(o) {
      const r = await c.query(`INSERT INTO gifts_catalog(id,name,category,diamond_cost,bean_reward,active,is_custom,description,video_url,thumbnail_url,duration_ms,created_by,media_kind,svg_asset_id,svg_url,original_filename)
        VALUES($1,$2,'customized',$3,$4,$5,true,$6,NULL,$7,$8,$9,'svg',$10,$7,$11) RETURNING ${GIFT_COLS}`,
      [o.id, o.name, o.price, o.beanReward, o.isActive, o.description, o.svgUrl, o.durationMs, o.createdBy, o.assetId, o.originalFilename]);
      return giftRow(r.rows[0]);
    },
    async getGiftRow(id, forUpdate) { const r = await c.query(`SELECT ${GIFT_COLS} FROM gifts_catalog WHERE id=$1 AND media_kind='svg'${forUpdate ? ' FOR UPDATE' : ''}`, [id]); return giftRow(r.rows[0]) || null; },
    async updateGift(id, patch) { const s = setClause(GIFT_SET, patch, 2); const r = await c.query(`UPDATE gifts_catalog SET ${s.sql}, updated_at=now() WHERE id=$1 AND media_kind='svg' RETURNING ${GIFT_COLS}`, [id, ...s.vals]); return giftRow(r.rows[0]); },
    async giftUsage(id) { return Number((await c.query('SELECT count(*) n FROM gift_transactions WHERE gift_id=$1', [id])).rows[0].n); },
    async softDeleteGift(id) { await c.query('UPDATE gifts_catalog SET active=false, deleted_at=now(), updated_at=now() WHERE id=$1', [id]); },
    async deleteGiftHard(id) {
      const a = (await c.query('DELETE FROM gifts_catalog WHERE id=$1 RETURNING svg_asset_id', [id])).rows[0];
      if (a && a.svg_asset_id) await c.query('DELETE FROM svg_assets WHERE id=$1', [a.svg_asset_id]);
    }
  };
}

module.exports = {
  tx: (fn) => withTx((c) => fn(txApi(c))),
  async listFramesAdmin({ q, status, limit, offset }) {
    const r = await getPool().query(`SELECT ${FRAME_COLS.split(',').map((x) => 'f.' + x).join(',')}, (SELECT count(*) FROM user_frames uf WHERE uf.frame_id=f.id AND uf.expires_at>now()) AS owners
      FROM frames_catalog f WHERE f.deleted_at IS NULL AND ($1::text IS NULL OR f.name ILIKE $1 ESCAPE '\\' OR f.id ILIKE $1 ESCAPE '\\' OR COALESCE(f.original_filename,'') ILIKE $1 ESCAPE '\\')
      AND ($2='all' OR ($2='active' AND f.is_active) OR ($2='inactive' AND NOT f.is_active)) ORDER BY f.created_at DESC, f.id LIMIT $3 OFFSET $4`, [like(q), status, limit, offset]);
    return r.rows.map(frameRow);
  },
  async frameCounts() { const r = (await getPool().query('SELECT count(*) total, count(*) FILTER (WHERE is_active) active, count(*) FILTER (WHERE NOT is_active) inactive FROM frames_catalog WHERE deleted_at IS NULL')).rows[0]; return { total: Number(r.total), active: Number(r.active), inactive: Number(r.inactive) }; },
  async listGiftsAdmin({ q, status, limit, offset }) {
    const r = await getPool().query(`SELECT ${GIFT_COLS.split(',').map((x) => 'g.' + x).join(',')}, (SELECT count(*) FROM gift_transactions t WHERE t.gift_id=g.id) AS sent
      FROM gifts_catalog g WHERE g.media_kind='svg' AND g.deleted_at IS NULL AND ($1::text IS NULL OR g.name ILIKE $1 ESCAPE '\\' OR g.id ILIKE $1 ESCAPE '\\' OR COALESCE(g.original_filename,'') ILIKE $1 ESCAPE '\\')
      AND ($2='all' OR ($2='active' AND g.active) OR ($2='inactive' AND NOT g.active)) ORDER BY g.created_at DESC, g.id LIMIT $3 OFFSET $4`, [like(q), status, limit, offset]);
    return r.rows.map(giftRow);
  },
  async giftCounts() { const r = (await getPool().query("SELECT count(*) total, count(*) FILTER (WHERE active) active, count(*) FILTER (WHERE NOT active) inactive FROM gifts_catalog WHERE media_kind='svg' AND deleted_at IS NULL")).rows[0]; return { total: Number(r.total), active: Number(r.active), inactive: Number(r.inactive) }; },
  async listAssignments({ userPublicId, assetType, limit }) {
    const r = await getPool().query(`SELECT a.id, a.asset_type, a.asset_id, a.action, a.duration_days, a.expires_at, a.note, a.created_at, u.public_id AS user_id, ad.public_id AS admin_id
      FROM admin_asset_assignments a JOIN users u ON u.id=a.user_id JOIN users ad ON ad.id=a.admin_id
      WHERE ($1::text IS NULL OR u.public_id=$1) AND ($2::text IS NULL OR a.asset_type=$2) ORDER BY a.id DESC LIMIT $3`, [userPublicId, assetType, limit]);
    return r.rows.map((x) => ({ id: String(x.id), assetType: x.asset_type, assetId: x.asset_id, action: x.action, durationDays: x.duration_days, expiresAt: x.expires_at, note: x.note, at: x.created_at, userId: x.user_id, adminId: x.admin_id }));
  },
  async getAssetByStorageName(name) { const r = await getPool().query('SELECT content, sha256 FROM svg_assets WHERE storage_name=$1', [name]); return r.rows[0] || null; },
  async unreadNotifications(userId) { return (await getPool().query('SELECT id::text AS id, kind, title, body, meta, created_at AS at FROM user_notifications WHERE user_id=$1 AND read_at IS NULL ORDER BY id DESC LIMIT 20', [userId])).rows; },
  async markNotificationsRead(userId, ids) { if (ids.length) await getPool().query('UPDATE user_notifications SET read_at=now() WHERE user_id=$1 AND id=ANY($2::bigint[]) AND read_at IS NULL', [userId, ids]); }
};
