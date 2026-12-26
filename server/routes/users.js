'use strict';
const { wrap } = require('./adapter');
const { requireAuth } = require('../middleware/auth');

// Best-effort: tell the room the user is in that THEIR card changed (never blocks or fails the request).
const pushCard = (hub, userId) => { if (hub && typeof hub.userUpdated === 'function') Promise.resolve().then(() => hub.userUpdated(userId)).catch(() => {}); };

// Phones send many content types for the same JPEG (image/jpg, image/pjpeg, image/heic, an empty type, octet-stream ...).
// Accepting them all here means the body is always read; photoService then checks the real file signature (JPEG/PNG/WebP).
const imageUpload = (req) => { const t = String((req.headers && req.headers['content-type']) || '').toLowerCase(); return t.startsWith('image/') || t.startsWith('application/octet-stream'); };

const pushFollow = (hub, actor, targetPublicId, on) => {
  if (!hub || typeof hub.pushFollow !== 'function') return;
  if (typeof hub.followChanged === 'function') hub.followChanged(actor.id, targetPublicId, on);   // Home: start / stop receiving that person's presence
  hub.pushFollow(actor.id, actor.public_id);
  Promise.resolve().then(() => hub.pushFollowTo(String(targetPublicId))).catch(() => {});
};
function createUserHandlers({ profile, photos, supportPublicId, hub = null }) {
  return {
    support: async (c) => ({ body: await profile.supportContact(supportPublicId) }),
    getMe: async (c) => ({ body: await profile.getProfile(c.user, c.user.public_id) }),
    updateMe: async (c) => { const body = await profile.updateMe(c.user, c.body); pushCard(hub, c.user.id); return { body }; },
    photo: async (c) => { if (Buffer.isBuffer(c.body) && c.body.slice(0, 3).toString() === 'GIF') await profile.requireSvip(c.user, 'gifAvatar'); const body = await photos.savePhoto(c.user, c.body); pushCard(hub, c.user.id); return { body }; },
    background: async (c) => { await profile.requireSvip(c.user, 'profileBackground'); return { body: await photos.saveBackground(c.user, c.body) }; },
    clearBackground: async (c) => ({ body: await photos.clearBackground(c.user) }),
    get: async (c) => ({ body: await profile.getProfile(c.user, c.params.id, { peek: c.query.peek === '1' }) }),
    follow: async (c) => { const body = await profile.follow(c.user, c.params.id); pushFollow(hub, c.user, c.params.id, true); return { body }; },
    followRoom: async (c) => ({ body: await profile.followRoom(c.user, c.params.id) }),
    unfollowRoom: async (c) => ({ body: await profile.unfollowRoom(c.user, c.params.id) }),
    followingRooms: async (c) => ({ body: await profile.listFollowedRooms(c.user, c.query) }),
    unfollow: async (c) => { const body = await profile.unfollow(c.user, c.params.id); pushFollow(hub, c.user, c.params.id, false); return { body }; },
    following: async (c) => ({ body: await profile.listFollowing(c.user, c.query) }),
    followersOf: async (c) => ({ body: await profile.followersOf(c.user, c.params.id, c.query) }),
    followingOf: async (c) => ({ body: await profile.followingOf(c.user, c.params.id, c.query) }),
    followers: async (c) => ({ body: await profile.listFollowers(c.user, c.query) }),
    visitors: async (c) => ({ body: await profile.listVisitors(c.user, c.query) }),
    search: async (c) => ({ body: await profile.search(c.user, c.query) }),
    getSettings: async (c) => ({ body: await profile.getSettings(c.user) }),
    updateSettings: async (c) => { const body = await profile.updateSettings(c.user, c.body); if (hub && typeof hub.refreshUser === 'function') Promise.resolve().then(() => hub.refreshUser(c.user.id)).catch(() => {}); return { body }; }   // hide-online-status reaches followers at once
  };
}

function mountUserRoutes(app, express, deps, authService, { expressLimit, createLimiter }) {
  const h = createUserHandlers(deps);
  const auth = requireAuth(authService);
  const searchLimit = expressLimit(createLimiter({ windowMs: 10000, max: 20 }), (req) => String(req.user.id));
  const uploadLimit = expressLimit(createLimiter({ windowMs: 60000, max: 6 }), (req) => String(req.user.id));
  app.get('/api/support', auth, wrap(h.support));
  app.get('/api/users/me', auth, wrap(h.getMe));
  app.patch('/api/users/me', auth, wrap(h.updateMe));
  app.put('/api/users/me/photo', auth, uploadLimit, express.raw({ type: imageUpload, limit: '9mb' }), wrap(h.photo));
  app.put('/api/users/me/background', auth, uploadLimit, express.raw({ type: imageUpload, limit: '9mb' }), wrap(h.background));
  app.delete('/api/users/me/background', auth, wrap(h.clearBackground));
  app.get('/api/users/me/settings', auth, wrap(h.getSettings));
  app.patch('/api/users/me/settings', auth, wrap(h.updateSettings));
  app.get('/api/users/me/following', auth, wrap(h.following));
  app.get('/api/users/me/following-rooms', auth, wrap(h.followingRooms));
  app.post('/api/rooms/:id/follow', auth, wrap(h.followRoom));
  app.delete('/api/rooms/:id/follow', auth, wrap(h.unfollowRoom));
  app.get('/api/users/me/followers', auth, wrap(h.followers));
  app.get('/api/users/:id/gift-history', auth, async (req, res) => {
    try {
      if (!/^\d{8}$/.test(req.params.id)) return res.status(400).json({ success: false, message: 'Bad user id' });
      const data = await require('../gifts/giftHistory').receivedGifts(require('../db').getPool(), req.params.id);
      return data ? res.json({ success: true, ...data }) : res.status(404).json({ success: false, message: 'User not found' });
    } catch (e) { console.error('[gift-history]', e && e.message); return res.status(500).json({ success: false, message: 'Could not load gifts' }); }
  });
  app.get('/api/users/me/visitors', auth, wrap(h.visitors));
  app.get('/api/users/:id/followers', auth, wrap(h.followersOf));
  app.get('/api/users/:id/following', auth, wrap(h.followingOf));
  app.get('/api/users/:id', auth, wrap(h.get));
  app.post('/api/users/:id/follow', auth, wrap(h.follow));
  app.delete('/api/users/:id/follow', auth, wrap(h.unfollow));
  app.get('/api/search', auth, searchLimit, wrap(h.search));
}
module.exports = { createUserHandlers, mountUserRoutes };
