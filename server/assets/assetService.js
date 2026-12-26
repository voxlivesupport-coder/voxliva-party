'use strict';
// Dynamic SVG Frame & Gift management (admin side). All persistence goes through an injected store whose tx(fn) is atomic
// (PostgreSQL: one transaction; tests: serialized + rollback), so an upload either creates the asset AND its catalog row, or nothing.
// Prices are always read from the database by the purchase / send code; nothing here trusts a client-supplied price at sale time.
const crypto = require('crypto');
const { validateSvga, SvgaRejectedError } = require('./svgaValidator');
const { inspectSvga } = require('./svgaInfo');
const { measureFrameFit } = require('./svgaFrameFit');
const { sanitizeSvg, SvgRejectedError, displayNameFromFilename, safeOriginalName, hasSvgExtension } = require('./svgSanitizer');

const DAY_MS = 86400000;
const PERMANENT_MS = Date.UTC(9999, 11, 31);           // user_frames.expires_at sentinel for a frame that never expires
const MAX_PRICE = 1e9;                                   // same ceiling as the existing custom gifts
const PUBLIC_USER = /^\d{8}$/;

class AssetError extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; } }
const fail = (code, message, status = 400) => new AssetError(code, message, status);
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function parsePrice(v, label = 'Diamond price') {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1 || n > MAX_PRICE) throw fail('invalid_price', `${label} must be a whole number from 1 to 1,000,000,000`);
  return n;
}
function parseDays(v) {                                  // empty / 0 / null = permanent
  if (v === undefined || v === null || v === '' || v === 0 || v === '0') return null;
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 1 || n > 3650) throw fail('invalid_duration', 'Duration must be a whole number of days from 1 to 3650 (leave empty for a permanent frame)');
  return n;
}
function parseFit(b, cur = {}) {
  const get = (k, d, lo, hi) => { if (b[k] === undefined || b[k] === '' || b[k] === null) return cur[k] !== undefined ? cur[k] : d; const n = Number(b[k]); if (!Number.isFinite(n) || n < lo || n > hi) throw fail('invalid_fit', `${k} must be between ${lo} and ${hi}`); return Math.round(n * 1000) / 1000; };
  return { fitSize: get('fitSize', 1.35, 1, 4), fitCx: get('fitCx', 0.5, 0, 1), fitCy: get('fitCy', 0.5, 0, 1) };
}
const parseBool = (v, d) => (v === undefined || v === null || v === '' ? d : (v === true || v === 'true' || v === '1' || v === 1));
const hex = (n) => crypto.randomBytes(n).toString('hex');
const assetUrl = (storageName) => `/assets/svg/${storageName}`;

function readSvgUpload({ filename, contentType, buffer, maxBytes }) {
  const type = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (type !== 'image/svg+xml') throw fail('bad_type', 'Only SVG files are allowed (Content-Type must be image/svg+xml)', 415);
  if (!hasSvgExtension(filename)) throw fail('bad_extension', 'The file name must end with .svg', 415);
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw fail('empty_upload', 'No SVG data');
  const r = sanitizeSvg(buffer, maxBytes ? { maxBytes } : undefined);   // throws SvgRejectedError (status 400 / 413)
  return r;
}

const frameDto = (f, extra = {}) => ({
  id: f.id, name: f.name, kind: f.kind, builtin: f.kind === 'svga' && !f.svgaAssetId, assetUrl: f.assetPath, originalFilename: f.originalFilename || null,
  price: f.price, durationDays: f.durationDays, permanent: f.durationDays == null, active: !!f.isActive,
  fit: { size: f.fitSize, cx: f.fitCx, cy: f.fitCy, native: f.nativePx }, createdAt: f.createdAt, updatedAt: f.updatedAt, ...extra
});
const giftDto = (g, extra = {}) => ({
  id: g.id, name: g.name, description: g.description || '', price: g.price, beanReward: g.beanReward, svgUrl: g.svgUrl, originalFilename: g.originalFilename || null,
  durationMs: g.durationMs, active: !!g.isActive, createdAt: g.createdAt, updatedAt: g.updatedAt, ...extra
});

function createAssetService({ store, now = () => Date.now(), maxSvgBytes } = {}) {
  if (!store || typeof store.tx !== 'function') throw new Error('assetService needs a store with tx()');
  const Notice = (kind, title, body, meta) => ({ kind, title, body, meta });

  return {
    AssetError, PERMANENT_MS,

    // ------------------------------------------------------------ frames
    async uploadFrame({ adminId, filename, contentType, buffer, fields = {} }) {
      const svg = readSvgUpload({ filename, contentType, buffer, maxBytes: maxSvgBytes });
      const ratio = svg.width / svg.height;
      if (ratio < 0.8 || ratio > 1.25) throw fail('frame_not_square', 'A frame must be (almost) square: its viewBox width and height must be within 25% of each other');
      const price = parsePrice(fields.price);
      const durationDays = parseDays(fields.durationDays);
      const name = clean(fields.name, 60) || displayNameFromFilename(filename);
      const fit = parseFit(fields);
      const active = parseBool(fields.active, true);
      const assetId = 'ast_' + hex(8), storageName = hex(16) + '.svg', id = 'fr_' + hex(6);
      return store.tx(async (t) => {
        await t.insertAsset({ id: assetId, kind: 'frame', originalFilename: safeOriginalName(filename), storageName, sha256: svg.sha256, bytes: svg.bytes, content: svg.svg, createdBy: adminId });
        const row = await t.insertFrame({ id, name, kind: 'svg', assetId, assetPath: assetUrl(storageName), originalFilename: safeOriginalName(filename), price, durationDays, isActive: active, ...fit, nativePx: 512, createdBy: adminId });
        await t.audit(adminId, 'frame.create', id, { name, price, durationDays, active, assetId, sha256: svg.sha256, warnings: svg.warnings });
        return { frame: frameDto(row, { owners: 0 }), warnings: svg.warnings, animated: svg.animated };
      });
    },

    // Animated SVGA frame uploaded from the panel. Same catalog + same shop as SVG frames; the bytes live in svga_assets and are served at /assets/svga/<name>.
    async uploadFrameSvga({ adminId, filename, buffer, fields = {} }) {
      if (!/\.svga$/i.test(String(filename || ''))) throw fail('bad_extension', 'The file name must end with .svga', 415);
      let check;
      try { check = validateSvga(buffer, { maxBytes: 16 * 1024 * 1024 }); } catch (e) { if (e instanceof SvgaRejectedError) throw fail(e.code, e.message, e.status); throw e; }
      const info = inspectSvga(buffer) || {};
      if (check.format === 'svga2' && (!info.frames || !info.width)) throw fail('svga_empty', 'This SVGA has no animation frames');
      if (info.width && info.height) { const r = info.width / info.height; if (r < 0.8 || r > 1.25) throw fail('frame_not_square', 'A frame must be (almost) square: its width and height must be within 25% of each other'); }
      const price = parsePrice(fields.price), durationDays = parseDays(fields.durationDays), name = clean(fields.name, 60) || displayNameFromFilename(filename);
      const fit = parseFit(fields), active = parseBool(fields.active, true);
      // Auto-fit: any of size / centre X / centre Y the admin left empty is measured from the frame art; typed values win. 2.22 stays the last-resort default.
      const auto = measureFrameFit(buffer) || {}, blank = (k) => fields[k] === undefined || fields[k] === '' || fields[k] === null;
      const fit2 = { fitSize: blank('fitSize') ? (auto.fitSize !== undefined ? auto.fitSize : 2.22) : fit.fitSize, fitCx: blank('fitCx') ? (auto.fitCx !== undefined ? auto.fitCx : fit.fitCx) : fit.fitCx, fitCy: blank('fitCy') ? (auto.fitCy !== undefined ? auto.fitCy : fit.fitCy) : fit.fitCy };
      const assetId = 'sva_' + hex(8), storageName = hex(16) + '.svga', id = 'fr_' + hex(6);
      return store.tx(async (t) => {
        await t.insertSvgaAsset({ id: assetId, kind: 'frame', originalFilename: safeOriginalName(filename), storageName, sha256: check.sha256, bytes: buffer.length, content: buffer, info, createdBy: adminId });
        const row = await t.insertFrame({ id, name, kind: 'svga', assetId: null, svgaAssetId: assetId, assetPath: `/assets/svga/${storageName}`, originalFilename: safeOriginalName(filename), price, durationDays, isActive: active, ...fit2, nativePx: info.width || 512, createdBy: adminId });
        await t.audit(adminId, 'frame.create.svga', id, { name, price, durationDays, active, assetId, sha256: check.sha256, info });
        return { frame: frameDto(row, { owners: 0 }), animated: true, info };
      });
    },

    async updateFrame({ adminId, id, fields = {} }) {
      return store.tx(async (t) => {
        const cur = await t.getFrameRow(String(id), true);
        if (!cur || cur.deletedAt) throw fail('not_found', 'Frame not found', 404);
        const patch = {};
        if (fields.name !== undefined) { const n = clean(fields.name, 60); if (!n) throw fail('invalid_name', 'Frame name is required'); patch.name = n; }
        if (fields.price !== undefined) patch.price = parsePrice(fields.price);
        if (fields.durationDays !== undefined) patch.durationDays = parseDays(fields.durationDays);
        if (fields.active !== undefined) patch.isActive = parseBool(fields.active, cur.isActive);
        if (['fitSize', 'fitCx', 'fitCy'].some((k) => fields[k] !== undefined)) { if (cur.kind === 'svga' && !cur.svgaAssetId) throw fail('builtin_protected', 'The built-in animated frame geometry cannot be changed'); Object.assign(patch, parseFit(fields, cur)); }
        if (!Object.keys(patch).length) throw fail('nothing_to_update', 'Nothing to change');
        const row = await t.updateFrame(cur.id, patch);
        await t.audit(adminId, 'frame.update', cur.id, { before: { name: cur.name, price: cur.price, durationDays: cur.durationDays, active: cur.isActive }, patch });
        return { frame: frameDto(row, { owners: await t.countFrameOwners(cur.id) }) };
      });
    },

    async setFrameActive({ adminId, id, active }) { return this.updateFrame({ adminId, id, fields: { active: !!active } }); },

    // A frame that anybody ever owned, bought or was given keeps its row (hidden, inactive) so ownership + history stay valid.
    async deleteFrame({ adminId, id }) {
      return store.tx(async (t) => {
        const cur = await t.getFrameRow(String(id), true);
        if (!cur || cur.deletedAt) throw fail('not_found', 'Frame not found', 404);
        if (cur.kind === 'svga' && !cur.svgaAssetId) throw fail('builtin_protected', 'The built-in frame cannot be deleted (deactivate it instead)', 403);
        const u = await t.frameUsage(cur.id);
        const used = u.owners + u.purchases + u.assignments > 0;
        if (used) await t.softDeleteFrame(cur.id); else await t.deleteFrameHard(cur.id);
        await t.audit(adminId, 'frame.delete', cur.id, { keptForHistory: used, usage: u });
        return { deleted: true, keptForHistory: used };
      });
    },

    async listFramesAdmin({ q = '', status = 'all', limit = 50, offset = 0 } = {}) {
      const st = ['active', 'inactive'].includes(status) ? status : 'all';
      const rows = await store.listFramesAdmin({ q: clean(q, 80), status: st, limit: Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200), offset: Math.max(parseInt(offset, 10) || 0, 0) });
      return { frames: rows.map((f) => frameDto(f, { owners: f.owners || 0 })), counts: await store.frameCounts() };
    },

    // Admin sends a frame to a user by public user ID. Duplicate policy: a running timed frame is EXTENDED by the duration;
    // a frame the user already owns permanently is rejected (409) so history never shows a meaningless second grant.
    async assignFrame({ adminId, userId, frameId, durationDays, note }) {
      const pid = String(userId == null ? '' : userId).trim();
      if (!PUBLIC_USER.test(pid)) throw fail('invalid_user', 'Enter the 8-digit user ID');
      const days = durationDays === undefined || durationDays === '' || durationDays === null ? undefined : parseDays(durationDays);
      const text = clean(note, 200);
      return store.tx(async (t) => {
        const user = await t.findUserByPublicId(pid);
        if (!user) throw fail('not_found', 'User not found', 404);
        const frame = await t.getFrameRow(String(frameId || ''), false);
        if (!frame || frame.deletedAt) throw fail('not_found', 'Frame not found', 404);
        const d = days === undefined ? frame.durationDays : days;      // explicit duration wins; otherwise the frame's own duration (null = permanent)
        const cur = await t.getFrameExpiry(user.id, frame.id);         // row lock
        const t0 = now();
        if (cur > t0 && cur >= PERMANENT_MS) throw fail('already_owned', 'This user already owns this frame permanently', 409);
        const exp = d == null ? PERMANENT_MS : Math.max(cur, t0) + d * DAY_MS;
        await t.setFrameAdmin(user.id, frame.id, exp, adminId);
        await t.insertAssignment({ adminId, userId: user.id, assetType: 'frame', assetId: frame.id, action: 'assign', durationDays: d, expiresAt: exp, note: text });
        await t.insertNotification(user.id, Notice('frame_assigned', 'New frame', `You received the frame "${frame.name}"${d == null ? '' : ` for ${d} days`}.${text ? ' ' + text : ''}`, { frameId: frame.id }));
        await t.audit(adminId, 'frame.assign', frame.id, { userPublicId: pid, durationDays: d, expiresAt: new Date(exp).toISOString(), extended: cur > t0 });
        return { assigned: { userId: pid, frameId: frame.id, frameName: frame.name, expiresAt: new Date(exp).toISOString(), permanent: d == null, extended: cur > t0 } };
      });
    },

    async revokeFrame({ adminId, userId, frameId, note }) {
      const pid = String(userId == null ? '' : userId).trim();
      if (!PUBLIC_USER.test(pid)) throw fail('invalid_user', 'Enter the 8-digit user ID');
      const text = clean(note, 200);
      return store.tx(async (t) => {
        const user = await t.findUserByPublicId(pid);
        if (!user) throw fail('not_found', 'User not found', 404);
        const frame = await t.getFrameRow(String(frameId || ''), false);
        if (!frame) throw fail('not_found', 'Frame not found', 404);
        const cur = await t.getFrameExpiry(user.id, frame.id);
        if (!(cur > now())) throw fail('not_owned', 'This user does not own this frame', 404);
        await t.deleteUserFrame(user.id, frame.id);                    // also clears users.equipped_frame when it was this frame
        await t.insertAssignment({ adminId, userId: user.id, assetType: 'frame', assetId: frame.id, action: 'revoke', durationDays: null, expiresAt: null, note: text });
        await t.insertNotification(user.id, Notice('frame_revoked', 'Frame removed', `The frame "${frame.name}" was removed from your account.${text ? ' ' + text : ''}`, { frameId: frame.id }));
        await t.audit(adminId, 'frame.revoke', frame.id, { userPublicId: pid });
        return { revoked: { userId: pid, frameId: frame.id } };
      });
    },

    async listAssignments({ userId, assetType, limit = 50 } = {}) {
      let uid = null;
      if (userId) { if (!PUBLIC_USER.test(String(userId))) throw fail('invalid_user', 'Enter the 8-digit user ID'); uid = String(userId); }
      return { assignments: await store.listAssignments({ userPublicId: uid, assetType: ['gift', 'frame', 'vehicle'].includes(assetType) ? assetType : null, limit: Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200) }) };
    },

    // ------------------------------------------------------------ SVG gifts
    async uploadGift({ adminId, filename, contentType, buffer, fields = {} }) {
      const svg = readSvgUpload({ filename, contentType, buffer, maxBytes: maxSvgBytes });
      const price = parsePrice(fields.price);
      const beanReward = fields.beanReward === undefined || fields.beanReward === '' ? 0 : Number(fields.beanReward);
      if (!Number.isSafeInteger(beanReward) || beanReward < 0 || beanReward > MAX_PRICE) throw fail('invalid_reward', 'Bean reward must be a whole number >= 0');
      const name = clean(fields.name, 60) || displayNameFromFilename(filename);
      const durationMs = fields.durationMs === undefined || fields.durationMs === '' ? 5000 : Number(fields.durationMs);
      if (!Number.isFinite(durationMs) || durationMs < 1000 || durationMs > 15000) throw fail('invalid_duration', 'Animation time must be between 1 and 15 seconds');
      const active = parseBool(fields.active, true);
      const assetId = 'ast_' + hex(8), storageName = hex(16) + '.svg', id = 'sg_' + hex(6);
      return store.tx(async (t) => {
        await t.insertAsset({ id: assetId, kind: 'gift', originalFilename: safeOriginalName(filename), storageName, sha256: svg.sha256, bytes: svg.bytes, content: svg.svg, createdBy: adminId });
        const row = await t.insertGift({ id, name, description: clean(fields.description, 300), price, beanReward, assetId, svgUrl: assetUrl(storageName), originalFilename: safeOriginalName(filename), durationMs: Math.round(durationMs), isActive: active, createdBy: adminId });
        await t.audit(adminId, 'gift.svg.create', id, { name, price, active, assetId, sha256: svg.sha256, warnings: svg.warnings });
        return { gift: giftDto(row), warnings: svg.warnings, animated: svg.animated };
      });
    },

    async updateGift({ adminId, id, fields = {} }) {
      return store.tx(async (t) => {
        const cur = await t.getGiftRow(String(id), true);
        if (!cur || cur.deletedAt) throw fail('not_found', 'Gift not found', 404);
        const patch = {};
        if (fields.name !== undefined) { const n = clean(fields.name, 60); if (!n) throw fail('invalid_name', 'Gift name is required'); patch.name = n; }
        if (fields.description !== undefined) patch.description = clean(fields.description, 300);
        if (fields.price !== undefined) patch.price = parsePrice(fields.price);
        if (fields.beanReward !== undefined) { const r = Number(fields.beanReward); if (!Number.isSafeInteger(r) || r < 0 || r > MAX_PRICE) throw fail('invalid_reward', 'Bean reward must be a whole number >= 0'); patch.beanReward = r; }
        if (fields.durationMs !== undefined) { const d = Number(fields.durationMs); if (!Number.isFinite(d) || d < 1000 || d > 15000) throw fail('invalid_duration', 'Animation time must be between 1 and 15 seconds'); patch.durationMs = Math.round(d); }
        if (fields.active !== undefined) patch.isActive = parseBool(fields.active, cur.isActive);
        if (!Object.keys(patch).length) throw fail('nothing_to_update', 'Nothing to change');
        const row = await t.updateGift(cur.id, patch);
        // Old gift transactions keep the diamonds they were charged (gift_transactions.diamonds_spent); only FUTURE sends use the new price.
        await t.audit(adminId, 'gift.svg.update', cur.id, { before: { name: cur.name, price: cur.price, active: cur.isActive }, patch });
        return { gift: giftDto(row) };
      });
    },

    async setGiftActive({ adminId, id, active }) { return this.updateGift({ adminId, id, fields: { active: !!active } }); },

    async deleteGift({ adminId, id }) {
      return store.tx(async (t) => {
        const cur = await t.getGiftRow(String(id), true);
        if (!cur || cur.deletedAt) throw fail('not_found', 'Gift not found', 404);
        const used = (await t.giftUsage(cur.id)) > 0;
        if (used) await t.softDeleteGift(cur.id); else await t.deleteGiftHard(cur.id);
        await t.audit(adminId, 'gift.svg.delete', cur.id, { keptForHistory: used });
        return { deleted: true, keptForHistory: used };
      });
    },

    async listGiftsAdmin({ q = '', status = 'all', limit = 50, offset = 0 } = {}) {
      const st = ['active', 'inactive'].includes(status) ? status : 'all';
      const rows = await store.listGiftsAdmin({ q: clean(q, 80), status: st, limit: Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200), offset: Math.max(parseInt(offset, 10) || 0, 0) });
      return { gifts: rows.map((g) => giftDto(g, { sent: g.sent || 0 })), counts: await store.giftCounts() };
    },

    // ------------------------------------------------------------ public reads
    getAssetByStorageName: (name) => (/^[0-9a-f]{32}\.svg$/.test(String(name)) ? store.getAssetByStorageName(String(name)) : null),
    async notifications(userId) { return { notifications: await store.unreadNotifications(userId) }; },
    async markNotificationsRead(userId, ids) { await store.markNotificationsRead(userId, (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isSafeInteger)); return { ok: true }; }
  };
}

module.exports = { createAssetService, AssetError, SvgRejectedError, PERMANENT_MS, DAY_MS, frameDto, giftDto, parsePrice, parseDays };
