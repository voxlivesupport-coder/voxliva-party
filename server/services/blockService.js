'use strict';
// User-level block: when A blocks B, B can no longer enter any room A owns (until A unblocks) and cannot send A private messages.
class BlockError extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; } }

function createBlockService({ store, findUserByPublicId, onBlocked = async () => {}, onUnblocked = async () => {} }) {
  async function target(me, publicId) {
    if (!/^\d{8}$/.test(String(publicId))) throw new BlockError('not_found', 'User not found', 404);
    const u = await findUserByPublicId(String(publicId));
    if (!u) throw new BlockError('not_found', 'User not found', 404);
    if (Number(u.id) === Number(me.id)) throw new BlockError('self_block', 'You cannot block yourself');
    return u;
  }
  return {
    async block(me, publicId) {
      const u = await target(me, publicId);
      await store.block(me.id, u.id);
      // The blocked user is removed from every room I own right now (best-effort; the join check also refuses them from now on).
      try { await onBlocked(me, u); } catch (_) { /* the block itself is already saved */ }
      return { blocked: true, userId: u.public_id };
    },
    async unblock(me, publicId) {
      const u = await target(me, publicId);
      await store.unblock(me.id, u.id);
      try { await onUnblocked(me, u); } catch (_) { /* ignore */ }
      return { blocked: false, userId: u.public_id };
    },
    async status(me, publicId) { const u = await target(me, publicId); return { blocked: await store.isBlocked(me.id, u.id), blockedByThem: await store.isBlocked(u.id, me.id) }; },
    async list(me) { return { users: (await store.list(me.id)).map((r) => ({ id: r.public_id, displayName: r.display_name, photoUrl: r.photo_url, at: r.created_at })) }; },
    async isBlockedBy(ownerId, userId) { return store.isBlocked(ownerId, userId); }
  };
}
module.exports = { createBlockService, BlockError };
