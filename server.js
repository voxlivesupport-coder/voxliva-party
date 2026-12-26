'use strict';
// VoxLiva entry point.
const http = require('http');
const config = require('./server/config');

async function main() {
  const { fatal, warn } = config.validate();
  warn.forEach((w) => console.warn('[config] WARN:', w));
  if (fatal.length) { fatal.forEach((f) => console.error('[config] FATAL:', f)); process.exit(1); }

  const db = require('./server/db');
  // Bring the schema up to date BEFORE accepting traffic. A database that is missing migration 005 (birthday/gender) breaks
  // "Create ID"; one missing 009 (owner top seat, seat 8) breaks "Create Room". Applied migrations are recorded and never re-run.
  // Set AUTO_MIGRATE=false to disable. A migration failure is fatal: the server must not accept traffic on an unknown schema.
  if (process.env.AUTO_MIGRATE !== 'false') {
    try {
      const applied = await require('./scripts/migrate').migrate(db.getPool());
      console.log(applied.length ? '[migrate] applied: ' + applied.join(', ') : '[migrate] database schema is up to date');
    } catch (e) { console.error('[migrate] FAILED — refusing to start with an unknown schema state:', e.message); throw e; }
  }
  let shuttingDown = false;
  // Redis (shared rate limits, game-engine leader lease, Socket.IO adapter). REQUIRE_REDIS=true => unreachable Redis is a startup failure (no silent per-process fallback).
  const { createRedisClient, waitReady } = require('./server/infra/redis');
  const redis = createRedisClient(config);
  if (redis) {
    try { await waitReady(redis, 8000); }
    catch (e) { if (config.requireRedis) throw new Error('REQUIRE_REDIS=true and ' + e.message); console.warn('[redis] not reachable at startup, continuing WITHOUT shared state until it is (' + e.message + ')'); }
  }
  const { createApp } = require('./server/app');
  const { app, services } = createApp({ config, isShuttingDown: () => shuttingDown, redis });

  const server = http.createServer(app);
  const io = require('./server/sockets').attach({ server, config, services });
  server.listen(config.port, () => console.log(`[voxliva] listening on :${config.port} (${config.env})`));
  // Expired temporary profile frames are removed server-side even when nobody opens the owner's profile.
  const expireFrames = () => db.getPool().query(`DELETE FROM user_frames WHERE expires_at <= now()`).then(() => db.getPool().query(`UPDATE users SET equipped_frame=NULL WHERE equipped_frame IS NOT NULL AND NOT EXISTS (SELECT 1 FROM user_frames f WHERE f.user_id=users.id AND f.frame_id=users.equipped_frame AND f.expires_at>now())`)).catch((e) => console.error('[frames] expiry cleanup failed:', e.message));
  expireFrames(); const frameExpiryTimer = setInterval(expireFrames, 10000); if (frameExpiryTimer.unref) frameExpiryTimer.unref();
  // Game round engines must run on exactly ONE instance. With Redis, a leader lease decides which one (automatic failover; the new leader resumes from the persisted
  // round state). Without Redis (single-instance mode) the engines simply start. TEENPATTI_ENABLED=false still disables them on an instance.
  const engines = {
    start: () => { services.tp.start().catch((e) => console.error('[teenpatti] start failed:', e.message)); services.fruitWheel.start().catch((e) => console.error('[fruitwheel] start failed:', e.message)); },
    stop: () => { try { services.tp.stop(); services.fruitWheel.stop(); } catch (_) {} }
  };
  let leader = null;
  if (process.env.TEENPATTI_ENABLED !== 'false') {
    if (redis) {
      leader = require('./server/infra/redisLock').createLocks({ redis }).createLeader({ name: 'game-engines', ttlMs: 15000,
        onElected: (l) => { console.log('[leader] this instance runs the game engines (fence ' + l.fence + ')'); engines.start(); },
        onLost: () => { console.warn('[leader] game-engine leadership released/lost: stopping engines here'); engines.stop(); } });
      leader.start();
    } else engines.start();
  }

  const stop = (sig) => {
    if (shuttingDown) return; shuttingDown = true;
    console.log(`[voxliva] ${sig} received, shutting down`);
    try { engines.stop(); if (leader) leader.stop().catch(() => {}); clearInterval(frameExpiryTimer); } catch (_) {}
    const t = setTimeout(() => process.exit(1), 15000); t.unref();
    // Socket.IO close stops the HTTP listener and disconnects live sockets before the pool is closed.
    const finish = async () => {
      try {
        if (io && io.__voxlivaRedisClients) await Promise.all(io.__voxlivaRedisClients.map((c) => c.quit().catch(() => {})));
        if (redis) await redis.quit().catch(() => {});
        await db.close();
        clearTimeout(t);
        process.exit(0);
      } catch (e) { console.error('[shutdown] cleanup failed:', e.message); process.exit(1); }
    };
    if (io && typeof io.close === 'function') io.close(() => { finish(); });
    else server.close(() => { finish(); });
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e && e.message));
}
main().catch((e) => { console.error('[voxliva] startup failed:', e.message); process.exit(1); });
