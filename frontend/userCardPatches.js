'use strict';
// Room seat tap -> the new user card (see user-card.inc.js): other users and my own seat, owner top seat included.
const fs = require('fs'); const path = require('path');
const LT = '@@LT@@';
const inc = fs.readFileSync(path.join(__dirname, 'user-card.inc.js'), 'utf8').replace(/</g, LT);
module.exports = [
  { name: 'room: user card (seat tap) code', find: '/* ---------- chat with a room user ---------- */', replace: inc + '\n/* ---------- chat with a room user ---------- */' }
];
