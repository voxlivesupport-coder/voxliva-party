'use strict';
const { wrap } = require('./adapter');
const { requireAuth } = require('../middleware/auth');
const { FRAMES } = require('../games/gameService');

function createGameHandlers({ game, tp }) {
  return {
    tpState: async (c) => ({ body: await tp.view(c.user.id) }),
    tpBet: async (c) => ({ body: await tp.bet(c.user.id, String(c.body.side || ''), Number(c.body.amount), c.body.idempotencyKey) }),
    redPacket: async (c) => ({ body: await game.claimRedPacket(c.user.id) }),
    race: async (c) => ({ body: await game.playRace(c.user.id, c.body.idempotencyKey) }),
    frames: async (c) => { const owned = await game.listFrames(c.user.id); const catalog = await game.frameCatalog(); const have = new Set(catalog.map((x) => x.id)); return { body: { catalog, owned, ownedArt: await game.frameArt(owned.map((o) => o.frameId).filter((id) => !have.has(id))) } }; },
    activeFrames: async () => ({ body: { frames: await game.activeFrames() } }),
    buyFrame: async (c) => ({ body: await game.buyFrame(c.user.id, c.params.id, c.body.idempotencyKey) }),
    equipFrame: async (c) => ({ body: await game.equipFrame(c.user.id, c.body.frameId === null || c.body.frameId === undefined ? null : String(c.body.frameId)) }),
    luckyHistory: async (c) => ({ body: { bags: await game.luckyBagHistory(Number(c.params.roomId) || 0, c.query.limit) } })
  };
}
function mountGameRoutes(app, deps, authService, { expressLimit, createLimiter }) {
  const h = createGameHandlers(deps); const auth = requireAuth(authService);
  const lim = expressLimit(createLimiter({ windowMs: 10000, max: 10 }), (req) => String(req.user.id));
  // Chip-tapping games (Teen Patti / Greedy Baby): each tap is one bet request, so they need their own, higher limit.
  // Before, they shared the 10-per-10s limiter above, so fast betting got 429 and the bet was rolled back in the game.
  const betLim = expressLimit(createLimiter({ windowMs: 10000, max: 60 }), (req) => String(req.user.id));
  app.post('/api/games/red-packet', auth, lim, wrap(h.redPacket));
  app.post('/api/games/race', auth, lim, wrap(h.race));
  app.get('/api/games/teenpatti', auth, wrap(h.tpState));
  app.post('/api/games/teenpatti/bet', auth, betLim, wrap(h.tpBet));
  app.get('/api/store/frames', auth, wrap(h.frames));
  app.get('/api/store/frames/active', auth, wrap(h.activeFrames));
  app.post('/api/store/frames/equip', auth, lim, wrap(h.equipFrame));
  app.post('/api/store/frames/:id/buy', auth, lim, wrap(h.buyFrame));
}
module.exports = { createGameHandlers, mountGameRoutes };
