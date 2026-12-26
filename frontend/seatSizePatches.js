'use strict';
// Seat frame size: the avatar and its frame shrink together (x0.82) and stay centred on the same point, so the frame never covers the photo
// and neighbouring seats do not overlap. Own seat (rendered by renderSeats) gets the same treatment as other seats (handled by vox-frame.js).
const SEAT_P = "(window.VoxFrame&&window.VoxFrame.seatPhoto?window.VoxFrame.seatPhoto(seatFrame.id):120)";
module.exports = [
  { name: 'seat: framed seat gets class vx-fr (photo scaled per frame via --vxk)',
    find: "h+='@@LT@@div class=\"seat abs'+spk+'\" data-i=\"'+i+'\" ",
    replace: "h+='@@LT@@div class=\"seat abs'+spk+(fz?' vx-fr':'')+'\" data-i=\"'+i+'\" " },
  { name: 'seat: photo scale variable on the framed own seat',
    find: "(fz?';z-index:5':'')",
    replace: "(fz?';z-index:5;--vxk:'+(" + SEAT_P + "/140):'')" },
  { name: 'seat: own-seat frame is drawn for the per-frame photo size centred at the same point',
    find: "(fz?frameWrap(seatFrame,140,8,8):'')",
    replace: "(fz?(function(f){var P=" + SEAT_P.replace('seatFrame.id','f.id') + ",o=78-P/2;return frameWrap(f,P,o,o);})(seatFrame):'')" }
];
