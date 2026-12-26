'use strict';
// Admin / Seller profile tags next to the level badge (own profile, other users' profile, room profile card).
// Compact tags: the number is the REFERENCE height (level badge + ~10 %); vox-tags.js caps the width so no tag is longer than ~3x that height.
// Tags are given only from the admin control panel by user ID; this only displays server data (profile.tags). Client code: public/js/vox-tags.js.
module.exports = [
  { name: 'tags: own profile (next to level badge)',
    find: "var p=document.getElementById('pfLv');if(p)p.innerHTML=ppLvBadgeMe(30);",
    replace: "var p=document.getElementById('pfLv');if(p)p.innerHTML=ppLvBadgeMe(26);if(p&&window.VoxTags)VoxTags.putMe(p,26);" },
  { name: "tags: another user's profile (next to level)",
    find: "var lv=$('vu-level');if(lv)lv.textContent='Level '+(pr.level||cur.level||1);",
    replace: "var lv=$('vu-level');if(lv)lv.innerHTML=ppLvBadge(pr.level||cur.level||1,28);if(lv&&window.VoxTags)VoxTags.put(lv,pr.tags,26);" },
  { name: 'tags: room profile card (next to level pill)',
    find: "lvPill(u,84)+''+(u.admin?",
    replace: "lvPill(u,78)+''+(function(){try{return parent.VoxTags?parent.VoxTags.html(u.tags,78):''}catch(e){return ''}})()+(u.admin?" },
  { name: 'profile: multi-line bio box (500 characters)',
    find: '<input id="bio" maxlength="100" placeholder="Introduce yourself"/>',
    replace: '<textarea id="bio" maxlength="500" rows="6" placeholder="Introduce yourself"></textarea>' },
];
