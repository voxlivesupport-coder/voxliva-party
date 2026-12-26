/* Account-level frame store. Uses the same authenticated server endpoints as the voice-room shop. */
(function (w, d) {
  'use strict';
  var overlay = null, currentTab = 'frames', catalog = [], owned = [], art = [], vcat = [], vowned = [], vart = [], busy = false;
  var $ = function (id) { return d.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]; }); }
  function toast(s) { var el=$('toast'); if(!el){w.alert(s);return;} el.textContent=s;el.style.display='block';el.classList.add('show');w.clearTimeout(el.__voxStoreTimer);el.__voxStoreTimer=w.setTimeout(function(){el.classList.remove('show');el.style.display='none';},2300); }
  function expiry(id) { var x=owned.find(function(f){return f.frameId===id && Date.parse(f.expiresAt)>Date.now();}); return x ? Date.parse(x.expiresAt) : 0; }
  function remaining(ms) { if(ms>=Date.UTC(9999,0,1))return 'Permanent'; var n=Math.max(0,ms-Date.now()),days=Math.floor(n/86400000),hours=Math.floor(n%86400000/3600000);return days+'d '+hours+'h left'; }
  function refresh() {
    if (!w.VoxApi) return Promise.reject(new Error('Account service is not ready'));
    return w.VoxApi.ensureToken().then(function(){return w.VoxApi.api('/api/store/frames');}).then(function(r){catalog=r.catalog||[];owned=r.owned||[];art=r.ownedArt||[];if(w.VoxFrame&&w.VoxFrame.register)w.VoxFrame.register(catalog.concat(art));return r;}).then(function(r){return w.VoxApi.api('/api/store/vehicles').then(function(v){vcat=v.catalog||[];vowned=v.owned||[];vart=v.ownedArt||[];return r;},function(){return r;});});
  }
  function close() { if(!overlay)return; if(w.VoxFrame)overlay.querySelectorAll('[data-vx-mount]').forEach(function(el){w.VoxFrame.unmount(el);}); overlay.remove();overlay=null; }
  function syncWallet() { return w.VoxApi.load().then(function(p){w.PP=p;try{w.ppSave();if(w.renderAll)w.renderAll();}catch(e){} }); }
  function framePreview(f, cls) { return '<div class="vxs-preview '+(cls||'')+'"><div data-vx-mount="'+esc(f.id)+'" aria-label="'+esc(f.name)+' animated frame"></div></div>'; }

  function vpic(v,big) { var a=String(v.asset||''),u=/^\/assets\/vehicles\//.test(a)?a.replace(/\.svga$/,'.poster.webp'):a.replace(/\.svga$/,'.poster'); return '<img alt="" loading="lazy" src="'+esc(u)+'" style="width:100%;height:'+(big?'130px':'100%')+';object-fit:contain;border-radius:12px;background:#1d1b3a" onerror="this.style.visibility=\'hidden\'">'; }
  function vexp(id) { var x=vowned.find(function(o){return o.vehicleId===id && Date.parse(o.expiresAt)>Date.now();}); return x ? Date.parse(x.expiresAt) : 0; }
  function vequipped(id) { return vowned.some(function(o){return o.vehicleId===id && o.equipped && Date.parse(o.expiresAt)>Date.now();}); }
  function tabsHtml() { return '<nav class="vxs-tabs"><button data-tab="frames" class="'+(currentTab==='frames'?'on':'')+'">Frames</button><button data-tab="vehicles" class="'+(currentTab==='vehicles'?'on':'')+'">Vehicles</button><button data-tab="mine" class="'+(currentTab==='mine'?'on':'')+'">My Items</button></nav>'; }
  function vehCard(v, showLeft) {
    var exp=vexp(v.id),mine=exp>Date.now(),eq=vequipped(v.id);
    return '<button type="button" class="vxs-card" data-veh="'+esc(v.id)+'"><div class="vxs-preview">'+vpic(v)+'</div><b>'+esc(v.name)+'</b><span>'+(showLeft?remaining(exp):(v.days==null?'Permanent':(Number(v.days)||0)+' days')+' · 💎 '+Number(v.price||0).toLocaleString('en-US'))+'</span><em>'+(eq?'Equipped':(mine?'Owned':'Preview & buy'))+'</em></button>';
  }
  function bindCommon() {
    $('vxs-back').onclick=close;
    overlay.querySelectorAll('[data-tab]').forEach(function(b){b.onclick=function(){currentTab=b.dataset.tab;render();};});
    overlay.querySelectorAll('[data-veh]').forEach(function(b){b.onclick=function(){vdetail(vcat.concat(vart).find(function(v){return v.id===b.dataset.veh;}));};});
  }
  function renderVehicles() {
    var balance=(w.PP&&Number(w.PP.diamonds)||0).toLocaleString('en-US');
    var html='<header class="vxs-head"><button type="button" id="vxs-back" aria-label="Back">‹</button><strong>Vehicle Store</strong><span>💎 '+balance+'</span></header>'+tabsHtml()+
      '<p class="vxs-note">Buying a vehicle equips it automatically. It plays centred on screen with sound every time you enter a room.</p>';
    html+=vcat.length?'<div class="vxs-grid">'+vcat.map(function(v){return vehCard(v,false);}).join('')+'</div>':'<div class="vxs-empty">No vehicles are available right now.</div>';
    overlay.innerHTML='<div class="vxs-panel">'+html+'</div>'; bindCommon();
  }
  function vdetail(v) {
    if(!v||!overlay)return;
    var old=overlay.querySelector('.vxs-detail');if(old)old.remove();
    var exp=vexp(v.id),ownedNow=exp>Date.now(),equipped=vequipped(v.id);
    var panel=d.createElement('div');panel.className='vxs-detail';
    panel.innerHTML='<div class="vxs-detail-card"><button type="button" class="vxs-close" aria-label="Close">×</button><div style="margin:6px 0 4px">'+vpic(v,true)+'</div><h2>'+esc(v.name)+'</h2><p>'+(ownedNow?remaining(exp):((v.days==null?'Permanent':(Number(v.days)||0)+' days')+' · 💎 '+Number(v.price||0).toLocaleString('en-US')))+(v.seconds?' · '+v.seconds+'s':'')+(v.hasAudio?' · 🔊':'')+'</p>'+
      '<button type="button" class="secondary" id="vxs-prev">▶ Preview</button>'+
      (ownedNow?'<button type="button" id="vxs-vequip">'+(equipped?'Remove from my ID':'Use on my ID')+'</button><button type="button" class="secondary" id="vxs-vbuy">Renew</button>':'<button type="button" id="vxs-vbuy">Buy vehicle</button>')+'</div>';
    overlay.appendChild(panel);
    panel.querySelector('.vxs-close').onclick=function(){panel.remove();};
    $('vxs-prev').onclick=function(){if(w.VoxVehicle)w.VoxVehicle.play(v.asset);};
    var eq=$('vxs-vequip');if(eq)eq.onclick=function(){if(busy)return;busy=true;eq.disabled=true;w.VoxApi.api('/api/store/vehicles/equip',{method:'POST',body:{vehicleId:equipped?null:v.id}}).then(refresh).then(function(){panel.remove();render();toast(equipped?'Vehicle removed':'Vehicle equipped');}).catch(function(e){toast(w.VoxApi.errText(e));eq.disabled=false;}).then(function(){busy=false;});};
    $('vxs-vbuy').onclick=function(){if(busy)return;busy=true;var b=$('vxs-vbuy');b.disabled=true;w.VoxApi.api('/api/store/vehicles/'+encodeURIComponent(v.id)+'/buy',{method:'POST',body:{idempotencyKey:'veh-'+w.VoxApi.rid()}}).then(refresh).then(syncWallet).then(function(){panel.remove();render();toast('Purchased and equipped '+v.name);}).catch(function(e){toast(w.VoxApi.errText(e));b.disabled=false;}).then(function(){busy=false;});};
  }
  function render() {
    if(!overlay)return;
    if(currentTab==='vehicles'){renderVehicles();return;}
    var list=currentTab==='mine'?catalog.concat(art).filter(function(f){return expiry(f.id)>Date.now();}):catalog;
    var balance=(w.PP&&Number(w.PP.diamonds)||0).toLocaleString('en-US');
    var html='<header class="vxs-head"><button type="button" id="vxs-back" aria-label="Back">‹</button><strong>Frame Store</strong><span>💎 '+balance+'</span></header>'+
      tabsHtml()+
      '<p class="vxs-note">Buy a frame, then equip it to show around your profile photo and in voice rooms.</p>';
    if(!list.length) html+='<div class="vxs-empty">'+(currentTab==='mine'?'You have no active frames yet.':'No frames are available right now.')+'</div>';
    else html+='<div class="vxs-grid">'+list.map(function(f){var exp=expiry(f.id),isMine=exp>Date.now(),eq=owned.some(function(x){return x.frameId===f.id&&x.equipped&&Date.parse(x.expiresAt)>Date.now();});return '<button type="button" class="vxs-card" data-frame="'+esc(f.id)+'">'+framePreview(f)+'<b>'+esc(f.name)+'</b><span>'+(currentTab==='mine'?remaining(exp):(f.days==null?'Permanent':(Number(f.days)||0)+' days')+' · 💎 '+Number(f.price||0).toLocaleString('en-US'))+'</span><em>'+(eq?'Equipped':(isMine?'Owned':'View details'))+'</em></button>';}).join('')+'</div>';
    if(currentTab==='mine'){var mv=vcat.concat(vart).filter(function(v){return vexp(v.id)>Date.now();});if(mv.length)html+='<h3 style="margin:18px 2px 10px">My vehicles</h3><div class="vxs-grid">'+mv.map(function(v){return vehCard(v,true);}).join('')+'</div>';}
    overlay.innerHTML='<div class="vxs-panel">'+html+'</div>';
    overlay.querySelectorAll('[data-veh]').forEach(function(b){b.onclick=function(){vdetail(vcat.concat(vart).find(function(v){return v.id===b.dataset.veh;}));};});
    $('vxs-back').onclick=close;
    overlay.querySelectorAll('[data-tab]').forEach(function(b){b.onclick=function(){currentTab=b.dataset.tab;render();};});
    overlay.querySelectorAll('[data-frame]').forEach(function(b){b.onclick=function(){detail(catalog.concat(art).find(function(f){return f.id===b.dataset.frame;}));};});
    if(w.VoxFrame)overlay.querySelectorAll('[data-vx-mount]').forEach(function(el){w.VoxFrame.mount(el,el.getAttribute('data-vx-mount'));});
  }
  function detail(f) {
    if(!f||!overlay)return;
    var old=overlay.querySelector('.vxs-detail');if(old)old.remove();
    var exp=expiry(f.id),ownedNow=exp>Date.now(),equipped=owned.some(function(x){return x.frameId===f.id&&x.equipped&&Date.parse(x.expiresAt)>Date.now();});
    var panel=d.createElement('div');panel.className='vxs-detail';panel.innerHTML='<div class="vxs-detail-card"><button type="button" class="vxs-close" aria-label="Close">×</button>'+framePreview(f,'large')+'<h2>'+esc(f.name)+'</h2><p>'+(ownedNow?remaining(exp):((f.days==null?'Permanent':(Number(f.days)||0)+' days')+' · 💎 '+Number(f.price||0).toLocaleString('en-US')) )+'</p>'+(ownedNow?'<button type="button" id="vxs-equip">'+(equipped?'Remove from profile':'Equip frame')+'</button><button type="button" class="secondary" id="vxs-buy">Renew</button>':'<button type="button" id="vxs-buy">Buy frame</button>')+'</div>';
    overlay.appendChild(panel);if(w.VoxFrame)panel.querySelectorAll('[data-vx-mount]').forEach(function(el){w.VoxFrame.mount(el,el.getAttribute('data-vx-mount'));});
    panel.querySelector('.vxs-close').onclick=function(){if(w.VoxFrame)panel.querySelectorAll('[data-vx-mount]').forEach(function(el){w.VoxFrame.unmount(el);});panel.remove();};
    var equip=$('vxs-equip');if(equip)equip.onclick=function(){if(busy)return;busy=true;equip.disabled=true;w.VoxApi.api('/api/store/frames/equip',{method:'POST',body:{frameId:equipped?null:f.id}}).then(refresh).then(syncWallet).then(function(){if(w.VoxFrame)w.VoxFrame.refresh();panel.remove();render();toast(equipped?'Frame removed':'Frame equipped');}).catch(function(e){toast(w.VoxApi.errText(e));equip.disabled=false;}).then(function(){busy=false;});};
    $('vxs-buy').onclick=function(){if(busy)return;busy=true;var b=$('vxs-buy');b.disabled=true;w.VoxApi.api('/api/store/frames/'+encodeURIComponent(f.id)+'/buy',{method:'POST',body:{idempotencyKey:'frame-'+w.VoxApi.rid()}}).then(refresh).then(syncWallet).then(function(){if(w.VoxFrame)w.VoxFrame.refresh();panel.remove();render();toast('Purchased '+f.name);}).catch(function(e){toast(w.VoxApi.errText(e));b.disabled=false;}).then(function(){busy=false;});};
  }
  function injectCss(){if($('vxs-css'))return;var s=d.createElement('style');s.id='vxs-css';s.textContent='.vxs-overlay{position:fixed;inset:0;z-index:9999;background:#f5f6f8;color:#202124;overflow:auto;font-family:system-ui,-apple-system,sans-serif}\n.vxs-panel{min-height:100%;padding:env(safe-area-inset-top) 10px calc(84px + env(safe-area-inset-bottom));box-sizing:border-box}\n.vxs-head{height:46px;display:flex;align-items:center;gap:8px;border-bottom:1px solid #e6e6e6}\n.vxs-head button{border:0;background:none;font-size:30px;line-height:1}\n.vxs-head strong{font-size:16px;flex:1}\n.vxs-head span{font-size:12px;color:#98620a}\n.vxs-tabs{display:flex;gap:8px;padding:10px 0}\n.vxs-tabs button{flex:1;border:0;border-radius:18px;padding:7px 4px;background:#e9eaee;font-weight:700;font-size:13px}\n.vxs-tabs button.on{background:#25c69c;color:white}\n.vxs-note{font-size:11px;color:#777;background:#fff;border-radius:10px;padding:8px 10px;margin:0 0 10px}\n.vxs-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}\n.vxs-card{border:0;background:#fff;border-radius:12px;padding:7px 6px 8px;text-align:center;color:#222;min-width:0}\n.vxs-preview{width:100%;aspect-ratio:1;margin:0 auto 5px;position:relative}\n.vxs-preview>div{position:absolute;inset:0}\n.vxs-preview img{display:block}\n.vxs-preview.large{width:120px}\n.vxs-card b{display:block;font-size:12px;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.vxs-card span{display:block;color:#777;font-size:10px;margin:3px 0}\n.vxs-card em{font-style:normal;color:#20a982;font-size:10px}\n.vxs-empty{text-align:center;color:#888;padding:70px 10px}\n.vxs-detail{position:fixed;inset:0;background:#0008;display:grid;place-items:end center;padding:12px;box-sizing:border-box}\n.vxs-detail-card{position:relative;width:100%;max-width:380px;background:white;border-radius:20px;padding:18px 16px;text-align:center;box-sizing:border-box}\n.vxs-detail-card h2{margin:6px 0 2px;font-size:17px}\n.vxs-detail-card p{color:#777;font-size:12px;margin:2px 0 6px}\n.vxs-detail-card button:not(.vxs-close){display:block;width:100%;border:0;border-radius:22px;padding:10px;margin-top:8px;background:#20c99b;color:white;font-weight:800;font-size:14px}\n.vxs-detail-card button.secondary{background:#fff0e8;color:#bb642e}\n.vxs-close{position:absolute;right:10px;top:8px;border:0;background:#eee;border-radius:50%;width:28px;height:28px;font-size:20px}\n';d.head.appendChild(s);}
  w.VoxStore={open:function(tab){if(overlay)close();if(!w.VoxApi||!w.VoxApi.hasSession()){toast('Please sign in first');return;}injectCss();overlay=d.createElement('div');overlay.className='vxs-overlay';overlay.id='vxs-overlay';d.body.appendChild(overlay);currentTab=tab==='mine'?'mine':(tab==='vehicles'?'vehicles':'frames');overlay.addEventListener('click',function(e){if(e.target===overlay)close();});overlay.innerHTML='<div class="vxs-empty">Loading store…</div>';refresh().then(function(){if(overlay)render();}).catch(function(e){if(overlay){overlay.innerHTML='<div class="vxs-empty">Could not load the store: '+esc(w.VoxApi.errText(e))+'<br><button type="button" id="vxs-retry">Retry</button><button type="button" id="vxs-close-error">Back</button></div>';if($('vxs-retry'))$('vxs-retry').onclick=function(){w.VoxStore.open(currentTab);};if($('vxs-close-error'))$('vxs-close-error').onclick=close;}});}};
})(window,document);
