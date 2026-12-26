'use strict';
// Single place that creates Redis clients. ioredis is required lazily so a single-instance dev box without it still starts.
// Production multi-instance deployments set REQUIRE_REDIS=true: then a missing/unreachable Redis is a startup failure, never a silent in-memory fallback.
function redact(url) { try { const u = new URL(url); if (u.password) u.password = '***'; if (u.username) u.username = '***'; return u.toString(); } catch (_) { return '(invalid REDIS_URL)'; } }

function createRedisClient(config, { Redis = null, log = console } = {}) {
  if (!config.redisUrl) return null;
  const R = Redis || require('ioredis');
  const client = new R(config.redisUrl, {
    connectTimeout: config.redisConnectTimeoutMs || 5000,
    commandTimeout: config.redisCommandTimeoutMs || 1000,   // every command is bounded: a hung Redis never hangs a request
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,                              // while disconnected, commands fail fast (callers apply their fail mode) instead of queueing unbounded
    retryStrategy: (n) => Math.min(5000, 200 * 2 ** Math.min(n, 5)),   // exponential backoff, capped at 5 s; reconnects forever
    reconnectOnError: (err) => /READONLY/.test(err.message)
  });
  let lastLog = 0;
  client.on('error', (e) => { const t = Date.now(); if (t - lastLog > 10000) { lastLog = t; log.error('[redis] error (will keep retrying):', String(e && e.message).replace(config.redisUrl, redact(config.redisUrl))); } });
  client.on('ready', () => log.log('[redis] ready ' + redact(config.redisUrl)));
  return client;
}
// Startup gate: resolves when PING works within timeoutMs, otherwise rejects (caller decides: fatal when REQUIRE_REDIS).
async function waitReady(client, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs; let last;
  while (Date.now() < end) { try { if ((await client.ping()) === 'PONG') return true; } catch (e) { last = e; } await new Promise((r) => setTimeout(r, 250)); }
  throw new Error('Redis not reachable within ' + timeoutMs + 'ms' + (last ? ': ' + last.message : ''));
}
module.exports = { createRedisClient, waitReady, redact };
