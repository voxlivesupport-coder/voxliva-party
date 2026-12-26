'use strict';
// Greedy Food Wheel browser smoke test against a mock authenticated VoxLiva host.
// Verifies the uploaded UI fits the old popup frame and all wallet actions go to server APIs.
const http = require('http'); const fs = require('fs'); const path = require('path'); const assert = require('assert');
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/npm-tools/node_modules/playwright')); }
const game = fs.readFileSync(path.join(__dirname, '..', '..', 'source', 'games', 'greedy_food_wheel.html'), 'utf8');
const server = http.createServer((req, res) => { if (req.url === '/game') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(game); } res.writeHead(404); res.end(); });
(async () => {
  await new Promise(r => server.listen(0, r)); const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 360, height: 530 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    window.__calls = []; window.__view = { phase:'betting', roundId:11, endsAt:Date.now()+30000, serverNow:Date.now(), balance:5000000, myBets:[0,0,0,0,0,0,0,0], myBetEntries:[], stats:{totalWon:0,todayWon:0}, history:[], top3:[] };
    const clone = () => JSON.parse(JSON.stringify(window.__view));
    window.VoxApi = { api: (url, opts={}) => { window.__calls.push({url,opts}); const j=opts.body||{};
      if (url === '/api/games/fruitwheel') return Promise.resolve(clone());
      if (url === '/api/games/fruitwheel/bet') { window.__view.balance -= j.chip; window.__view.myBets[j.food] += j.chip; window.__view.myBetEntries.push({food:j.food,amount:j.chip}); return Promise.resolve(clone()); }
      if (url === '/api/games/fruitwheel/undo') { const e=window.__view.myBetEntries.pop(); if(e){window.__view.myBets[e.food]-=e.amount;window.__view.balance+=e.amount;} return Promise.resolve(Object.assign({refunded:e?e.amount:0},clone())); }
      if (url === '/api/games/fruitwheel/leave') { const amount=window.__view.myBets.reduce((a,b)=>a+b,0); window.__view.balance+=amount; window.__view.myBets=[0,0,0,0,0,0,0,0]; window.__view.myBetEntries=[]; return Promise.resolve({refunded:amount}); }
      if (url.startsWith('/api/games/fruitwheel/leaderboard')) return Promise.resolve({rows:[{name:'Player A',totalBet:5000,photoUrl:null}],myRank:1,myTotal:5000});
      if (url.startsWith('/api/games/fruitwheel/records')) return Promise.resolve({entries:[]});
      return Promise.reject(new Error('unexpected API '+url));
    }};
    window.VoxRoom = { on(){}, emit(){return Promise.resolve();}, refreshWallet(){return Promise.resolve();} };
  });
  await page.goto(base + '/game'); await page.waitForTimeout(400);
  const layout = await page.evaluate(() => { const r=document.querySelector('#stage').getBoundingClientRect(); return {w:r.width,h:r.height,sw:document.documentElement.scrollWidth,sh:document.documentElement.scrollHeight,coins:document.querySelector('#premium-coins').textContent,addHidden:document.querySelector('#add-diamond-btn').hidden}; });
  assert(layout.w <= 360 && layout.h <= 530, 'stage must fit the old 360x530 game popup');
  assert(layout.sw <= 360 && layout.sh <= 530, 'no overflow in old game popup');
  assert(layout.coins.includes('5,000,000'), 'balance comes from server'); assert(layout.addHidden, 'demo top-up is hidden');
  await page.click('.chip-btn[data-chip-value="1000"]');
  await page.click('.market-item-btn[data-item="roast-chicken"]'); await page.waitForTimeout(250);
  let calls = await page.evaluate(() => window.__calls.filter(x => x.url.endsWith('/bet')));
  assert.equal(calls.length,1,'bet must call server'); assert.equal(calls[0].opts.body.food,7,'roast chicken maps to server chicken index'); assert.equal(calls[0].opts.body.chip,1000);
  await page.click('#premium-undo'); await page.waitForTimeout(150);
  calls = await page.evaluate(() => window.__calls.map(x=>x.url)); assert(calls.includes('/api/games/fruitwheel/undo'),'undo must be server-side');
  await page.click('.market-item-btn[data-item="apple"]'); await page.waitForTimeout(150); await page.click('#premium-clear'); await page.waitForTimeout(150);
  calls = await page.evaluate(() => window.__calls.map(x=>x.url)); assert(calls.includes('/api/games/fruitwheel/leave'),'clear must refund through server');
  await page.click('#trophy-btn'); await page.waitForTimeout(150);
  calls = await page.evaluate(() => window.__calls.map(x=>x.url)); assert(calls.some(x=>x.includes('/leaderboard?period=today')),'ranking must load from server');
  await page.click('#vox-close-game');
  assert.deepEqual(errors, [], 'no browser runtime errors: '+errors.join('; '));
  await browser.close(); server.close(); console.log('Greedy Food Wheel UI smoke test passed (mock host/API).');
})().catch(e => { console.error(e); process.exit(1); });
