'use strict';
// JS-only edits inside the embedded room document (every "<" is stored as "@@LT@@" there): Custom Video Gifts in the Gift Box.
const LT = '@@LT@@';
module.exports = [
  { name: 'custom gifts: framed thumbnail in the Gift Box / chat line (admin gifts are image URLs, not data: icons)',
    find: "function gIco(g,px){return g[0].indexOf('data:')===0?",
    replace: "function gIco(g,px){if(g.cg){var pd=Math.max(4,Math.round(px*.05));return '" + LT + "span style=\"display:inline-block;vertical-align:middle;width:'+px+'px;height:'+px+'px;padding:'+pd+'px;box-sizing:border-box;border-radius:'+Math.round(px*.1)+'px;background:linear-gradient(135deg,#f9e79a,#b8860b 45%,#f9e79a 70%,#a87408);box-shadow:0 0 0 2px rgba(255,215,0,.35)\">" + LT + "img src=\"'+esc(g[0])+'\" alt=\"\" style=\"width:100%;height:100%;object-fit:cover;border-radius:'+Math.round(px*.06)+'px;display:block\">" + LT + "/span>';}return g[0].indexOf('data:')===0?" },
  { name: 'custom gifts: opening the Gift Box re-reads the catalog (new gifts show up without reopening the room)',
    find: "function giftSheet(st){\n  st=st||{sel:0,qty:1,to:'all',tab:'gifts',qo:false};",
    replace: "function giftSheet(st){\n  st=st||{sel:0,qty:1,to:'all',tab:'gifts',qo:false};\n  window.__cgSt=st;if(window.__rt&&__rt.cgRefresh)__rt.cgRefresh(false).then(function(ch){if(ch&&document.getElementById('bSend')&&window.__cgSt===st)giftSheet(st);});" }
];
