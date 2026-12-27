'use strict';
const { wrap } = require('./adapter');
const { requireAuth } = require('../middleware/auth');

function mountFruitWheelRoutes(app, { fruitWheel }, authService, { expressLimit, createLimiter }) {
  const auth = requireAuth(authService);
  const lim = expressLimit(createLimiter({ windowMs: 10000, max: 12 }), (req) => String(req.user.id));
  // Betting has its own, higher limit: fast tapping must never be rejected as spam.
  const betLim = expressLimit(createLimiter({ windowMs: 10000, max: 150 }), (req) => String(req.user.id));
  app.get('/api/games/fruitwheel', auth, wrap(async (c) => ({ body: await fruitWheel.view(c.user.id) })));
  app.post('/api/games/fruitwheel/bet', auth, betLim, wrap(async (c) => ({ body: Array.isArray(c.body.bets)
    ? await fruitWheel.betMany(c.user.id, c.body.bets, c.body.roundId)
    : await fruitWheel.bet(c.user.id, c.body.food, Number(c.body.chip), c.body.idempotencyKey) })));
  app.post('/api/games/fruitwheel/leave', auth, lim, wrap(async (c) => ({ body: await fruitWheel.leave(c.user.id, c.body.idempotencyKey, c.body.roundId) })));
  app.post('/api/games/fruitwheel/undo', auth, lim, wrap(async (c) => ({ body: await fruitWheel.undo(c.user.id, c.body.idempotencyKey, c.body.roundId) })));
  app.get('/api/games/fruitwheel/leaderboard', auth, wrap(async (c) => ({ body: await fruitWheel.leaderboard(c.user.id, c.query.period) })));
  app.get('/api/games/fruitwheel/records', auth, wrap(async (c) => ({ body: await fruitWheel.records(c.user.id, c.query.scope) })));
}
module.exports = { mountFruitWheelRoutes };
