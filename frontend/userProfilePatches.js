'use strict';
// Other user's profile page (#v-user): FIXED header (photo, name, id, level, flag, medals, counts) + the "Profile" tab bar,
// an INDEPENDENT scrolling body (About Me / Family / CP / Photos / Vehicle / Frame / Medal / Gift) and a FIXED bottom bar (Follow + Chat).
// The page itself never scrolls. Every id that the existing code binds (vu-av, vu-name, vu-id, vu-level, vu-meta, vu-fers, vu-fing,
// vu-follow, vu-room, vu-rav, vu-rname, vu-rtopic, vu-rfollow, vu-events, vu-frame-event-list, vu-back) is kept.
const fs = require('fs'); const path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'source', 'VoxLiva-Clean-Fixed.html'), 'utf8');
const START = '<section id="v-user" style="display:none">';
const a = SRC.indexOf(START);
const b = SRC.indexOf('</section>', a) + '</section>'.length;
const OLD = a >= 0 ? SRC.slice(a, b) : '<<v-user section not found>>';

const CSS = `<style id="vu-style">
#v-user[style*="display: block"],#v-user[style*="display:block"]{display:flex!important;flex-direction:column;position:fixed;left:0;right:0;top:0;bottom:0;z-index:60;min-height:0;overflow:hidden;background:#fafafa}
#v-user .ph{flex:none;min-height:0;padding:calc(var(--pad) + 4px) 16px 14px;background:linear-gradient(170deg,#8f9a52 0%,#3f9b72 42%,#239b78 100%)}
#v-user .tb{height:44px;position:relative}
#v-user .tb #vu-title{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font-size:19px;font-weight:700;opacity:0;pointer-events:none;max-width:60%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#v-user.vu-compact .tb #vu-title{opacity:1}
#v-user.vu-compact .vu-big{display:none}
#v-user.vu-compact .ph{padding-bottom:6px}
#v-user .vu-big .avl{width:96px;height:96px;margin-top:6px;border:0}
#v-user .vu-big h1{margin-top:14px;font-size:26px}
#v-user #vu-gd{width:22px;height:22px;border-radius:50%;font-size:14px;line-height:22px;text-align:center;background:#3a9cf0;display:none}
#v-user #vu-meta{margin-top:8px}
#v-user #vu-medals{display:flex;gap:8px;margin-top:10px;min-height:0;overflow:hidden}
#v-user #vu-medals img,#v-user #vu-medals svg{width:56px;height:56px;object-fit:contain;flex:none}
#v-user .stt{margin-top:12px}
#v-user #vu-tab{flex:none;margin-top:-10px;border-radius:24px 24px 0 0;background:#fff;padding:14px 18px 10px;border-bottom:1px solid #eee;position:relative;z-index:2}
#v-user #vu-tab b{font-size:20px;position:relative;display:inline-block}
#v-user #vu-tab b::after{content:"";position:absolute;left:50%;bottom:-8px;width:16px;height:4px;border-radius:4px;background:#27c9a3;transform:translateX(-50%)}
#v-user.vu-compact #vu-tab{margin-top:0;border-radius:0;box-shadow:0 4px 10px rgba(0,0,0,.08)}
#v-user #vu-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;background:#fafafa;padding:6px 14px 24px}
#v-user #vu-scroll h3{font-size:19px;font-weight:800;margin:18px 0 10px;display:flex;justify-content:space-between;align-items:baseline;color:#222}
#v-user #vu-scroll h3 a{font-size:15px;font-weight:400;color:#999}
#v-user #vu-scroll{color:#222}
#v-user .vu-empty{background:#f1f2f2;border-radius:16px;min-height:66px;display:grid;place-items:center;color:#555;font-size:16px;text-align:center;padding:10px 12px}
#v-user .vu-row{display:flex;gap:18px;flex-wrap:wrap;padding:0 4px}
#v-user .vu-it{width:92px;text-align:center;font-size:14px;color:#333}
#v-user .vu-it .im{height:84px;display:flex;align-items:center;justify-content:center;position:relative}
#v-user .vu-it .im img,#v-user .vu-it .im svg{max-width:92px;max-height:84px;object-fit:contain}
#v-user .vu-it b{display:block;font-size:17px;margin-top:2px}
#v-user .vu-it .st{color:#f5b301;font-size:13px;letter-spacing:1px;margin-top:4px;line-height:1}
#v-user #vu-cp{display:flex;align-items:center;justify-content:center;gap:14px;min-height:66px;border-radius:16px;background:linear-gradient(120deg,#f68fb5,#e8548a);color:#fff;font-size:17px;font-weight:700;cursor:pointer}
#v-user #vu-cp img{width:44px;height:44px;border-radius:50%;object-fit:cover}
#v-user #vu-room{margin:16px 0 0}
#v-user #vu-events{margin:16px 0 0}
#vu-bar{flex:none;display:flex;gap:14px;padding:10px 16px calc(10px + env(safe-area-inset-bottom,0px));background:#fff;border-top:1px solid #eee;z-index:3}
#vu-bar button{flex:1;height:52px;border-radius:26px;font-size:20px;font-weight:800;font-family:inherit;cursor:pointer}
#vu-bar #vu-follow{background:#fff;color:#1fb894;border:2px solid #1fd1b0;margin:0;padding:0}
#vu-bar #vu-follow.on{color:#999;border-color:#ddd;background:#fff}
#vu-bar #vu-chat{background:#1fd6a8;color:#fff;border:0}
</style>`;

const NEW = '<section id="v-user" style="display:none">' + CSS +
'<div class="ph" id="vu-head"><div class="tb"><svg id="vu-back" style="cursor:pointer" viewBox="0 0 24 24"><path d="M15 4l-8 8 8 8"></path></svg><span id="vu-title"></span><span style="width:24px"></span></div>' +
'<div class="vu-big"><div class="avl" id="vu-av">🧑</div><h1><span id="vu-name"></span><span id="vu-gd"></span></h1><div class="idl" id="vu-id"></div>' +
'<div class="lvr"><span id="vu-level" style="display:inline-flex"></span><span id="vu-meta" style="display:flex;gap:8px;align-items:center;margin:0;font-size:14px"></span></div>' +
'<div id="vu-medals"></div>' +
'<div class="stt"><div><b id="vu-fers">0</b><span>Followers</span></div><div><b id="vu-fing">0</b><span>Following</span></div><div><b id="vu-vis">0</b><span>Visitors</span></div></div></div></div>' +
'<div id="vu-tab"><b>Profile</b></div>' +
'<div id="vu-scroll">' +
'<h3>About Me</h3><div class="vu-empty" id="vu-bio">No biography provided yet</div>' +
'<h3>Family</h3><div class="vu-empty">He/she hasn’t joined a family yet.</div>' +
'<h3>CP <a data-go="cp" style="cursor:pointer">CP Center &gt;</a></h3><div id="vu-cp" style="display:none"></div>' +
'<h3>Photos</h3><div class="vu-empty" id="vu-photos">No photo yet</div>' +
'<h3>Vehicle</h3><div id="vu-veh"><div class="vu-empty">No Vehicle yet</div></div>' +
'<h3>Frame</h3><div id="vu-frm"><div class="vu-empty">No Frame yet</div></div>' +
'<h3>Medal</h3><div id="vu-med" class="vu-row"></div>' +
'<h3>Gift</h3><div id="vu-gft" class="vu-row"></div>' +
'<div id="vu-room"><div class="vs-av" id="vu-rav">🎙</div><div style="flex:1;min-width:0"><b id="vu-rname"></b><small id="vu-rtopic"></small></div><button class="vs-fb" id="vu-rfollow" type="button">Follow</button></div>' +
'<section id="vu-events" class="vx-profile-events"><h3>Events</h3><div id="vu-frame-event-list"></div></section>' +
'</div>' +
'<div id="vu-bar"><button class="vs-fb" id="vu-follow" type="button">Follow</button><button id="vu-chat" type="button">Chat</button></div>' +
'</section>';

module.exports = [{ name: 'other user profile: fixed header + independent scroll + fixed Follow/Chat bar', find: OLD, replace: NEW }];
