'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthService } = require('../server/auth/authService');
const { createDmService, cleanBody } = require('../server/services/dmService');
const { createMessageHandlers } = require('../server/routes/messages');
const { createMemoryStore } = require('./helpers/memoryStore');
const { createMemoryDmStore } = require('./helpers/memoryDmStore');

async function world() {
  let t = 1_700_000_000_000;
  const base = createMemoryStore(() => t);
  const cfg = { jwtSecret: 'q'.repeat(48), accessTtl: 900, refreshTtlDays: 30, otpTtl: 300, otpMaxAttempts: 5 };
  const auth = createAuthService({ store: base, config: cfg, now: () => t });
  const mk = async (n) => { await auth.register({ username: n, password: 'password123', displayName: n }, 'ip' + n); return base._users.find((u) => u.username === n); };
  const store = createMemoryDmStore(base, () => t);
  const dm = createDmService({ store, findUserByPublicId: base.findByPublicId });
  const events = []; dm.setEmitter((uid, evt, p) => events.push({ uid, evt, p }));
  return { base, store, dm, mk, events, h: createMessageHandlers({ dm }) };
}

test('send: stored, recipient pushed with from-card, sender sees "me"', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob');
  const r = await w.dm.send(a, b.public_id, '  hello <b>there</b> ');
  assert.equal(r.message.from, 'me'); assert.equal(r.message.body, 'hello bthere/b');
  assert.equal(w.events.length, 1); assert.equal(w.events[0].uid, b.id); assert.equal(w.events[0].evt, 'dm:message');
  assert.equal(w.events[0].p.message.from, 'them'); assert.equal(w.events[0].p.from.id, a.public_id);
  assert.equal(JSON.stringify(w.events[0]).includes('password'), false);
});

test('validation: empty, too long, non-string, self, unknown, banned', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob');
  await assert.rejects(w.dm.send(a, b.public_id, '   '), (e) => e.field === 'body');
  await assert.rejects(w.dm.send(a, b.public_id, 'x'.repeat(501)), (e) => e.field === 'body');
  await assert.rejects(w.dm.send(a, b.public_id, { a: 1 }), (e) => e.field === 'body');
  await assert.rejects(w.dm.send(a, a.public_id, 'hi'), (e) => e.code === 'self_message');
  await assert.rejects(w.dm.send(a, '12345678', 'hi'), (e) => e.status === 404);
  await assert.rejects(w.dm.send(a, 'abc', 'hi'), (e) => e.status === 404);
  b.banned = true; await assert.rejects(w.dm.send(a, b.public_id, 'hi'), (e) => e.status === 404);
  assert.equal(w.store._msgs.length, 0);
});

test('thread: only the two participants\' messages, oldest first, paging', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob'); const c = await w.mk('carol');
  for (let i = 1; i <= 5; i++) await w.dm.send(i % 2 ? a : b, (i % 2 ? b : a).public_id, 'm' + i);
  await w.dm.send(c, a.public_id, 'secret from carol');
  const th = await w.dm.thread(a, b.public_id, {});
  assert.deepEqual(th.messages.map((m) => m.body), ['m1', 'm2', 'm3', 'm4', 'm5']);
  assert.equal(th.messages[0].from, 'me'); assert.equal(th.messages[1].from, 'them');
  const page = await w.dm.thread(a, b.public_id, { limit: 2, beforeId: th.messages[4].id });
  assert.deepEqual(page.messages.map((m) => m.body), ['m3', 'm4']);
  const cth = await w.dm.thread(c, b.public_id, {}); assert.equal(cth.messages.length, 0); // carol cannot see alice-bob
});

test('conversations: last message, unread counts, markRead', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob'); const c = await w.mk('carol');
  await w.dm.send(b, a.public_id, 'b1'); await w.dm.send(b, a.public_id, 'b2'); await w.dm.send(c, a.public_id, 'c1');
  const cv = await w.dm.conversations(a, {});
  assert.equal(cv.conversations.length, 2); assert.equal(cv.conversations[0].peer.id, c.public_id);
  assert.equal(cv.conversations.find((x) => x.peer.id === b.public_id).unread, 2);
  assert.equal((await w.dm.unreadTotal(a)).unread, 3);
  assert.equal((await w.dm.markRead(a, b.public_id)).updated, 2);
  assert.equal((await w.dm.unreadTotal(a)).unread, 1);
  assert.equal((await w.dm.markRead(b, a.public_id)).updated, 0); // cannot mark someone else's received messages
});

test('handlers use authenticated user, ignore any sender in body', async () => {
  const w = await world(); const a = await w.mk('alice'); const b = await w.mk('bob'); const c = await w.mk('carol');
  const out = await w.h.send({ user: a, params: { id: b.public_id }, body: { body: 'hi', senderId: c.public_id, from: c.public_id } });
  assert.equal(out.status, 201); assert.equal(w.store._msgs[0].sender_id, a.id);
});

test('cleanBody strips control chars', () => { assert.equal(cleanBody('a\u0000b\u0007c'), 'abc'); });
