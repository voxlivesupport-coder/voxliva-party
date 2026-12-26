'use strict';
const { wrap } = require('./adapter');
const { requireAuth } = require('../middleware/auth');

function mountSlot777Routes(app, { slot777 }, authService, { expressLimit, createLimiter }) {
  const auth = requireAuth(authService);
  const lim = expressLimit(createLimiter({ windowMs: 10000, max: 20 }), (req) => String(req.user.id));
  app.get('/api/games/slot777', auth, wrap(async (c) => ({ body: await slot777.view(c.user.id) })));
  app.post('/api/games/slot777/spin', auth, lim, wrap(async (c) => ({ body: await slot777.spin(c.user.id, Number(c.body.lineBet), c.body.idempotencyKey) })));
  app.get('/api/games/slot777/leaderboard', auth, wrap(async (c) => ({ body: await slot777.leaderboard(c.user.id, c.query.period) })));
  app.get('/api/games/slot777/records', auth, wrap(async (c) => ({ body: await slot777.records(c.user.id) })));
}
module.exports = { mountSlot777Routes };
