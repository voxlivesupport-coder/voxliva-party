'use strict';
// 2026-12-02: room wallpaper / picture room-icon are kept on the SERVER (room row), so they never revert when you leave the room.
// A picture is any value starting with data: (just picked, not yet saved) or /uploads/ (already saved on the server).
const G = 'window.__rt&&__rt.ready';
module.exports = [
  { name: 'room: helper that tells a picture theme/badge (data: or /uploads/) from a preset key',
    find: 'function applyTheme(v){',
    replace: "function isPic(t){t=String(t||'');return t.indexOf('data:')===0||t.indexOf('/uploads/')===0}\nfunction applyTheme(v){" },
  { name: 'room: the background accepts a server-stored wallpaper picture',
    find: "isImg=t.indexOf('data:')===0,th=THEMES[t]||THEMES.castle;var deco=",
    replace: "isImg=isPic(t),th=THEMES[t]||THEMES.castle;var deco=" },
  { name: 'room: the room icon accepts a server-stored picture badge',
    find: "if(b&&b.indexOf('data:')===0)return",
    replace: "if(b&&isPic(b))return" },
  { name: 'room: a picture wallpaper no longer breaks the gold seat icons (the gold gradient lives inside #deco, which was display:none)',
    find: "if(deco)deco.style.display=isImg?'none':'';",
    replace: "if(deco){deco.style.display='';deco.style.visibility=isImg?'hidden':'';}" }
];
