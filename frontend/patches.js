'use strict';
// JS-only edits to VoxLiva-Clean-Fixed.html. Each `find` must match EXACTLY ONCE or the build fails.
// Markup, CSS, icons, images and animations are never touched (see scripts/verify-ui.js).
module.exports = [
  {
    name: 'create-id: create a real server account instead of a random local ID',
    find: "if(!n)return;\n  PP={id:String(Math.floor(1000000+Math.random()*9000000)),name:n,beans:0,diamonds:0,bio:'',records:[],signed:0,lastSign:''};\n  ppSave();sync();toast('ID created: '+PP.id)});",
    replace: "if(!n)return;\n  VoxApi.createId(n).then(function(p){PP=p;ppSave();sync();toast('ID created: '+PP.id)}).catch(function(err){toast(VoxApi.errText(err))})});"
  },
  {
    name: 'exchange: server-side beans -> diamonds (atomic, idempotent)',
    find: "if(PP.beans<need){toast('Not enough Beans');return}PP.beans-=need;PP.diamonds+=get;addRecord('Exchange','-'+num(need)+' Beans → +'+num(get)+' Diamonds');ppSave();renderAll();toast('Exchanged: +'+num(get)+' Diamonds')});",
    replace: "if(PP.beans<need){toast('Not enough Beans');return}VoxApi.exchange(need).then(function(p){PP=p;ppSave();renderAll();toast('Exchanged: +'+num(get)+' Diamonds')}).catch(function(err){toast(VoxApi.errText(err))})});"
  },
  {
    name: 'logout: revoke the server session before clearing this device',
    find: "))return;try{localStorage.removeItem(PPKEY);localStorage.removeItem('pingpongProfilePhoto');localStorage.removeItem('pingpong_open_room_v1');localStorage.removeItem('vr_state_v2')}catch(e){}location.reload()};",
    replace: "))return;VoxApi.logout().then(function(){try{localStorage.removeItem(PPKEY);localStorage.removeItem('pingpongProfilePhoto');localStorage.removeItem('pingpong_open_room_v1');localStorage.removeItem('vr_state_v2')}catch(e){}location.reload()})};"
  },
  {
    name: "onboarding submit: create the account on the server (age gate enforced server-side) instead of a local random ID — start",
    find: "  try{\n    var again=window.ppLoad();                      /* another tab / earlier tap may have finished already */\n    var p=again||{\n      id:genId(),name:v.name,beans:0,diamonds:0,bio:'',records:[],signed:0,lastSign:'',\n      birthday:v.birthday,gender:gender,country:country,\n      avatar:photoData?PHOTO_KEY:null,createdAt:new Date().toISOString(),schema:'voxliva-profile-v1'\n    };\n    window.PP=p;window.ppSave();",
    replace: "  VoxApi.onboard({name:v.name,birthday:v.birthday,gender:gender,country:country,photoData:photoData}).then(function(p){\n  var again=null;\n  try{\n    window.PP=p;window.ppSave();"
  },
  {
    name: "onboarding submit: finish after the server responds / show server errors",
    find: "  show('vx-done');\n}\n$('#vx-submit').onclick=submit;",
    replace: "  show('vx-done');\n  }).catch(function(err){fail(VoxApi.errText(err))});\n}\n$('#vx-submit').onclick=submit;"
  },
  {
    name: "ppLoad: a cached profile is only trusted while this device holds a server session",
    find: "function ppLoad(){try{var r=localStorage.getItem(PPKEY);",
    replace: "function ppLoad(){try{if(!(window.VoxApi&&VoxApi.hasSession()))return null;var r=localStorage.getItem(PPKEY);"
  },
  {
    name: "profile gender selector: persist the selected male/female value",
    find: "document.getElementById('msave').onclick=function(){",
    replace: "var editGender=(PP&&PP.gender)||'male';document.querySelectorAll('#editGender [data-gender]').forEach(function(b){b.onclick=function(){editGender=b.dataset.gender;document.querySelectorAll('#editGender [data-gender]').forEach(function(x){var on=x===b;x.setAttribute('aria-pressed',String(on));x.style.background=on?'#eef5ff':'#fff';x.style.borderColor=on?'#4a90f0':'#ddd'})}});document.getElementById('msave').onclick=function(){"
  },
  {
    name: "profile save: PATCH /api/users/me (server validates name/bio) instead of editing PP locally",
    find: "PP.name=n;PP.bio=document.getElementById('bio').value.trim();ppSave();renderAll();var a=document.getElementById('abt');if(!PP.bio)a.innerHTML='✎ Edit';show('prof');toast('Saved')};",
    replace: "var _b=document.getElementById('bio').value.trim();VoxApi.saveProfile({displayName:n,bio:_b,gender:editGender}).then(function(p){PP=p;ppSave();renderAll();var a=document.getElementById('abt');if(!PP.bio)a.innerHTML='✎ Edit';show('prof');toast('Saved')}).catch(function(err){_b.disabled=false;toast(VoxApi.errText(err))})};"
  },
  {
    name: "profile photo: upload to the server (validated by magic bytes) instead of keeping a data URL in localStorage",
    find: "pfi.onchange=function(){var f=pfi.files[0];if(!f)return;var r=new FileReader();r.onload=function(){applyPhoto(r.result);toast('Photo updated')};r.readAsDataURL(f)};",
    replace: "pfi.onchange=function(){var f=pfi.files[0];if(!f)return;VoxApi.uploadPhoto(f).then(function(u){applyPhoto(u);toast('Photo updated')}).catch(function(err){toast(VoxApi.errText(err))});pfi.value=''};"
  },
  {
    name: "user profile: follow/unfollow through the server",
    find: "$('vu-follow').onclick=function(){if(!cur)return;toggleU(cur);paintUser()};",
    replace: "$('vu-follow').onclick=function(){if(!cur)return;var _b=this;if(_b.disabled)return;_b.disabled=true;var _c=cur,_on=!isFu(_c.id);VoxApi.setFollow(_c.id,_on).then(function(){_b.disabled=false;if(isFu(_c.id)!==_on)toggleU(_c);if(cur===_c)paintUser()}).catch(function(err){toast(VoxApi.errText(err))})};"
  },
  {
    name: "user profile: load real follower/following counts (and record the visit) when a profile is opened",
    find: "paintUser();var r=$('vu-room');",
    replace: "paintUser();var _c=cur;VoxApi.profileOpened(cur,function(p){if(cur===_c){var pr=p&&p.profile||{};var meta=$('vu-meta');if(meta){var cc=String(pr.country||'').toUpperCase(),fl=cc.length===2?String.fromCodePoint(127462+cc.charCodeAt(0)-65,127462+cc.charCodeAt(1)-65):'🌐';meta.textContent=(pr.gender==='female'?'♀ Female':pr.gender==='male'?'♂ Male':'')+'  '+fl+' '+(pr.country||'');}var lv=$('vu-level');if(lv)lv.textContent='Level '+(pr.level||cur.level||1);paintUser();paintUserFrame(pr)}});var r=$('vu-room');"
  },
  {
    name: "search/follow: expose a re-render hook so server follow data can refresh the Following screen and counter",
    find: "countFollowing();renderFollowing()}\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready);else ready();",
    replace: "countFollowing();renderFollowing();VS.refreshFollow=function(){countFollowing();renderFollowing()}}\nif(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready);else ready();"
  },
  {
    name: "rooms: renderRoom can append several rooms (server list) instead of always clearing the list",
    find: "function renderRoom(room){\n   list.innerHTML='';",
    replace: "function renderRoom(room,keep){\n   if(!keep)list.innerHTML='';"
  },
  {
    name: "rooms: status line shows the real host and live member count",
    find: "card.querySelector('.room-status').textContent='● OPEN · Host: '+(PP?PP.name:'')+' · 0 members';",
    replace: "card.querySelector('.room-status').textContent='● OPEN · Host: '+(room.hostName||(PP?PP.name:''))+' · '+(room.online||0)+' members';"
  },
  {
    name: "rooms: tapping a card opens THAT room",
    find: "card.addEventListener('click',()=>window.ppOpenRoom());",
    replace: "card.addEventListener('click',()=>window.ppOpenRoom(room.id));"
  },
  {
    name: "rooms: home list renders the open rooms returned by the server",
    find: "function update(){const room=load();if(room){renderRoom(room);createBtn.disabled=true;",
    replace: "function update(){const room=load();const _rs=window.VoxRoomsList||[];if(_rs.length){list.innerHTML='';_rs.forEach(function(r){renderRoom(r,true)})}if(room){if(!_rs.length)renderRoom(room);createBtn.disabled=true;"
  },
  {
    name: "rooms: do not wipe a non-empty server list when I have no room of my own",
    find: "}else{list.innerHTML='<div class=\"rooms-empty\">",
    replace: "}else{if(!_rs.length)list.innerHTML='<div class=\"rooms-empty\">"
  },
  {
    name: "rooms: create the room on the server (one open room per user is enforced there)",
    find: "const room={name,topic:document.getElementById('room-topic-input').value.trim(),icon:icons[0],openedAt:Date.now()};localStorage.setItem(roomKey,JSON.stringify(room));document.getElementById('room-create-modal').classList.remove('show');update();});",
    replace: "VoxApi.createRoom(name,document.getElementById('room-topic-input').value.trim()).then(function(room){room.icon=icons[0];room.openedAt=Date.now();localStorage.setItem(roomKey,JSON.stringify(room));document.getElementById('room-create-modal').classList.remove('show');update()}).catch(function(err){toast(VoxApi.errText(err));update()});});"
  },
  {
    name: "open room: accepts a room id (any open room), remembers it for the room bridge",
    find: "window.ppOpenRoom=function(){if(!PP||!roomGet())return;",
    replace: "window.ppOpenRoom=function(rid){if(!PP||(!roomGet()&&!rid))return;window.VOX_ROOM_ID=rid||(roomGet()||{}).id||null;"
  },
  {
    name: "room config: name/host/id come from the room being opened (server list) instead of always 'my room'",
    find: "window.ppRoomCfg=function(){var r=roomGet()||{name:'My Room',topic:''},ph=null;try{ph=localStorage.getItem('pingpongProfilePhoto')}catch(e){}return {roomName:r.name,roomId:PP?PP.id:'0',hostName:PP?PP.name:'',hostPhoto:ph,announce:r.topic||''}};",
    replace: "window.ppRoomCfg=function(){var r=(window.VoxRoomsList||[]).filter(function(x){return x.id===window.VOX_ROOM_ID})[0]||roomGet()||{name:'My Room',topic:''},ph=null;try{ph=localStorage.getItem('pingpongProfilePhoto')}catch(e){}return {roomName:r.name,roomId:window.VOX_ROOM_ID||(PP?PP.id:'0'),hostName:r.hostName||(PP?PP.name:''),hostPhoto:r.hostId&&PP&&r.hostId!==PP.id?(r.hostPhoto||null):ph,announce:r.topic||''}};"
  },
  {
    name: 'svip privacy toggles: persist on the server (hide visitor records / avoid disturbing / hide online status)',
    find: "document.querySelectorAll('.tg').forEach(function(t){t.onclick=function(){t.classList.toggle('on')}});",
    replace: "document.querySelectorAll('.tg').forEach(function(t,i){t.onclick=function(){var next=!t.classList.contains('on');t.classList.toggle('on',next);VoxApi.setPrivacy(i,next).catch(function(err){t.classList.toggle('on',!next);toast(VoxApi.errText(err))})}});"
  },
  {
    name: 'room follow: follow/unfollow a user\'s room through the server (was device-local)',
    find: "$('vu-rfollow').onclick=function(){if(!cur||!cur.room)return;var f=F();if(f.rooms[cur.id])delete f.rooms[cur.id];else f.rooms[cur.id]={id:cur.id,name:cur.room.name};jset(FK,f);followBtn($('vu-rfollow'),!!f.rooms[cur.id]);renderFollowing()};",
    replace: "$('vu-rfollow').onclick=function(){if(!cur||!cur.room)return;var _c=cur;if(!_c.roomId){toast('Room unavailable');return}var _on=!F().rooms[_c.id];VoxApi.setRoomFollow(_c.roomId,_on).then(function(){var f=F();if(_on)f.rooms[_c.id]={id:_c.id,name:_c.room.name,roomId:_c.roomId};else delete f.rooms[_c.id];jset(FK,f);followBtn($('vu-rfollow'),_on);renderFollowing()}).catch(function(err){toast(VoxApi.errText(err))})};",
  },
  {
    name: 'medal screen: worn medals are saved on the server (were device-local)',
    find: "function mdToggle(id){if(!PP)return;var a=PP.medals=PP.medals||[],i=a.indexOf(id);if(i>=0)a.splice(i,1);else{if(a.length>=10){toast('All 10 slots are full');return}a.push(id)}try{ppSave()}catch(e){}ppMedalPage()}",
    replace: "function mdToggle(id){if(!PP)return;var a=PP.medals=PP.medals||[],prev=a.slice(),i=a.indexOf(id);if(i>=0)a.splice(i,1);else{if(a.length>=10){toast('All 10 slots are full');return}a.push(id)}try{ppSave()}catch(e){}ppMedalPage();VoxApi.setMedals(a.slice()).catch(function(err){PP.medals=prev;try{ppSave()}catch(e){}ppMedalPage();toast(VoxApi.errText(err))})}"
  },
  {
    name: 'invite screen: Withdraw no longer credits diamonds on the device (wallet changes only via the server; reward rules not defined yet)',
    find: "$('iv-wd').addEventListener('click',function(){var D=ivData();if(!D||D.pending<=0){toast('No diamonds to withdraw');return;}var a=D.pending;PP.diamonds+=a;D.pending=0;addRecord('Invite reward','+'+num(a)+' Diamonds');ppSave();renderAll();ppInvRender();toast('+'+num(a)+' diamonds added to your wallet');});",
    replace: "$('iv-wd').addEventListener('click',function(){toast('Invite rewards are not available yet')});"
  },
];
