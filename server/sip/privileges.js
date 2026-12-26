'use strict';
// SVIP privileges. level = lowest SVIP that unlocks it; m1 = also unlocked by the M1 tag (1,000,000+ diamonds gifted in total).
const M1 = 1000000;
const NEED = {
  hideVisitorRecords: { level: 2 }, avoidDisturbing: { level: 4, m1: true }, hideOnlineStatus: { level: 4 },
  viewVisitors: { level: 1, m1: true }, profileBackground: { level: 1 }, gifAvatar: { level: 6 }, roomPhotoTheme: { level: 1 },
};
const hasM1 = (u) => Number(u && u.gifted) >= M1;
const allowed = (u, key) => Number(u && u.sip_level) >= NEED[key].level || (!!NEED[key].m1 && hasM1(u));
const label = (key) => 'SVIP' + NEED[key].level + (NEED[key].m1 ? ' or M1' : '');
function locked(key) { const e = new Error('This feature needs ' + label(key)); e.code = 'svip_required'; e.status = 403; return e; }
module.exports = { M1, NEED, hasM1, allowed, label, locked };
