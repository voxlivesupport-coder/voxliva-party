'use strict';
// Central configuration. All secrets come from environment variables only.
try {
  const fs = require('fs');
  const path = require('path');
  const envFile = fs.existsSync(path.resolve('.env')) ? '.env' : (fs.existsSync(path.resolve('.env.local')) ? '.env.local' : '.env');
  require('dotenv').config({ path: envFile });
} catch (_) { /* dotenv optional at runtime */ }

const env = process.env;
const num = (v, d) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d);
const bool = (v, d) => (v === undefined || v === '' ? d : ['1', 'true', 'yes'].includes(String(v).toLowerCase()));
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
const databaseUrl = env.DATABASE_URL || '';
function inferDatabaseSsl(url) {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return !['localhost', '127.0.0.1', '::1'].includes(host);
  } catch (_) {
    // Fail closed for malformed URLs; pg will report the URL error on connection.
    return false;
  }
}

const config = {
  env: env.NODE_ENV || 'development',
  isProd: (env.NODE_ENV || 'development') === 'production',
  port: num(env.PORT, 3000),
  publicOrigin: env.PUBLIC_ORIGIN || '',
  corsOrigins: list(env.CORS_ORIGINS),
  databaseUrl,
  // Neon and other hosted PostgreSQL providers require TLS. Explicit DATABASE_SSL=true|false wins;
  // when omitted, enable TLS automatically for non-local database hosts.
  databaseSsl: bool(env.DATABASE_SSL, inferDatabaseSsl(databaseUrl)),
  redisUrl: env.REDIS_URL || '',
  // REQUIRE_REDIS=true is mandatory for any deployment with more than one app instance: startup fails if Redis is missing/unreachable instead of silently using per-process state.
  requireRedis: env.REQUIRE_REDIS === 'true',
  redisConnectTimeoutMs: num(env.REDIS_CONNECT_TIMEOUT_MS, 5000), redisCommandTimeoutMs: num(env.REDIS_COMMAND_TIMEOUT_MS, 1000),
  // What a limiter does when Redis is down: 'closed' (503, default) or 'open' (allow). Auth/PIN/money limiters are ALWAYS closed.
  rateLimitFailMode: env.RATE_LIMIT_FAIL_MODE === 'open' ? 'open' : 'closed',
  // PostgreSQL pool. Every authenticated request uses 2 queries, so raise DB_POOL_MAX when the database allows it (Neon pooled endpoints: up to ~50).
  dbPoolMax: Math.min(Math.max(num(env.DB_POOL_MAX, 10), 2), 100),
  dbConnectTimeoutMs: num(env.DB_CONNECT_TIMEOUT_MS, 10000),      // fail fast with a clear error instead of hanging when the pool is exhausted / DB unreachable
  dbStatementTimeoutMs: num(env.DB_STATEMENT_TIMEOUT_MS, 30000),  // a runaway query cannot hold a connection (and a row lock) forever
  dbIdleTxTimeoutMs: num(env.DB_IDLE_TX_TIMEOUT_MS, 60000),       // a crashed handler that left a transaction open releases its locks
  roomReconnectGraceMs: Math.min(60000, Math.max(5000, num(env.ROOM_RECONNECT_GRACE_MS, 25000))),
  jwtSecret: env.JWT_SECRET || '',
  accessTtl: num(env.ACCESS_TOKEN_TTL_SECONDS, 900),
  refreshTtlDays: num(env.REFRESH_TOKEN_TTL_DAYS, 30),
  // The app UI signs in with Google only. Name-only accounts get the signup Diamonds for any made-up device id, so they are OFF in production unless enabled explicitly.
  allowDeviceAccounts: bool(env.AUTH_ALLOW_DEVICE_ACCOUNTS, (env.NODE_ENV || 'development') !== 'production'),
  registerMaxPerWindow: num(env.AUTH_REGISTER_MAX_PER_HOUR, 30),
  registerWindowMs: num(env.AUTH_REGISTER_WINDOW_MS, 60 * 60 * 1000),
  otpTtl: num(env.OTP_TTL_SECONDS, 300),
  otpMaxAttempts: num(env.OTP_MAX_ATTEMPTS, 5),
  firebaseJson: env.FIREBASE_SERVICE_ACCOUNT_JSON || '',
  firebaseBase64: env.FIREBASE_SERVICE_ACCOUNT_BASE64 || '',
  firebaseProjectId: env.FIREBASE_PROJECT_ID || '',
  firebaseClientEmail: env.FIREBASE_CLIENT_EMAIL || '',
  firebasePrivateKey: (env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
  googleCredentialsPath: env.GOOGLE_APPLICATION_CREDENTIALS || '',
  firebaseWeb: { apiKey: env.FIREBASE_WEB_API_KEY || '', authDomain: env.FIREBASE_WEB_AUTH_DOMAIN || '', projectId: env.FIREBASE_WEB_PROJECT_ID || env.FIREBASE_PROJECT_ID || '', storageBucket: env.FIREBASE_WEB_STORAGE_BUCKET || '', messagingSenderId: env.FIREBASE_WEB_MESSAGING_SENDER_ID || '', appId: env.FIREBASE_WEB_APP_ID || '' },
  smsProvider: (env.SMS_PROVIDER || '').toLowerCase(), // 'termux' | 'http' | ''
  smsGatewayUrl: env.SMS_GATEWAY_URL || '',
  smsGatewayToken: env.SMS_GATEWAY_TOKEN || '',
  voice: {
    provider: env.VOICE_PROVIDER || 'livekit',
    livekitUrl: env.LIVEKIT_URL || '',
    livekitKey: env.LIVEKIT_API_KEY || '',
    livekitSecret: env.LIVEKIT_API_SECRET || '',
    stunUrls: list(env.STUN_URLS),
    meshMaxSpeakers: num(env.MESH_MAX_SPEAKERS, 6),
    meshMaxPeers: num(env.MESH_MAX_PEERS, 20),
    turnUrls: list(env.TURN_URLS),
    turnUsername: env.TURN_USERNAME || '',
    turnCredential: env.TURN_CREDENTIAL || '',
    turnSecret: env.TURN_SHARED_SECRET || '',
    tokenTtlSeconds: num(env.VOICE_TOKEN_TTL_SECONDS, 300)
  },
  storage: {
    driver: env.STORAGE_DRIVER || 'local',
    dir: env.UPLOAD_DIR || './storage/uploads',
    maxBytes: num(env.UPLOAD_MAX_BYTES, 8 * 1024 * 1024)
  },
  // Manual UPI recharge (no payment-provider integration; a finance reviewer verifies each UTR by hand). The diamonds-per-rupee rate is a BUSINESS rule the owner
  // has not defined in code: leave RECHARGE_DIAMONDS_PER_INR unset (0) and the reviewer enters the diamonds on each approval.
  // Admin step-up (TOTP). REQUIRE_ADMIN_TOTP=true makes money/privilege actions demand a fresh authenticator code; TOTP_ENC_KEY (64 hex) encrypts seeds at rest.
  requireAdminTotp: env.REQUIRE_ADMIN_TOTP === 'true', totpEncKey: env.TOTP_ENC_KEY || '',
  recharge: {
    minInr: num(env.RECHARGE_MIN_INR, 1), maxInr: num(env.RECHARGE_MAX_INR, 100000), maxPending: num(env.RECHARGE_MAX_PENDING, 3),
    requireProof: env.RECHARGE_REQUIRE_PROOF !== 'false', diamondsPerInr: num(env.RECHARGE_DIAMONDS_PER_INR, 0), maxDiamonds: num(env.RECHARGE_MAX_DIAMONDS, 1e10),
    proofDir: env.RECHARGE_PROOF_DIR || './storage/proofs', proofMaxBytes: num(env.RECHARGE_PROOF_MAX_BYTES, 5 * 1024 * 1024)
  },
  // Diamonds credited to every NEW account the moment its ID is created (first account of a device / e-mail / phone only).
  signupDiamonds: Math.max(0, num(env.SIGNUP_DIAMONDS, 500000)),   // 500,000 Diamonds, ONLY for a person's first account (see signup_bonus_claims); the old 50,000,000 default is removed
  racingDailyCap: num(env.RACING_DAILY_CAP, 50),
  rankingTzOffsetMinutes: num(env.RANKING_TZ_OFFSET_MINUTES, 0),
  adminPublicIds: list(env.ADMIN_PUBLIC_IDS),
  // Customer service = a normal account whose public ID is set here; users chat with it through private messages.
  supportPublicId: env.SUPPORT_PUBLIC_ID || ''
};

// Returns problems; the server refuses to start when `fatal` is non-empty.
config.validate = function validate() {
  const fatal = [];
  const warn = [];
  if (!config.databaseUrl) fatal.push('DATABASE_URL is required');
  { const path = require('path'); const up = path.resolve(config.storage.dir), pr = path.resolve(config.recharge.proofDir);
    if (pr === up || pr.startsWith(up + path.sep)) fatal.push('RECHARGE_PROOF_DIR must NOT be inside UPLOAD_DIR (payment proofs must never be publicly served)'); }
  if (!config.jwtSecret || config.jwtSecret.length < 32) fatal.push('JWT_SECRET must be set (>= 32 chars)');
  if (config.isProd && config.corsOrigins.includes('*')) fatal.push('CORS_ORIGINS must not be * in production');
  if (config.requireAdminTotp && !/^[0-9a-fA-F]{64}$/.test(config.totpEncKey)) fatal.push('REQUIRE_ADMIN_TOTP=true needs TOTP_ENC_KEY (64 hex chars)');
  if (config.requireRedis && !config.redisUrl) fatal.push('REQUIRE_REDIS=true but REDIS_URL is not set');
  if (!config.redisUrl) warn.push('REDIS_URL not set: single-instance mode (per-process rate limits, no cross-instance Socket.IO/presence). NEVER run more than one instance like this.');
  const firebaseAdminConfigured = !!(config.firebaseJson || config.firebaseBase64 || config.googleCredentialsPath || (config.firebaseClientEmail && config.firebasePrivateKey));
  if (!firebaseAdminConfigured) warn.push('Firebase not configured: Firebase login disabled');
  if (firebaseAdminConfigured && (!config.firebaseProjectId || !config.firebaseWeb.apiKey || !config.firebaseWeb.projectId)) warn.push('Firebase project/web config incomplete: Google sign-in endpoint remains disabled until project IDs and web config match');
  if (!['termux', 'http'].includes(config.smsProvider)) warn.push('SMS provider not configured (SMS_PROVIDER=termux|http): OTP login disabled');
  if (config.smsProvider === 'http' && !config.smsGatewayUrl) fatal.push('SMS_GATEWAY_URL is required when SMS_PROVIDER=http');
  if (!config.voice.livekitUrl || !config.voice.livekitKey || !config.voice.livekitSecret) {
    warn.push('LiveKit not configured: using the built-in WebRTC mesh voice (STUN' + (config.voice.turnUrls.length ? ' + TURN' : ' only; set TURN_URLS for users behind strict NAT') + ')');
  }
  return { fatal, warn };
};

module.exports = config;
