'use strict';
const { wrap } = require('../routes/adapter');
const { requireAuth } = require('../middleware/auth');
function mountCpRoutes(app, { cp, authService, limiting }) {
  const auth = requireAuth(authService);
  const lim = limiting.expressLimit(limiting.createLimiter({ windowMs: 60000, max: 120 }), (req) => 'cp' + req.user.id);
  const body = (fn) => wrap(async (c) => ({ body: await fn(c) }));
  app.get('/api/cp', auth, lim, body((c) => cp.mine(c.user.id)));
  app.get('/api/cp/history', auth, lim, body((c) => cp.history(c.user.id)));
  app.get('/api/cp/user/:id', auth, lim, body((c) => cp.profile(c.params.id)));
  app.get('/api/cp/pairs', auth, lim, body((c) => cp.pairs(String(c.query.ids || '').split(',').filter((x) => /^\d{8}$/.test(x)))));
  app.post('/api/cp/invite', auth, lim, body((c) => cp.invite(c.user.id, c.body.userId)));
  app.post('/api/cp/:id/respond', auth, lim, body((c) => cp.respond(c.user.id, c.params.id, c.body.accept === true)));
  app.post('/api/cp/:id/unbind', auth, lim, body((c) => cp.unbind(c.user.id, c.params.id)));
}
module.exports = { mountCpRoutes };
