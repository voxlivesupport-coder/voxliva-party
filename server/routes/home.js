'use strict';
const { wrap } = require('./adapter');
const { requireAuth } = require('../middleware/auth');
function mountHomeRoutes(app, { home }, authService) {
  const auth = requireAuth(authService);
  app.get('/api/home/recent', auth, wrap(async (c) => ({ body: await home.recent(c.user, c.query) })));
  app.get('/api/home/followed', auth, wrap(async (c) => ({ body: await home.followed(c.user, c.query) })));
}
module.exports = { mountHomeRoutes };
