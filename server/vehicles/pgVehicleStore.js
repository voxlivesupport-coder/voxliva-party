'use strict';
// PostgreSQL store for server/vehicles/vehicleService.js (and the SVGA bytes of admin-uploaded frames).
// UNVERIFIED in the build sandbox (no PostgreSQL there): run `npm run migrate`, then try the Admin > Vehicles upload and a purchase.
const { getPool, withTx } = require('../db');

const num = (v) => (v === null || v === undefined ? v : Number(v));
const ms = (v) => (v ? new Date(v).getTime() : 0);
const COLS = 'id,name,asset_path,svga_asset_id,original_filename,diamond_price,duration_days,is_active,width,height,fps,frames,has_audio,bytes,created_at,updated_at,deleted_at';
const row = (r) => r && ({
  id: r.id, name: r.name, asset: r.asset_path, svgaAssetId: r.svga_asset_id, originalFilename: r.original_filename, price: num(r.diamond_price),
  days: r.duration_days == null ? null : Number(r.duration_days), active: !!r.is_active && !r.deleted_at, width: num(r.width), height: num(r.height), fps: num(r.fps), frames: num(r.frames),
  seconds: r.fps && r.frames ? Math.round((Number(r.frames) / Number(r.fps)) * 100) / 100 : null, hasAudio: !!r.has_audio, bytes: num(r.bytes),
  createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at, owners: r.owners === undefined ? undefined : num(r.owners)
});
const SET = { name: 'name', price: 'diamond_price', days: 'duration_days', active: 'is_active' };
const like = (q) => (q ? '%' + String(q).replace(/[\\%_]/g, (c) => '\\' + c) + '%' : null);

// Methods shared by the vehicle store's transactions AND the wallet store's transactions (a purchase must debit Diamonds and grant the
// vehicle in ONE transaction, so pgWalletStore spreads these into its own tx API).
function vehicleOps(c) {
  return {
    async getVehicleDef(id, any) { const r = await c.query(`SELECT ${COLS} FROM vehicles_catalog WHERE id=$1${any ? '' : ' AND is_active AND deleted_at IS NULL'}`, [String(id)]); return row(r.rows[0]) || null; },
    async getVehicleExpiry(userId, vehicleId) { const r = await c.query('SELECT expires_at FROM user_vehicles WHERE user_id=$1 AND vehicle_id=$2 FOR UPDATE', [userId, vehicleId]); return r.rows[0] ? ms(r.rows[0].expires_at) : 0; },
    async setVehicleExpiry(userId, vehicleId, expMs) {
      await c.query(`INSERT INTO user_vehicles(user_id,vehicle_id,expires_at) VALUES ($1,$2,to_timestamp($3/1000.0)) ON CONFLICT (user_id,vehicle_id) DO UPDATE SET expires_at=EXCLUDED.expires_at`, [userId, vehicleId, expMs]);
    },
    async insertVehiclePurchase(o) {
      await c.query(`INSERT INTO vehicle_purchase_events(user_id,vehicle_id,price_diamonds,purchased_at,expires_at,idempotency_key) VALUES ($1,$2,$3,to_timestamp($4/1000.0),to_timestamp($5/1000.0),$6) ON CONFLICT (user_id,idempotency_key) DO NOTHING`,
        [o.userId, o.vehicleId, o.price, o.purchasedAt, o.expiresAt, o.idempotencyKey]);
    },
    async setEquippedVehicle(userId, vehicleId) { await c.query('UPDATE users SET equipped_vehicle=$2 WHERE id=$1', [userId, vehicleId]); }
  };
}

function txApi(c) {
  return {
    ...vehicleOps(c),
    async insertSvgaAsset(o) {
      const i = o.info || {};
      await c.query('INSERT INTO svga_assets(id,kind,original_filename,storage_name,sha256,bytes,content,width,height,fps,frames,has_audio,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
        [o.id, o.kind, o.originalFilename, o.storageName, o.sha256, o.bytes, o.content, i.width || null, i.height || null, i.fps || null, i.frames || null, !!i.hasAudio, o.createdBy]);
    },
    async insertFrameSvga(o) {
      const i = o.info || {};
      await c.query(`INSERT INTO frames_catalog(id,name,kind,asset_path,svga_asset_id,original_filename,diamond_price,duration_days,is_active,fit_size,fit_cx,fit_cy,native_px,created_by)
        VALUES($1,$2,'svga',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [o.id, o.name, o.assetPath, o.svgaAssetId, o.originalFilename, o.price, o.days, o.active, o.fitSize, o.fitCx, o.fitCy, i.width || 512, o.createdBy]);
    },
    async insertVehicle(o) {
      const i = o.info || {};
      const r = await c.query(`INSERT INTO vehicles_catalog(id,name,asset_path,svga_asset_id,original_filename,diamond_price,duration_days,is_active,width,height,fps,frames,has_audio,bytes,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING ${COLS}`,
      [o.id, o.name, o.assetPath, o.svgaAssetId, o.originalFilename, o.price, o.days, o.active, i.width || null, i.height || null, i.fps || null, i.frames || null, !!i.hasAudio, o.bytes, o.createdBy]);
      return row(r.rows[0]);
    },
    async getVehicleRow(id, forUpdate) { const r = await c.query(`SELECT ${COLS} FROM vehicles_catalog WHERE id=$1${forUpdate ? ' FOR UPDATE' : ''}`, [id]); return row(r.rows[0]) || null; },
    async updateVehicle(id, patch) {
      const sets = [], vals = [];
      for (const [k, v] of Object.entries(patch)) { if (!SET[k]) throw new Error('unknown field ' + k); vals.push(v); sets.push(`${SET[k]}=$${vals.length + 1}`); }
      const r = await c.query(`UPDATE vehicles_catalog SET ${sets.join(', ')}, updated_at=now() WHERE id=$1 RETURNING ${COLS}`, [id, ...vals]);
      return row(r.rows[0]);
    },
    async countVehicleOwners(id, nowMs) { return Number((await c.query('SELECT count(*) n FROM user_vehicles WHERE vehicle_id=$1 AND expires_at>to_timestamp($2/1000.0)', [id, nowMs])).rows[0].n); },
    async vehicleUsage(id) {
      const r = await c.query(`SELECT (SELECT count(*) FROM user_vehicles WHERE vehicle_id=$1) owners, (SELECT count(*) FROM vehicle_purchase_events WHERE vehicle_id=$1) purchases,
        (SELECT count(*) FROM admin_asset_assignments WHERE asset_type='vehicle' AND asset_id=$1) assignments`, [id]);
      return { owners: Number(r.rows[0].owners), purchases: Number(r.rows[0].purchases), assignments: Number(r.rows[0].assignments) };
    },
    async softDeleteVehicle(id) { await c.query('UPDATE vehicles_catalog SET is_active=false, deleted_at=now(), updated_at=now() WHERE id=$1', [id]); },
    async deleteVehicleHard(id) {
      const a = (await c.query('DELETE FROM vehicles_catalog WHERE id=$1 RETURNING svga_asset_id', [id])).rows[0];
      if (a && a.svga_asset_id) await c.query('DELETE FROM svga_assets WHERE id=$1', [a.svga_asset_id]);
    },
    async findUserByPublicId(pid) { const r = await c.query('SELECT id, public_id FROM users WHERE public_id=$1', [pid]); return r.rows[0] ? { id: Number(r.rows[0].id), public_id: r.rows[0].public_id } : null; },
    async setVehicleAdmin(userId, vehicleId, expMs, adminId) {
      await c.query(`INSERT INTO user_vehicles(user_id,vehicle_id,expires_at,source,assigned_by) VALUES($1,$2,to_timestamp($3/1000.0),'admin',$4) ON CONFLICT (user_id,vehicle_id) DO UPDATE SET expires_at=EXCLUDED.expires_at`, [userId, vehicleId, expMs, adminId]);
    },
    async deleteUserVehicle(userId, vehicleId) {
      await c.query('DELETE FROM user_vehicles WHERE user_id=$1 AND vehicle_id=$2', [userId, vehicleId]);
      await c.query('UPDATE users SET equipped_vehicle=NULL WHERE id=$1 AND equipped_vehicle=$2', [userId, vehicleId]);
    },
    async insertAssignment(o) {
      await c.query(`INSERT INTO admin_asset_assignments(admin_id,user_id,asset_type,asset_id,action,duration_days,expires_at,note) VALUES($1,$2,$3,$4,$5,$6,CASE WHEN $7::double precision IS NULL THEN NULL ELSE to_timestamp($7/1000.0) END,$8)`,
        [o.adminId, o.userId, o.assetType, o.assetId, o.action, o.durationDays, o.expiresAt, o.note || '']);
    },
    async insertNotification(userId, n) { await c.query('INSERT INTO user_notifications(user_id,kind,title,body,meta) VALUES($1,$2,$3,$4,$5::jsonb)', [userId, n.kind, n.title, n.body || '', JSON.stringify(n.meta || {})]); },
    async audit(actorId, action, target, details) { await c.query('INSERT INTO audit_log(actor_id,action,target,details) VALUES($1,$2,$3,$4::jsonb)', [actorId, action, String(target), JSON.stringify(details || {})]); }
  };
}

module.exports = {
  vehicleOps,
  tx: (fn) => withTx((c) => fn(txApi(c))),
  async listCatalog({ all }) { return (await getPool().query(`SELECT ${COLS} FROM vehicles_catalog${all ? '' : ' WHERE is_active AND deleted_at IS NULL'} ORDER BY created_at, id`)).rows.map(row); },
  // Owned + still valid. Expired rows are removed (and an equipped expired vehicle is cleared) when the owner opens the shop.
  async listOwned(userId, nowMs) {
    const p = getPool();
    await p.query('UPDATE users SET equipped_vehicle=NULL WHERE id=$1 AND equipped_vehicle IS NOT NULL AND NOT EXISTS (SELECT 1 FROM user_vehicles v WHERE v.user_id=$1 AND v.vehicle_id=users.equipped_vehicle AND v.expires_at>to_timestamp($2/1000.0))', [userId, nowMs]);
    await p.query('DELETE FROM user_vehicles WHERE user_id=$1 AND expires_at<=to_timestamp($2/1000.0)', [userId, nowMs]);
    const r = await p.query('SELECT v.vehicle_id, v.expires_at, (u.equipped_vehicle = v.vehicle_id) AS equipped FROM user_vehicles v JOIN users u ON u.id=v.user_id WHERE v.user_id=$1 AND v.vehicle_id NOT IN (SELECT id FROM vehicles_catalog WHERE deleted_at IS NOT NULL) AND v.expires_at>to_timestamp($2/1000.0)', [userId, nowMs]);
    return r.rows.map((x) => ({ vehicleId: x.vehicle_id, expiresAt: x.expires_at, equipped: !!x.equipped }));
  },
  // The vehicle that plays when this user enters a room: equipped, still owned (server clock) and still sellable-or-owned (archived ones still play for current owners).
  async equippedVehicleOf(userId, nowMs) {
    const r = await getPool().query(`SELECT ${COLS.split(',').map((x) => 'c.' + x).join(',')} FROM users u JOIN user_vehicles v ON v.user_id=u.id AND v.vehicle_id=u.equipped_vehicle AND v.expires_at>to_timestamp($2/1000.0)
      JOIN vehicles_catalog c ON c.id=v.vehicle_id WHERE u.id=$1 AND c.deleted_at IS NULL`, [userId, nowMs]);
    return row(r.rows[0]) || null;
  },
  async listAdmin({ q, status, limit, offset }) {
    const r = await getPool().query(`SELECT ${COLS.split(',').map((x) => 'c.' + x).join(',')}, (SELECT count(*) FROM user_vehicles uv WHERE uv.vehicle_id=c.id AND uv.expires_at>now()) AS owners
      FROM vehicles_catalog c WHERE c.deleted_at IS NULL AND ($1::text IS NULL OR c.name ILIKE $1 ESCAPE '\\' OR c.id ILIKE $1 ESCAPE '\\' OR COALESCE(c.original_filename,'') ILIKE $1 ESCAPE '\\')
      AND ($2='all' OR ($2='active' AND c.is_active) OR ($2='inactive' AND NOT c.is_active)) ORDER BY c.created_at DESC, c.id LIMIT $3 OFFSET $4`, [like(q), status, limit, offset]);
    return r.rows.map(row);
  },
  async counts() { const r = (await getPool().query('SELECT count(*) total, count(*) FILTER (WHERE is_active) active, count(*) FILTER (WHERE NOT is_active) inactive FROM vehicles_catalog WHERE deleted_at IS NULL')).rows[0]; return { total: Number(r.total), active: Number(r.active), inactive: Number(r.inactive) }; },
  async getSvgaByStorageName(name) { const r = await getPool().query('SELECT content, sha256 FROM svga_assets WHERE storage_name=$1', [name]); return r.rows[0] || null; }
};
