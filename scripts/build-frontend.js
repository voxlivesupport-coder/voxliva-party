'use strict';
// Builds public/index.html from the untouched original (source/VoxLiva-Clean-Fixed.html) + frontend/patches.js.
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
const SRC = path.join(root, 'source', 'VoxLiva-Clean-Fixed.html');
const OUT = path.join(root, 'public', 'index.html');
const FRUIT_WHEEL = path.join(root, 'source', 'games', 'greedy_food_wheel.html');
const SLOT777 = path.join(root, 'source', 'games', 'game_slot777.html');
// socket.io client is served by the Socket.IO server itself at /socket.io/socket.io.js
const TAG = '<script src="/socket.io/socket.io.js"></script><script src="/js/vox-api.js"></script><script src="/js/vox-room.js"></script><script src="/js/vox-voice.js"></script><script src="/js/vox-home.js"></script><script src="/js/vox-frame.js"></script><script src="/js/vox-follow.js"></script><script src="/js/vox-notify.js"></script><script src="/js/vox-me-menu.js"></script><script src="/js/vox-vehicle.js"></script><script src="/js/vox-store.js"></script><script src="/js/vox-seller.js"></script><script src="/js/vox-salary.js"></script><script src="/js/vox-cp.js"></script><script src="/js/vox-tags.js"></script><script src="/js/vox-media.js"></script><script src="/js/vox-userprofile.js"></script><script src="/js/vox-inbox.js"></script><script src="/js/vox-wakelock.js"></script>';

function build() {
  if (!process.argv.includes('--force')) { console.log('Skipped: public/index.html holds newer edits. Use --force only to discard them.'); process.exit(0); }
  let html = fs.readFileSync(SRC, 'utf8');
  // The supplied Greedy Food Wheel HTML is maintained as a readable source file, then embedded in the existing game popup iframe.
  if (fs.existsSync(FRUIT_WHEEL)) {
    const m = html.match(/var FW_B64=\"[A-Za-z0-9+/=]*\";/);
    if (!m) throw new Error('FW_B64 assignment not found in source HTML');
    const encoded = Buffer.from(fs.readFileSync(FRUIT_WHEEL, 'utf8'), 'utf8').toString('base64');
    html = html.replace(m[0], 'var FW_B64=\"' + encoded + '\";');
  }
  // Lucky777 (Classic Slot) is kept as a readable source file and embedded in its own game iframe.
  if (fs.existsSync(SLOT777)) {
    const m = html.match(/var SL_B64=\"[A-Za-z0-9+/=]*\";/);
    if (!m) throw new Error('SL_B64 assignment not found in source HTML');
    html = html.replace(m[0], () => 'var SL_B64=\"' + Buffer.from(fs.readFileSync(SLOT777, 'utf8'), 'utf8').toString('base64') + '\";');
  }
  const patches = require('../frontend/patches').concat(require('../frontend/roomPatches')).concat(require('../frontend/mediaPatches')).concat(require('../frontend/rankPatches')).concat(require('../frontend/realProfilePatches')).concat(require('../frontend/userCardPatches')).concat(require('../frontend/gifPatches')).concat(require('../frontend/homePatches')).concat(require('../frontend/voxPatches')).concat(require('../frontend/persistPatches')).concat(require('../frontend/customGiftPatches')).concat(require('../frontend/wallpaperPatches')).concat(require('../frontend/frameStorePatches')).concat(require('../frontend/frameDisplayPatches')).concat(require('../frontend/settingsPatches')).concat(require('../frontend/popupPatches')).concat(require('../frontend/seatSizePatches')).concat(require('../frontend/sipRoomPatches')).concat(require('../frontend/profileRowsPatches')).concat(require('../frontend/dynamicFramePatches')).concat(require('../frontend/googleSignInPatches')).concat(require('../frontend/googleCardPatches')).concat(require('../frontend/homeTilesPatches')).concat(require('../frontend/homeBannerPatches')).concat(require('../frontend/gameIconPatches')).concat(require('../frontend/speakFirePatches')).concat(require('../frontend/emojiPatches')).concat(require('../frontend/appIconPatches')).concat(require('../frontend/tagPatches')).concat(require('../frontend/onboardingPatches')).concat(require('../frontend/userProfilePatches'));
  patches.push(...require('../frontend/rechargePatches'));
  for (const p of patches) {
    const n = html.split(p.find).length - 1;
    if (n !== 1) throw new Error(`Patch "${p.name}" matched ${n} times (expected exactly 1)`);
    html = html.replace(p.find, () => p.replace);
  }
  html = require('../frontend/themePatches')(html);
  // JS-only patches inside base64-embedded games (decode -> patch exactly once -> re-encode).
  const gp = require('../frontend/gamePatches');
  for (const blob of [...new Set(gp.map((x) => x.blob))]) {
    const re = new RegExp('(\\b' + blob + "=)([\"'])([A-Za-z0-9+/=]+)\\2");
    const m = html.match(re);
    if (!m) throw new Error('Embedded game ' + blob + ' not found');
    if (html.split(m[0]).length - 1 !== 1) throw new Error('Embedded game ' + blob + ' assignment not unique');
    if (Buffer.from(m[3], 'base64').toString('base64') !== m[3]) throw new Error(blob + ' is not canonical base64');
    let game = Buffer.from(m[3], 'base64').toString('utf8');
    for (const p of gp.filter((x) => x.blob === blob)) {
      const n = game.split(p.find).length - 1;
      if (n !== 1) throw new Error(`Game patch "${p.name}" matched ${n} times (expected exactly 1)`);
      game = game.replace(p.find, () => p.replace);
    }
    html = html.replace(m[0], () => m[1] + m[2] + Buffer.from(game, 'utf8').toString('base64') + m[2]);
  }
  const idx = html.indexOf('</head>');
  if (idx < 0) throw new Error('</head> not found');
  html = html.slice(0, idx) + TAG + '\n' + html.slice(idx);
  fs.writeFileSync(OUT, html);
  return { patches: patches.length + gp.length, bytes: Buffer.byteLength(html) };
}
module.exports = { build, TAG };
if (require.main === module) { try { console.log('Built public/index.html', build()); } catch (e) { console.error(e.message); process.exit(1); } }
