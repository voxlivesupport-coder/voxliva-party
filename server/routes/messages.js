'use strict';
const { wrap } = require('./adapter');
const { requireAuth } = require('../middleware/auth');

function createMessageHandlers({ dm }) {
  return {
    list: async (c) => ({ body: await dm.conversations(c.user, c.query) }),
    unread: async (c) => ({ body: await dm.unreadTotal(c.user) }),
    thread: async (c) => ({ body: await dm.thread(c.user, c.params.id, c.query) }),
    sendMedia: async (c) => ({ status: 201, body: await dm.sendMedia(c.user, c.params.id, { kind: c.query && c.query.kind, buffer: c.body, durationMs: c.query && c.query.durationMs }) }),
    send: async (c) => ({ status: 201, body: await dm.send(c.user, c.params.id, c.body && c.body.body) }),
    clear: async (c) => ({ body: await dm.clear(c.user, c.params.id) }),
    read: async (c) => ({ body: await dm.markRead(c.user, c.params.id) })
  };
}
function mountMessageRoutes(app, deps, authService, { expressLimit, createLimiter, express }) {
  const h = createMessageHandlers(deps); const auth = requireAuth(authService);
  const sendLimit = expressLimit(createLimiter({ windowMs: 10000, max: 12 }), (req) => String(req.user.id));
  app.get('/api/messages', auth, wrap(h.list));
  app.get('/api/messages/unread', auth, wrap(h.unread));
  app.get('/api/messages/:id', auth, wrap(h.thread));
  app.post('/api/messages/:id', auth, sendLimit, wrap(h.send));
  app.post('/api/messages/:id/read', auth, wrap(h.read));
  app.post('/api/messages/:id/clear', auth, sendLimit, wrap(h.clear));
  // Attachments: raw bytes (image/* or audio/*), kind=image|voice in the query. The real file signature is checked in photoService.
  const mediaType = (req) => { const t = String((req.headers && req.headers['content-type']) || '').toLowerCase(); return t.startsWith('image/') || t.startsWith('audio/') || t.startsWith('video/webm') || t.startsWith('application/octet-stream'); };
  const mediaLimit = expressLimit(createLimiter({ windowMs: 60000, max: 12 }), (req) => 'dmm' + req.user.id);
  if (express && typeof express.raw === 'function') app.post('/api/messages/:id/media', auth, mediaLimit, express.raw({ type: mediaType, limit: '6mb' }), wrap(h.sendMedia));
}
module.exports = { createMessageHandlers, mountMessageRoutes };
