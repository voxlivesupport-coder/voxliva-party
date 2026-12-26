'use strict';
// Device registry + push. SECURITY MODEL:
//  - Clients can only register/remove THEIR OWN tokens. There is no client-callable "send push" route; only server code calls notifyUser().
//  - Payloads are built from fixed per-kind templates: never message text, names, amounts or balances (lock-screen previews must not leak private data).
//  - The deep link is rebuilt from a strict allow-list; anything else is dropped.
class DeviceError extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; } }
const TEMPLATES = Object.freeze({
  dm: { title: 'New message', body: 'You have a new message', channel: 'messages' },
  gift: { title: 'You received a gift', body: 'Open VoxLiva to see it', channel: 'activity' },
  follow: { title: 'New follower', body: 'Someone started following you', channel: 'activity' },
  room_invite: { title: 'Room invitation', body: 'You were invited to a room', channel: 'activity' },
  recharge_decision: { title: 'Recharge update', body: 'Your recharge request was reviewed', channel: 'wallet' },
  system: { title: 'VoxLiva', body: 'You have a new notification', channel: 'activity' }
});
const LINK = /^voxliva:\/\/(room|dm|wallet|profile)(\/[A-Za-z0-9_-]{1,40})?$/;
const TOKEN = /^[A-Za-z0-9_\-:.]{20,4096}$/;

function createDeviceService({ store, sender = null, maxDevices = 10, log = console }) {
  return {
    templates: TEMPLATES,
    async register(user, { token, platform, deviceId, appVersion } = {}) {
      if (typeof token !== 'string' || !TOKEN.test(token)) throw new DeviceError('bad_token', 'Invalid device token');
      if (!['android', 'ios', 'web'].includes(platform)) throw new DeviceError('bad_platform', 'platform must be android, ios or web');
      const clip = (v, n) => (v == null ? null : String(v).replace(/[\u0000-\u001f]/g, '').slice(0, n) || null);
      await store.upsert({ userId: user.id, token, platform, deviceId: clip(deviceId, 100), appVersion: clip(appVersion, 30), max: maxDevices });
      return { registered: true };
    },
    async unregister(user, { token } = {}) {
      if (typeof token !== 'string' || !TOKEN.test(token)) throw new DeviceError('bad_token', 'Invalid device token');
      return { removed: (await store.remove(user.id, token)) > 0 };   // idempotent; can never remove someone else's token
    },
    removeAllForUser: (userId) => store.removeAllForUser(userId),
    list: (user) => store.list(user.id),
    // Server-internal. Returns a delivery summary; never throws into the caller's business flow.
    async notifyUser(userId, kind, { link = null } = {}) {
      const tpl = TEMPLATES[kind]; if (!tpl) throw new DeviceError('bad_kind', 'Unknown notification kind');
      if (!sender) return { skipped: 'push_not_configured' };
      try {
        const tokens = await store.tokensFor(userId); if (!tokens.length) return { sent: 0, failed: 0, invalid: 0 };
        const data = { kind }; if (typeof link === 'string' && LINK.test(link)) data.link = link;
        const { results } = await sender.send(tokens, { notification: { title: tpl.title, body: tpl.body }, data, channelId: tpl.channel });
        const dead = results.filter((r) => r.invalid).map((r) => r.token); if (dead.length) await store.removeTokens(dead);   // invalid-token cleanup
        const sum = { sent: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok && !r.invalid).length, invalid: dead.length };
        await store.recordDelivery({ userId, kind, ...sum });
        return sum;
      } catch (e) { log.error('[push] delivery failed:', e.message); return { error: 'delivery_failed' }; }
    }
  };
}
module.exports = { createDeviceService, DeviceError, TEMPLATES, LINK };
