'use strict';
const { wrap } = require('./adapter');
const { requireAuth } = require('../middleware/auth');

function createVoiceHandlers({ voice, hub, rooms }) {
  return {
    webhook: async (c) => {
      const claims = voice.verifyWebhook(c.headers && c.headers.authorization, c.rawBody);
      if (!claims) throw Object.assign(new Error('Invalid LiveKit webhook signature'), { status: 401, code: 'invalid_webhook_signature' });
      const event = c.body;
      if (!event || typeof event.event !== 'string' || !event.room || !event.room.name) throw Object.assign(new Error('Invalid LiveKit webhook payload'), { status: 400, code: 'invalid_webhook' });
      if (hub && typeof hub.handleVoiceWebhook === 'function') await hub.handleVoiceWebhook(event);
      return { body: { accepted: true } };
    },
    clientLog: async (c) => {
      console.log('[voice-client] ' + c.user.public_id + ' ' + JSON.stringify(c.body || {}).slice(0, 600));
      return { body: { success: true } };
    },
    join: async (c) => {
      const room = await rooms.load(c.params.id);
      if (!hub.isPresent(room.public_id, c.user.id)) throw Object.assign(new Error('Join the room first'), { status: 409, code: 'not_in_room' });
      const seat = await hub.seatHolder(room, c.user.public_id);
      const globallyMuted = !!(c.user.muted_until && new Date(c.user.muted_until).getTime() > Date.now());
      return { headers: { 'Cache-Control': 'no-store' }, body: { voice: voice.useLivekit()
        ? voice.joinInfo({ publicRoomId: room.public_id, user: c.user, canPublish: !!(seat && !seat.muted && !globallyMuted) })
        : voice.meshInfo({ user: c.user, canPublish: !!(seat && !seat.muted && !globallyMuted) }) } };
    }
  };
}
function mountVoiceRoutes(app, deps, authService, { expressLimit, createLimiter }) {
  const h = createVoiceHandlers(deps);
  const lim = expressLimit(createLimiter({ windowMs: 60000, max: 30 }), (req) => String(req.user.id));
  app.post('/api/webhooks/livekit', wrap(h.webhook));
  const logLim = expressLimit(createLimiter({ windowMs: 60000, max: 40 }), (req) => String(req.user.id));
  app.post('/api/voice/client-log', requireAuth(authService), logLim, wrap(h.clientLog));
  app.post('/api/rooms/:id/voice', requireAuth(authService), lim, wrap(h.join));
}
module.exports = { createVoiceHandlers, mountVoiceRoutes };
