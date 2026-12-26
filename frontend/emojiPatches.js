'use strict';
// Animated seat emoji: the old text-emoji panel (24 unicode emoji that were posted into the chat) is removed completely.
// The new panel + the on-avatar Lottie animation live in frontend/room-bridge.inc.js (vxeOpen / vxeShow).
const LT = '@@LT@@';
module.exports = [
  { name: 'emoji: old unicode emoji list removed',
    find: "var EMOJI=['😀','😂','😍','🥰','😎','🤩','😇','😘','👍','🙏','👏','🔥','❤️','💔','🎉','🌹','😢','😡','🤔','😴','🤣','😜','🥳','💯'];\n",
    replace: '' },
  { name: 'emoji: old emoji panel replaced by the animated seat-emoji panel',
    find: "$('#btnEmoji').onclick=function(){\n  openSheet('" + LT + "h2>Emoji" + LT + "/h2>" + LT + "div class=\"emo\">'+EMOJI.map(function(e){return '" + LT + "span>'+e+'" + LT + "/span>'}).join('')+'" + LT + "/div>',function(sh){\n    sh.querySelectorAll('.emo span').forEach(function(sp){sp.onclick=function(){addMsg('" + LT + "span class=\"nm\">'+esc(S.hostName)+'" + LT + "/span>: " + LT + "span style=\"font-size:56px;line-height:60px\">'+sp.textContent+'" + LT + "/span>');fly(sp.textContent,2);};});\n  });\n};\n",
    replace: "$('#btnEmoji').onclick=function(){vxeOpen();};\n" },
  { name: 'emoji: old .emo css removed',
    find: "  .emo{display:grid;grid-template-columns:repeat(6,1fr);gap:10px;text-align:center}\n  .emo span{font-size:88px;line-height:130px;cursor:pointer}\n",
    replace: '' },
];
