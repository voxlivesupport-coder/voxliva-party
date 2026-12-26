'use strict';
// UI preservation check: with every <script>...</script> block removed (and our one bridge tag), the built page must be
// BYTE-IDENTICAL to the original. Also lists which script blocks changed so every JS edit is visible.
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const SCRIPT = /<script\b[^>]*>[\s\S]*?<\/script>/gi;

function compare(origHtml, builtHtml, tag) {
  const built = builtHtml.replace(tag + '\n', '');
  const a = origHtml.replace(SCRIPT, '<script/>'), b = built.replace(SCRIPT, '<script/>');
  const sa = origHtml.match(SCRIPT) || [], sb = built.match(SCRIPT) || [];
  const changed = []; sa.forEach((s, i) => { if (s !== sb[i]) changed.push({ block: i, origBytes: s.length, newBytes: (sb[i] || '').length }); });
  return { markupIdentical: a === b, markupSha: sha(a), scriptBlocks: sa.length, scriptBlocksAfter: sb.length, changedScriptBlocks: changed };
}
module.exports = { compare };
if (require.main === module) {
  const { TAG } = require('./build-frontend');
  const BASELINE = path.join(__dirname, 'ui-markup-baseline.json');
  const r = compare(read('source/VoxLiva-Clean-Fixed.html'), read('public/index.html'), TAG);
  console.log(JSON.stringify(r, null, 2));
  if (r.scriptBlocks !== r.scriptBlocksAfter) { console.error('UI PRESERVATION FAILED: script block count changed'); process.exit(1); }
  // --approve records the CURRENT markup as the approved baseline (run it only after an intentional markup/CSS change).
  if (process.argv.includes('--approve')) {
    fs.writeFileSync(BASELINE, JSON.stringify({ markupSha: r.markupSha, approvedAt: new Date().toISOString(), note: 'Approved markup/CSS of public/index.html (outside <script> blocks). Regenerate with: node scripts/verify-ui.js --approve' }, null, 2) + '\n');
    console.log('Baseline written:', r.markupSha); process.exit(0);
  }
  if (r.markupIdentical) { console.log('UI markup/CSS identical to the original; only listed script blocks changed.'); process.exit(0); }
  // The markup was changed ON PURPOSE in later releases (home banner/tiles, vehicles ...). Those changes are pinned by an approved hash,
  // so any NEW, unreviewed markup change still fails this check.
  let base = null; try { base = JSON.parse(fs.readFileSync(BASELINE, 'utf8')); } catch (_) { /* no baseline yet */ }
  if (base && base.markupSha === r.markupSha) { console.log('UI markup/CSS matches the approved baseline (' + base.approvedAt + ').'); process.exit(0); }
  console.error('UI PRESERVATION FAILED: markup differs from the original AND from the approved baseline. If the change is intended run: node scripts/verify-ui.js --approve');
  process.exit(1);
}
