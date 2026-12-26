'use strict';
// Dynamic SVG frames: the in-room Store / My Items / detail preview read the admin-managed catalog from the server instead of one hard-coded frame.
// These patches run AFTER frameStorePatches.js (they match the text it produced).
const LT = '@@LT@@';
module.exports = [
  { name: 'dynamic frames: catalog from server replaces the hard-coded FRAMES list',
    find: String.raw`S.inv=S.inv||{};S.inv.frames=inv;S.frame=eq;var b=$('#stBal');`,
    replace: String.raw`S.inv=S.inv||{};S.inv.frames=inv;S.frame=eq;
      (function(){var cat=(r.catalog||[]).map(function(c){return {c:c,tab:'frames'};}).concat((r.ownedArt||[]).map(function(c){return {c:c,tab:'hidden'};}));
        if(!cat.length)return;
        if(window.VoxFrame&&window.VoxFrame.register)window.VoxFrame.register(cat.map(function(x){return x.c;}));
        FRAMES.length=0;cat.forEach(function(x){FRAMES.push({id:x.c.id,name:x.c.name,days:x.c.days,price:Number(x.c.price)||0,tab:x.tab,kind:x.c.kind,img:x.c.asset,w:400,h:400,cx:200,cy:200,r:150});});})();
      var b=$('#stBal');` },
  { name: 'dynamic frames: shop card preview uses the card frame id',
    find: String.raw`data-vx-mount="golden_fire_swirl" aria-label="Golden Fire Swirl animated frame preview"`,
    replace: String.raw`data-vx-mount="'+f.id+'" aria-label="'+esc(f.name)+' animated frame preview"` },
  { name: 'dynamic frames: shop price line comes from the server price and duration',
    find: String.raw`'15 Days / '+dia(34)+' 500,000')`,
    replace: String.raw`(f.days==null?'Permanent':f.days+' Days')+' / '+dia(34)+' '+Number(f.price).toLocaleString('en-US'))` },
  { name: 'dynamic frames: My Items shows Permanent instead of a countdown for permanent frames',
    find: String.raw`formatFrameTime(l)+'</span> left'`,
    replace: String.raw`formatFrameTime(l)+'</span>'+(l>3e12?'':' left')` },
  { name: 'dynamic frames: detail sheet duration text / renew button',
    find: String.raw`(l>0?formatFrameTime(l)+' left':f.days+' Days')`,
    replace: String.raw`(l>0?formatFrameTime(l)+(l>3e12?'':' left'):(f.days==null?'Permanent':f.days+' Days'))` },
  { name: 'dynamic frames: renew label',
    find: String.raw`(l>0?'Renew +'+f.days+'d':'Buy')`,
    replace: String.raw`(l>0?(f.days==null?'Owned':'Renew +'+f.days+'d'):'Buy')` },
  { name: 'dynamic frames: frame geometry + preview for the frame being shown',
    find: String.raw`window.VoxFrame.FRAMES.golden_fire_swirl)||{size:2.22,cx:0.5,cy:0.479},F=`,
    replace: String.raw`window.VoxFrame.FRAMES[f.id])||{size:2.22,cx:0.5,cy:0.479},F=` },
  { name: 'dynamic frames: detail preview mount uses the frame id',
    find: String.raw`data-vx-mount="golden_fire_swirl" class="vx-fr-inline" aria-label="Golden Fire Swirl animated frame"`,
    replace: String.raw`data-vx-mount="'+f.id+'" class="vx-fr-inline" aria-label="'+esc(f.name)+' animated frame"` },
  { name: 'dynamic frames: mount every preview after the cards are drawn',
    find: String.raw`querySelectorAll('[data-vx-mount="golden_fire_swirl"]').forEach(function(el){window.VoxFrame.mount(el,'golden_fire_swirl');});`,
    replace: String.raw`querySelectorAll('[data-vx-mount]').forEach(function(el){window.VoxFrame.mount(el,el.getAttribute('data-vx-mount'));});` },
  { name: 'dynamic frames: every owned frame timer ticks (not only the golden one)',
    find: String.raw`var el=document.querySelector('[data-frame-timer="golden_fire_swirl"]');if(el){var ex=S.inv&&S.inv.frames&&S.inv.frames.golden_fire_swirl||0;el.textContent=formatFrameTime(ex-Date.now());if(ex<=Date.now()){clearInterval(frameShopTimer);storeLoadFrames().then(draw).catch(storeError);draw();}}},1000);`,
    replace: String.raw`document.querySelectorAll('[data-frame-timer]').forEach(function(el){var ex=S.inv&&S.inv.frames&&S.inv.frames[el.getAttribute('data-frame-timer')]||0;if(ex>3e12)return;el.textContent=formatFrameTime(ex-Date.now());if(ex<=Date.now()&&!frameShopTimer.__r){frameShopTimer.__r=1;clearInterval(frameShopTimer);storeLoadFrames().then(draw).catch(storeError);}});},1000);` }
];
module.exports.push(
  { name: 'dynamic frames: profile purchase history shows the real frame name and price',
    find: String.raw`events.map(function(){return '<div class="vx-frame-event"><span style="font-size:28px">🔥</span><div><strong>Golden Fire Swirl Frame</strong><small>Purchased · 500,000 Diamonds</small></div></div>'})`,
    replace: String.raw`events.map(function(e){return '<div class="vx-frame-event"><span style="font-size:28px">🔥</span><div><strong>'+esc((e&&e.name)||'Frame')+' Frame</strong><small>Purchased · '+Number((e&&e.priceDiamonds)||0).toLocaleString('en-US')+' Diamonds</small></div></div>'})` });
