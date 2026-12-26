'use strict';
const { M1, NEED } = require('./privileges');
const COLS = { hideVisitorRecords: 'hide_visitor_records', avoidDisturbing: 'avoid_disturbing', hideOnlineStatus: 'hide_online_status' };
async function sweep(pool) {
  for (const [key, col] of Object.entries(COLS)) {
    const orM1 = NEED[key].m1 ? ` AND NOT EXISTS (SELECT 1 FROM user_stats s WHERE s.user_id=u.id AND s.gifted >= ${M1})` : '';
    await pool.query(`UPDATE users u SET ${col}=false WHERE u.${col} AND NOT EXISTS (SELECT 1 FROM sip_memberships m WHERE m.user_id=u.id AND m.status='active' AND m.expires_at>now() AND m.level >= ${NEED[key].level})` + orM1);
  }
}
function start(pool) {
  const run = () => sweep(pool).catch((e) => console.error('[svip] sweep failed:', e && e.message));
  run(); const t = setInterval(run, 60000); if (t.unref) t.unref();
}
module.exports = { sweep, start };
