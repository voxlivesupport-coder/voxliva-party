'use strict';
const FEE = 500000, UNBIND_FEE = 500000, MAX_CP = 1, INVITE_TTL = 48 * 3600000;
// EXP needed for LV1..LV10
const LEVELS = [0, 5e6, 15e6, 35e6, 84e6, 180e6, 420e6, 960e6, 2e9, 4e9];
const fail = (code, message, status = 400) => Object.assign(new Error(message), { code, status });
const levelOf = (exp) => LEVELS.filter((x) => exp >= x).length;

function createCpService({ store, now = Date.now }) {
  const day = () => new Date(now() + 330 * 60000).toISOString().slice(0, 10);
  const view = (r, me) => {
    const mine = String(r.userA) === String(me), exp = r.giftExp + r.micExp, level = levelOf(exp);
    return { id: r.id, status: r.status, incoming: !mine && r.status === 'pending', partner: mine ? r.b : r.a, fee: r.fee,
      exp, level, next: LEVELS[level] || null, days: r.bondedAt ? Math.floor((now() - r.bondedAt) / 86400000) + 1 : 0, bondedAt: r.bondedAt };
  };
  const refund = async (t, r, why) => { await t.credit(r.userA, r.fee, 'cp_refund', `cp-refund:${r.id}`); await t.update(r.id, { status: 'ended', endedAt: now(), endedReason: why }); };
  async function expire() {
    for (const old of await store.pendingBefore(now() - INVITE_TTL)) {
      await store.tx([old.userA, old.userB], async (t) => { const r = await t.get(old.id); if (r && r.status === 'pending') await refund(t, r, 'expired'); });
    }
  }
  async function act(me, id, fn) {
    const found = await store.find(Number(id));
    if (!found || (String(found.userA) !== String(me) && String(found.userB) !== String(me))) throw fail('not_found', 'CP not found', 404);
    await store.tx([found.userA, found.userB], async (t) => fn(t, await t.get(found.id)));
    return mine(me);
  }
  async function history(me) {
    await expire();
    return { list: (await store.historyOf(me)).map((r) => ({ ...view(r, me), outgoing: String(r.userA) === String(me), state: r.status === 'pending' ? 'pending' : r.bondedAt ? 'accepted' : r.endedReason || 'cancelled' })) };
  }
  async function mine(me) {
    await expire();
    return { fee: FEE, unbindFee: UNBIND_FEE, max: MAX_CP, levels: LEVELS, list: (await store.listOf(me)).map((r) => view(r, me)) };
  }
  return {
    mine,
    history,
    async invite(me, publicId) {
      await expire();
      const other = await store.findUser(String(publicId || ''));
      if (!other) throw fail('not_found', 'No user with this ID', 404);
      if (String(other.id) === String(me)) throw fail('self', 'You cannot invite yourself');
      await store.tx([me, other.id], async (t) => {
        const a = await t.open(me), b = await t.open(other.id);
        if (a.some((r) => String(r.userA) === String(other.id) || String(r.userB) === String(other.id))) throw fail('exists', 'An invite or CP with this user already exists', 409);
        if (a.some((r) => r.status === 'active' || String(r.userA) === String(me))) throw fail('limit', 'You already have a CP or a pending request', 409);
        if (b.filter((r) => r.status === 'active').length >= MAX_CP) throw fail('partner_limit', 'This user already has a CP', 409);
        const id = await t.insert({ userA: me, userB: other.id, fee: FEE });
        await t.debit(me, FEE, 'cp_invite', `cp-invite:${id}`);
        await t.notify(other.id, 'cp_invite', 'CP invitation', 'You received a CP invitation. Tap to answer.');
      });
      return mine(me);
    },
    respond: (me, id, accept) => act(me, id, async (t, r) => {
      if (r.status !== 'pending') throw fail('gone', 'This invite is no longer open', 409);
      const inviter = String(r.userA) === String(me);
      if (accept) {
        if (inviter) throw fail('forbidden', 'Only the invited user can accept', 403);
        if ((await t.open(me)).filter((x) => x.status === 'active').length >= MAX_CP) throw fail('limit', 'You already have a CP', 409);
        const theirs = await t.open(r.userA);
        if (theirs.some((x) => x.status === 'active')) throw fail('partner_limit', 'This user already has a CP', 409);
        await t.update(r.id, { status: 'active', bondedAt: now() });
        // close every other pending request of both people (fee goes back to whoever paid it)
        const seen = new Set([r.id]);
        for (const x of theirs.concat(await t.open(me))) if (x.status === 'pending' && !seen.has(x.id)) { seen.add(x.id); await refund(t, x, 'cancelled'); }
        await t.notify(me, 'cp_accept', 'CP accepted', 'You are now a CP 💞');
        await t.notify(r.userA, 'cp_accept', 'CP accepted', 'Your CP invitation was accepted 💞');
      } else await refund(t, r, inviter ? 'cancelled' : 'rejected'); // rejected by the partner or cancelled by the inviter: fee goes back
    }),
    unbind: (me, id) => act(me, id, async (t, r) => {
      if (r.status !== 'active') throw fail('gone', 'This CP is not active', 409);
      await t.debit(me, UNBIND_FEE, 'cp_unbind', `cp-unbind:${r.id}`);
      await t.update(r.id, { status: 'ended', endedAt: now() });
    }),
    // Public: what a profile shows.
    async profile(publicId) {
      const u = await store.findUser(String(publicId));
      if (!u) throw fail('not_found', 'No such user', 404);
      return { list: (await store.listOf(u.id)).filter((r) => r.status === 'active').map((r) => { const v = view(r, u.id); return { partner: v.partner, level: v.level, days: v.days }; }) };
    },
    async pairs(publicIds) {
      return { pairs: (await store.activeAmong(publicIds.slice(0, 20))).map((r) => ({ a: r.a.id, b: r.b.id, level: levelOf(r.giftExp + r.micExp) })) };
    },
    // Called every minute: both partners on mic in one room. 5 minutes = 120 EXP, at most 12000 a day.
    async micTick(seconds = 60) {
      for (const c of await store.togetherOnMic()) {
        await store.tx([c.userA, c.userB], async (t) => {
          const r = await t.get(c.id);
          if (!r || r.status !== 'active') return;
          const d = day(), used = r.expDay === d ? r.dayExp : 0, total = r.micSeconds + seconds;
          const gain = Math.min(Math.floor(total / 300) * 120, 12000 - used);
          await t.update(r.id, { micSeconds: total % 300, micExp: r.micExp + gain, dayExp: used + gain, expDay: d });
        });
      }
    }
  };
}
module.exports = { createCpService, levelOf, LEVELS, FEE };
