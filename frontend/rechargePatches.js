'use strict';
// Gift Box -> Wallet navigation (JS-only edit inside the embedded room document).
module.exports = [
  { name: 'gift box: Recharge opens the existing wallet page; the room keeps running minimised',
    find: "$('#bRech').onclick=function(){toast('Recharge is not available yet');};",
    replace: "$('#bRech').onclick=function(){var P=window.parent;if(!P||P===window||typeof P.show!=='function'){toast('Open Wallet from your profile to recharge');return;}if(window.__goRech&&Date.now()-window.__goRech@@LT@@800)return;window.__goRech=Date.now();closeSheet();P.show('wallet');if(P.ppMinRoom)P.ppMinRoom();};" }
];
