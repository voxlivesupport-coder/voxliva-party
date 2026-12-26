/* VoxLiva premium home layout. Uses only live server room data; reference screenshots supply styling only. */
(function (w, d) {
  'use strict';
  if (w.__VOX_HOME_V1__) return; w.__VOX_HOME_V1__ = true;
  var filter = 'recent', rooms = [], users = [], explicitRooms = [], recentRooms = [], stamp = { followed: 0, recent: 0 }, timer = null, bound = false, firstConnect = true;
  function el(tag, cls, text) { var n=d.createElement(tag); if(cls)n.className=cls; if(text!==undefined)n.textContent=text; return n; }
  function addStyle() {
    if(d.getElementById('vox-home-premium-css'))return;
    var s=el('style');s.id='vox-home-premium-css';s.textContent=`
      #hm{padding-bottom:18px}.room-tools{padding:12px 14px 10px;min-height:64px}
      #create-room-btn{border-radius:15px;padding:13px 20px;font-size:15px;box-shadow:0 6px 16px #20b88930;transition:transform .16s,box-shadow .16s}
      #create-room-btn:active{transform:scale(.97)}#create-room-btn[hidden]{display:none!important}
      #room-limit-note{font-size:12px;color:#8b9692}
      #room-list{padding:0 12px}.room.room-live{min-height:88px;margin:7px 0 10px;padding:10px 13px;border-radius:19px;box-shadow:0 5px 18px #172f2510;border:1px solid #ffffffb8;gap:13px}
      .room-icon{width:66px!important;height:66px!important;min-width:66px!important;min-height:66px!important;max-width:66px!important;max-height:66px!important;flex:0 0 66px!important;box-sizing:border-box!important;position:relative!important;overflow:hidden!important;border-radius:17px!important;background:linear-gradient(145deg,#6be6c4,#18b68d);font-size:29px}
      #room-list .room.room-live .room-icon img,.room-icon img{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;min-width:100%!important;min-height:100%!important;max-width:none!important;max-height:none!important;object-fit:cover!important;object-position:center!important;display:block!important;border:0!important;border-radius:inherit!important}.room-live .name{font-size:16px;font-weight:800;letter-spacing:-.2px}.room-live .desc{font-size:13px}.room-status{font-size:11px;letter-spacing:.05px}.room-arrow{font-size:27px;font-weight:300}
      #chips{padding:8px 14px 12px;gap:8px}#chips button{padding:9px 15px;font-size:13px;border-radius:24px}
      #other-room-list{padding:0 12px;display:grid;gap:10px}.vox-empty{padding:46px 12px 54px;text-align:center;color:#87918d}.vox-empty b{display:block;color:#3d4944;font-size:17px;margin-bottom:7px}.vox-empty span{font-size:13px}
      .vox-room-card{display:flex;align-items:center;gap:12px;min-width:0;padding:6px;border-radius:18px;background:var(--card,#fff);box-shadow:0 4px 16px #193b2c0d;border:1px solid #ffffffa8;cursor:pointer;text-align:left;color:inherit;width:100%;font:inherit}
      .vox-room-photo{width:88px!important;height:88px!important;min-width:88px!important;min-height:88px!important;max-width:88px!important;max-height:88px!important;flex:0 0 88px!important;position:relative!important;box-sizing:border-box!important;border-radius:14px!important;overflow:hidden!important;display:flex;align-items:center;justify-content:center;font-size:34px;background:linear-gradient(145deg,#a6f2dc,#30c49e)}.vox-room-photo img{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;min-width:100%!important;min-height:100%!important;max-width:none!important;max-height:none!important;object-fit:cover!important;object-position:center!important;display:block!important;border-radius:inherit!important}
      .vox-room-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}.vox-room-name{font-size:17px;font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.vox-room-host{font-size:12px;color:#87918d;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.vox-room-topic{font-size:13px;color:#7e8984;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.vox-room-foot{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#20a982;font-weight:700}.vox-room-count{display:flex;align-items:center;gap:5px;color:#64736d}
      #hp .bn{margin:12px 14px 13px;border-radius:17px;min-height:116px;overflow:hidden;background:radial-gradient(circle at 80% 20%,#a97a2a,#4b2817 45%,#180f10);color:#f9d78a;box-shadow:0 7px 20px #472c1c22}
      #hp .tl{gap:9px;padding:0 14px 14px}#hp .tl>div{border-radius:17px;min-height:86px;box-shadow:0 6px 15px #1a44320f}
      #pch{padding:0 14px 14px;gap:9px}#pch button{padding:9px 16px;border-radius:22px;font-size:13px}
      #vox-popular-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:0 13px 22px}
      .vox-popular-card{display:flex;flex-direction:column;gap:8px;overflow:visible;border-radius:0;background:transparent;box-shadow:none;cursor:pointer;color:inherit;text-align:left;border:0;padding:0;font:inherit;min-width:0}.vox-popular-wrap{position:relative;width:100%;aspect-ratio:1/1;border-radius:14px;overflow:hidden;background:linear-gradient(145deg,#b4f5e2,#36cba3)}.vox-popular-wrap::after{content:'';position:absolute;left:0;right:0;bottom:0;height:46%;background:linear-gradient(transparent,#0000006b);pointer-events:none}.vox-popular-count{position:absolute;right:10px;bottom:8px;z-index:2;color:#fff;font-size:14px;font-weight:800;text-shadow:0 1px 3px #0009}
      .vox-popular-cover{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;background:linear-gradient(145deg,#b4f5e2,#36cba3)}
      .vox-popular-info{padding:0 2px 6px;display:flex;flex-direction:column;gap:5px;min-width:0}.vox-popular-name{font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.vox-popular-host{font-size:11px;color:#89938f;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.vox-popular-online{font-size:11px;color:#1da982;font-weight:750}
      .vox-user-photo{width:64px!important;height:64px!important;min-width:64px!important;min-height:64px!important;max-width:64px!important;max-height:64px!important;flex:0 0 64px!important;border-radius:50%!important;font-weight:800;color:#fff}
      .vox-join{flex:none;border:0;border-radius:16px;padding:7px 14px;font-size:13px;font-weight:750;color:#fff;background:linear-gradient(145deg,#2fd3a8,#18b68d);cursor:pointer}
      @media(prefers-color-scheme:dark){.vox-room-card,.vox-popular-card{border-color:#303b36}.vox-empty b{color:#e8f2ed}}
    `;d.head.appendChild(s);
  }
  function avatar(room, cls) { var n=el('div',cls); if(room.roomPhoto||room.hostPhoto){var im=el('img');im.src=room.roomPhoto||room.hostPhoto;im.alt='';im.loading='lazy';n.appendChild(im)}else n.textContent='🎙';return n; }
  function openRoom(r){ if(typeof w.ppOpenRoom==='function')w.ppOpenRoom(r.id); }
  function card(r){var b=el('button','vox-room-card');b.type='button';b.appendChild(avatar(r,'vox-room-photo'));var body=el('span','vox-room-body');body.appendChild(el('span','vox-room-name',(r.locked?'🔒 ':'')+(r.name||'Voice Room')));body.appendChild(el('span','vox-room-host','Host: '+(r.hostName||'Member')+' · ID '+r.id));body.appendChild(el('span','vox-room-topic',r.topic||'Welcome to my room'));var foot=el('span','vox-room-foot');foot.appendChild(statusSpan(r));var count=el('span','vox-room-count','▮▮ '+(Number(r.online)||0));foot.appendChild(count);body.appendChild(foot);b.appendChild(body);b.appendChild(el('span','room-arrow','›'));b.addEventListener('click',function(){openRoom(r)});return b;}
  function popularCard(r){var b=el('button','vox-popular-card');b.type='button';var im=el('img','vox-popular-cover');im.alt='';im.loading='lazy';if(r.roomPhoto||r.photoUrl||r.hostPhoto)im.src=r.roomPhoto||r.photoUrl||r.hostPhoto;else im.src='data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"%3E%3Cdefs%3E%3ClinearGradient id="g" x2="1" y2="1"%3E%3Cstop stop-color="%2398efd8"/%3E%3Cstop offset="1" stop-color="%2321b98c"/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width="400" height="400" fill="url(%23g)"/%3E%3Ctext x="200" y="235" font-size="130" text-anchor="middle"%3E🎙%3C/text%3E%3C/svg%3E';var wrap=el('span','vox-popular-wrap');wrap.appendChild(im);wrap.appendChild(el('span','vox-popular-count','▮▮ '+(Number(r.online)||0)));b.appendChild(wrap);var info=el('span','vox-popular-info');info.appendChild(el('span','vox-popular-name',r.name||'Voice Room'));info.appendChild(el('span','vox-popular-host','Host: '+(r.hostName||'Member')));b.appendChild(info);b.addEventListener('click',function(){openRoom(r)});return b;}
  function empty(msg,sub){var n=el('div','vox-empty');n.appendChild(el('b','',msg));n.appendChild(el('span','',sub));return n;}
  function mineRoom(){var id=w.PP&&String(w.PP.id);return id?rooms.find(function(r){return String(r.hostId)===id;}):null;}
  // ---- Home tabs data. Everything comes from the server: /api/home/recent (rooms I really entered) and /api/home/followed (people I follow, live status, their rooms). ----
  function mapR(r){return {id:r.id,name:r.name,topic:r.announcement||'',roomPhoto:r.photoUrl||null,hostId:r.owner&&r.owner.id,hostName:r.owner&&r.owner.displayName,hostPhoto:(r.owner&&r.owner.photoUrl)||null,online:r.online||0,locked:!!r.locked};}
  function liveCount(m){var c=null;rooms.forEach(function(x){if(x.id===m.id)c=x;});if(c)m.online=c.online;return m;}   // the 15 s room list keeps counts fresh without another request
  function statusSpan(r){
    if(r.via&&r.via.length){var v=r.via[0],t=el('span','',(v.online?'● ':'○ ')+v.name+' · '+(v.online?'ONLINE':'OFFLINE'));t.style.color=v.online?'#1da982':'#9aa5a0';t.style.fontWeight='750';return t;}
    return el('span','','● LIVE ROOM');
  }
  function followedRoomList(){
    var by={},out=[];
    users.forEach(function(u){var r=u.room||u.ownRoom;if(!r)return;var e=by[r.id];if(!e){e=by[r.id]=mapR(r);e.via=[];out.push(e);}e.via.push({id:u.id,name:u.displayName||u.id,online:!!u.online,inside:!!(u.room&&u.room.id===r.id)});});
    explicitRooms.forEach(function(r){if(!by[r.id]){var e=by[r.id]=mapR(r);e.via=[];out.push(e);}});
    var rank=function(v){return v.online&&v.inside?2:v.online?1:0;};
    out.forEach(function(e){e.via.sort(function(a,b){return rank(b)-rank(a);});liveCount(e);});
    return out.sort(function(a,b){var A=a.via.length?rank(a.via[0]):0,B=b.via.length?rank(b.via[0]):0;return (B-A)||((Number(b.online)||0)-(Number(a.online)||0));});
  }
  function sortedUsers(){return users.slice().sort(function(a,b){return (b.online?1:0)-(a.online?1:0)||((b.room?1:0)-(a.room?1:0))||String(a.displayName).localeCompare(String(b.displayName));});}
  function mountFrame(av,f){if(!f||!f.asset||!w.VoxFrame)return;try{w.VoxFrame.register([{id:f.frameId,asset:f.asset,kind:f.kind,fit:{native:f.nativePx,size:f.fitSize,cx:f.fitCx,cy:f.fitCy}}]);w.VoxFrame.mount(av,f.frameId);}catch(e){/* cosmetic */}}
  function openProfile(u){
    if(!w.VoxSearch||!w.VoxSearch.register||!w.VoxSearch.open)return;
    w.VoxSearch.register({id:u.id,name:u.displayName||u.id,photo:u.photoUrl||'',room:u.room?{name:u.room.name,topic:u.room.announcement||'',members:u.room.online||0}:null,roomId:u.room?u.room.id:undefined,roomPhoto:(u.room&&u.room.photoUrl)||undefined});
    w.VoxSearch.open(u.id);
  }
  function userCard(u){
    var b=el('div','vox-room-card');b.setAttribute('role','button');b.tabIndex=0;
    var av=el('div','vox-room-photo vox-user-photo');
    if(u.photoUrl){var im=el('img');im.src=u.photoUrl;im.alt='';im.loading='lazy';av.appendChild(im);}else{av.textContent=String(u.displayName||'?').charAt(0).toUpperCase();av.style.background='linear-gradient(145deg,#8f7be6,#5e49c9)';}
    b.appendChild(av);mountFrame(av,u.frame);
    var body=el('span','vox-room-body');body.appendChild(el('span','vox-room-name',u.displayName||u.id));body.appendChild(el('span','vox-room-host','ID: '+u.id));
    var st=el('span','vox-room-topic',u.online?'● ONLINE':'○ OFFLINE');st.style.color=u.online?'#1da982':'#9aa5a0';st.style.fontWeight='750';body.appendChild(st);
    if(u.room)body.appendChild(el('span','vox-room-topic','In room: '+(u.room.locked?'🔒 ':'')+u.room.name+' (ID '+u.room.id+')'));
    b.appendChild(body);
    if(u.room){var j=el('button','vox-join','Join');j.type='button';j.addEventListener('click',function(e){e.stopPropagation();openRoom(u.room);});b.appendChild(j);}
    b.addEventListener('click',function(){openProfile(u);});b.addEventListener('keydown',function(e){if(e.key==='Enter')openProfile(u);});
    return b;
  }
  function render(){var own=mineRoom(),myList=d.getElementById('room-list'),other=d.getElementById('other-room-list'),btn=d.getElementById('create-room-btn'),note=d.getElementById('room-limit-note'),chips=d.getElementById('chips');if(!myList||!other)return;
    var tools=d.querySelector('#hm .room-tools');if(tools)tools.style.display=own?'none':'';myList.innerHTML='';if(own){myList.appendChild(card(own));if(btn){btn.hidden=true;btn.disabled=true;btn.textContent='✓ Room Created';}if(note)note.hidden=true;}else{if(btn){btn.hidden=false;btn.disabled=false;btn.textContent='＋ Create Room';}if(note){note.hidden=false;note.textContent='One room per user';}myList.appendChild(empty('Create your room','Your room will appear here after it is created.'));}
    other.innerHTML='';
    if(filter==='users'){
      var us=sortedUsers();
      if(!us.length)other.appendChild(empty('No followed users yet','Follow people to see when they are online and which room they are in.'));else us.forEach(function(u){other.appendChild(userCard(u));});
    }else{
      var list=(filter==='recent'?recentRooms.map(function(r){return liveCount(mapR(r));}):followedRoomList()).filter(function(r){return !own||r.id!==own.id;});
      if(!list.length)other.appendChild(empty(filter==='recent'?'No recent rooms':'No followed rooms yet',filter==='recent'?'Rooms you enter will appear here.':'The rooms of people you follow will appear here automatically.'));
      else list.forEach(function(r){other.appendChild(card(r));});
    }
    if(chips)Array.prototype.forEach.call(chips.querySelectorAll('button'),function(b,i){b.classList.toggle('on',['recent','followed','users'][i]===filter);});
    var pop=d.getElementById('vox-popular-list');if(pop){pop.innerHTML='';var ranked=rooms.slice().sort(function(a,b){return (Number(b.online)||0)-(Number(a.online)||0);});if(!ranked.length)pop.appendChild(empty('No popular rooms yet','Rooms will appear here when users go live.'));else ranked.forEach(function(r){pop.appendChild(popularCard(r));});}
  }
  // Recent and Followed each read the server at most once every 4 s unless forced (an event / a change). A failed read keeps what is shown.
  function fetchTab(kind,force){
    if(!w.VoxApi||!w.VoxApi.api)return Promise.resolve();
    if(!force&&Date.now()-stamp[kind]<4000)return Promise.resolve();
    stamp[kind]=Date.now();
    if(kind==='recent')return w.VoxApi.api('/api/home/recent?limit=30').then(function(d){recentRooms=d.rooms||[];}).catch(function(){stamp.recent=0;});
    return w.VoxApi.api('/api/home/followed?limit=50&offset=0').then(function(d){users=d.users||[];explicitRooms=d.rooms||[];}).catch(function(){stamp.followed=0;});
  }
  function loadActive(force){return fetchTab(filter==='recent'?'recent':'followed',force);}
  function scheduleFetch(ms){clearTimeout(timer);timer=setTimeout(function(){loadActive(true).then(render);},ms==null?250:ms);}   // a burst of events = one request
  function knownRoom(id){
    var f=null;users.forEach(function(u){[u.room,u.ownRoom].forEach(function(r){if(r&&r.id===id)f=r;});});
    explicitRooms.concat(recentRooms).forEach(function(r){if(r.id===id)f=r;});
    if(!f)rooms.forEach(function(r){if(r.id===id)f={id:r.id,name:r.name,announcement:r.topic,photoUrl:r.roomPhoto,owner:{id:r.hostId,displayName:r.hostName,photoUrl:r.hostPhoto},online:r.online};});
    return f;
  }
  // A followed person came online / went offline / entered, left or switched a room: ONE 'home:presence' event from the server, no polling.
  function onPresence(e){
    if(!e||!e.userId)return;var id=String(e.userId),u=null;users.forEach(function(x){if(x.id===id)u=x;});
    if(!u){stamp.followed=0;if(filter!=='recent')scheduleFetch(300);return;}
    u.online=!!e.online;
    if(!e.roomId)u.room=null;
    else if(!(u.room&&u.room.id===e.roomId)){var k=knownRoom(e.roomId);if(k)u.room=k;else{u.room=null;stamp.followed=0;scheduleFetch(150);}}
    if(filter!=='recent')render();
  }
  function bindRealtime(){
    if(bound||!w.VoxRoom||!w.VoxRoom.on)return;bound=true;   // ONE set of listeners for the whole page life (no duplicates, even if init ran twice)
    w.VoxRoom.on('home:presence',onPresence);
    w.VoxRoom.on('follow:changed',function(){stamp.followed=0;if(filter!=='recent')scheduleFetch(250);});   // I followed / unfollowed (any device) or somebody followed me
    w.VoxRoom.on('home:ready',function(){stamp.followed=0;stamp.recent=0;scheduleFetch(0);});               // subscribed on the server: read the lists now
    w.VoxRoom.on('connect',function(){if(firstConnect){firstConnect=false;return;}stamp.followed=0;stamp.recent=0;scheduleFetch(300);});   // reconnect: events may have been missed
    if(w.VoxRoom.connect)w.VoxRoom.connect().catch(function(){/* retried on the next refresh */});
  }
  function refresh(){if(w.VoxApi&&w.VoxApi.refreshRooms)return w.VoxApi.refreshRooms().then(function(a){rooms=a||w.VoxRoomsList||[];return loadActive(false);}).then(render).catch(function(){rooms=w.VoxRoomsList||rooms;render();});rooms=w.VoxRoomsList||[];render();}
  function init(){addStyle();var chips=d.getElementById('chips'),pop=d.getElementById('hp');if(!chips||!pop)return;var pl=d.getElementById('popular-empty');var old=d.querySelector('#hp .popular-empty');if(old)old.remove();var grid=el('div');grid.id='vox-popular-list';pop.appendChild(grid);
    Array.prototype.forEach.call(chips.querySelectorAll('button'),function(b,i){b.addEventListener('click',function(){filter=['recent','followed','users'][i];render();loadActive(false).then(render);});});
    Array.prototype.forEach.call(d.querySelectorAll('#tabs button'),function(b,i){b.addEventListener('click',function(){if(i)refresh();});});
    var oldRefresh=w.ppRoomRefresh;w.ppRoomRefresh=function(){rooms=w.VoxRoomsList||rooms;render();if(typeof oldRefresh==='function'&&oldRefresh!==w.ppRoomRefresh){/* intentionally do not restore legacy duplicate list */}};
    var create=d.getElementById('create-room-btn');if(create){var form=d.getElementById('room-create-form');if(form)form.addEventListener('submit',function(){setTimeout(refresh,700);});}
    bindRealtime();refresh();if(w.VoxApi&&w.VoxApi.startRoomPolling)w.VoxApi.startRoomPolling();
    document.addEventListener('visibilitychange',function(){if(!d.hidden)refresh();});
  }
  if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',init);else init();
})(window,document);
