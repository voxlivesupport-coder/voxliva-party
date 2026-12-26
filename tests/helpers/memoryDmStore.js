'use strict';
// In-memory DM store (tests only).
function createMemoryDmStore(base, now = Date.now) {
  const msgs = []; let seq = 0;
  const peerOf = (m, me) => (m.sender_id === me ? m.receiver_id : m.sender_id);
  return {
    _msgs: msgs,
    async insertMessage(s, r, body) { const m = { id: ++seq, sender_id: s, receiver_id: r, body, read_at: null, created_at: new Date(now()) }; msgs.push(m); return m; },
    async listThread(a, b, { beforeId, limit }) {
      return msgs.filter((m) => ((m.sender_id === a && m.receiver_id === b) || (m.sender_id === b && m.receiver_id === a)) && (!beforeId || m.id < Number(beforeId))).sort((x, y) => y.id - x.id).slice(0, limit);
    },
    async listConversations(me, limit) {
      const mine = msgs.filter((m) => m.sender_id === me || m.receiver_id === me).sort((x, y) => y.id - x.id);
      const seen = new Set(); const out = [];
      for (const m of mine) { const p = peerOf(m, me); if (seen.has(p)) continue; seen.add(p); const peer = base._users.find((u) => u.id === p); if (!peer || peer.banned) continue;
        out.push({ peer, last: m, unread: msgs.filter((x) => x.receiver_id === me && x.sender_id === p && !x.read_at).length }); }
      return out.slice(0, limit);
    },
    async markRead(me, other) { let n = 0; msgs.forEach((m) => { if (m.receiver_id === me && m.sender_id === other && !m.read_at) { m.read_at = new Date(now()); n++; } }); return n; },
    async unreadTotal(me) { return msgs.filter((m) => m.receiver_id === me && !m.read_at).length; }
  };
}
module.exports = { createMemoryDmStore };
