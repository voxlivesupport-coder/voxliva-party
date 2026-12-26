'use strict';
const { wrap } = require('./adapter');
const { requireAuth, requirePermission } = require('../middleware/auth');
const { stepUpGuard } = require('../stepup/registry');

const giftDto = (g) => {
  const o = { id: g.id, name: g.name, category: g.category, diamondCost: Number(g.diamond_cost), beanReward: Number(g.bean_reward) };
  if (g.is_custom && g.media_kind === 'svga') Object.assign(o, { custom: true, mediaKind: 'svga', description: g.description || '', svgaUrl: g.svg_url || null, thumbnailUrl: g.thumbnail_url || null, durationMs: g.duration_ms == null ? null : Number(g.duration_ms) });
  else if (g.is_custom && g.media_kind === 'svg') Object.assign(o, { custom: true, mediaKind: 'svg', description: g.description || '', svgUrl: g.svg_url || null, thumbnailUrl: g.svg_url || null, durationMs: g.duration_ms == null ? null : Number(g.duration_ms) });
  else if (g.is_custom) Object.assign(o, { custom: true, description: g.description || '', videoUrl: g.video_url || null, thumbnailUrl: g.thumbnail_url || null, durationMs: g.duration_ms == null ? null : Number(g.duration_ms) });
  return o;
};
const ledgerDto = (l) => ({ id: String(l.id), currency: l.currency, delta: Number(l.delta), balanceAfter: Number(l.balance_after), kind: l.kind, at: l.created_at });
const giftTxDto = (g) => ({ id: String(g.id), giftId: g.gift_id, quantity: g.quantity, diamonds: Number(g.diamonds_spent), beans: Number(g.beans_awarded), status: g.status, at: g.created_at, sender: g.sender, receiver: g.receiver });

function createWalletHandlers({ wallet, findUserByPublicId }) {
  return {
    balance: async (c) => { const st = await wallet.getStats(c.user.id); return { body: { balance: await wallet.getBalance(c.user.id), stats: { gifted: Number(st.gifted) || 0, received: Number(st.received) || 0 } } }; },
    ledger: async (c) => ({ body: { entries: (await wallet.history(c.user.id, c.query)).map(ledgerDto) } }),
    exchange: async (c) => ({ body: await wallet.exchangeBeans(c.user.id, c.body.beans, c.body.idempotencyKey) }),
    checkin: async (c) => ({ body: await wallet.checkinState(c.user.id) }),
    claimCheckin: async (c) => ({ body: await wallet.dailyCheckin(c.user.id) }),
    gifts: async () => ({ body: { gifts: (await wallet.listGifts()).map(giftDto) } }),
    giftHistory: async (c) => ({ body: { gifts: (await wallet.giftHistory(c.user.id, { direction: c.query.direction, limit: c.query.limit })).map(giftTxDto) } }),
    adminAdjust: async (c) => {
      const target = await findUserByPublicId(String(c.body.userId || ''));
      if (!target) throw Object.assign(new Error('User not found'), { status: 404, code: 'not_found' });
      return { body: await wallet.adminAdjust({ adminId: c.user.id, userId: target.id, currency: c.body.currency, delta: c.body.delta, reason: c.body.reason, idempotencyKey: c.body.idempotencyKey }) };
    }
  };
}
function mountWalletRoutes(app, deps, authService, { expressLimit, createLimiter }) {
  const h = createWalletHandlers(deps); const auth = requireAuth(authService);
  const money = expressLimit(createLimiter({ windowMs: 60000, max: 30 }), (req) => (req.user ? 'u' + req.user.id : req.ip));
  app.get('/api/wallet', auth, wrap(h.balance));
  app.get('/api/wallet/ledger', auth, wrap(h.ledger));
  app.post('/api/wallet/exchange', auth, money, wrap(h.exchange));
  app.get('/api/checkin', auth, wrap(h.checkin));
  app.post('/api/checkin', auth, money, wrap(h.claimCheckin));
  app.get('/api/gifts', auth, wrap(h.gifts));
  app.get('/api/gifts/history', auth, wrap(h.giftHistory));
  app.post('/api/admin/wallet/adjust', auth, requirePermission('wallet.adjust'), stepUpGuard, money, wrap(h.adminAdjust));
}
module.exports = { createWalletHandlers, mountWalletRoutes, giftDto };
