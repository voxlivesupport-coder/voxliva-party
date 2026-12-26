'use strict';
// Copies the SVGA web player from node_modules into public/js/svga.min.js so animated frames do not depend on a CDN.
// Never fails the install: vox-frame.js falls back to the jsDelivr copy when the local file is missing.
const fs = require('fs'); const path = require('path');
try {
  const src = path.join(__dirname, '..', 'node_modules', 'svgaplayerweb', 'build', 'svga.min.js');
  const dst = path.join(__dirname, '..', 'public', 'js', 'svga.min.js');
  if (fs.existsSync(src)) { fs.copyFileSync(src, dst); console.log('[svga] vendored ' + dst); }
  else console.log('[svga] svgaplayerweb not installed; the CDN copy will be used');
} catch (e) { console.log('[svga] skipped: ' + e.message); }
