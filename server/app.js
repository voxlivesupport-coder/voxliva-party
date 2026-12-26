'use strict';
// Builds the Express app and wires services. Requires express/pg at runtime (not available in the build sandbox).
const path = require('path');

function createApp({ config, isShuttingDown = () => false , redis = null}) {
  const express = require('express');
  const db = require('./db');
  const { createLimiter, expressLimit } = require('./middleware/rateLimit');
  const { createAuthService } = require('./auth/authService');
  const { createSmsSender } = require('./auth/sms');
  const { createFirebaseVerifier } = require('./auth/firebase');
  const pgStore = require('./auth/pgStore');
  const pgProfileStore = require('./auth/pgProfileStore');
  const { createProfileService } = require('./services/profileService');
  const { createPhotoService } = require('./services/photoService');
  const { mountAuthRoutes } = require('./routes/auth');
  const { mountUserRoutes } = require('./routes/users');
  const { createRoomService } = require('./services/roomService');
  const pgRoomStore = require('./rooms/pgRoomStore');
  const { createHub } = require('./sockets/hub');
  const { mountRoomRoutes } = require('./routes/rooms');
  const { createWalletService } = require('./services/walletService');
  const pgWalletStore = require('./wallet/pgWalletStore');
  const { mountWalletRoutes } = require('./routes/wallet');
  const { createVoiceService } = require('./voice/voiceService');
  const { mountVoiceRoutes } = require('./routes/voice');
  const { createGameService } = require('./games/gameService');
  const { mountGameRoutes } = require('./routes/games');
  const { createTeenPatti } = require('./games/teenPatti');
  const { createFruitWheel } = require('./games/fruitWheel');
  const { mountFruitWheelRoutes } = require('./routes/fruitWheel');
  const { createSlot777 } = require('./games/slot777');
  const { mountSlot777Routes } = require('./routes/slot777');
  const { createDmService } = require('./services/dmService');
  const pgDmStore = require('./messages/pgDmStore');
  const { mountMessageRoutes } = require('./routes/messages');
  const { createRankingService } = require('./services/rankingService');
  const pgRankingStore = require('./rankings/pgRankingStore');
  const { mountRankingRoutes } = require('./routes/rankings');
  const { mountAdminRoutes } = require('./routes/admin');
  const { mountCustomGiftRoutes } = require('./routes/customGifts');
  const { mountSvgAssetRoutes } = require('./routes/svgAssets');
  const { mountVehicleRoutes } = require('./routes/vehicles');

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers + CORS allowlist (never wildcard with credentials).
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'microphone=(self), camera=()',
      // Baseline CSP. The UI is one big inline-script page, so script-src cannot be locked down without a rewrite; these directives block the
      // remaining injection routes (plugins, <base> hijack, form posts to other sites, framing by other origins) and break nothing.
      'Content-Security-Policy': "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
      ...(config.isProd ? { 'Strict-Transport-Security': 'max-age=15552000; includeSubDomains' } : {})
    });
    const origin = req.headers.origin;
    if (origin && config.corsOrigins.includes(origin)) {
      res.set({ 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS', 'Access-Control-Max-Age': '600' });
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use(express.json({ type: ['application/json', 'application/webhook+json'], limit: '100kb', verify: (req, _res, buf) => { req.rawBody = Buffer.from(buf); } }));

  // Firebase web config is public app metadata, but supplied per deployment by the server.
  // Never bake environment-specific Firebase project settings into the generated HTML.
  app.get('/api/config/firebase', (_req, res) => {
    const f = config.firebaseWeb || {};
    const ready = !!(firebase && f.apiKey && f.authDomain && f.projectId && f.appId && config.firebaseProjectId && f.projectId === config.firebaseProjectId);
    res.set('Cache-Control', 'no-store').json({ enabled: ready, config: ready ? f : null });
  });

  app.get('/health', async (_req, res) => {
    let database = 'ok';
    try { await db.getPool().query('SELECT 1'); } catch (_) { database = 'down'; }
    res.status(database === 'ok' ? 200 : 503).json({ status: database === 'ok' ? 'ok' : 'degraded', database, uptime: process.uptime() });
  });
  app.get('/ready', async (_req, res) => {
    if (isShuttingDown()) return res.status(503).json({ ready: false, reason: 'shutting_down' });
    try { await db.getPool().query('SELECT 1'); res.json({ ready: true, features: { otp: !!sms, firebase: !!firebase, voice: (config.voice.livekitUrl && config.voice.livekitKey && config.voice.provider !== 'mesh') ? 'livekit' : 'mesh' } }); }
    catch (_) { res.status(503).json({ ready: false, reason: 'database_unavailable' }); }
  });

  const sms = createSmsSender(config);
  const firebase = createFirebaseVerifier(config);
  // Rate limits: shared across instances through Redis when a client is supplied (server.js builds it when REDIS_URL is set); otherwise per-process.
  // HTTP limiter names are assigned in creation order, which is identical on every instance running the same code, so counters line up.
  const { createRedisLimiterFactory } = require('./infra/redisLimiter');
  const strictRl = redis ? createRedisLimiterFactory({ redis, failMode: 'closed' }) : null;                       // auth / PIN: a Redis outage denies, never allows
  const httpRl = redis ? createRedisLimiterFactory({ redis, failMode: config.rateLimitFailMode }) : null;
  let rlSeq = 0;
  const authLimiters = strictRl ? {
    loginFail: strictRl({ windowMs: 15 * 60 * 1000, max: 5, name: 'loginFail' }), loginFailId: strictRl({ windowMs: 15 * 60 * 1000, max: 40, name: 'loginFailId' }),
    otpSend: strictRl({ windowMs: 60 * 60 * 1000, max: 5, name: 'otpSend' }),
    register: strictRl({ windowMs: Number(config.registerWindowMs) || 60 * 60 * 1000, max: Number(config.registerMaxPerWindow) || 10, name: 'register' })
  } : null;
  const authService = createAuthService({ store: pgStore, config, smsSender: sms, firebaseVerifier: firebase, limiters: authLimiters });
  const profile = createProfileService({ store: pgProfileStore });
  const photos = createPhotoService({ config, store: pgProfileStore });
  const limiting = { expressLimit, createLimiter: httpRl ? (o) => httpRl({ ...o, name: o.name || 'http' + (rlSeq++) }) : createLimiter };

  const rooms = createRoomService({ store: pgRoomStore, requirePhotoTheme: (u) => profile.requireSvip(u, 'roomPhotoTheme') });
  const wallet = createWalletService({ store: pgWalletStore });
  const voice = createVoiceService({ config });
  const game = createGameService({ wallet, store: pgWalletStore, config: { racingDailyCap: config.racingDailyCap } });
  const tp = createTeenPatti({ wallet, store: pgWalletStore, resolveUser: async (id) => { const u = await pgProfileStore.findById(id); return u ? { id: u.public_id, name: u.display_name, photo: u.photo_url } : null; } });
  const fruitWheel = createFruitWheel({ wallet, store: pgWalletStore });
  const slot777 = createSlot777({ wallet, store: pgWalletStore });
  const { createVehicleService } = require('./vehicles/vehicleService');
  const vehicleService = createVehicleService({ store: require('./vehicles/pgVehicleStore'), wallet });
  const pgHomeStore = require('./home/pgHomeStore');
  const hub = createHub({ rooms, store: pgRoomStore, findUserByPublicId: pgProfileStore.findByPublicId, authService, wallet, voice, game, vehicles: vehicleService, home: pgHomeStore, limiterFactory: strictRl, graceMs: config.roomReconnectGraceMs });
  profile.enforceSvip = true;
  // Switch off privacy toggles the account is no longer (or never was) entitled to: covers old free toggles and expired SVIP.
  require('./sip/privilegeSweep').start(require('./db').getPool());
  profile.presenceOf = (id) => hub.presenceOf(id);   // profiles show which room a user is in right now
  const sip = require('./sip/sipService').createSipService({ onChanged: (userId, change) => hub.userUpdated(userId, change) });
  const pgBlockStore = require('./blocks/pgBlockStore');
  const blocks = require('./services/blockService').createBlockService({ store: pgBlockStore, findUserByPublicId: pgProfileStore.findByPublicId, onBlocked: (me, u) => hub.evictFromOwnedRooms(me.id, u.id) });
  const dm = createDmService({ store: pgDmStore, findUserByPublicId: pgProfileStore.findByPublicId, isFollowing: pgProfileStore.isFollowing, isBlocked: (ownerId, userId) => pgBlockStore.isBlocked(ownerId, userId), photos });
  const rankingZone = process.env.RANKING_TIMEZONE || '';
  const ranking = createRankingService({ store: pgRankingStore, timeZone: rankingZone, offsetMinutes: config.rankingTzOffsetMinutes });
  const rankingArchive = require('./rankings/archive');
  if (rankingZone || !config.rankingTzOffsetMinutes) rankingArchive.startArchiver(rankingZone || 'UTC');
  else console.warn('[ranking-archive] set RANKING_TIMEZONE to enable the archive');
  mountAuthRoutes(app, authService, limiting);
  mountRankingRoutes(app, { ranking }, authService, limiting);
  mountMessageRoutes(app, { dm }, authService, { ...limiting, express });
  require('./routes/blocks').mountBlockRoutes(app, { blocks }, authService, limiting);   // before /api/users/:id so 'me/blocked' is not read as an id
  mountUserRoutes(app, express, { profile, photos, supportPublicId: config.supportPublicId, hub }, authService, limiting);
  mountRoomRoutes(app, { rooms, hub, photos }, authService, { express, expressLimit, createLimiter });
  require('./routes/home').mountHomeRoutes(app, { home: require('./services/homeService').createHomeService({ store: pgHomeStore, hub }) }, authService);
  mountGameRoutes(app, { game, tp }, authService, limiting);
  mountFruitWheelRoutes(app, { fruitWheel }, authService, limiting);
  mountSlot777Routes(app, { slot777 }, authService, limiting);
  mountVoiceRoutes(app, { voice, hub, rooms }, authService, limiting);
  mountWalletRoutes(app, { wallet, findUserByPublicId: pgProfileStore.findByPublicId }, authService, limiting);
  // Admin TOTP step-up (enrolment endpoints + the guard used by money/privilege routes). Installed BEFORE those routes are mounted.
  const stepUpSvc = require('./stepup/stepUpService').createStepUpService({ store: require('./stepup/pgStepUpStore'), sealKey: config.totpEncKey, required: config.requireAdminTotp,
    limiter: authLimiters ? strictRl({ windowMs: 5 * 60 * 1000, max: 5, name: 'totp' }) : createLimiter({ windowMs: 5 * 60 * 1000, max: 5 }) });
  require('./stepup/registry').install(stepUpSvc);
  { const { wrap } = require('./routes/adapter'); const { requireAuth, requirePermission } = require('./middleware/auth'); const a = requireAuth(authService);
    app.get('/api/admin/totp', a, requirePermission('admin.access'), wrap(async (c) => ({ body: { required: stepUpSvc.required, enabled: !!(await require('./stepup/pgStepUpStore').get(c.user.id) || {}).enabled } })));
    app.post('/api/admin/totp/begin', a, requirePermission('admin.access'), wrap(async (c) => ({ body: await stepUpSvc.begin(c.user) })));
    app.post('/api/admin/totp/confirm', a, requirePermission('admin.access'), wrap(async (c) => ({ body: await stepUpSvc.confirm(c.user, (c.body || {}).code) }))); }
  mountAdminRoutes(app, authService, limiting, hub, wallet);
  const { createDeviceService } = require('./notifications/deviceService');
  const devices = createDeviceService({ store: require('./notifications/pgDeviceStore'), sender: require('./notifications/fcmSender').createFcmSender(config) });
  let devicesRef = null;   // declared before its first assignment (it used to be declared below it, which crashed startup)
  devicesRef = devices;
  require('./notifications/routes').mountDeviceRoutes(app, { devices }, authService, limiting);
  const { createRechargeService } = require('./recharge/rechargeService');
  const recharge = createRechargeService({ wallet, store: pgWalletStore, config: config.recharge, sip, notify: (uid, kind, o) => { try { hub.pushWallet(uid); } catch (_) { /* live balance refresh is best-effort */ } return devicesRef ? devicesRef.notifyUser(uid, kind, o) : null; } });
  require('./recharge/routes').mountRechargeRoutes(app, { recharge, express }, authService, limiting);
  const cp = require('./cp/cpService').createCpService({ store: require('./cp/pgCpStore') });
  require('./cp/routes').mountCpRoutes(app, { cp, authService, limiting });
  setInterval(() => cp.micTick().catch((e) => console.error('[cp]', e.message)), 60000).unref();
  const salary = require('./salary/salaryService').createSalaryService({ store: require('./salary/pgSalaryStore') });
  require('./salary/routes').mountSalaryRoutes(app, { salary, authService, limiting });
  require('./special/routes').mountSpecialIdRoutes(app, { authService, limiting });
  app.get('/api/rankings/archive', require('./middleware/auth').requireAuth(authService), require('./routes/adapter').wrap(async (c) => ({ body: await require('./rankings/archive').listArchive(String(c.query.period || 'daily')) })));
  const salaryTick = () => salary.tick().catch((e) => console.error('[salary]', e.message));
  setTimeout(salaryTick, 5000).unref(); setInterval(salaryTick, 300000).unref();
  mountCustomGiftRoutes(app, { authService, limiting, hub, photos, express, dir: photos.dir });
  const svgAssets = mountSvgAssetRoutes(app, { authService, limiting, hub, express });
  mountVehicleRoutes(app, { authService, limiting, express, wallet, assets: svgAssets.assets, vehicles: vehicleService });
  require('./routes/seller').mountSellerRoutes(app, { authService, limiting, hub, sip });
  require('./routes/sip').mountSipRoutes(app, { authService, limiting, sip, hub });

  app.use('/uploads', (req, res, next) => { res.set({ 'Content-Security-Policy': "default-src 'none'", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=31536000, immutable' }); next(); }, express.static(photos.dir, { index: false, dotfiles: 'deny' }));
  app.use('/api', (_req, res) => res.status(404).json({ success: false, error: 'not_found' }));
  // LiveKit browser SDK is served from node_modules (no third-party CDN at runtime). 404 if the package is not installed.
  app.get('/vendor/livekit-client.umd.js', (req, res) => {
    const f = path.join(__dirname, '..', 'node_modules', 'livekit-client', 'dist', 'livekit-client.umd.js');
    if (!require('fs').existsSync(f)) return res.status(404).end();
    res.set('Cache-Control', 'public, max-age=86400').type('application/javascript').sendFile(f);
  });
  // HTML / JS / CSS are always revalidated (ETag), so a new ZIP shows up on the phone at once and never serves a stale game layout.
  // Send the large page and scripts compressed (much faster over a tunnel or mobile data).
  try { app.use(require('compression')()); } catch (e) { console.warn('[web] compression is not installed; run npm install'); }
  app.use('/assets', express.static(path.join(__dirname, '..', 'public', 'assets'), { maxAge: '1d' }));
  app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html', maxAge: 0, etag: true, lastModified: true, setHeaders: (res, f) => { if (/\.(html|js|css)$/i.test(f)) res.setHeader('Cache-Control', 'no-cache'); } }));
  app.use((err, _req, res, _next) => { // body-parser errors etc.
    const status = err.status && err.status < 500 ? err.status : 500;
    res.status(status).json({ success: false, error: status === 500 ? 'internal_error' : 'bad_request' });
  });
  return { app, services: { ranking, authService, profile, photos, rooms, hub, wallet, voice, game, tp, fruitWheel, slot777, dm } };
}
module.exports = { createApp };
