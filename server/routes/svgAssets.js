'use strict';
// Dynamic SVG Frame & Gift management. Every admin route needs a server-side admin session (requireAuth + requireAdmin);
// the browser never decides a price: purchases and gift sends read it from the database.
const { wrap } = require('./adapter');
const { requireAuth, requirePermission, requireModule } = require('../middleware/auth');
const { createAssetService } = require('../assets/assetService');

const FIELD_KEYS = ['name', 'price', 'durationDays', 'active', 'fitSize', 'fitCx', 'fitCy', 'description', 'beanReward', 'durationMs'];
const pick = (src) => FIELD_KEYS.reduce((o, k) => (src && src[k] !== undefined ? { ...o, [k]: src[k] } : o), {});

function createSvgAssetHandlers({ assets, hub }) {
  const changed = () => { try { if (hub && typeof hub.broadcastGifts === 'function') hub.broadcastGifts(); } catch (_) { /* clients re-read the catalog when the gift box opens */ } };
  const upload = (kind) => async (c) => {
    const filename = String(c.query.filename || c.headers['x-filename'] || '');
    const args = { adminId: c.user.id, filename, contentType: c.headers['content-type'], buffer: c.body, fields: pick(c.query) };
    const r = kind === 'frame' ? await assets.uploadFrame(args) : await assets.uploadGift(args);
    if (kind === 'gift') changed();
    return { status: 201, body: r };
  };
  return {
    uploadFrame: upload('frame'), uploadGift: upload('gift'),
    listFrames: async (c) => ({ body: await assets.listFramesAdmin(c.query) }),
    updateFrame: async (c) => ({ body: await assets.updateFrame({ adminId: c.user.id, id: c.params.id, fields: pick(c.body) }) }),
    frameAction: async (c) => { const a = String(c.body.action || ''); if (a !== 'enable' && a !== 'disable') throw Object.assign(new Error('Unsupported action'), { code: 'invalid_action', status: 400 }); return { body: await assets.setFrameActive({ adminId: c.user.id, id: c.params.id, active: a === 'enable' }) }; },
    deleteFrame: async (c) => ({ body: await assets.deleteFrame({ adminId: c.user.id, id: c.params.id }) }),
    assignFrame: async (c) => ({ body: await assets.assignFrame({ adminId: c.user.id, userId: c.body.userId, frameId: c.body.frameId, durationDays: c.body.durationDays, note: c.body.note }) }),
    revokeFrame: async (c) => ({ body: await assets.revokeFrame({ adminId: c.user.id, userId: c.body.userId, frameId: c.body.frameId, note: c.body.note }) }),
    assignments: async (c) => ({ body: await assets.listAssignments({ userId: c.query.userId, assetType: c.query.type, limit: c.query.limit }) }),
    listGifts: async (c) => ({ body: await assets.listGiftsAdmin(c.query) }),
    updateGift: async (c) => { const r = await assets.updateGift({ adminId: c.user.id, id: c.params.id, fields: pick(c.body) }); changed(); return { body: r }; },
    giftAction: async (c) => { const a = String(c.body.action || ''); if (a !== 'enable' && a !== 'disable') throw Object.assign(new Error('Unsupported action'), { code: 'invalid_action', status: 400 }); const r = await assets.setGiftActive({ adminId: c.user.id, id: c.params.id, active: a === 'enable' }); changed(); return { body: r }; },
    deleteGift: async (c) => { const r = await assets.deleteGift({ adminId: c.user.id, id: c.params.id }); changed(); return { body: r }; },
    notifications: async (c) => ({ body: await assets.notifications(c.user.id) }),
    readNotifications: async (c) => ({ body: await assets.markNotificationsRead(c.user.id, c.body.ids) })
  };
}

function mountSvgAssetRoutes(app, { authService, limiting, hub, express, store = require('../assets/pgAssetStore'), assets = createAssetService({ store }) }) {
  const h = createSvgAssetHandlers({ assets, hub });
  const auth = requireAuth(authService), admin = [auth, requireModule('assets')];
  const lim = limiting.expressLimit(limiting.createLimiter({ windowMs: 60000, max: 60 }), (req) => 'sv' + req.user.id);
  const upLim = limiting.expressLimit(limiting.createLimiter({ windowMs: 60000, max: 20 }), (req) => 'svu' + req.user.id);
  const raw = express.raw({ type: () => true, limit: '2200kb' });         // content type is checked by the service (must be image/svg+xml)
  app.post('/api/admin/frames/upload', ...admin, upLim, raw, wrap(h.uploadFrame));
  app.get('/api/admin/frames', ...admin, wrap(h.listFrames));
  app.put('/api/admin/frames/:id', ...admin, lim, wrap(h.updateFrame));
  app.post('/api/admin/frames/:id/action', ...admin, lim, wrap(h.frameAction));
  app.delete('/api/admin/frames/:id', ...admin, lim, wrap(h.deleteFrame));
  app.post('/api/admin/frame-assign', ...admin, lim, wrap(h.assignFrame));
  app.post('/api/admin/frame-revoke', ...admin, lim, wrap(h.revokeFrame));
  app.get('/api/admin/asset-assignments', ...admin, wrap(h.assignments));
  app.post('/api/admin/svg-gifts/upload', ...admin, upLim, raw, wrap(h.uploadGift));
  app.get('/api/admin/svg-gifts', ...admin, wrap(h.listGifts));
  app.put('/api/admin/svg-gifts/:id', ...admin, lim, wrap(h.updateGift));
  app.post('/api/admin/svg-gifts/:id/action', ...admin, lim, wrap(h.giftAction));
  app.delete('/api/admin/svg-gifts/:id', ...admin, lim, wrap(h.deleteGift));
  app.get('/api/notifications', auth, wrap(h.notifications));
  app.post('/api/notifications/read', auth, wrap(h.readNotifications));
  // Sanitized SVG files. The storage name is random + validated, the body comes from the database (never from a path on disk), and the response is
  // locked down (CSP blocks scripts even if one were ever present; nosniff; served as an image only).
  app.get('/assets/svg/:name', async (req, res) => {
    try {
      const a = await assets.getAssetByStorageName(req.params.name);
      if (!a) return res.status(404).end();
      res.set({ 'Content-Type': 'image/svg+xml; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=31536000, immutable', ETag: '"' + a.sha256 + '"' });
      res.send(a.content);
    } catch (_) { res.status(500).end(); }
  });
  return { assets };
}
module.exports = { mountSvgAssetRoutes, createSvgAssetHandlers };
