'use strict';
// PK battle state machine (pure, no I/O). Team 0 = "Team 1" (Pink, seats 0,1,4,5), team 1 = "Team 2" (Blue, seats 2,3,6,7)
// — the same seat->team rule the HTML uses (seat index % 4 < 2 -> team 0). Seat 8 (owner throne) is not in a team.
const MINUTES = [5, 10, 15, 20];
const SEATS = 8;
const teamOf = (i) => (i % 4 < 2 ? 0 : 1);
const fail = (msg, status, code) => Object.assign(new Error(msg), { status, code });

function createPk() {
  let s = null; // null = PK mode off
  const top = (m, n = 5) => [...m.values()].sort((a, b) => b.d - a.d || a.id.localeCompare(b.id)).slice(0, n).map((x) => ({ id: x.id, n: x.n, d: x.d }));
  const snap = () => (s ? {
    on: true, mins: s.mins, running: s.running, endsAt: s.endsAt, scores: [...s.scores], teams: [...s.teams],
    // Best gifters of each team (sender card + diamonds they put into that team) — for the team panels.
    gifters: [top(s.gifters[0]), top(s.gifters[1])], battleId: s.battleId, result: s.result
  } : { on: false });
  return {
    snapshot: snap,
    open(mins) {
      if (!MINUTES.includes(mins)) throw fail('Unsupported PK duration', 400, 'bad_pk_minutes');
      if (s && s.running) throw fail('PK is in progress', 409, 'pk_running');
      s = { mins, running: false, endsAt: 0, scores: Array(SEATS).fill(0), teams: [0, 0], gifters: [new Map(), new Map()], seen: new Set(), result: null, battleId: null };
      return snap();
    },
    start(nowMs, battleId = null) {
      if (!s) throw fail('PK mode is off', 409, 'pk_off');
      if (s.running) throw fail('PK already running', 409, 'pk_running');
      s.running = true; s.endsAt = nowMs + s.mins * 60000; s.scores = Array(SEATS).fill(0); s.teams = [0, 0];
      s.gifters = [new Map(), new Map()]; s.seen = new Set(); s.result = null; s.battleId = battleId;
      return snap();
    },
    // `shares` = [{seat, diamonds}]; `eventId` = the verified gift-transaction id(s). A score is counted ONLY if
    //  - a PK is running, and the gift was received strictly before the deadline (`at` < endsAt), and
    //  - the same eventId was not counted before (a replay can never add twice).
    // Returns the list of shares that were counted (empty = nothing changed).
    add(shares, { at, eventId = null, sender = null } = {}) {
      if (!s || !s.running) return [];
      if (Number.isFinite(at) && at >= s.endsAt) return [];
      const counted = [];
      shares.forEach((x, i) => {
        const { seat } = x; const d = Math.floor(Number(x.diamonds));
        if (!Number.isInteger(seat) || seat < 0 || seat >= SEATS || !(d > 0)) return;
        const id = eventId == null ? null : `${eventId}#${x.eid != null ? x.eid : i}`;
        if (id) { if (s.seen.has(id)) return; s.seen.add(id); }
        const t = teamOf(seat); s.scores[seat] += d; s.teams[t] += d;
        if (sender) { const g = s.gifters[t].get(sender.id) || { id: sender.id, n: sender.n, d: 0 }; g.d += d; s.gifters[t].set(sender.id, g); }
        counted.push({ ...x, diamonds: d, team: t });
      });
      return counted;
    },
    end(nowMs = 0) {
      if (!s || !s.running) return null;
      s.running = false; s.endsAt = 0; const [a, b] = s.teams;
      s.result = { winner: a > b ? 0 : b > a ? 1 : -1, a, b, at: nowMs, mvp: topSeat(s.scores) };
      return snap();
    },
    close() { s = null; return snap(); },
    isRunning: () => !!(s && s.running),
    endsAt: () => (s ? s.endsAt : 0),
    battleId: () => (s ? s.battleId : null),
    setBattleId(id) { if (s) s.battleId = id; },
    // Rebuild a running PK after a server restart (state comes from the DB).
    restore(o) {
      s = { mins: o.mins, running: true, endsAt: o.endsAt, scores: Array(SEATS).fill(0), teams: [0, 0], gifters: [new Map(), new Map()], seen: new Set(), result: null, battleId: o.battleId };
      for (const e of o.events || []) this.add([{ seat: e.seat, diamonds: e.diamonds }], { eventId: e.key, sender: e.sender });
      return snap();
    }
  };
}
function topSeat(scores) { let m = -1; scores.forEach((v, i) => { if (v > 0 && (m < 0 || v > scores[m])) m = i; }); return m; }
module.exports = { createPk, teamOf, MINUTES, SEATS };
