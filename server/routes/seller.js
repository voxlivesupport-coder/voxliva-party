'use strict';
const { wrap, errorBody } = require('./adapter');
const { requireAuth, requirePermission, requireModule } = require('../middleware/auth');
const { stepUpGuard } = require('../stepup/registry');
const { createSellerService } = require('../seller/sellerService');
const { buildPdf, reportLines, reportCsv } = require('../seller/simplePdf');

const dateOrNull = (v) => { if (!v) return null; const d = new Date(String(v)); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
const rangeOf = (q) => ({ from: dateOrNull(q.from), to: dateOrNull(q.to) });

function createSellerHandlers({ service, store }) {
  return {
    adminList: async () => ({ body: { sellers: await service.adminList() } }),
    adminCreate: async (c) => ({ status: 201, body: { seller: await service.createSeller({ adminId: c.user.id, userPublicId: c.body.userId, name: c.body.name, sellerCode: c.body.sellerCode, whatsappNumber: c.body.whatsappNumber, initialDiamonds: c.body.initialDiamonds, diamondsPer100: c.body.diamondsPer100 || undefined }) } }),
    adminAdjust: async (c) => ({ body: { seller: await service.adjustBalance({ adminId: c.user.id, sellerId: Number(c.params.id), direction: c.body.direction, amount: c.body.amount, note: c.body.note }) } }),
    adminRemove: async (c) => ({ body: await service.removeSeller({ adminId: c.user.id, sellerId: Number(c.params.id) }) }),
    adminStatus: async (c) => ({ body: { seller: await service.setStatus({ adminId: c.user.id, sellerId: Number(c.params.id), status: c.body.status }) } }),
    adminRate: async (c) => ({ body: { seller: await service.setRate({ adminId: c.user.id, sellerId: Number(c.params.id), diamondsPer100: c.body.diamondsPer100 }) } }),
    adminWhatsApp: async (c) => ({ body: { seller: await service.setWhatsApp({ adminId: c.user.id, sellerId: Number(c.params.id), whatsappNumber: c.body.whatsappNumber }) } }),
    adminOfficial: async (c) => ({ body: { seller: await service.setOfficial({ adminId: c.user.id, sellerId: Number(c.params.id), isOfficial: c.body.isOfficial }) } }),
    directory: async () => ({ body: { sellers: await service.publicDirectory() } }),
    adminLedger: async (c) => ({ body: { ledger: await service.adminLedger(Number(c.params.id), c.query.limit), report: await service.adminReport(Number(c.params.id), rangeOf(c.query)) } }),
    me: async (c) => ({ body: await service.me(c.user) }),
    history: async (c) => ({ body: await service.history(c.user, { limit: c.query.limit, beforeId: c.query.beforeId }) }),
    recharge: async (c) => { const r = await service.recharge({ user: c.user, targetPublicId: c.body.userId, amountBdt: c.body.amountBdt, idempotencyKey: c.body.idempotencyKey }); return { status: r.duplicate ? 200 : 201, body: r }; },
    report: async (c) => ({ body: await service.report(c.user, rangeOf(c.query)) }),
    // Files: the same builder serves both the seller (own data) and the admin (any seller).
    async buildFile({ sellerRow, range, format }) {
      const report = await store.rechargeReport(sellerRow.id, range); const seller = service.view(sellerRow);
      if (format === 'csv') return { type: 'text/csv; charset=utf-8', name: `seller-${seller.sellerCode || seller.id}-report.csv`, body: Buffer.from(reportCsv({ seller, report }), 'utf8') };
      return { type: 'application/pdf', name: `seller-${seller.sellerCode || seller.id}-report.pdf`, body: buildPdf({ title: 'VoxLiva Seller Recharge Report', lines: reportLines({ seller, report, range }) }) };
    }
  };
}

function mountSellerRoutes(app, { authService, limiting, hub, sip = null, store = require('../seller/pgSellerStore') }) {
  const service = createSellerService({ store, sip, notify: async (userId) => { if (hub && typeof hub.pushWallet === 'function') hub.pushWallet(userId); if (hub && typeof hub.userUpdated === 'function') await hub.userUpdated(userId); } });
  const h = createSellerHandlers({ service, store });
  const auth = requireAuth(authService), admin = [auth, requireModule('sellers')];
  const lim = limiting.expressLimit(limiting.createLimiter({ windowMs: 60000, max: 60 }), (req) => 'sc' + req.user.id);
  const rechargeLim = limiting.expressLimit(limiting.createLimiter({ windowMs: 60000, max: 30 }), (req) => 'scr' + req.user.id);
  const send = (loader) => async (req, res) => {
    try {
      const f = await loader(req);
      res.set({ 'Content-Type': f.type, 'Content-Disposition': `attachment; filename="${f.name.replace(/[^A-Za-z0-9._-]/g, '_')}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.send(f.body);
    } catch (e) { const r = errorBody(e); res.status(r.status).json(r.body); }
  };
  const fmt = (req) => (String(req.query.format) === 'csv' ? 'csv' : 'pdf');
  // admin
  app.get('/api/admin/seller-center', ...admin, wrap(h.adminList));
  app.post('/api/admin/seller-center', ...admin, lim, wrap(h.adminCreate));
  app.post('/api/admin/seller-center/:id/adjust', auth, requirePermission('finance.write'), stepUpGuard, lim, wrap(h.adminAdjust));
  app.post('/api/admin/seller-center/:id/status', ...admin, lim, wrap(h.adminStatus));
  app.post('/api/admin/seller-center/:id/remove', ...admin, lim, wrap(h.adminRemove));
  app.post('/api/admin/seller-center/:id/rate', ...admin, lim, wrap(h.adminRate));
  app.post('/api/admin/seller-center/:id/whatsapp', ...admin, lim, wrap(h.adminWhatsApp));
  app.post('/api/admin/seller-center/:id/official', ...admin, lim, wrap(h.adminOfficial));
  app.get('/api/sellers/directory', auth, async (req, res, next) => { try { const data = await service.publicDirectory();
      // Users given the Seller tag from the admin control panel are listed too (own section in the wallet), even without a prepaid seller account.
      try { const seen = new Set(data.map((x) => String(x.userPublicId))); const tr = await require('../db').getPool().query("SELECT u.id,u.public_id,u.display_name,u.photo_url,u.hide_online_status FROM user_tags t JOIN users u ON u.id=t.user_id WHERE t.tag='seller' AND u.banned IS NOT TRUE ORDER BY t.granted_at"); for (const u of tr.rows) if (!seen.has(String(u.public_id))) data.push({ id: null, userInternalId: u.id, sellerCode: null, name: u.display_name, userPublicId: u.public_id, photoUrl: u.photo_url || null, hideOnlineStatus: !!u.hide_online_status, whatsappNumber: null, isOfficial: false }); } catch (_) { /* tag list is additive */ }
      res.json({ success: true, sellers: data.map((s) => { const p = hub && hub.presenceOf ? hub.presenceOf(Number(s.userInternalId)) : { online: false }; const out = { ...s, online: !s.hideOnlineStatus && !!p.online }; delete out.userInternalId; return out; }) }); } catch (e) { next(e); } });
  app.get('/api/admin/seller-center/:id/ledger', ...admin, wrap(h.adminLedger));
  app.get('/api/admin/seller-center/:id/report-file', ...admin, send(async (req) => {
    const row = await store.getSellerById(Number(req.params.id)); if (!row) throw Object.assign(new Error('Seller not found.'), { code: 'not_found', status: 404 });
    return h.buildFile({ sellerRow: row, range: rangeOf(req.query), format: fmt(req) });
  }));
  // seller (own data only — the seller is derived from the logged-in user, never from a request parameter)
  app.get('/api/seller/me', auth, wrap(h.me));
  app.get('/api/seller/history', auth, wrap(h.history));
  app.get('/api/seller/report', auth, wrap(h.report));
  app.post('/api/seller/recharge', auth, rechargeLim, wrap(h.recharge));
  app.get('/api/seller/report-file', auth, send(async (req) => {
    const row = await store.findSellerByUserId(req.user.id); if (!row) throw Object.assign(new Error('You are not a seller.'), { code: 'not_seller', status: 403 });
    return h.buildFile({ sellerRow: row, range: rangeOf(req.query), format: fmt(req) });
  }));
  return { service };
}
module.exports = { mountSellerRoutes, createSellerHandlers };
