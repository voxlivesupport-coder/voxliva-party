'use strict';
// Vehicles (entry effects): shop routes for every signed-in user, admin routes (upload / edit / send / revoke) and the SVGA file route.
const { wrap } = require('./adapter');
const { requireAuth, requirePermission, requireModule } = require('../middleware/auth');
const { createVehicleService, MAX_SVGA_BYTES } = require('../vehicles/vehicleService');
const { extractPoster } = require('../assets/svgaInfo');

const FIELDS = ['name', 'price', 'durationDays', 'active'];
const pick = (src) => FIELDS.reduce((o, k) => (src && src[k] !== undefined ? { ...o, [k]: src[k] } : o), {});
const bad = (m) => Object.assign(new Error(m), { code: 'invalid_action', status: 400 });

function createVehicleHandlers({ vehicles, assets }) {
  return {
    shop: async (c) => ({ body: await vehicles.shop(c.user.id) }),
    buy: async (c) => ({ body: await vehicles.buy(c.user.id, c.params.id, c.body.idempotencyKey) }),
    equip: async (c) => ({ body: await vehicles.equip(c.user.id, c.body.vehicleId === null || c.body.vehicleId === undefined ? null : String(c.body.vehicleId)) }),
    upload: async (c) => ({ status: 201, body: await vehicles.upload({ adminId: c.user.id, filename: String(c.query.filename || c.headers['x-filename'] || ''), buffer: c.body, fields: pick(c.query) }) }),
    list: async (c) => ({ body: await vehicles.listAdmin(c.query) }),
    update: async (c) => ({ body: await vehicles.update({ adminId: c.user.id, id: c.params.id, fields: pick(c.body) }) }),
    action: async (c) => { const a = String(c.body.action || ''); if (a !== 'enable' && a !== 'disable') throw bad('Unsupported action'); return { body: await vehicles.setActive({ adminId: c.user.id, id: c.params.id, active: a === 'enable' }) }; },
    remove: async (c) => ({ body: await vehicles.remove({ adminId: c.user.id, id: c.params.id }) }),
    assign: async (c) => ({ body: await vehicles.assign({ adminId: c.user.id, userId: c.body.userId, vehicleId: c.body.vehicleId, durationDays: c.body.durationDays, note: c.body.note }) }),
    revoke: async (c) => ({ body: await vehicles.revoke({ adminId: c.user.id, userId: c.body.userId, vehicleId: c.body.vehicleId, note: c.body.note }) }),
    // SVGA frame upload (same file type, same storage as vehicles)
    uploadFrameSvga: async (c) => ({ status: 201, body: await assets.uploadFrameSvga({ adminId: c.user.id, filename: String(c.query.filename || c.headers['x-filename'] || ''), buffer: c.body, fields: pick(c.query) }) })
  };
}

function mountVehicleRoutes(app, { authService, limiting, express, wallet, assets, store = require('../vehicles/pgVehicleStore'), vehicles = createVehicleService({ store, wallet }) }) {
  const h = createVehicleHandlers({ vehicles, assets });
  const auth = requireAuth(authService), admin = [auth, requireModule('vehicles')];
  const lim = limiting.expressLimit(limiting.createLimiter({ windowMs: 10000, max: 10 }), (req) => 'veh' + req.user.id);
  const alim = limiting.expressLimit(limiting.createLimiter({ windowMs: 60000, max: 60 }), (req) => 'vea' + req.user.id);
  const ulim = limiting.expressLimit(limiting.createLimiter({ windowMs: 60000, max: 10 }), (req) => 'veu' + req.user.id);
  const raw = express.raw({ type: () => true, limit: MAX_SVGA_BYTES + 1024 });
  app.get('/api/store/vehicles', auth, wrap(h.shop));
  app.post('/api/store/vehicles/equip', auth, lim, wrap(h.equip));
  app.post('/api/store/vehicles/:id/buy', auth, lim, wrap(h.buy));
  app.post('/api/admin/vehicles/upload', ...admin, ulim, raw, wrap(h.upload));
  app.post('/api/admin/frames/upload-svga', auth, requirePermission('assets.manage'), ulim, raw, wrap(h.uploadFrameSvga));
  app.get('/api/admin/vehicles', ...admin, wrap(h.list));
  app.put('/api/admin/vehicles/:id', ...admin, alim, wrap(h.update));
  app.post('/api/admin/vehicles/:id/action', ...admin, alim, wrap(h.action));
  app.delete('/api/admin/vehicles/:id', ...admin, alim, wrap(h.remove));
  app.post('/api/admin/vehicle-assign', ...admin, alim, wrap(h.assign));
  app.post('/api/admin/vehicle-revoke', ...admin, alim, wrap(h.revoke));
  // Uploaded SVGA bytes come from the database; the name is random + validated. Never a path on disk.
  app.get('/assets/svga/:name', async (req, res) => {
    try {
      const a = await vehicles.getSvgaByStorageName(req.params.name);
      if (!a) return res.status(404).end();
      res.set({ 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=31536000, immutable', ETag: '"' + a.sha256 + '"' });
      res.send(a.content);
    } catch (_) { res.status(500).end(); }
  });
  // Still picture of an uploaded SVGA for the shop cards (cut out of the file itself, cached forever: the name is content-random).
  const posters = new Map();
  app.get('/assets/svga/:name.poster', async (req, res) => {
    try {
      const name = req.params.name + '.svga';
      let p = posters.get(name);
      if (!p) {
        const a = await vehicles.getSvgaByStorageName(name);
        if (!a) return res.status(404).end();
        p = extractPoster(a.content);
        if (!p) return res.status(404).end();
        if (posters.size > 200) posters.clear();
        posters.set(name, p);
      }
      res.set({ 'Content-Type': p.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=31536000, immutable' });
      res.send(p.bytes);
    } catch (_) { res.status(500).end(); }
  });
  return { vehicles };
}
module.exports = { mountVehicleRoutes, createVehicleHandlers };
