'use strict';
// Ping shown in the room header is measured against the server (no fixed demo value); followed users always open their profile.
module.exports = [
  { name: 'ping: header latency is filled in from the real round trip (id pingMs)',
    find: 'font-size:38px;color:#38d672">32ms@@LT@@/div>',
    replace: 'font-size:38px;color:#38d672" id="pingMs">--ms@@LT@@/div>' },
  { name: 'follow list: tapping a followed user opens their profile even when they are not in the local directory yet',
    find: 'function openUser(id){var u=null;allUsers().forEach(function(x){if(x.id===id)u=x});if(!u)return;',
    replace: 'function openUser(id){var u=null;allUsers().forEach(function(x){if(x.id===id)u=x});if(!u){var fu=F().users&&F().users[id];if(fu&&fu.id){u=fu;try{VS.register(fu)}catch(e){}}}if(!u){u={id:id,name:\'User \'+id,photo:null,followers:0,room:null};}' }
];
