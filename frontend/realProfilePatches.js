'use strict';
// Real profiles in the room: seat popup, full profile, Followers/Following lists, ranking -> profile. Server data only (see room-profile.inc.js).
// Anchors live in realProfilePatches.json (generated from the original room source; each matches exactly once).
const fs = require('fs'); const path = require('path');
const LT = '@@LT@@';
const inc = fs.readFileSync(path.join(__dirname, 'room-profile.inc.js'), 'utf8').replace(/</g, LT);
const list = JSON.parse(fs.readFileSync(path.join(__dirname, 'realProfilePatches.json'), 'utf8'));
module.exports = [
  { name: 'room: real profile / follow / list code', find: '/* ---------- chat with a room user ---------- */', replace: inc + '\n/* ---------- chat with a room user ---------- */' },
  ...list
];
