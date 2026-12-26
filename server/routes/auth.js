'use strict';
const { wrap } = require('./adapter');
const { requireAuth } = require('../middleware/auth');

const device = (ctx) => String(ctx.headers && ctx.headers['user-agent'] || '').slice(0, 120);

function createAuthHandlers(svc) {
  return {
    register: async (c) => ({ status: 201, body: await svc.register({ ...c.body, device: device(c) }, c.ip) }),
    deviceRegister: async (c) => ({ status: 201, body: await svc.deviceRegister({ displayName: c.body.displayName, country: c.body.country, birthday: c.body.birthday, gender: c.body.gender, deviceId: c.body.deviceId, device: device(c) }, c.ip) }),
    login: async (c) => ({ body: await svc.loginPassword({ identifier: c.body.identifier, password: c.body.password, device: device(c) }, c.ip) }),
    otpSend: async (c) => ({ body: await svc.requestOtp({ mobile: c.body.mobile }) }),
    otpVerify: async (c) => ({ body: await svc.verifyOtp({ ...c.body, device: device(c) }) }),
    firebase: async (c) => ({ body: await svc.firebaseLogin({ ...c.body, device: device(c) }) }),
    refresh: async (c) => ({ body: await svc.refresh({ refreshToken: c.body.refreshToken, device: device(c) }) }),
    logout: async (c) => ({ body: await svc.logout(c.sessionId) }),
    logoutAll: async (c) => ({ body: await svc.logoutAll(c.user.id) }),
    me: async (c) => ({ body: { user: { ...svc.publicUser(c.user), email: c.user.email || null, googleLinked: !!c.user.firebase_uid, needsProfile: !c.user.birthday } } }),   // only ever the caller's own
    sessions: async (c) => ({ body: { sessions: (await svc.listSessions(c.user.id)).map((s) => ({ id: String(s.id), device: s.device, createdAt: s.created_at, current: String(s.id) === String(c.sessionId) })) } })
  };
}

function mountAuthRoutes(app, svc, { expressLimit, createLimiter }) {
  const h = createAuthHandlers(svc);
  const ipLimit = expressLimit(createLimiter({ windowMs: 60000, max: 30 }));
  const auth = requireAuth(svc);
  app.post('/api/auth/register', ipLimit, wrap(h.register));
  app.post('/api/auth/device-register', ipLimit, wrap(h.deviceRegister));
  app.post('/api/auth/login', ipLimit, wrap(h.login));
  app.post('/api/auth/otp/send', ipLimit, wrap(h.otpSend));
  app.post('/api/auth/otp/verify', ipLimit, wrap(h.otpVerify));
  app.post('/api/auth/firebase', ipLimit, wrap(h.firebase));
  app.post('/api/auth/refresh', ipLimit, wrap(h.refresh));
  app.post('/api/auth/logout', auth, wrap(h.logout));
  app.post('/api/auth/logout-all', auth, wrap(h.logoutAll));
  app.get('/api/auth/me', auth, wrap(h.me));
  app.get('/api/auth/sessions', auth, wrap(h.sessions));
}
module.exports = { createAuthHandlers, mountAuthRoutes };
