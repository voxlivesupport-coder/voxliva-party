'use strict';
// Everything a seller automatically gets, and loses again when the seller is removed:
//  - the permanent "Seller Treasure" frame (equipped at once; it is not sold in the shop, it is only ever given here or by the admin),
//  - the "seller" profile tag.
// `c` is a pg client/pool (so the caller's transaction covers it).
const FRAME_ID = 'seller_treasure';
const PERMANENT_MS = Date.UTC(9999, 11, 31);

async function grant(c, userId, adminId) {
  const frame = (await c.query('SELECT id, name FROM frames_catalog WHERE id=$1 AND deleted_at IS NULL', [FRAME_ID])).rows[0];
  if (frame) {
    await c.query(`INSERT INTO user_frames(user_id,frame_id,expires_at,source,assigned_by) VALUES($1,$2,to_timestamp($3/1000.0),'admin',$4)
      ON CONFLICT (user_id,frame_id) DO UPDATE SET expires_at=EXCLUDED.expires_at`, [userId, FRAME_ID, PERMANENT_MS, adminId || null]);
    await c.query('UPDATE users SET equipped_frame=$2 WHERE id=$1', [userId, FRAME_ID]);
    await c.query(`INSERT INTO admin_asset_assignments(admin_id,user_id,asset_type,asset_id,action,duration_days,expires_at,note) VALUES($1,$2,'frame',$3,'assign',NULL,to_timestamp($4/1000.0),'Seller created')`, [adminId || null, userId, FRAME_ID, PERMANENT_MS]);
  }
  await c.query("INSERT INTO user_tags(user_id,tag,granted_by) VALUES($1,'seller',$2) ON CONFLICT (user_id,tag) DO NOTHING", [userId, adminId || null]);
  return { frame: !!frame, tag: true };
}

async function revoke(c, userId, adminId) {
  const had = (await c.query('DELETE FROM user_frames WHERE user_id=$1 AND frame_id=$2', [userId, FRAME_ID])).rowCount > 0;
  await c.query('UPDATE users SET equipped_frame=NULL WHERE id=$1 AND equipped_frame=$2', [userId, FRAME_ID]);
  if (had) await c.query(`INSERT INTO admin_asset_assignments(admin_id,user_id,asset_type,asset_id,action,duration_days,expires_at,note) VALUES($1,$2,'frame',$3,'revoke',NULL,NULL,'Seller removed')`, [adminId || null, userId, FRAME_ID]);
  await c.query("DELETE FROM user_tags WHERE user_id=$1 AND tag='seller'", [userId]);
  return { frame: had, tag: true };
}
module.exports = { grant, revoke, FRAME_ID };
