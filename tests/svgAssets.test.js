'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAssetService } = require('../server/assets/assetService');
const { createMemoryAssetStore } = require('./helpers/memoryAssetStore');
const { createWalletService } = require('../server/services/walletService');
const { createGameService } = require('../server/games/gameService');
const { createMemoryWalletStore } = require('./helpers/memoryWalletStore');

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#f90"/></svg>';
const EVIL = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><script>alert(1)</script></svg>';
const mk = () => { const store = createMemoryAssetStore({ users: [{ id: 7, public_id: '12345678' }] }); let t = 1e12; return { store, svc: createAssetService({ store, now: () => t }), tick: (ms) => { t += ms; } }; };
const up = (svc, o = {}) => svc.uploadFrame({ adminId: 1, filename: o.filename || 'Golden_Fire_Swirl.svg', contentType: o.type || 'image/svg+xml', buffer: Buffer.from(o.svg || SVG), fields: { price: 5000, ...(o.fields || {}) } });
const rejects = (p, code) => assert.rejects(p, (e) => e.code === code, 'expected ' + code);

test('upload: name from file name, unique id, price saved, asset stored separately', async () => {
  const { svc, store } = mk();
  const a = await up(svc), b = await up(svc);
  assert.equal(a.frame.name, 'Golden Fire Swirl'); assert.equal(a.frame.price, 5000); assert.equal(a.frame.originalFilename, 'Golden_Fire_Swirl.svg');
  assert.notEqual(a.frame.id, b.frame.id);
  assert.notEqual(a.frame.assetUrl, b.frame.assetUrl);            // same name twice never overwrites
  assert.equal(store.st.assets.size, 2);
  assert.match(a.frame.assetUrl, /^\/assets\/svg\/[0-9a-f]{32}\.svg$/);
});
test('upload rejects malicious / wrong type / wrong extension / bad price / non-square, and stores nothing', async () => {
  const { svc, store } = mk();
  await assert.rejects(up(svc, { svg: EVIL }), (e) => e.status === 400);
  await rejects(up(svc, { type: 'text/html' }), 'bad_type');
  await rejects(up(svc, { filename: 'x.png' }), 'bad_extension');
  await rejects(up(svc, { fields: { price: 0 } }), 'invalid_price');
  await rejects(up(svc, { fields: { price: '12abc' } }), 'invalid_price');
  await rejects(up(svc, { svg: SVG.replace('0 0 100 100', '0 0 400 100') }), 'frame_not_square');
  assert.equal(store.st.assets.size, 0); assert.equal(store.st.frames.size, 0);   // no orphan asset or half record
});
test('update price/active; deactivated frame is hidden; delete keeps used frames (soft delete)', async () => {
  const { svc, store } = mk();
  const f = (await up(svc)).frame;
  const u = await svc.updateFrame({ adminId: 1, id: f.id, fields: { price: 9000, active: false } });
  assert.equal(u.frame.price, 9000); assert.equal(u.frame.active, false);
  await svc.assignFrame({ adminId: 1, userId: '12345678', frameId: f.id, durationDays: 3 });
  const d = await svc.deleteFrame({ adminId: 1, id: f.id });
  assert.equal(d.keptForHistory, true); assert.ok(store.st.frames.get(f.id).deletedAt); assert.ok(store.st.assets.size === 1);
  const g = (await up(svc)).frame; const d2 = await svc.deleteFrame({ adminId: 1, id: g.id });
  assert.equal(d2.keptForHistory, false); assert.ok(!store.st.frames.has(g.id));
});
test('assign: validates user and frame, extends timed frame, rejects permanent duplicate, notifies, logs history; revoke removes', async () => {
  const { svc, store } = mk();
  const f = (await up(svc, { fields: { durationDays: 10 } })).frame, p = (await up(svc)).frame;
  await rejects(svc.assignFrame({ adminId: 1, userId: 'abc', frameId: f.id }), 'invalid_user');
  await rejects(svc.assignFrame({ adminId: 1, userId: '99999999', frameId: f.id }), 'not_found');
  await rejects(svc.assignFrame({ adminId: 1, userId: '12345678', frameId: 'nope' }), 'not_found');
  const a1 = await svc.assignFrame({ adminId: 1, userId: '12345678', frameId: f.id });
  const a2 = await svc.assignFrame({ adminId: 1, userId: '12345678', frameId: f.id });
  assert.equal(a2.assigned.extended, true); assert.ok(Date.parse(a2.assigned.expiresAt) > Date.parse(a1.assigned.expiresAt));
  await svc.assignFrame({ adminId: 1, userId: '12345678', frameId: p.id, durationDays: 0 });
  await rejects(svc.assignFrame({ adminId: 1, userId: '12345678', frameId: p.id }), 'already_owned');
  assert.equal(store.st.assign.length, 3); assert.equal(store.st.notes.length, 3);
  await svc.revokeFrame({ adminId: 1, userId: '12345678', frameId: f.id });
  await rejects(svc.revokeFrame({ adminId: 1, userId: '12345678', frameId: f.id }), 'not_owned');
});
test('SVG gift: name from file, price, update only affects the catalog row, delete soft when used', async () => {
  const { svc, store } = mk();
  const r = await svc.uploadGift({ adminId: 1, filename: 'Golden_Crown.svg', contentType: 'image/svg+xml', buffer: Buffer.from(SVG), fields: { price: 500 } });
  assert.equal(r.gift.name, 'Golden Crown'); assert.equal(r.gift.price, 500); assert.equal(r.gift.active, true);
  await rejects(svc.uploadGift({ adminId: 1, filename: 'a.svg', contentType: 'image/svg+xml', buffer: Buffer.from(SVG), fields: { price: -1 } }), 'invalid_price');
  const u = await svc.updateGift({ adminId: 1, id: r.gift.id, fields: { price: 700, name: 'Crown' } });
  assert.equal(u.gift.price, 700);
  store.st.usage.gifts.set(r.gift.id, 3);
  assert.equal((await svc.deleteGift({ adminId: 1, id: r.gift.id })).keptForHistory, true);
});
test('served asset lookup only accepts a generated storage name', async () => {
  const { svc } = mk(); const f = (await up(svc)).frame;
  const name = f.assetUrl.split('/').pop();
  assert.ok(await svc.getAssetByStorageName(name)); assert.equal(await svc.getAssetByStorageName('../../etc/passwd'), null); assert.equal(await svc.getAssetByStorageName('x.svg'), null);
});

// ---- purchase uses the SERVER catalog price (never the client) ----
function catalogWorld(def) {
  const base = createMemoryWalletStore({ users: [{ id: 1 }] });
  const origTx = base.tx.bind(base); const cat = new Map([[def.id, def]]);
  const store = Object.assign(base, { tx: (fn) => origTx((t) => fn(Object.assign(t, { getFrameDef: async (id, any) => { const d = cat.get(id); return d && (any || d.active) ? d : null; } }))), listFrameCatalog: async () => [...cat.values()] });
  const wallet = createWalletService({ store }); let now = 1e12;
  const game = createGameService({ wallet, store, now: () => now, config: {} });
  return { store, wallet, game, cat, tick: (ms) => { now += ms; } };
}
const def = (o) => ({ id: 'fr_x', name: 'X', kind: 'svg', asset: '/assets/svg/' + 'a'.repeat(32) + '.svg', price: 5000, days: 30, active: true, fit: { size: 1.35, cx: 0.5, cy: 0.5, native: 512 }, ...o });
const fund = async (w, n) => { await w.store.tx(async (t) => { const s = await t.lockWallets([1]); await t.applyDelta({ userId: 1, currency: 'diamonds', delta: n, balanceAfter: n, kind: 'admin_adjust', idempotencyKey: 'f' + n, meta: {} }); }); };
test('buy: charges the catalog price, grants the catalog duration, replay does not charge twice', async () => {
  const w = catalogWorld(def()); await fund(w, 20000);
  const r = await w.game.buyFrame(1, 'fr_x', 'frame-k1');
  assert.equal(r.balance.diamonds, 15000); assert.equal(Date.parse(r.expiresAt), 1e12 + 30 * 86400000);
  const again = await w.game.buyFrame(1, 'fr_x', 'frame-k1'); assert.equal(again.replayed, true);
  assert.equal((await w.wallet.getBalance(1)).diamonds, 15000);
});
test('buy: refusals (insufficient funds, inactive, unknown)', async () => {
  const w = catalogWorld(def({ price: 9000 })); await fund(w, 10000);
  await w.game.buyFrame(1, 'fr_x', 'frame-key-a');
  await assert.rejects(w.game.buyFrame(1, 'fr_x', 'frame-key-b'), (e) => e.code === 'insufficient_funds' || e.code === 'insufficient_balance');
  w.cat.set('fr_x', def({ active: false })); await assert.rejects(w.game.buyFrame(1, 'fr_x', 'frame-key-c'), (e) => e.code === 'frame_not_found');
  await assert.rejects(w.game.buyFrame(1, 'nope', 'frame-key-d'), (e) => e.code === 'frame_not_found');
});
test('buy: permanent frame cannot be bought twice; concurrent buys charge once', async () => {
  const w = catalogWorld(def({ days: null })); await fund(w, 100000);
  const rs = await Promise.allSettled([w.game.buyFrame(1, 'fr_x', 'frame-p1'), w.game.buyFrame(1, 'fr_x', 'frame-p2')]);
  assert.equal(rs.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(rs.find((x) => x.status === 'rejected').reason.code, 'already_owned');
  assert.equal((await w.wallet.getBalance(1)).diamonds, 95000);
});
test('equip: an owned frame still works after the admin deactivated it', async () => {
  const w = catalogWorld(def()); await fund(w, 10000); await w.game.buyFrame(1, 'fr_x', 'frame-key-e');
  w.cat.set('fr_x', def({ active: false }));
  assert.equal((await w.game.equipFrame(1, 'fr_x')).equipped, 'fr_x');
  assert.equal((await w.game.frameArt(['fr_x'])).length, 1);   // art for an owned-but-inactive frame is still served
});

test('editor-style SVG with a plain DOCTYPE is accepted; DOCTYPE with ENTITY is still rejected', async () => {
  const { svc } = mk();
  const ok = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100"/></svg>';
  assert.equal((await up(svc, { svg: ok })).frame.name, 'Golden Fire Swirl');
  const bad = '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x "boom">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>&x;</text></svg>';
  await assert.rejects(up(svc, { svg: bad }), (e) => e.code === 'doctype_not_allowed');
});
