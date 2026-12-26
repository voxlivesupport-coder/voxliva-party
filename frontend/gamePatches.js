'use strict';
const fs = require('fs'), path = require('path');
const chipPng = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', 'source', 'games', f)).toString('base64');
const TP_SERVER = `
let SV = null; try { if (parent.__rt && parent.__rt.ready && parent.parent && parent.parent.VoxApi && parent.parent.VoxRoom) SV = parent.parent; } catch (e) {}
let sOff = 0, sEnd = 0, sId = 0, sShown = 0, sFirst = true, sBusy = false, sRes = null, sHold = 0, sPendingBetKey = null, sPendingSig = '';
const sApi = (p, o) => SV.VoxApi.api(p, o);
const sRid = () => { const a = new Uint8Array(12); crypto.getRandomValues(a); return Array.from(a, x => ('0' + x.toString(16)).slice(-2)).join(''); };
const sMsg = e => String((e && e.message) || 'Action failed').replace(/[<>&]/g, '');
const sCard = c => '<div class="cd"><div class="in"><div class="face back"></div><div class="face front ' + (c && c.red ? 'red' : 'blk') + '"><span class="r">' + (c ? String(c.r).replace(/[<>&]/g, '') : '') + '</span><span class="s">' + (c ? String(c.s).replace(/[<>&]/g, '') : '') + '</span></div></div></div>';
function svBackHands() { ['A', 'B', 'C'].forEach(ch => { document.getElementById('h' + ch).innerHTML = sCard(null) + sCard(null) + sCard(null) + '<div class="rib" id="rib' + ch + '"></div>'; }); hands = {}; }
function svFill(cards, names) { ['A', 'B', 'C'].forEach(ch => { const nm = String((names && names[ch]) || '').replace(/[<>&]/g, ''); document.getElementById('h' + ch).innerHTML = cards[ch].map(sCard).join('') + '<div class="rib" id="rib' + ch + '">' + nm + '</div>'; hands[ch] = { cs: cards[ch], ev: { name: nm } }; }); }
function svPhoto(u) { return (typeof u === 'string' && /^\\/uploads\\/[A-Za-z0-9_.\\-\\/]+$/.test(u)) ? u : ''; }
function svRound() {
  document.querySelectorAll('.col').forEach(c => c.classList.remove('win', 'lose'));
  isBettingOpen = true; roundLedger = {}; renderTop3();
  document.getElementById('statusBanner').innerText = "Let's Go";
  ['A', 'B', 'C'].forEach(ch => { document.getElementById('badge' + ch).classList.remove('show'); document.getElementById('throne' + ch).classList.remove('w'); });
  dealHands(); updateUI();
}
let sPend = 0, sQ = Promise.resolve();
function svBet(ch) {
  if (!isBettingOpen) return toast('Betting is closed! Please wait for the next round.');
  if (myDiamondBalance < selectedChip) return toast('Insufficient Diamonds in your balance!');
  const amt = selectedChip, key = 'tp-' + sRid();
  // the tap shows at once (chip, pot, balance); the server call runs in the background in tap order and is undone if it fails
  myDiamondBalance -= amt; myBets[ch] += amt; pots[ch] += amt; playChipSound(); updateUI();
  const b = document.getElementById('diamondBox'); b.classList.add('d'); setTimeout(() => b.classList.remove('d'), 300);
  sPend++;
  sQ = sQ.then(() => sApi('/api/games/teenpatti/bet', { method: 'POST', body: { side: ch, amount: amt, idempotencyKey: key } }))
    .then(v => { sPend--; if (!sPend) { svApply(v); return SV.VoxRoom.refreshWallet().then(updateUI, () => {}); } },
      e => { sPend--; myDiamondBalance += amt; myBets[ch] = Math.max(0, myBets[ch] - amt); pots[ch] = Math.max(0, pots[ch] - amt); updateUI(); toast(sMsg(e)); return SV.VoxRoom.refreshWallet().then(updateUI, () => {}); });
}
function svApply(v) {
  if (!v || v.phase === 'idle') return;
  sOff = (Number(v.serverNow) || Date.now()) - Date.now(); sEnd = Number(v.endsAt) || 0;
  document.getElementById('onlineCount').innerText = String((parent.__rt && parent.__rt.mem) ? parent.__rt.mem.length : 0);
  if (v.pots && !sPend) pots = { A: Number(v.pots.A) || 0, B: Number(v.pots.B) || 0, C: Number(v.pots.C) || 0 };
  if (v.myBets && !sPend) myBets = { A: Number(v.myBets.A) || 0, B: Number(v.myBets.B) || 0, C: Number(v.myBets.C) || 0 };
  if (sFirst && v.history) { gameRecords = v.history.map(h => ({ winner: h.winner })).slice(-50); }
  let me = ''; try { me = String(SV.PP.id); } catch (e) {}
  roundLedger = {}; (v.hot || []).forEach((h, i) => { const u = h.user || {}; roundLedger['u' + h.userId] = { uid: String(h.userId), name: String(u.name || 'Player').slice(0, 24), dp: svPhoto(u.photo), amt: Number(h.bet) || 0, seq: i + 1, me: !!u.id && String(u.id) === me }; }); renderTop3();
  if (v.phase === 'betting') {
    if (sId !== v.roundId) { if (Date.now() < sHold) return; sId = v.roundId; svRound(); }
    isBettingOpen = true; timeLeft = Math.max(0, Math.ceil((sEnd - (Date.now() + sOff)) / 1000)); document.getElementById('timerCircle').innerText = timeLeft;
  } else if (v.phase === 'settling') {
    isBettingOpen = false; document.getElementById('timerCircle').innerText = '0';
  } else if (v.phase === 'result') {
    if (sShown !== v.roundId) {
      const first = sFirst; sShown = v.roundId; sId = v.roundId; isBettingOpen = false;
      if (!first && v.cards) { sRes = v; sHold = Date.now() + 3600; svFill(v.cards, v.handNames); showResult(); SV.VoxRoom.refreshWallet().then(updateUI, () => {}); }
    }
  }
  updateUI(); sFirst = false;
}
function svStart() { document.getElementById('onlineCount').innerText = '0'; svRound(); isBettingOpen = false; document.getElementById('statusBanner').innerText = 'Connecting…'; const poll = () => sApi('/api/games/teenpatti').then(svApply, () => {}); poll(); setInterval(poll, 800); }
`;
module.exports = [
  { blob: 'TP_B64', name: 'teenpatti: 5M and 25M chips after 1M; the chip row scrolls sideways', find: 'let timeLeft = 20, isBettingOpen = true, selectedChip = 1000000;', replace: 'let timeLeft = 20, isBettingOpen = true, selectedChip = 1000000;\n(function () { var box = document.querySelector(".chips"); if (!box) return; var st = document.createElement("style"); st.textContent = ".chips{overflow-x:auto;overflow-y:hidden;max-width:64vw;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding:6px 4px 3px;gap:4px;touch-action:pan-x}.chips::-webkit-scrollbar{display:none}.chip{flex:none}"; document.head.appendChild(st); var NEW = [[5000000, ' + JSON.stringify(chipPng('tp-chip-5m.png')) + '], [25000000, ' + JSON.stringify(chipPng('tp-chip-25m.png')) + ']]; NEW.forEach(function (c) { var b = document.createElement("button"); b.className = "chip"; b.onclick = function () { selectChip(c[0], b); }; var im = document.createElement("img"); im.src = c[1]; b.appendChild(im); box.appendChild(b); }); })();' },
  { blob: 'TP_B64', name: 'teenpatti: server-run rounds (SV state, helpers)', find: 'let todaysTotalWin = 0, _tpLocal = 80000000;', replace: 'let todaysTotalWin = 0, _tpLocal = 80000000;\n' + TP_SERVER },
  { blob: 'TP_B64', name: 'teenpatti: pots start from the server (no demo pots)', find: 'let pots = { A: 264300, B: 277585, C: 348259 };', replace: 'let pots = SV ? { A: 0, B: 0, C: 0 } : { A: 264300, B: 277585, C: 348259 };' },
  { blob: 'TP_B64', name: 'teenpatti: no local wallet records in a live room', find: "function _tpRec(t){try{parent.ppRec('Teen Patti',t)}catch(e){}}", replace: "function _tpRec(t){if(SV)return;try{parent.ppRec('Teen Patti',t)}catch(e){}}" },
  { blob: 'TP_B64', name: 'teenpatti: bet goes to the server', find: 'function placeBet(ch) {', replace: 'function placeBet(ch) {if(SV){svBet(ch);return}' },
  { blob: 'TP_B64', name: 'teenpatti: cards are dealt by the server (face-down until the result)', find: 'function dealHands() {', replace: 'function dealHands() {if(SV){svBackHands();return}' },
  { blob: 'TP_B64', name: 'teenpatti: rounds are started by the server', find: 'function startRound() {', replace: 'function startRound() {if(SV){svRound();return}' },
  { blob: 'TP_B64', name: 'teenpatti: winner comes from the server', find: "const winner = ['A', 'B', 'C'].reduce((w, ch) => cmpHand(hands[ch].ev, hands[w].ev) > 0 ? ch : w, 'A');", replace: "const winner = SV ? sRes.winner : ['A', 'B', 'C'].reduce((w, ch) => cmpHand(hands[ch].ev, hands[w].ev) > 0 ? ch : w, 'A');" },
  { blob: 'TP_B64', name: 'teenpatti: payout multiple comes from the server (display only; the server pays)', find: 'const ret = Math.floor(myBets[winner] * 2.9);', replace: 'const ret = Math.floor(myBets[winner] * (SV ? sRes.payout : 2.9));' },
  { blob: 'TP_B64', name: 'teenpatti: next round is started by the server', find: 'setTimeout(startRound, 4000);', replace: 'if (!SV) setTimeout(startRound, 4000);' },
  { blob: 'TP_B64', name: 'teenpatti: no demo bots in a live room', find: 'const DEMO_BOTS = true;', replace: 'const DEMO_BOTS = !SV;' },
  { blob: 'TP_B64', name: 'teenpatti: online count is the room member count (no random number)', find: "document.getElementById('onlineCount').innerText = (5800 + Math.floor(Math.random() * 500)).toLocaleString();", replace: "document.getElementById('onlineCount').innerText = SV ? String((parent.__rt && parent.__rt.mem) ? parent.__rt.mem.length : 0) : (5800 + Math.floor(Math.random() * 500)).toLocaleString();" },
  { blob: 'TP_B64', name: 'teenpatti: no fake leaderboard growth in a live room', find: 'board.today[Math.floor(Math.random() * 15)].v += [10000, 50000, 100000][Math.floor(Math.random() * 3)];', replace: 'if (!SV) board.today[Math.floor(Math.random() * 15)].v += [10000, 50000, 100000][Math.floor(Math.random() * 3)];' },
  { blob: 'TP_B64', name: 'teenpatti: no invented ranking names in a live room', find: 'const board = { today: mkBoard(7000000), yday: mkBoard(9000000) };', replace: 'const board = SV ? { today: [], yday: [] } : { today: mkBoard(7000000), yday: mkBoard(9000000) };' },
  { blob: 'TP_B64', name: 'teenpatti: no invented jackpot in a live room', find: "const jp = String(1000000 + Math.floor(total * .05)).padStart(8, '0');", replace: "const jp = String(SV ? 0 : 1000000 + Math.floor(total * .05)).padStart(8, '0');" },
  { blob: 'TP_B64', name: 'teenpatti: start from the server round', find: 'setInterval(tickRank, 1000);\n\nstartRound();', replace: 'setInterval(tickRank, 1000);\n\nif (SV) { svStart(); } else { startRound(); }' },
  { blob: 'TP_B64', name: 'teenpatti: never squash the layout (children keep their size; Boot Amount buttons + pots stay visible)',
    find: ".game{width:100%;max-width:480px;background:linear-gradient(#fbe9c0,#f6d99f);display:flex;flex-direction:column;position:relative;overflow:hidden;border-radius:14px 14px 0 0}",
    replace: ".game{width:100%;max-width:480px;background:linear-gradient(#fbe9c0,#f6d99f);display:flex;flex-direction:column;flex:none;position:relative;overflow:hidden;border-radius:14px 14px 0 0;transform-origin:50% 0}.game>*{flex:none}" },
  { blob: 'TP_B64', name: 'teenpatti: game is top-aligned',
    find: "body{display:flex;flex-direction:column;align-items:center;justify-content:flex-end}",
    replace: "body{display:flex;flex-direction:column;align-items:center;justify-content:flex-start}" },
  { blob: 'TP_B64', name: 'teenpatti: auto-fit - the whole game (header to chip bar) is always fully visible in the room panel',
    find: "<script>window.exitGame=function(){parent.postMessage('tp-close','*')};</script></body>",
    replace: "<script>window.exitGame=function(){parent.postMessage('tp-close','*')};(function(){var g=document.getElementById('gameMainScreen');if(!g)return;var busy=0;function fit(){if(busy)return;busy=1;try{g.style.transform='none';g.style.maxWidth='none';g.style.transformOrigin='0 0';g.style.alignSelf='flex-start';g.style.margin='0';document.documentElement.style.overflow='hidden';document.body.style.overflow='hidden';var W=window.innerWidth||document.documentElement.clientWidth,H=window.innerHeight||document.documentElement.clientHeight;if(W>50&&H>50){var sc=1,lw=W;g.style.width=lw+'px';var h=g.offsetHeight;if(h>H){for(var i=0;i<6;i++){sc=H/h;lw=W/sc;g.style.width=lw+'px';h=g.offsetHeight;if(Math.abs(h*sc-H)<1.5)break}sc=Math.min(1,H/h);lw=W/sc;g.style.width=lw+'px';g.style.transform='scale('+sc+')';}else{g.style.width='100%'}}}catch(e){}busy=0;}window.__tpFit=fit;window.addEventListener('resize',fit);window.addEventListener('load',function(){fit();setTimeout(fit,300);setTimeout(fit,1200);});if(window.ResizeObserver){try{new ResizeObserver(fit).observe(g);}catch(e){}}fit();})();</script></body>" }
];
