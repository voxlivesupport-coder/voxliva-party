'use strict';
// Persistence / isolation patches (2026-11-28): what a device remembers is scoped to ONE account and ONE room, and room settings go to the server.
const G = 'window.__rt&&__rt.ready';
module.exports = [
  { name: 'room: local room state is stored per ACCOUNT and per ROOM (was one shared key for every account/room on the device)',
    find: "var LS='vr_state_v2';\nvar CFG=null;try{if(parent&&parent!==window&&parent.ppRoomCfg)CFG=parent.ppRoomCfg()}catch(e){}",
    replace: "var CFG=null;try{if(parent&&parent!==window&&parent.ppRoomCfg)CFG=parent.ppRoomCfg()}catch(e){}\nvar LS='vr_state_v3:'+(function(){try{return String(parent.PP.id)}catch(e){return '0'}})()+':'+(CFG?String(CFG.roomId):'0');" },
  { name: 'room: a live room never starts from remembered seats / cover photo / gift ranking (the server snapshot is the truth)',
    find: "try{var j=JSON.parse(localStorage.getItem(LS)||'null');if(j&&j.seats&&j.seats.length===8)S=Object.assign(def(),j);}catch(e){}",
    replace: "try{var j=JSON.parse(localStorage.getItem(LS)||'null');if(j&&j.seats&&j.seats.length===8)S=Object.assign(def(),j);}catch(e){}\ntry{if(CFG&&parent.VOX_ROOM_ID){var _d0=def();S.seats=_d0.seats;S.ownerOn=false;S.ownerMe=false;S.roomPhoto=null;S.hostPhoto=CFG.hostPhoto||null;S.contrib=[];S.pk=null}}catch(e){}" },
  { name: 'profile gift wall: stored per account (was one key for every account on the device)',
    find: "function gifts(){var o={};try{o=JSON.parse(localStorage.getItem('vl_gifts')||'null')||{}}catch(e){}return o;}\nwindow.vlReceiveGift=function(key,name,count){var o=gifts();o[key]=o[key]||{n:name||key,c:0};o[key].c+=(count||1);try{localStorage.setItem('vl_gifts',JSON.stringify(o))}catch(e){}paint()};",
    replace: "function vlK(){return 'vl_gifts:'+(window.PP?window.PP.id:'0')}\nfunction gifts(){var o={};try{o=JSON.parse(localStorage.getItem(vlK())||'null')||{}}catch(e){}return o;}\nwindow.vlReceiveGift=function(key,name,count){var o=gifts();o[key]=o[key]||{n:name||key,c:0};o[key].c+=(count||1);try{localStorage.setItem(vlK(),JSON.stringify(o))}catch(e){}paint()};" }
];
