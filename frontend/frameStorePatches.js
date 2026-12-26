'use strict';
// Store can be opened from the embedded room UI. Resolve the authenticated bridge
// from this window first, then same-origin parent (where vox-api.js / vox-room.js live).
const LT = '@@LT@@';
module.exports = [
  {
    name: 'store: Vehicles tab (opens the account-level Vehicle Store above the room)',
    find: "var TB=[['frames','Frames'],['mine','My Items']];",
    replace: "var TB=[['frames','Frames'],['vehicles','Vehicles'],['mine','My Items']];"
  },
  {
    name: 'store: tapping Vehicles hands over to the Vehicle Store (parent page)',
    find: "ov.querySelectorAll('[data-t]').forEach(function(e){e.onclick=function(){cur=e.dataset.t;draw();};});",
    replace: "ov.querySelectorAll('[data-t]').forEach(function(e){e.onclick=function(){if(e.dataset.t==='vehicles'){var P=null;try{P=(window.VoxStore&&window)||(window.parent&&window.parent.VoxStore&&window.parent)}catch(x){}if(P){ov.remove();P.VoxStore.open('vehicles');}else toast('Vehicle store is loading, try again');return;}cur=e.dataset.t;draw();};});"
  },
  {
    name: 'frame store: add authenticated top-page inventory loader and actions',
    find: "  var cur=tab||'frames';\n  var frameShopTimer=setInterval(function(){",
    replace: `  var cur=tab||'frames';
  S.inv=S.inv||{};S.inv.frames={};S.frame=null; /* ownership/equip is per ACCOUNT and comes only from the server: never show remembered local state */
  function frameBridge(){try{if(window.VoxApi&&window.VoxRoom)return window;if(window.parent&&window.parent!==window&&window.parent.VoxApi&&window.parent.VoxRoom)return window.parent;}catch(e){}return null;}
  function storeError(e){if(window.console)console.error('[VoxFrameStore]',e);var c=e&&e.code,m=e&&e.message||'Could not connect to the server';if(c==='insufficient_funds'||c==='insufficient_balance')m='Not enough diamonds for this purchase';else if(c==='unauthorized'||c==='no_session'||/unauthor|session|token/i.test(m))m='Your session expired. Please sign in again';toast(m);}
  function storeLoadFrames(){
    var bridge=frameBridge();if(!bridge||!bridge.VoxRoom.frames)return Promise.reject(new Error('Frame service is not loaded (parent API bridge unavailable)'));
    return bridge.VoxApi.ensureToken().then(function(){return bridge.VoxRoom.frames();}).then(function(r){
      var inv={},eq=null;(r.owned||[]).forEach(function(o){var t=Date.parse(o.expiresAt);if(t>Date.now()){inv[o.frameId]=t;if(o.equipped)eq=o.frameId;}});
      S.inv=S.inv||{};S.inv.frames=inv;S.frame=eq;var b=$('#stBal');if(b)b.textContent=S.coins.toLocaleString('en-US');return r;
    });
  }
  function storeBuyFrame(f,done){
    var bridge=frameBridge();if(!bridge||!bridge.VoxRoom.buyFrame){storeError(new Error('Frame service is not loaded (parent API bridge unavailable)'));return;}
    bridge.VoxApi.ensureToken().then(function(){return bridge.VoxRoom.buyFrame(f.id).then(function(){return bridge.VoxRoom.equipFrame(f.id)});}).then(storeLoadFrames).then(function(){toast('Purchased '+f.name);if(done)done();if(window.VoxFrame)window.VoxFrame.refresh();},storeError);
  }
  function storeEquipFrame(id,done){
    var bridge=frameBridge();if(!bridge||!bridge.VoxRoom.equipFrame){storeError(new Error('Frame service is not loaded (parent API bridge unavailable)'));return;}
    bridge.VoxApi.ensureToken().then(function(){return bridge.VoxRoom.equipFrame(id);}).then(storeLoadFrames).then(function(){if(done)done();if(window.VoxFrame)window.VoxFrame.refresh();},storeError);
  }
  var frameShopTimer=setInterval(function(){`,
  },
  {
    name: 'frame store: expiry refresh uses parent-page authenticated API',
    find: "if(typeof RT!=='undefined'&&RT.loadFrames)RT.loadFrames();",
    replace: "storeLoadFrames().then(draw).catch(storeError);"
  },
  {
    name: 'frame store: mount the real SVGA preview directly after card render',
    find: "    $('#stBack').onclick=function(){ov.remove();};",
    replace: `    if(window.VoxFrame&&window.VoxFrame.mount)ov.querySelectorAll('[data-vx-mount="golden_fire_swirl"]').forEach(function(el){window.VoxFrame.mount(el,'golden_fire_swirl');});
    $('#stBack').onclick=function(){ov.remove();};`
  },
  {
    name: 'frame store: one avatar-relative frame geometry for seats, host seat and detail preview',
    find: "function frameWrap(f,d,l,t){return '@@LT@@div style=\"position:absolute;left:'+l+'px;top:'+t+'px;width:'+d+'px;height:'+d+'px;pointer-events:none;z-index:6\">'+frmImg(f,d)+'@@LT@@/div>';}",
    replace: "function frameWrap(f,d,l,t){var g=(window.VoxFrame&&window.VoxFrame.FRAMES&&window.VoxFrame.FRAMES.golden_fire_swirl)||{size:2.22,cx:0.5,cy:0.479},F=d*g.size,x=l+d/2-F*g.cx,y=t+d/2-F*g.cy;return '@@LT@@div data-vx-mount=\"golden_fire_swirl\" class=\"vx-fr-inline\" aria-label=\"Golden Fire Swirl animated frame\" style=\"position:absolute;left:'+x+'px;top:'+y+'px;width:'+F+'px;height:'+F+'px;max-width:none;pointer-events:none;z-index:6\">@@LT@@/div>';}"
  },
  {
    name: 'frame store: equip uses parent API instead of room-only RT bridge',
    find: "var u=d.querySelector('#dvUse');if(u)u.onclick=function(){if(typeof RT!=='undefined'&&RT.equipFrame){RT.equipFrame(use?null:f.id,function(){toast(use?'Frame removed':f.name+' frame equipped');renderAll();paint();draw();});return;}toast('Connect to the server to equip this frame');};",
    replace: "var u=d.querySelector('#dvUse');if(u)u.onclick=function(){storeEquipFrame(use?null:f.id,function(){toast(use?'Frame removed':f.name+' frame equipped');renderAll();paint();draw();});};"
  },
  {
    name: 'frame store: purchase uses parent API instead of room-only RT bridge',
    find: "d.querySelector('#dvBuy').onclick=function(){if(typeof RT!=='undefined'&&RT.buyFrame){RT.buyFrame(f,function(){paint();draw();});return;}toast('Connect to the server to purchase this frame');};",
    replace: "d.querySelector('#dvBuy').onclick=function(){storeBuyFrame(f,function(){paint();draw();});};"
  },
  {
    name: 'frame store: fetch owned frames from server when opening Store',
    find: "  draw();\n}\n\nrenderAll();",
    replace: "  draw();\n  storeLoadFrames().then(draw).catch(storeError);\n}\n\nrenderAll();"
  }
];
