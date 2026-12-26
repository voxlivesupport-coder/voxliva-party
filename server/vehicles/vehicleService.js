'use strict';
// Vehicles = animated full-screen ENTRY EFFECTS (SVGA, optionally with sound). A user buys one in the store (price + days come from the
// server catalog, never from the client); the purchase equips it automatically, and everybody in the room sees it play when that user walks in.
// Persistence is injected: `store` (catalog / ownership / admin writes, atomic tx) and `wallet.withWallets` (atomic Diamond debit).
const crypto = require('crypto');
const rules = require('../services/walletRules');
const { WalletError } = rules;
const { validateSvga, SvgaRejectedError } = require('../assets/svgaValidator');
const { inspectSvga } = require('../assets/svgaInfo');
const { measureFrameFit } = require('../assets/svgaFrameFit');

const DAY_MS = 86400000;
const PERMANENT_MS = Date.UTC(9999, 11, 31);
const MIN_PRICE = 500000;                         // owner rule: a vehicle never costs less than 500,000 Diamonds
const MAX_PRICE = 1e9;
const MAX_SVGA_BYTES = 16 * 1024 * 1024;
const PUBLIC_USER = /^\d{8}$/;

class VehicleError extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; } }
const fail = (c, m, s) => new VehicleError(c, m, s);
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const hex = (n) => crypto.randomBytes(n).toString('hex');
const parseBool = (v, d) => (v === undefined || v === null || v === '' ? d : (v === true || v === 'true' || v === '1' || v === 1));

function parsePrice(v) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < MIN_PRICE || n > MAX_PRICE) throw fail('invalid_price', `A vehicle costs at least ${MIN_PRICE.toLocaleString('en-US')} Diamonds (whole number, up to 1,000,000,000)`);
  return n;
}
function parseDays(v) {                            // empty / 0 / null = permanent
  if (v === undefined || v === null || v === '' || v === 0 || v === '0') return null;
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 1 || n > 3650) throw fail('invalid_duration', 'Duration must be a whole number of days from 1 to 3650 (leave empty for a permanent vehicle)');
  return n;
}
const nameFromFile = (f) => clean(String(f || '').replace(/\.svga$/i, '').replace(/[_\-]+/g, ' '), 60) || 'Vehicle';
const safeName = (f) => clean(String(f || '').split(/[\\/]/).pop(), 120) || 'vehicle.svga';

const shop = (v) => ({ id: v.id, name: v.name, asset: v.asset, days: v.days, permanent: v.days == null, price: v.price, seconds: v.seconds || null, hasAudio: !!v.hasAudio });
const adminDto = (v, extra = {}) => ({ id: v.id, name: v.name, assetUrl: v.asset, originalFilename: v.originalFilename || null, price: v.price, durationDays: v.days, permanent: v.days == null,
  active: !!v.active, width: v.width || null, height: v.height || null, fps: v.fps || null, frames: v.frames || null, seconds: v.seconds || null, hasAudio: !!v.hasAudio, bytes: v.bytes || null,
  builtin: !v.svgaAssetId, createdAt: v.createdAt, updatedAt: v.updatedAt, ...extra });

function createVehicleService({ store, wallet, now = Date.now }) {
  if (!store || typeof store.tx !== 'function') throw new Error('vehicleService needs a store with tx()');
  const Notice = (kind, title, body, meta) => ({ kind, title, body, meta });

  return {
    VehicleError, MIN_PRICE, PERMANENT_MS,

    // ------------------------------------------------------------------ shop (every signed-in user)
    async shop(userId) {
      const [catalog, owned] = await Promise.all([store.listCatalog({ all: false }), store.listOwned(userId, now())]);
      const have = new Set(catalog.map((v) => v.id));
      const extra = owned.map((o) => o.vehicleId).filter((id) => !have.has(id));
      const art = extra.length ? (await store.listCatalog({ all: true })).filter((v) => extra.includes(v.id)).map(shop) : [];
      return { catalog: catalog.map(shop), owned, ownedArt: art };
    },

    async buy(userId, vehicleId, idempotencyKey) {
      const key = rules.validateIdempotencyKey(idempotencyKey);
      return wallet.withWallets([userId], async ({ t, st, apply }) => {            // wallet row lock = concurrent buys are serialised
        if (await t.hasLedgerKey(userId, 'diamonds', key)) return { replayed: true, balance: { ...st[userId] } };
        const v = await t.getVehicleDef(String(vehicleId), false);                 // price + duration are ALWAYS read here; inactive / archived cannot be bought
        if (!v) throw new WalletError('vehicle_not_found', 'Unknown vehicle', 404);
        const cur = await t.getVehicleExpiry(userId, v.id);
        if (v.days == null && cur > now()) throw new WalletError('already_owned', 'You already own this permanent vehicle', 409);
        await apply({ userId, currency: 'diamonds', delta: -v.price, kind: 'store_purchase', idempotencyKey: key, meta: { vehicleId: v.id } });
        const exp = v.days == null ? PERMANENT_MS : Math.max(cur, now()) + v.days * DAY_MS;   // buying again while it runs EXTENDS it
        await t.setVehicleExpiry(userId, v.id, exp);
        // A newly purchased vehicle becomes the active entry effect immediately; all writes share the wallet transaction.
        await t.setEquippedVehicle(userId, v.id);
        await t.insertVehiclePurchase({ userId, vehicleId: v.id, price: v.price, purchasedAt: now(), expiresAt: exp, idempotencyKey: key });
        return { replayed: false, equipped: v.id, expiresAt: new Date(exp).toISOString(), balance: { ...st[userId] } };
      });
    },

    async equip(userId, vehicleId) {
      return store.tx(async (t) => {
        if (vehicleId !== null) {
          if (!(await t.getVehicleDef(String(vehicleId), true))) throw new WalletError('vehicle_not_found', 'Unknown vehicle', 404);
          if ((await t.getVehicleExpiry(userId, String(vehicleId))) <= now()) throw new WalletError('vehicle_not_owned', 'You do not own this vehicle (or it expired)', 403);
        }
        await t.setEquippedVehicle(userId, vehicleId === null ? null : String(vehicleId));
        return { equipped: vehicleId === null ? null : String(vehicleId) };
      });
    },

    // The effect that must play when this user walks into a room (null when none / expired / deactivated). Server clock decides.
    async entryEffectOf(userId) {
      const v = await store.equippedVehicleOf(userId, now());
      return v ? { id: v.id, name: v.name, asset: v.asset, seconds: v.seconds || null, hasAudio: !!v.hasAudio } : null;
    },

    // ------------------------------------------------------------------ admin
    async upload({ adminId, filename, buffer, fields = {} }) {
      if (!/\.svga$/i.test(String(filename || ''))) throw fail('bad_extension', 'The file name must end with .svga', 415);
      let check;
      try { check = validateSvga(buffer, { maxBytes: MAX_SVGA_BYTES }); } catch (e) { if (e instanceof SvgaRejectedError) throw fail(e.code, e.message, e.status); throw e; }
      const info = inspectSvga(buffer) || {};
      if (check.format === 'svga2' && (!info.frames || !info.width)) throw fail('svga_empty', 'This SVGA has no animation frames');
      if (info.seconds && info.seconds > 20) throw fail('svga_too_long', 'An entry effect may be at most 20 seconds long');
      const price = parsePrice(fields.price), days = parseDays(fields.durationDays), name = clean(fields.name, 60) || nameFromFile(filename);
      const active = parseBool(fields.active, true);
      const assetId = 'svg_' + hex(8), storageName = hex(16) + '.svga', id = 'veh_' + hex(6);
      return store.tx(async (t) => {
        await t.insertSvgaAsset({ id: assetId, kind: 'vehicle', originalFilename: safeName(filename), storageName, sha256: check.sha256, bytes: buffer.length, content: buffer, info, createdBy: adminId });
        const row = await t.insertVehicle({ id, name, assetPath: `/assets/svga/${storageName}`, svgaAssetId: assetId, originalFilename: safeName(filename), price, days, active, info, bytes: buffer.length, createdBy: adminId });
        await t.audit(adminId, 'vehicle.create', id, { name, price, days, active, sha256: check.sha256, info });
        return { vehicle: adminDto(row, { owners: 0 }) };
      });
    },

    // An animated FRAME uploaded as .svga from the panel (same validation as vehicles; price floor does not apply to frames).
    async uploadFrameSvga({ adminId, filename, buffer, fields = {} }) {
      if (!/\.svga$/i.test(String(filename || ''))) throw fail('bad_extension', 'The file name must end with .svga', 415);
      let check;
      try { check = validateSvga(buffer, { maxBytes: MAX_SVGA_BYTES }); } catch (e) { if (e instanceof SvgaRejectedError) throw fail(e.code, e.message, e.status); throw e; }
      const info = inspectSvga(buffer) || {};
      if (check.format === 'svga2' && (!info.frames || !info.width)) throw fail('svga_empty', 'This SVGA has no animation frames');
      const n = typeof fields.price === 'string' && fields.price.trim() !== '' ? Number(fields.price) : fields.price;
      if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1 || n > MAX_PRICE) throw fail('invalid_price', 'Diamond price must be a whole number from 1 to 1,000,000,000');
      const days = parseDays(fields.durationDays), name = clean(fields.name, 60) || nameFromFile(filename), active = parseBool(fields.active, true);
      // Auto-fit: a size / centre the admin left empty is MEASURED from the frame art (transparent photo opening) instead of a blind default,
      // so the photo always fills the frame. Values the admin typed still win.
      const auto = measureFrameFit(buffer) || {};
      const fit = (k, d, lo, hi) => { if (fields[k] === undefined || fields[k] === '') return auto[k] !== undefined ? auto[k] : d; const x = Number(fields[k]); if (!Number.isFinite(x) || x < lo || x > hi) throw fail('invalid_fit', `${k} must be between ${lo} and ${hi}`); return x; };
      const assetId = 'svg_' + hex(8), storageName = hex(16) + '.svga', id = 'fr_' + hex(6);
      return store.tx(async (t) => {
        await t.insertSvgaAsset({ id: assetId, kind: 'frame', originalFilename: safeName(filename), storageName, sha256: check.sha256, bytes: buffer.length, content: buffer, info, createdBy: adminId });
        await t.insertFrameSvga({ id, name, assetPath: `/assets/svga/${storageName}`, svgaAssetId: assetId, originalFilename: safeName(filename), price: n, days, active, info, fitSize: fit('fitSize', 2.22, 1, 4), fitCx: fit('fitCx', 0.5, 0, 1), fitCy: fit('fitCy', 0.5, 0, 1), createdBy: adminId });
        await t.audit(adminId, 'frame.create', id, { name, price: n, days, active, sha256: check.sha256, svga: true });
        return { frame: { id, name, price: n, durationDays: days, active, kind: 'svga', assetUrl: `/assets/svga/${storageName}` } };
      });
    },

    async update({ adminId, id, fields = {} }) {
      return store.tx(async (t) => {
        const cur = await t.getVehicleRow(String(id), true);
        if (!cur || cur.deletedAt) throw fail('not_found', 'Vehicle not found', 404);
        const patch = {};
        if (fields.name !== undefined) { const n = clean(fields.name, 60); if (!n) throw fail('invalid_name', 'Vehicle name is required'); patch.name = n; }
        if (fields.price !== undefined) patch.price = parsePrice(fields.price);
        if (fields.durationDays !== undefined) patch.days = parseDays(fields.durationDays);
        if (fields.active !== undefined) patch.active = parseBool(fields.active, cur.active);
        if (!Object.keys(patch).length) throw fail('nothing_to_update', 'Nothing to change');
        const row = await t.updateVehicle(cur.id, patch);
        await t.audit(adminId, 'vehicle.update', cur.id, { before: { name: cur.name, price: cur.price, days: cur.days, active: cur.active }, patch });
        return { vehicle: adminDto(row, { owners: await t.countVehicleOwners(cur.id, now()) }) };
      });
    },
    setActive({ adminId, id, active }) { return this.update({ adminId, id, fields: { active: !!active } }); },

    // A vehicle anybody ever owned / bought / was given keeps its row (hidden + inactive) so ownership and history stay valid.
    async remove({ adminId, id }) {
      return store.tx(async (t) => {
        const cur = await t.getVehicleRow(String(id), true);
        if (!cur || cur.deletedAt) throw fail('not_found', 'Vehicle not found', 404);
        const u = await t.vehicleUsage(cur.id);
        const used = u.owners + u.purchases + u.assignments > 0 || !cur.svgaAssetId;   // bundled (built-in) vehicles are only ever hidden
        if (used) await t.softDeleteVehicle(cur.id); else await t.deleteVehicleHard(cur.id);
        await t.audit(adminId, 'vehicle.delete', cur.id, { keptForHistory: used, usage: u });
        return { deleted: true, keptForHistory: used };
      });
    },

    async listAdmin({ q = '', status = 'all', limit = 50, offset = 0 } = {}) {
      const st = ['active', 'inactive'].includes(status) ? status : 'all';
      const rows = await store.listAdmin({ q: clean(q, 80), status: st, limit: Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200), offset: Math.max(parseInt(offset, 10) || 0, 0) });
      return { vehicles: rows.map((v) => adminDto(v, { owners: v.owners || 0 })), counts: await store.counts() };
    },

    // Send a vehicle to one user by 8-digit public ID. A running timed vehicle is EXTENDED; a permanently owned one is rejected (409).
    async assign({ adminId, userId, vehicleId, durationDays, note }) {
      const pid = String(userId == null ? '' : userId).trim();
      if (!PUBLIC_USER.test(pid)) throw fail('invalid_user', 'Enter the 8-digit user ID');
      const days = durationDays === undefined || durationDays === '' || durationDays === null ? undefined : parseDays(durationDays);
      const text = clean(note, 200);
      return store.tx(async (t) => {
        const user = await t.findUserByPublicId(pid);
        if (!user) throw fail('not_found', 'User not found', 404);
        const v = await t.getVehicleRow(String(vehicleId || ''), false);
        if (!v || v.deletedAt) throw fail('not_found', 'Vehicle not found', 404);
        const d = days === undefined ? v.days : days;
        const cur = await t.getVehicleExpiry(user.id, v.id), t0 = now();
        if (cur > t0 && cur >= PERMANENT_MS) throw fail('already_owned', 'This user already owns this vehicle permanently', 409);
        const exp = d == null ? PERMANENT_MS : Math.max(cur, t0) + d * DAY_MS;
        await t.setVehicleAdmin(user.id, v.id, exp, adminId);
        await t.insertAssignment({ adminId, userId: user.id, assetType: 'vehicle', assetId: v.id, action: 'assign', durationDays: d, expiresAt: exp, note: text });
        await t.insertNotification(user.id, Notice('vehicle_assigned', 'New vehicle', `You received the vehicle "${v.name}"${d == null ? '' : ` for ${d} days`}.${text ? ' ' + text : ''}`, { vehicleId: v.id }));
        await t.audit(adminId, 'vehicle.assign', v.id, { userPublicId: pid, durationDays: d, expiresAt: new Date(exp).toISOString(), extended: cur > t0 });
        return { assigned: { userId: pid, vehicleId: v.id, vehicleName: v.name, expiresAt: new Date(exp).toISOString(), permanent: d == null, extended: cur > t0 } };
      });
    },

    async revoke({ adminId, userId, vehicleId, note }) {
      const pid = String(userId == null ? '' : userId).trim();
      if (!PUBLIC_USER.test(pid)) throw fail('invalid_user', 'Enter the 8-digit user ID');
      const text = clean(note, 200);
      return store.tx(async (t) => {
        const user = await t.findUserByPublicId(pid);
        if (!user) throw fail('not_found', 'User not found', 404);
        const v = await t.getVehicleRow(String(vehicleId || ''), false);
        if (!v) throw fail('not_found', 'Vehicle not found', 404);
        if (!((await t.getVehicleExpiry(user.id, v.id)) > now())) throw fail('not_owned', 'This user does not own this vehicle', 404);
        await t.deleteUserVehicle(user.id, v.id);                                  // also clears users.equipped_vehicle when it was this one
        await t.insertAssignment({ adminId, userId: user.id, assetType: 'vehicle', assetId: v.id, action: 'revoke', durationDays: null, expiresAt: null, note: text });
        await t.insertNotification(user.id, Notice('vehicle_revoked', 'Vehicle removed', `The vehicle "${v.name}" was removed from your account.${text ? ' ' + text : ''}`, { vehicleId: v.id }));
        await t.audit(adminId, 'vehicle.revoke', v.id, { userPublicId: pid });
        return { revoked: { userId: pid, vehicleId: v.id } };
      });
    },

    // Bytes of an admin-uploaded SVGA (frames + vehicles share this table). Storage name is validated; never a path on disk.
    getSvgaByStorageName: (name) => (/^[0-9a-f]{32}\.svga$/.test(String(name)) ? store.getSvgaByStorageName(String(name)) : null)
  };
}
module.exports = { createVehicleService, VehicleError, MIN_PRICE, MAX_SVGA_BYTES, PERMANENT_MS, DAY_MS, parsePrice, parseDays };
