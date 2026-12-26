'use strict';
// Custom Video Gifts, client side: the Gift Box catalog and the video overlay every room member sees (room bridge run in a sandbox).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code = fs.readFileSync(path.join(__dirname, '../frontend/room-bridge.inc.js'), 'utf8').replace(/@@LT@@/g, '<');
const patches = require('../frontend/customGiftPatches');

function load(catalog) {
  const log = { msgs: [], timers: [], videos: [], gaPlay: 0, contrib: 0 };
  const S = { seats: Array.from({ length: 8 }, () => ({ locked: false, muted: false, user: null })), contrib: [], vid: { on: false, list: [], cur: -1, loop: false } };
  const mkEl = () => { const e = { style: {}, attrs: {}, children: [], setAttribute(k, v) { e.attrs[k] = v; }, appendChild(c) { e.children.push(c); }, remove() { e.removed = true; }, pause() { e.paused = true; }, play() { e.played = (e.played || 0) + 1; return Promise.resolve(); } }; return e; };
  const wrap = mkEl();
  const win = {};
  const ctx = {
    window: win, S, COLS: ['#111'], micOn: false, speakerOn: true, vidAuto: false, esc: (x) => String(x),
    addMsg(h) { log.msgs.push(h); }, toast() {}, renderAll() {}, save() {},
    mySeat() { return -1; }, $: (q) => (q === '#wrap' ? wrap : null), setInterval() { return 0; }, clearTimeout() {},
    setTimeout(fn, ms) { log.timers.push({ fn, ms }); return log.timers.length; },
    document: { getElementById: () => null, createElement: () => { const e = mkEl(); log.videos.push(e); return e; }, head: { appendChild() {} }, addEventListener() {} },
    Image: function () {}, URL,
    MU: { cur: -1, a: { paused: true, addEventListener() {} } },
    vidInit() {}, vidParse: () => null, vidAdd: () => true, vidOpen: () => true, vidPlay() {}, vidSrc: null,
    GIFTS: [['data:image/png;base64,AA', 'Angel', 100000, 'gifts', 'angel']], lvN: () => 1, myG: () => 0, updTrophy() {}, pkRender() {}, rkPump() {}, rkBarSet() {}, RK_TARGET: 100,
    gIco: () => 'ICON', cpGift() {}, rcAdd() {}, gbShow() {}, fly() {}, gaPlay() { log.gaPlay++; },
    location: { origin: 'http://x' }, fetch: () => Promise.resolve({}), console,
    parent: { PP: { id: '10' }, VOX_ROOM_ID: null, location: { origin: 'https://app.example' }, VoxRoom: { frames: () => Promise.resolve({ owned: [] }), giftCatalog: () => Promise.resolve({ gifts: catalog }) }, VoxVoice: {} }
  };
  ctx.window.addEventListener = () => {}; ctx.addEventListener = () => {};
  ctx.self = ctx.window; vm.createContext(ctx); vm.runInContext(code, ctx);
  return { ctx, log, S, wrap, RT: vm.runInContext('RT', ctx), run: (c) => vm.runInContext(c, ctx) };
}
const lion = { id: 'cg_1', name: 'Golden Lion', diamondCost: 600000, beanReward: 0, custom: true, description: 'roar', thumbnailUrl: '/uploads/' + 'b'.repeat(32) + '.png', videoUrl: '/uploads/gifts/' + 'a'.repeat(32) + '.mp4', durationMs: 8000 };
const ev = (extra) => Object.assign({ id: 'tx1', giftId: 'cg_1', quantity: 1, from: { id: '20', displayName: 'Sender' }, to: { id: '10', displayName: 'Me' } }, extra);

test('catalog: custom gifts appear in the Customized tab with name, price, thumbnail; built-in gifts stay; non-custom API rows are ignored', async () => {
  const { RT, ctx } = load([lion, { id: 'lips', name: 'Lips', diamondCost: 1, custom: undefined }, { ...lion, id: 'cg_bad', videoUrl: null }]);
  assert.equal(await RT.cgRefresh(true), true);
  const g = ctx.GIFTS;
  assert.equal(g.length, 2); assert.equal(g[0][4], 'angel');
  assert.deepEqual([g[1][1], g[1][2], g[1][3], g[1][4]], ['Golden Lion', 600000, 'customized', 'cg_1']);
  assert.equal(g[1][0], 'https://app.example/uploads/' + 'b'.repeat(32) + '.png');
  assert.equal(g[1].cg.videoUrl, 'https://app.example/uploads/gifts/' + 'a'.repeat(32) + '.mp4');
});
test('catalog: unchanged -> false; an admin edit/disable replaces the entries (no duplicates)', async () => {
  let cat = [lion]; const t = load(cat);
  t.ctx.parent.VoxRoom.giftCatalog = () => Promise.resolve({ gifts: cat });
  assert.equal(await t.RT.cgRefresh(true), true); assert.equal(await t.RT.cgRefresh(true), false);
  cat = [{ ...lion, diamondCost: 700000 }]; assert.equal(await t.RT.cgRefresh(true), true);
  assert.equal(t.ctx.GIFTS.filter((x) => x.cg).length, 1); assert.equal(t.ctx.GIFTS[1][2], 700000);
  cat = []; assert.equal(await t.RT.cgRefresh(true), true); assert.equal(t.ctx.GIFTS.length, 1);
});
test('catalog: a failing or missing API never throws', async () => {
  const t = load([lion]); t.ctx.parent.VoxRoom.giftCatalog = () => Promise.reject(new Error('down'));
  assert.equal(await t.RT.cgRefresh(true), false);
  delete t.ctx.parent.VoxRoom.giftCatalog; assert.equal(await t.RT.cgRefresh(true), false);
});
test('receiving a custom gift plays the real video (absolute url, inline) with a hard stop of duration + 0.7 s', async () => {
  const t = load([lion]); await t.RT.cgRefresh(true);
  t.run('rtGift').call(null, ev({ video: { url: lion.videoUrl, durationMs: 8000 } }));
  const v = t.log.videos.find((e) => e.src);
  assert.equal(v.src, 'https://app.example' + lion.videoUrl); assert.equal(v.attrs.playsinline, ''); assert.equal(v.played, 1);
  assert.equal(t.wrap.children.length, 1); assert.equal(t.log.gaPlay, 0);
  assert.ok(t.log.timers.some((x) => x.ms === 8700));
  assert.ok(t.log.msgs[0].includes('Golden Lion'));
});
test('a device that never loaded the catalog still plays the video from the event itself', () => {
  const t = load([]);
  t.run('rtGift').call(null, ev({ video: { url: lion.videoUrl, durationMs: 9000, name: 'Golden Lion', unitPrice: 600000, thumbnailUrl: lion.thumbnailUrl } }));
  assert.equal(t.log.videos.find((e) => e.src).src, 'https://app.example' + lion.videoUrl); assert.ok(t.log.msgs[0].includes('Golden Lion'));
});
test('the video never overstays: a huge duration is capped to 10.5 s, a replayed event id plays once', () => {
  const t = load([]); const rt = t.run('rtGift');
  rt(ev({ video: { url: lion.videoUrl, durationMs: 60000 } })); rt(ev({ video: { url: lion.videoUrl, durationMs: 60000 } }));
  assert.equal(t.log.videos.filter((e) => e.src).length, 1); assert.ok(t.log.timers.some((x) => x.ms === 11200));
});
test('gift flood: NO charged gift is dropped - they all play one after the other, in order', () => {
  const t = load([]); const rt = t.run('rtGift'); const N = 8;
  for (let i = 0; i < N; i++) rt(ev({ id: 'tx' + i, video: { url: lion.videoUrl + '?' + i, durationMs: 8000 } }));
  const played = () => t.log.videos.filter((e) => e.src).map((e) => e.src.split('?')[1]);
  assert.deepEqual(played(), ['0']); assert.equal(t.log.msgs.length, N);
  for (let i = 1; i < N; i++) { t.log.timers.filter((x) => x.ms === 8700).pop().fn(); t.log.timers.filter((x) => x.ms === 260).pop().fn(); }
  assert.deepEqual(played(), ['0', '1', '2', '3', '4', '5', '6', '7']);
});
test('built-in gifts keep their original animation path (not the video player)', () => {
  const t = load([]); t.run('rtGift')({ id: 'a1', giftId: 'angel', quantity: 1, from: { id: '20', displayName: 'S' }, to: 'all' });
  assert.equal(t.log.gaPlay, 1); assert.equal(t.log.videos.filter((e) => e.src).length, 0);
});
test('Gift Box patches target the room document exactly once and keep the original behaviour for data: icons', () => {
  assert.equal(patches.length, 2);
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  assert.ok(html.includes('if(g.cg){var pd=')); assert.ok(html.includes('window.__cgSt=st;'));
  assert.ok(html.includes("g[0].indexOf('data:')===0?"));
});
