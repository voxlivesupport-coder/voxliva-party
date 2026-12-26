'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs'); const path = require('path');
let bad = 0;
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith('.js')) { try { execFileSync(process.execPath, ['--check', p], { stdio: 'pipe' }); } catch (err) { bad++; console.error('SYNTAX ERROR', p, String(err.stderr || err.message)); } }
  }
})(path.join(__dirname, '..'));
if (bad) process.exit(1); console.log('Syntax OK');
