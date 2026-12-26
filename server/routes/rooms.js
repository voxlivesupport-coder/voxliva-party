'use strict';
const { wrap } = require('./adapter');
const { requireAuth } = require('../middleware/auth');
const { seatDto, roomDto } = require('../sockets/hub');

// Public shape of one room in GET /api/rooms (pure; unit-tested).
function roomListItem(r, online) {
  return { id: r.public_id, name: r.name, announcement: r.announcement || '', photoUrl: r.photo_url, badge: r.badge, theme: r.theme,
    owner: { id: r.owner_public_id, displayName: r.owner_name, photoUrl: r.owner_photo }, online: (online && online[r.public_id]) || 0, seated: r.seated };
}

function createRoomHandlers({ rooms, hub, photos }) {
  return {
    // Room cover photo: stored on the server and saved into the room row, so it survives leaving / rejoining / restarts.
    photo: async (c) => {
      if (c.query && c.query.kind === 'wallpaper') await rooms.requirePhotoTheme(c.user);   // refuse before storing the file
      const img = await photos.saveImage(c.user, c.body);
      // ?kind=wallpaper -> the room background picture, ?kind=badge -> the picture room icon, default -> the cover photo. All three live in the room row.
      const kind = String((c.query && c.query.kind) || '');
      const patch = kind === 'wallpaper' ? { theme: img.photoUrl } : kind === 'badge' ? { badge: img.photoUrl } : { photoUrl: img.photoUrl };
      const r = await rooms.updateRoom(c.user, c.params.id, patch);
      if (hub && typeof hub.roomUpdated === 'function') Promise.resolve().then(() => hub.roomUpdated(c.params.id)).catch(() => {});
      return { body: { room: roomDto(r.room), photoUrl: img.photoUrl } };
    },
    create: async (c) => { const { room } = await rooms.createRoom(c.user, c.body); return { status: 201, body: { room: roomDto(room, 'owner') } }; },
    list: async (c) => {
      const list = await rooms.listRooms(c.query);
      const online = hub ? hub.onlineCounts() : {};
      // Every OPEN room stays in the list until its owner closes it (or an admin does), even when nobody is inside right now:
      // a room must not vanish just because the owner stepped out. One owner can still never show up twice, and rooms with people
      // inside are sorted first, then the most recently created.
      const seen = new Set();
      const items = list.map((r) => roomListItem(r, online))
        .filter((r) => { if (seen.has(r.owner.id)) return false; seen.add(r.owner.id); return true; });
      return { body: { rooms: items.sort((a, b) => (b.online - a.online) || (b.seated - a.seated)) } };
    },
    get: async (c) => { const s = await rooms.snapshot(c.params.id); return { body: { room: roomDto(s.room, await rooms.roleOf(s.room, c.user)), seats: s.seats.map(seatDto), online: hub ? hub.onlineCount(s.room.public_id) : 0 } }; },
    update: async (c) => { const r = await rooms.updateRoom(c.user, c.params.id, c.body); return { body: { room: roomDto(r.room) } }; },
    close: async (c) => ({ body: await rooms.closeRoom(c.user, c.params.id).then(() => ({ closed: true })) })
  };
}
function mountRoomRoutes(app, deps, authService, extra = {}) {
  const h = createRoomHandlers(deps); const auth = requireAuth(authService);
  if (deps.photos && extra.express) {
    const lim = extra.expressLimit && extra.createLimiter ? [extra.expressLimit(extra.createLimiter({ windowMs: 60000, max: 10 }), (req) => String(req.user.id))] : [];
    app.put('/api/rooms/:id/photo', auth, ...lim, extra.express.raw({ type: (req) => { const t = String((req.headers && req.headers['content-type']) || '').toLowerCase(); return t.startsWith('image/') || t.startsWith('application/octet-stream'); }, limit: '9mb' }), wrap(h.photo));
  }
  app.post('/api/rooms', auth, wrap(h.create));
  app.get('/api/rooms', auth, wrap(h.list));
  app.get('/api/rooms/:id', auth, wrap(h.get));
  app.patch('/api/rooms/:id', auth, wrap(h.update));
  app.delete('/api/rooms/:id', auth, wrap(h.close));
}
module.exports = { createRoomHandlers, mountRoomRoutes, roomListItem };
