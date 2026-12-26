'use strict';
// Speaking ring: the old "only my own seat glows" logic now asks spkSeat()/spkHost() (frontend/room-bridge.inc.js), which also knows
// about the other speakers (relayed by the server) and about music playing. Falls back to the old rule when the bridge is absent.
module.exports = [
  { name: 'speak-fire: seats interval',
    find: "e.classList.toggle('speak',!!(t&&i===o&&!S.seats[i].muted));",
    replace: "e.classList.toggle('speak',!!(typeof spkSeat==='function'?spkSeat(i):(t&&i===o&&!S.seats[i].muted)));" },
  { name: 'speak-fire: top seat interval',
    find: "$('#hostAv').classList.toggle('speak',!!(S.ownerOn&&t&&(!window.__rt||!__rt.ready||S.ownerMe)));",
    replace: "$('#hostAv').classList.toggle('speak',!!(typeof spkHost==='function'?spkHost():(S.ownerOn&&t&&(!window.__rt||!__rt.ready||S.ownerMe))));" },
  { name: 'speak-fire: seats render',
    find: "var spk=(s.user&&s.user.me&&micOn&&!s.muted&&iTalk())?' speak':'';",
    replace: "var spk=(typeof spkSeat==='function'?spkSeat(i):(s.user&&s.user.me&&micOn&&!s.muted&&iTalk()))?' speak':'';" },
  { name: 'speak-fire: top seat render',
    find: "_ha.classList.toggle('speak',!!(S.ownerOn&&micOn&&iTalk()&&(!window.__rt||!__rt.ready||S.ownerMe)))",
    replace: "_ha.classList.toggle('speak',!!(typeof spkHost==='function'?spkHost():(S.ownerOn&&micOn&&iTalk()&&(!window.__rt||!__rt.ready||S.ownerMe))))" },
];
