'use strict';
const { wrap } = require('./adapter');
const { requireAuth } = require('../middleware/auth');

function createRankingHandlers({ ranking }) {
  return { list: async (c) => ({ body: await ranking.top(c.user.id, String(c.query.type || ''), String(c.query.period || '')) }) };
}
function mountRankingRoutes(app, deps, authService, { expressLimit, createLimiter }) {
  const h = createRankingHandlers(deps);
  const lim = expressLimit(createLimiter({ windowMs: 60000, max: 60 }), (req) => (req.user ? 'u' + req.user.id : req.ip));
  app.get('/api/rankings', requireAuth(authService), lim, wrap(h.list));
}
module.exports = { createRankingHandlers, mountRankingRoutes };
