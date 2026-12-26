'use strict';
// JS-only edits for private messages inside the embedded room document. Server is authoritative; peers' text is never HTML.
const G = 'window.__rt&&__rt.ready';
const Q = "'";
const q = (s) => Q + s + Q;
module.exports = [
  { name: 'dm: user chat send goes through the server (bubble added only after the server accepted it)',
    find: 'function sendM(){var i=$o(' + q('#ucIn') + '),t=i.value.trim();if(!t)return;',
    replace: 'function sendM(){var i=$o(' + q('#ucIn') + '),t=i.value.trim();if(!t)return;if(' + G + '){__rt.dmSend(u,t,function(){$o(' + q('#ucMsgs') + ').insertAdjacentHTML(' + q('beforeend') + ',dmBubble(rtDmText(t)));i.value=' + q('') + ';upd();var b=$o(' + q('#ucBody') + ');b.scrollTop=b.scrollHeight;});return}' },
  { name: 'dm: photo messages are uploaded to the server (validated there); no local-only fake send',
    find: '$o(' + q('#ucImg') + ').onclick=function(){pickImage(',
    replace: '$o(' + q('#ucImg') + ').onclick=function(){if(' + G + '){__rt.dmImage(u);return}pickImage(' },
  { name: 'dm: mic button records and sends a real voice message',
    find: '$o(' + q('#ucMic') + ').onclick=function(){toast(' + q('Voice message – coming soon') + ');};',
    replace: '$o(' + q('#ucMic') + ').onclick=function(){if(' + G + '){__rt.dmVoice(u,$o);return}toast(' + q('Voice message – coming soon') + ');};' },
  { name: 'block: chat menu Block really blocks (rooms + messages) instead of only showing a toast',
    find: "var m=e.dataset.m;toast(m==='home'?'Homepage – coming soon':m==='block'?u.name+' blocked':'Report sent');",
    replace: "var m=e.dataset.m;if(" + G + "&&m==='block'){__rt.userBlock(String(u.pid),u.name);return}toast(m==='home'?'Homepage – coming soon':m==='block'?u.name+' blocked':'Report sent');" },
  { name: 'block: inbox conversation menu Block really blocks',
    find: "var m=e.dataset.m;toast(m==='home'?'Homepage – coming soon':m==='block'?c.name+' blocked':'Report sent');",
    replace: "var m=e.dataset.m;if(" + G + "&&m==='block'){__rt.userBlock(String(c.id),c.name);return}toast(m==='home'?'Homepage – coming soon':m==='block'?c.name+' blocked':'Report sent');" },
  { name: 'block: profile card menu Block really blocks',
    find: "toast(e.dataset.m==='block'?u.name+' blocked':'Report sent');",
    replace: "if(" + G + "&&e.dataset.m==='block'){__rt.userBlock(String(u.pid||u.id),u.name);return}toast(e.dataset.m==='block'?u.name+' blocked':'Report sent');" },
  { name: 'dm: user chat loads its thread from the server and receives live messages',
    find: '  fol();\n  $o(' + q('#ucBack') + ').onclick=function(){ov.remove();};',
    replace: '  fol();if(' + G + ')__rt.dmAttach(u,ov,$o);\n  $o(' + q('#ucBack') + ').onclick=function(){ov.remove();};' },
  { name: 'dm: inbox lists real conversations from the server',
    find: 'function mailSheet(){\n  $(' + q('#mailDot') + ').style.display=' + q('none') + ';',
    replace: 'function mailSheet(){\n  if(' + G + '&&!mailSheet.fresh){__rt.loadConvs(function(){mailSheet.fresh=1;mailSheet();mailSheet.fresh=0});return}\n  $(' + q('#mailDot') + ').style.display=' + q('none') + ';' },
  { name: 'dm: inbox rows show the last real message instead of the fixed reward text',
    find: 'c.name,c.date,' + q('[Receive Bd Reward]') + ',',
    replace: 'c.name,c.date,(' + G + '?c.prev:' + q('[Receive Bd Reward]') + '),' },
  { name: 'dm: opening an inbox row opens the server-backed user chat',
    find: 'closeSheet();openChat(e.dataset.c);',
    replace: 'closeSheet();if(' + G + '){var c0=CONVS.filter(function(x){return x.id===e.dataset.c})[0];if(c0){openUserChat(uProf({pid:c0.id,id:c0.id,name:c0.name,photo:c0.photo,color:c0.col,me:false}));}return}openChat(e.dataset.c);' },
  { name: 'dm: Customer service row opens a chat with the configured support account (no fake agent)',
    find: "if(cs)cs.onclick=function(){toast('Customer service – coming soon');};",
    replace: 'if(cs)cs.onclick=function(){if(' + G + '){__rt.openSupport(function(c){closeSheet();openUserChat(uProf({pid:c.id,id:c.id,name:c.name,photo:c.photo,color:c.col,me:false}));});return}toast(' + q('Customer service – coming soon') + ');};' }
];
