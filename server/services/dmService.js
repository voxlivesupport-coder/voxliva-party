'use strict';
// Private messages (DM). Sender identity always comes from the authenticated user; never from the request body.
const { ValidationError } = require('../auth/validate');

class DmError extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; } }
const clampLimit = (n, d = 30) => Math.min(Math.max(parseInt(n, 10) || d, 1), 50);
const card = (u) => ({ id: u.public_id, displayName: u.display_name, photoUrl: u.photo_url, level: u.level });
const msgDto = (m, meId) => ({ id: String(m.id), from: m.sender_id === meId ? 'me' : 'them', kind: m.kind || 'text', body: m.body, mediaUrl: m.media_url || null, durationMs: m.duration_ms == null ? null : Number(m.duration_ms), createdAt: m.created_at, read: !!m.read_at });

function cleanBody(raw) {
  if (typeof raw !== 'string') throw new ValidationError('body', 'Message must be text');
  const t = raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]/g, '').trim();
  if (!t) throw new ValidationError('body', 'Message is empty');
  if (t.length > 500) throw new ValidationError('body', 'Message must be at most 500 characters');
  return t;
}

function createDmService({ store, findUserByPublicId, isFollowing, isBlocked, photos }) {
  let emitter = () => {};
  async function target(me, publicId) {
    if (!/^\d{8}$/.test(String(publicId))) throw new DmError('not_found', 'User not found', 404);
    const u = await findUserByPublicId(String(publicId));
    if (!u || u.banned) throw new DmError('not_found', 'User not found', 404);
    if (u.id === me.id) throw new DmError('self_message', 'Cannot message yourself');
    return u;
  }
  async function refuseIfBlocked(me, other) {
    if (typeof isBlocked !== 'function') return;
    if (await isBlocked(other.id, me.id)) throw new DmError('blocked', 'You cannot message this user', 403);   // they blocked me
    if (await isBlocked(me.id, other.id)) throw new DmError('you_blocked', 'You blocked this user. Unblock them to send a message.', 403);
  }
  return {
    setEmitter(fn) { emitter = fn; },
    async send(me, publicId, body) {
      const other = await target(me, publicId);
      // "Avoid Disturbing": only people the recipient follows may message them.
      if (other.avoid_disturbing && !(isFollowing && await isFollowing(other.id, me.id))) {
        throw new DmError('recipient_restricted', 'This user only accepts messages from people they follow', 403);
      }
      await refuseIfBlocked(me, other);
      const m = await store.insertMessage(me.id, other.id, cleanBody(body));
      const mine = msgDto(m, me.id);
      emitter(other.id, 'dm:message', { from: card(me), message: { ...msgDto(m, other.id) } });
      return { message: mine };
    },
    // Photo / voice message: the file is validated by its real signature and stored by photoService; the row only keeps the URL.
    async sendMedia(me, publicId, { kind, buffer, durationMs }) {
      if (kind !== 'image' && kind !== 'voice') throw new DmError('bad_kind', 'Attachment must be an image or a voice message');
      const other = await target(me, publicId);
      if (other.avoid_disturbing && !(isFollowing && await isFollowing(other.id, me.id))) throw new DmError('recipient_restricted', 'This user only accepts messages from people they follow', 403);
      await refuseIfBlocked(me, other);
      if (!photos || typeof photos.saveDmMedia !== 'function') throw new DmError('media_unavailable', 'Attachments are not available', 501);
      let dur = null;
      if (kind === 'voice') { dur = Math.round(Number(durationMs)); if (!Number.isFinite(dur) || dur < 500 || dur > 120000) throw new DmError('bad_duration', 'Voice message must be between 1 and 120 seconds'); }
      const saved = await photos.saveDmMedia(me, buffer, kind);
      const m = await store.insertMessage(me.id, other.id, kind === 'image' ? '[Photo]' : '[Voice message]', { kind, mediaUrl: saved.url, durationMs: dur });
      emitter(other.id, 'dm:message', { from: card(me), message: { ...msgDto(m, other.id) } });
      return { message: msgDto(m, me.id) };
    },
    async thread(me, publicId, q = {}) {
      const other = await target(me, publicId);
      const rows = await store.listThread(me.id, other.id, { beforeId: q.beforeId ? String(q.beforeId) : null, limit: clampLimit(q.limit) });
      return { peer: card(other), messages: rows.map((m) => msgDto(m, me.id)).reverse() };
    },
    async conversations(me, q = {}) {
      const rows = await store.listConversations(me.id, clampLimit(q.limit, 30));
      return { conversations: rows.map((r) => ({ peer: card(r.peer), last: msgDto(r.last, me.id), unread: r.unread })) };
    },
    async clear(me, publicId) {
      const other = await target(me, publicId);   // the pair is always (signed-in user, other): nobody can clear someone else's chat
      await store.clearThread(me.id, other.id);
      return { cleared: true };
    },
    async markRead(me, publicId) {
      const other = await target(me, publicId);
      return { updated: await store.markRead(me.id, other.id) };
    },
    async unreadTotal(me) { return { unread: await store.unreadTotal(me.id) }; }
  };
}
module.exports = { createDmService, DmError, cleanBody };
