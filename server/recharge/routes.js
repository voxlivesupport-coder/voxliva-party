'use strict';
const fs = require('fs');
const { wrap } = require('../routes/adapter');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { stepUpGuard } = require('../stepup/registry');

const imageUpload = (req) => { const t = String((req.headers && req.headers['content-type']) || '').toLowerCase(); return t.startsWith('image/') || t.startsWith('application/octet-stream'); };

function createRechargeHandlers({ recharge }) {
  return {
    create: async (c) => { const r = await recharge.create(c.user, c.body || {}); return { status: r.replayed ? 200 : 201, body: r }; },
    proof: async (c) => ({ body: await recharge.attachProof(c.user, c.params.ref, c.body) }),
    mine: async (c) => ({ body: { requests: await recharge.mine(c.user, c.query) } }),
    adminList: async (c) => ({ body: { requests: await recharge.list(c.query) } }),
    approve: async (c) => ({ body: await recharge.approve(c.user, c.params.ref, c.body || {}) }),
    reject: async (c) => ({ body: await recharge.reject(c.user, c.params.ref, c.body || {}) }),
    reconcile: async () => ({ body: await recharge.reconcile() })
  };
}
function mountRechargeRoutes(app, { recharge, express }, authService, { expressLimit, createLimiter }) {
  const h = createRechargeHandlers({ recharge }); const auth = requireAuth(authService);
  const userLimit = expressLimit(createLimiter({ windowMs: 60000, max: 10 }), (req) => (req.user ? 'u' + req.user.id : req.ip));
  const staffLimit = expressLimit(createLimiter({ windowMs: 60000, max: 60 }), (req) => (req.user ? 'u' + req.user.id : req.ip));
  const review = requirePermission('recharge.review');
  app.post('/api/recharge', auth, userLimit, wrap(h.create));
  app.put('/api/recharge/:ref/proof', auth, userLimit, express.raw({ type: imageUpload, limit: '6mb' }), wrap(h.proof));
  app.get('/api/recharge/mine', auth, wrap(h.mine));
  // Proof images: private (never under /uploads). Owner, or a reviewer with recharge.review.
  const sendProof = (staff) => async (req, res) => {
    try {
      const { file, mime } = await recharge.proofFor(req.user, req.params.ref, { staff });
      res.set({ 'Content-Type': mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'" });
      fs.createReadStream(file).on('error', () => { if (!res.headersSent) res.status(404).json({ success: false, error: 'not_found' }); else res.end(); }).pipe(res);
    } catch (e) { res.status(e.status || 500).json({ success: false, error: e.code || 'error', message: e.status ? e.message : 'Error' }); }
  };
  app.get('/api/recharge/:ref/proof', auth, sendProof(false));
  app.get('/api/admin/recharge', auth, review, wrap(h.adminList));
  app.get('/api/admin/recharge/reconcile', auth, review, wrap(h.reconcile));
  app.get('/api/admin/recharge/:ref/proof', auth, review, sendProof(true));
  app.post('/api/admin/recharge/:ref/approve', auth, review, stepUpGuard, staffLimit, wrap(h.approve));
  app.post('/api/admin/recharge/:ref/reject', auth, review, stepUpGuard, staffLimit, wrap(h.reject));
}
module.exports = { createRechargeHandlers, mountRechargeRoutes };
