'use strict';
const { wrap } = require('../routes/adapter');
const { requireAuth, requirePermission, requireModule } = require('../middleware/auth');
const { stepUpGuard } = require('../stepup/registry');

function mountSalaryRoutes(app, { salary, authService, limiting }) {
  const auth = requireAuth(authService), admin = [auth, requireModule('salary')], release = [auth, requirePermission('salary.release'), stepUpGuard];
  const lim = limiting.expressLimit(limiting.createLimiter({ windowMs: 60000, max: 60 }), (req) => 's' + req.user.id);
  const body = (fn) => wrap(async (c) => ({ body: await fn(c) }));
  app.get('/api/salary/me', auth, lim, body((c) => salary.dashboard(c.user.id)));
  app.get('/api/admin/salary/periods', admin, body(async () => ({ periods: await salary.periods(), tiers: await salary.tiers(), settings: await salary.settings() })));
  app.get('/api/admin/salary/periods/:id', admin, body((c) => salary.preview(c.params.id)));
  app.post('/api/admin/salary/periods/:id/calculate', admin, lim, body((c) => salary.calculate(c.params.id, c.user.id)));
  app.post('/api/admin/salary/periods/:id/release', release, lim, body((c) => salary.release(c.params.id, c.user.id)));
  app.get('/api/admin/salary/payouts', admin, body(async (c) => ({ payouts: await salary.search({ periodId: Number(c.query.period) || null, q: String(c.query.q || '').slice(0, 60), tier: Number(c.query.tier) || null }) })));
  app.post('/api/admin/salary/settings', admin, lim, body((c) => salary.saveSettings(c.body, c.user.id)));
  app.get('/api/admin/salary/periods/:id/report.pdf', admin, async (req, res) => {
    try {
      const pdf = await salary.report(req.params.id);
      if (!pdf) return res.status(404).json({ success: false, message: 'No report yet: release the salaries first' });
      res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="voxliva-salary-week-${Number(req.params.id)}.pdf"` }).send(pdf);
    } catch (e) { console.error('[salary-report]', e.message); res.status(500).json({ success: false, message: 'Could not read the report' }); }
  });
}
module.exports = { mountSalaryRoutes };
