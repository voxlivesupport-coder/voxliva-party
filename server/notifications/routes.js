'use strict';
const { wrap } = require('../routes/adapter');
const { requireAuth } = require('../middleware/auth');
function mountDeviceRoutes(app, { devices }, authService, { expressLimit, createLimiter }) {
  const auth = requireAuth(authService); const lim = expressLimit(createLimiter({ windowMs: 60000, max: 20 }), (req) => String(req.user.id));
  app.post('/api/devices', auth, lim, wrap(async (c) => ({ body: await devices.register(c.user, c.body || {}) })));
  app.delete('/api/devices', auth, lim, wrap(async (c) => ({ body: await devices.unregister(c.user, c.body || {}) })));
  app.get('/api/devices', auth, wrap(async (c) => ({ body: { devices: await devices.list(c.user) } })));
}
module.exports = { mountDeviceRoutes };
