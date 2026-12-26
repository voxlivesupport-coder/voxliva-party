'use strict';
// Attaches Socket.IO (authenticated handshake, optional Redis adapter) to the HTTP server.
function attach({ server, config, services }) {
  const { Server } = require('socket.io');
  const io = new Server(server, {
    cors: { origin: config.corsOrigins.length ? config.corsOrigins : false, credentials: false },
    maxHttpBufferSize: 64 * 1024,
    pingInterval: 10000, pingTimeout: 10000
  });
  if (config.redisUrl) {
    try {
      const { createAdapter } = require('@socket.io/redis-adapter'); const Redis = require('ioredis');
      const pub = new Redis(config.redisUrl, { retryStrategy: (n) => Math.min(5000, n * 250), maxRetriesPerRequest: 2 }); const sub = pub.duplicate();
      const onRedisError = (label) => (e) => console.error(`[sockets] Redis ${label} error (continuing with local delivery while reconnecting):`, e.message);
      pub.on('error', onRedisError('publisher')); sub.on('error', onRedisError('subscriber'));
      pub.on('ready', () => console.log('[sockets] Redis publisher ready')); sub.on('ready', () => console.log('[sockets] Redis subscriber ready'));
      io.adapter(createAdapter(pub, sub));
      io.__voxlivaRedisClients = [pub, sub];
    } catch (e) { console.error('[sockets] Redis adapter unavailable:', e.message); if (config.requireRedis) throw new Error('REQUIRE_REDIS=true but the Socket.IO Redis adapter could not start: ' + e.message); }
  }
  // Auth: token is verified server-side on every handshake; identity is never taken from client-sent ids.
  io.use(async (socket, next) => {
    try {
      const token = (socket.handshake.auth && socket.handshake.auth.token) || '';
      const { user, sessionId } = await services.authService.authenticate(token);
      socket.data = { user, sessionId, token, roomId: null };
      next();
    } catch (_) { next(new Error('unauthorized')); }
  });
  services.hub.bind(io);
  io.on('vox:moderation', (msg) => services.hub.applyRemote(msg).catch((e) => console.error('[sockets] remote moderation failed:', e.message)));
  if (services.tp) services.tp.setEmitter((evt, payload) => io.to('tp').emit(evt, payload));
  if (services.fruitWheel) services.fruitWheel.setEmitter((evt, payload) => io.to('fruitwheel').emit(evt, payload));
  if (services.dm) services.dm.setEmitter((userId, evt, payload) => io.to('u:' + userId).emit(evt, payload));
  io.on('connection', (s) => {
    s.join('u:' + s.data.user.id); // personal channel (all devices of this user)
    services.hub.onConnection(s);
    s.on('profile:watch', (p) => {
      for (const r of s.rooms) if (r.startsWith('pf:')) s.leave(r);
      const id = p && String(p.userId || '');
      if (/^\d{1,12}$/.test(id)) s.join('pf:' + id);
    });
    s.on('tp:subscribe', () => s.join('tp'));
    s.on('tp:unsubscribe', () => s.leave('tp'));
    s.on('fruitwheel:subscribe', (_payload, ack) => { s.join('fruitwheel'); if (typeof ack === 'function') ack({ ok: true }); });
    s.on('fruitwheel:unsubscribe', (_payload, ack) => { s.leave('fruitwheel'); if (typeof ack === 'function') ack({ ok: true }); });
  });
  const t = setInterval(() => services.hub.revalidateAll().catch(() => {}), 60000); t.unref();
  return io;
}
module.exports = { attach };
