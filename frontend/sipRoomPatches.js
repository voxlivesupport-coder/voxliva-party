'use strict';
// SVIP tag in the live room: badge + coloured (optionally animated) name under every seat. Data = seat.user.sip (server payload, sanitised in room-bridge.inc.js).
module.exports = [
  { name: 'sip: seat label shows SVIP badge + coloured/animated name',
    find: "+esc(s.user?(s.user.name||S.hostName):'No.'+(i+1))+'@@LT@@/div>';",
    replace: "+(s.user?vxSipName(s.user,s.user.name||S.hostName):esc('No.'+(i+1)))+'@@LT@@/div>'+'';" },
  { name: 'sip: helpers next to mySeat()',
    find: "function mySeat(){return S.seats.findIndex(function(s){return s.user&&s.user.me});}",
    replace: "function mySeat(){return S.seats.findIndex(function(s){return s.user&&s.user.me});}\n"
      + "function vxSipName(u,t){var s=u&&u.sip;t=esc(t);if(!s)return t;return '@@LT@@span class=\"vxsn'+(s.animationEnabled?' vxan':'')+'\" style=\"--c:'+s.color+';color:'+s.color+'\">'+t+'@@LT@@/span>';}\n"
      + "function vxSipBadge(s,l,t){var b=s.badgeAsset?'@@LT@@img alt=\"\" src=\"'+s.badgeAsset+'\">':'@@LT@@i style=\"color:'+s.color+';border-color:'+s.color+'\">'+esc(s.tagName||('SVIP '+s.level))+'@@LT@@/i>';return '@@LT@@div class=\"vxsb abs'+(s.animationEnabled?' vxan':'')+'\" style=\"left:'+l+'px;top:'+t+'px;width:186px\">'+b+'@@LT@@/div>';}" }
];
