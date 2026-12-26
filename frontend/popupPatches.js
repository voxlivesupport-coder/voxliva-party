'use strict';
// Seat profile popup (room): shows the tapped user's REAL photo and, only if that user has a valid equipped frame (server-driven, seat data), their frame.
// The frame lives only inside this popup (a data-vx-mount element owned by this popup) - nothing else is decorated by it.
module.exports = [
  { name: 'room profile popup: real DP + that user\'s own active frame (was a letter placeholder)',
    find: "var big='@@LT@@div style=\"width:240px;height:240px;border-radius:50%;overflow:hidden;border:6px solid #fff;box-shadow:0 4px 20px rgba(0,0,0,.2)\">@@LT@@div class=\"gav\" style=\"background:'+u.color+';font-size:120px\">'+esc(u.name.charAt(0))+'@@LT@@/div>@@LT@@/div>',cp=S.cp[u.name]",
    replace: "var big=(function(){var ph=(typeof u.photo==='string'&&u.photo)?u.photo:null,fr=(u.frame&&window.VoxFrame&&window.VoxFrame.FRAMES&&window.VoxFrame.FRAMES[u.frame])||null,d=fr?200:240;var core='@@LT@@div style=\"width:'+d+'px;height:'+d+'px;border-radius:50%;overflow:hidden;border:6px solid #fff;box-shadow:0 4px 20px rgba(0,0,0,.2);box-sizing:border-box;background:'+u.color+'\">'+(ph?'@@LT@@img src=\"'+esc(ph)+'\" alt=\"\" style=\"width:100%;height:100%;object-fit:cover;display:block\">':'@@LT@@div class=\"gav\" style=\"background:'+u.color+';font-size:'+(fr?100:120)+'px\">'+esc(u.name.charAt(0))+'@@LT@@/div>')+'@@LT@@/div>';if(!fr)return core;var F=d*fr.size,x=d/2-F*fr.cx,y=d/2-F*fr.cy;return '@@LT@@div class=\"pcFrWrap\" style=\"position:relative;width:'+d+'px;height:'+d+'px;margin:'+Math.ceil(F*fr.cy-d/2)+'px auto '+Math.ceil(F*(1-fr.cy)-d/2)+'px\">'+core+'@@LT@@div data-vx-mount=\"'+u.frame+'\" style=\"position:absolute;left:'+x+'px;top:'+y+'px;width:'+F+'px;height:'+F+'px;max-width:none;pointer-events:none;z-index:6\">@@LT@@/div>@@LT@@/div>';})(),cp=S.cp[u.name]" },
  { name: "popup Remove Mic -> server seat kick",
    find: "$('#pcRm').onclick=function(){s.user=null;save();renderAll();closeSheet();};",
    replace: "($('#pcRm')||{}).onclick=function(){if(window.__rt&&__rt.ready){__rt.kick(i);closeSheet();return}s.user=null;save();renderAll();closeSheet();};" },
  { name: "popup Lock Seat -> server seat lock",
    find: "$('#pcLock').onclick=function(){s.user=null;s.locked=true;",
    replace: "($('#pcLock')||{}).onclick=function(){if(window.__rt&&__rt.ready){__rt.lockSeat(i,true);closeSheet();return}s.user=null;s.locked=true;" },
  { name: "popup Ban Chat -> server chat ban (toggle)",
    find: "$('#pcBanChat').onclick=function(){\n      var uid=",
    replace: "($('#pcBanChat')||{}).onclick=function(){\n      if(window.__rt&&__rt.ready){__rt.chatBan(String(u.pid));closeSheet();return}\n      var uid=" },
  { name: "popup Mute Voice -> server seat mute",
    find: "if(a==='mu'){s.muted=!s.muted;save();",
    replace: "if(a==='mu'){if(window.__rt&&__rt.ready){__rt.seatMute(i,!s.muted);closeSheet();return}s.muted=!s.muted;save();" },
  { name: 'popup: admin viewers (who do not see Set Admin) must not crash the handler chain',
    find: "$('#pcAd').onclick=function(){if(",
    replace: "($('#pcAd')||{}).onclick=function(){if(" }
];
