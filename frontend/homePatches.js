'use strict';
// Home tabs: lets the Home page open a user's profile with the app's EXISTING profile screen (openUser) instead of a second copy of it.
module.exports = [{
  name: 'search module: expose openUser to the Home tabs',
  find: 'register:function(u){if(!u||!u.id)return;var d=dir();u.id=String(u.id);d.users[u.id]=u;jset(DK,d)},onEnterRoom:null};',
  replace: 'register:function(u){if(!u||!u.id)return;var d=dir();u.id=String(u.id);d.users[u.id]=u;jset(DK,d)},onEnterRoom:null,open:function(id){openUser(String(id))}};'
}];
