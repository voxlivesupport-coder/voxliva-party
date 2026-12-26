'use strict';
const { wrap } = require('./adapter');
const { requireAuth } = require('../middleware/auth');

function mountBlockRoutes(app, { blocks }, authService, { expressLimit, createLimiter }) {
  const auth = requireAuth(authService);
  const lim = expressLimit(createLimiter({ windowMs: 60000, max: 30 }), (req) => 'blk' + req.user.id);
  app.get('/api/users/me/blocked', auth, wrap(async (c) => ({ body: await blocks.list(c.user) })));
  app.get('/api/users/:id/block', auth, wrap(async (c) => ({ body: await blocks.status(c.user, c.params.id) })));
  app.post('/api/users/:id/block', auth, lim, wrap(async (c) => ({ body: await blocks.block(c.user, c.params.id) })));
  app.delete('/api/users/:id/block', auth, lim, wrap(async (c) => ({ body: await blocks.unblock(c.user, c.params.id) })));
}
module.exports = { mountBlockRoutes };
