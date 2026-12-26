'use strict';
// Same semantics as server/rankings/pgRankingStore.js, over plain arrays (tests only).
function createMemoryRankingStore({ users, rooms, gifts }) {
  const agg = (type, from, to) => {
    const m = new Map();
    for (const g of gifts) {
      if (g.status !== 'completed' || g.at < from || g.at >= to) continue;
      if (type === 'room' && g.roomId == null) continue;
      const k = type === 'honor' ? g.senderId : type === 'charm' ? g.receiverId : g.roomId;
      m.set(k, (m.get(k) || 0) + g.diamonds);
    }
    return m;
  };
  return {
    async rankTop({ type, from, to, limit }) {
      return [...agg(type, from, to)].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, limit).map(([k, amount]) => {
        const e = type === 'room' ? rooms.find((r) => r.id === k) : users.find((u) => u.id === k);
        return { id: e.publicId, name: e.name, photo: e.photo || null, level: e.level || 1, amount };
      });
    },
    async rankMe({ type, from, to, userId }) {
      const m = agg(type, from, to);
      const key = type === 'room' ? (rooms.filter((r) => r.ownerId === userId).pop() || {}).id : userId;
      if (key == null || !m.has(key)) return null;
      const amount = m.get(key);
      return { amount, rank: [...m.values()].filter((v) => v > amount).length + 1 };
    }
  };
}
module.exports = { createMemoryRankingStore };
