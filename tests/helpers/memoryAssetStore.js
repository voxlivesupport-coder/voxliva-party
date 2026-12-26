'use strict';
// In-memory store with the same contract as server/assets/pgAssetStore.js (tx is serialized and rolled back on error).
function createMemoryAssetStore({ users = [] } = {}) {
  const st = { assets: new Map(), frames: new Map(), gifts: new Map(), owned: new Map(), assign: [], notes: [], audit: [], usage: { frames: new Map(), gifts: new Map() }, users };
  let chain = Promise.resolve();
  const snap = () => ({ assets: new Map(st.assets), frames: new Map([...st.frames].map(([k, v]) => [k, { ...v }])), gifts: new Map([...st.gifts].map(([k, v]) => [k, { ...v }])), owned: new Map(st.owned), assign: [...st.assign], notes: [...st.notes], audit: [...st.audit] });
  const stamp = (o) => ({ createdAt: new Date(), updatedAt: new Date(), deletedAt: null, ...o });
  const api = {
    async insertAsset(o) { if ([...st.assets.values()].some((a) => a.storageName === o.storageName)) throw new Error('dup'); st.assets.set(o.id, o); },
    async insertFrame(o) { const r = stamp({ ...o, isActive: o.isActive }); st.frames.set(o.id, r); return { ...r }; },
    async getFrameRow(id) { const f = st.frames.get(id); return f ? { ...f } : null; },
    async updateFrame(id, p) { Object.assign(st.frames.get(id), p); return { ...st.frames.get(id) }; },
    async countFrameOwners(id) { return [...st.owned].filter(([k, v]) => k.endsWith(':' + id) && v > Date.now()).length; },
    async frameUsage(id) { return { owners: [...st.owned.keys()].filter((k) => k.endsWith(':' + id)).length, purchases: st.usage.frames.get(id) || 0, assignments: st.assign.filter((a) => a.assetId === id).length }; },
    async softDeleteFrame(id) { Object.assign(st.frames.get(id), { isActive: false, deletedAt: new Date() }); },
    async deleteFrameHard(id) { const f = st.frames.get(id); st.frames.delete(id); if (f && f.assetId) st.assets.delete(f.assetId); },
    async findUserByPublicId(pid) { const u = st.users.find((x) => x.public_id === pid); return u ? { id: u.id, public_id: u.public_id } : null; },
    async getFrameExpiry(u, f) { return st.owned.get(u + ':' + f) || 0; },
    async setFrameAdmin(u, f, exp) { st.owned.set(u + ':' + f, exp); },
    async deleteUserFrame(u, f) { st.owned.delete(u + ':' + f); },
    async insertAssignment(o) { st.assign.push(o); },
    async insertNotification(u, n) { st.notes.push({ u, ...n }); },
    async audit(a, action, target, d) { st.audit.push({ a, action, target, d }); },
    async insertGift(o) { const r = stamp({ ...o }); st.gifts.set(o.id, r); return { ...r }; },
    async getGiftRow(id) { const g = st.gifts.get(id); return g ? { ...g } : null; },
    async updateGift(id, p) { Object.assign(st.gifts.get(id), p); return { ...st.gifts.get(id) }; },
    async giftUsage(id) { return st.usage.gifts.get(id) || 0; },
    async softDeleteGift(id) { Object.assign(st.gifts.get(id), { isActive: false, deletedAt: new Date() }); },
    async deleteGiftHard(id) { const g = st.gifts.get(id); st.gifts.delete(id); if (g && g.assetId) st.assets.delete(g.assetId); }
  };
  return {
    st,
    tx(fn) { const run = chain.then(async () => { const before = snap(); try { return await fn(api); } catch (e) { Object.assign(st, before); throw e; } }); chain = run.catch(() => {}); return run; },
    async listFramesAdmin() { return [...st.frames.values()].filter((f) => !f.deletedAt); },
    async frameCounts() { const l = [...st.frames.values()].filter((f) => !f.deletedAt); return { total: l.length, active: l.filter((f) => f.isActive).length, inactive: l.filter((f) => !f.isActive).length }; },
    async listGiftsAdmin() { return [...st.gifts.values()].filter((g) => !g.deletedAt); },
    async giftCounts() { const l = [...st.gifts.values()].filter((g) => !g.deletedAt); return { total: l.length, active: l.filter((g) => g.isActive).length, inactive: l.filter((g) => !g.isActive).length }; },
    async listAssignments() { return st.assign; },
    async getAssetByStorageName(n) { const a = [...st.assets.values()].find((x) => x.storageName === n); return a ? { content: a.content, sha256: a.sha256 } : null; },
    async unreadNotifications() { return st.notes; }, async markNotificationsRead() {}
  };
}
module.exports = { createMemoryAssetStore };
