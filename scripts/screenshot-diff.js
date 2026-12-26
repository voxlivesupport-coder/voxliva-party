'use strict';
// UI preservation (visual): renders the ORIGINAL html and the BUILT page at phone size and compares pixels.
// Complements verify-ui.js (byte-level markup/CSS check). Needs Playwright + sharp.
const http = require('http'); const fs = require('fs'); const path = require('path');
let chromium; try { ({ chromium } = require('playwright')); } catch (_) { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); }
let sharp; try { sharp = require('sharp'); } catch (_) { sharp = require('/opt/npm-tools/node_modules/sharp'); }
const root = path.join(__dirname, '..');
const files = { '/orig.html': path.join(root, 'source', 'VoxLiva-Clean-Fixed.html'), '/built.html': path.join(root, 'public', 'index.html') };
const srv = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (files[u]) { res.writeHead(200, { 'Content-Type': 'text/html' }); return fs.createReadStream(files[u]).pipe(res); }
  const f = path.join(root, 'public', u); if (u.startsWith('/js/') && fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return fs.createReadStream(f).pipe(res); }
  res.writeHead(404); res.end();
});
(async () => {
  await new Promise((r) => srv.listen(0, r)); const base = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch(); let bad = 0;
  for (const [name, vp] of [['phone-390x844', { width: 390, height: 844 }], ['phone-360x740', { width: 360, height: 740 }]]) {
    const shots = [];
    for (const p of ['/orig.html', '/built.html']) {
      const page = await (await browser.newContext({ viewport: vp, deviceScaleFactor: 1 })).newPage();
      await page.route('**/api/**', (r) => r.abort()); // no backend: compare the static first screen only
      await page.goto(base + p); await page.waitForTimeout(1500);
      await page.addStyleTag({ content: '*{animation:none!important;transition:none!important;caret-color:transparent!important}' }); await page.waitForTimeout(300);
      shots.push(await page.screenshot());
    }
    const [a, b] = await Promise.all(shots.map((s) => sharp(s).raw().toBuffer({ resolveWithObject: true })));
    let diff = 0; for (let i = 0; i < a.data.length; i += 4) { if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 24) diff++; }
    const pct = (diff / (a.info.width * a.info.height) * 100).toFixed(3);
    console.log(`${name}: ${diff} differing pixels (${pct}%)`); if (diff > a.info.width * a.info.height * 0.001) bad++;
  }
  await browser.close(); srv.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
