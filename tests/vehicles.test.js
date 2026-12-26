'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createVehicleService, MIN_PRICE } = require('../server/vehicles/vehicleService');
const { createRoomHandlers } = require('../server/routes/rooms');

// ---- tiny in-memory store: same contract as pgVehicleStore + the wallet tx used by buy() ----
function memory() {
  const st = { veh: new Map(), owned: new Map(), equipped: new Map(), bal: new Map([[1, 2000000], [2, 100]]), ledger: new Set(), assets: new Map(), users: [{ id: 1, public_id: '11111111' }], assign: [], notes: [] };
  const clock = { t: Date.UTC(2026, 11, 12) };
  const add = (v) => st.veh.set(v.id, { createdAt: new Date(), updatedAt: new Date(), deletedAt: null, ...v });
  add({ id: 'v1', name: 'Horse', asset: '/assets/vehicles/royal_horse.svga', price: 500000, days: 30, active: true, svgaAssetId: null });
  let chain = Promise.resolve();
  const api = {
    async getVehicleDef(id, any) { const v = st.veh.get(id); return v && !v.deletedAt && (any || v.active) ? { ...v } : null; },
    async getVehicleExpiry(u, id) { return st.owned.get(u + ':' + id) || 0; },
    async setVehicleExpiry(u, id, ms) { st.owned.set(u + ':' + id, ms); },
    async insertVehiclePurchase() {}, async setEquippedVehicle(u, id) { st.equipped.set(u, id); },
    async insertSvgaAsset(o) { st.assets.set(o.storageName, o); },
    async insertVehicle(o) { add({ id: o.id, name: o.name, asset: o.assetPath, price: o.price, days: o.days, active: o.active, svgaAssetId: o.svgaAssetId, width: o.info.width, seconds: o.info.seconds, hasAudio: o.info.hasAudio }); return { ...st.veh.get(o.id) }; },
    async getVehicleRow(id) { const v = st.veh.get(id); return v ? { ...v } : null; },
    async updateVehicle(id, p) { Object.assign(st.veh.get(id), p); return { ...st.veh.get(id) }; },
    async countVehicleOwners() { return 0; }, async vehicleUsage() { return { owners: 0, purchases: 0, assignments: 0 }; },
    async softDeleteVehicle(id) { Object.assign(st.veh.get(id), { active: false, deletedAt: new Date() }); }, async deleteVehicleHard(id) { st.veh.delete(id); },
    async findUserByPublicId(p) { return st.users.find((u) => u.public_id === p) || null; },
    async setVehicleAdmin(u, id, ms) { st.owned.set(u + ':' + id, ms); }, async deleteUserVehicle(u, id) { st.owned.delete(u + ':' + id); if (st.equipped.get(u) === id) st.equipped.set(u, null); },
    async insertAssignment(o) { st.assign.push(o); }, async insertNotification(u, n) { st.notes.push(n); }, async audit() {},
    async lockWallets(ids) { const o = {}; ids.forEach((i) => { o[i] = { diamonds: st.bal.get(i), beans: 0 }; }); return o; },
    async hasLedgerKey(u, c, k) { return st.ledger.has(u + k); },
    async applyDelta(o) { st.bal.set(o.userId, o.balanceAfter); st.ledger.add(o.userId + o.idempotencyKey); }
  };
  const store = {
    tx(fn) { const run = chain.then(() => fn(api)); chain = run.catch(() => {}); return run; },
    async listCatalog({ all }) { return [...st.veh.values()].filter((v) => !v.deletedAt && (all || v.active)); },
    async listOwned(u) { return [...st.owned].filter(([k, ms]) => k.startsWith(u + ':') && ms > clock.t).map(([k, ms]) => ({ vehicleId: k.split(':')[1], expiresAt: new Date(ms), equipped: st.equipped.get(u) === k.split(':')[1] })); },
    async equippedVehicleOf(u) { const id = st.equipped.get(u); const ms = st.owned.get(u + ':' + id) || 0; return id && ms > clock.t ? { ...st.veh.get(id) } : null; },
    async listAdmin() { return [...st.veh.values()]; }, async counts() { return { total: st.veh.size, active: 1, inactive: 0 }; }
  };
  const wallet = { withWallets: (ids, fn) => store.tx(async (t) => { const s = await t.lockWallets(ids); return fn({ t, st: s, apply: async (o) => { const next = s[o.userId].diamonds + o.delta; if (next < 0) { const e = new Error('Insufficient balance'); e.code = 'insufficient_balance'; throw e; } await t.applyDelta({ ...o, balanceAfter: next }); s[o.userId].diamonds = next; } }); }) };
  return { st, clock, svc: createVehicleService({ store, wallet, now: () => clock.t }) };
}
const svgaFile = (n) => fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'vehicles', n));

test('buying a vehicle charges the catalog price and grants it for its days; buying again extends it; same key never charges twice', async () => {
  const { st, clock, svc } = memory();
  const r = await svc.buy(1, 'v1', 'veh-key-0001');
  assert.equal(st.bal.get(1), 1500000);
  assert.equal(Date.parse(r.expiresAt), clock.t + 30 * 86400000);
  assert.equal(st.equipped.get(1), 'v1');
  assert.equal((await svc.entryEffectOf(1)).asset, '/assets/vehicles/royal_horse.svga');
  await svc.buy(1, 'v1', 'veh-key-0001');                                  // replay
  assert.equal(st.bal.get(1), 1500000);
  const r2 = await svc.buy(1, 'v1', 'veh-key-0002');
  assert.equal(Date.parse(r2.expiresAt), clock.t + 60 * 86400000);
});
test('not enough Diamonds, unknown id and inactive vehicles cannot be bought', async () => {
  const { st, svc } = memory();
  await assert.rejects(svc.buy(2, 'v1', 'veh-key-0003'), /Insufficient/);
  await assert.rejects(svc.buy(1, 'nope', 'veh-key-0004'), (e) => e.code === 'vehicle_not_found');
  st.veh.get('v1').active = false;
  await assert.rejects(svc.buy(1, 'v1', 'veh-key-0005'), (e) => e.code === 'vehicle_not_found');
});
test('equip needs ownership; the entry effect is returned only while owned and not expired', async () => {
  const { clock, svc } = memory();
  await assert.rejects(svc.equip(1, 'v1'), (e) => e.code === 'vehicle_not_owned');
  await svc.buy(1, 'v1', 'veh-key-0006');
  await svc.equip(1, 'v1');
  assert.equal((await svc.entryEffectOf(1)).asset, '/assets/vehicles/royal_horse.svga');
  clock.t += 31 * 86400000;
  assert.equal(await svc.entryEffectOf(1), null);
  assert.equal(await svc.entryEffectOf(2), null);
});
test('admin upload: price floor 500,000, .svga only, real SVGA validated, sound + size detected', async () => {
  const { svc } = memory();
  const buffer = svgaFile('lime_city_supercar.svga');
  await assert.rejects(svc.upload({ adminId: 9, filename: 'x.svga', buffer, fields: { price: 499999 } }), (e) => e.code === 'invalid_price');
  await assert.rejects(svc.upload({ adminId: 9, filename: 'x.png', buffer, fields: { price: MIN_PRICE } }), (e) => e.code === 'bad_extension');
  await assert.rejects(svc.upload({ adminId: 9, filename: 'x.svga', buffer: Buffer.from('not an svga at all'), fields: { price: MIN_PRICE } }), (e) => /svga/i.test(e.code));
  const r = await svc.upload({ adminId: 9, filename: 'Lime-Car.svga', buffer, fields: { price: '600000', durationDays: '7' } });
  assert.equal(r.vehicle.name, 'Lime Car'); assert.equal(r.vehicle.price, 600000); assert.equal(r.vehicle.durationDays, 7);
  assert.equal(r.vehicle.hasAudio, true); assert.equal(r.vehicle.width, 564);
  assert.match(r.vehicle.assetUrl, /^\/assets\/svga\/[0-9a-f]{32}\.svga$/);
  await assert.rejects(svc.update({ adminId: 9, id: r.vehicle.id, fields: { price: 1000 } }), (e) => e.code === 'invalid_price');
});
test('admin can send and revoke a vehicle by 8-digit user ID', async () => {
  const { st, svc } = memory();
  await assert.rejects(svc.assign({ adminId: 9, userId: '12', vehicleId: 'v1' }), (e) => e.code === 'invalid_user');
  const a = await svc.assign({ adminId: 9, userId: '11111111', vehicleId: 'v1' });
  assert.equal(a.assigned.permanent, false); assert.equal(st.notes.length, 1);
  await svc.equip(1, 'v1');
  await svc.revoke({ adminId: 9, userId: '11111111', vehicleId: 'v1' });
  assert.equal(await svc.entryEffectOf(1), null);
});
test('bundled vehicle files are valid SVGA 2.x with transparency-ready frames', () => {
  const { inspectSvga } = require('../server/assets/svgaInfo');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'public', 'assets', 'vehicles')).filter((x) => x.endsWith('.svga'))) { const i = inspectSvga(svgaFile(f)); assert.ok(i && i.frames > 0 && i.width > 0, f); }
});
test('migration 019 seeds the six bundled files and enforces the 500,000 floor', () => {
  const dir = path.join(__dirname, '..', 'database', 'migrations');
  const sql = fs.readFileSync(path.join(dir, '019_vehicles.sql'), 'utf8');
  assert.match(sql, /diamond_price >= 500000/);
  // every bundled file is seeded by 019 or by a later "..._vehicles.sql" migration (e.g. 022_more_vehicles.sql)
  const seeds = fs.readdirSync(dir).filter((x) => /vehicles\.sql$/.test(x)).map((x) => fs.readFileSync(path.join(dir, x), 'utf8')).join('\n');
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'public', 'assets', 'vehicles')).filter((x) => x.endsWith('.svga'))) assert.ok(seeds.includes('/assets/vehicles/' + f), f);
});
test('room list keeps every open room (also with nobody inside), one per owner, busiest first', async () => {
  const row = (id, owner) => ({ public_id: id, name: 'R' + id, announcement: '', photo_url: null, badge: '18', theme: 'castle', owner_public_id: owner, owner_name: owner, owner_photo: null, seated: 0 });
  const rooms = { listRooms: async () => [row('100001', '11111111'), row('100002', '22222222'), row('100003', '22222222')] };
  const hub = { onlineCounts: () => ({ 100002: 3 }) };
  const h = createRoomHandlers({ rooms, hub, photos: null });
  const out = await h.list({ query: {}, user: { public_id: '99999999' } });
  assert.deepEqual(out.body.rooms.map((r) => r.id), ['100002', '100001']);       // 100001 is empty but still listed; 100003 duplicates owner 2222
});

test('every bundled vehicle has a shop poster, and a poster can be cut out of any uploaded SVGA', () => {
  const { extractPoster } = require('../server/assets/svgaInfo');
  const dir = path.join(__dirname, '..', 'public', 'assets', 'vehicles');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.svga'))) {
    assert.ok(fs.existsSync(path.join(dir, f.replace(/\.svga$/, '.poster.webp'))), f + ' has no poster');
    const p = extractPoster(fs.readFileSync(path.join(dir, f)));
    assert.ok(p && p.bytes.length > 1000 && /^image\//.test(p.mime), f);
  }
  assert.equal(extractPoster(Buffer.from('nope')), null);
});

test('Teen Patti accepts 5M and 25M chips and the game screen offers them; picture wallpapers keep the gold seat icons', () => {
  const TP = require('../server/games/teenPatti');
  assert.deepEqual(TP.CHIPS, [1000, 100000, 500000, 1000000, 5000000, 25000000]);
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const m = html.match(/\bTP_B64=(["'])([A-Za-z0-9+/=]+)\1/);
  const game = Buffer.from(m[2], 'base64').toString('utf8');
  assert.ok(game.includes('[5000000, "data:image/png;base64,') && game.includes('[25000000, "data:image/png;base64,'));
  assert.ok(game.includes('overflow-x:auto'));
  assert.ok(html.includes("deco.style.visibility='hidden';"));        // #deco holds the gold gradient: it may be hidden, never display:none
  assert.ok(!html.includes("deco.style.display=isImg?'none':''"));
});
