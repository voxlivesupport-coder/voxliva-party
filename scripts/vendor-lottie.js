'use strict';
// Copies the Lottie web player from node_modules into public/js/lottie.min.js so the animated seat emoji do not depend on a CDN.
// Never fails the install: the room falls back to the jsDelivr copy (lottie-web@5.12.2) when the local file is missing.
const fs = require('fs'); const path = require('path');
try {
  const src = path.join(__dirname, '..', 'node_modules', 'lottie-web', 'build', 'player', 'lottie.min.js');
  const dst = path.join(__dirname, '..', 'public', 'js', 'lottie.min.js');
  if (fs.existsSync(src)) { fs.copyFileSync(src, dst); console.log('[lottie] vendored ' + dst); }
  else console.log('[lottie] lottie-web not installed; the CDN copy will be used');
} catch (e) { console.log('[lottie] skipped: ' + e.message); }
