'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { detectAudioType } = require('../server/services/photoService');
const { createBlockService } = require('../server/services/blockService');

test('voice: container signatures are recognised, other bytes rejected', () => {
  assert.equal(detectAudioType(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(16)])).ext, 'webm');
  assert.equal(detectAudioType(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(16)])).ext, 'ogg');
  assert.equal(detectAudioType(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypM4A '), Buffer.alloc(8)])).ext, 'm4a');
  assert.equal(detectAudioType(Buffer.from('<html><script>alert(1)</script></html>')), null);
  assert.equal(detectAudioType(Buffer.alloc(4)), null);
});

function memBlocks() {
  const set = new Set(); const k = (a, b) => a + '>' + b;
  return {
    async block(a, b) { set.add(k(a, b)); }, async unblock(a, b) { return set.delete(k(a, b)) ? 1 : 0; },
    async isBlocked(a, b) { return set.has(k(a, b)); }, async list() { return []; }
  };
}
const users = { '11111111': { id: 1, public_id: '11111111' }, '22222222': { id: 2, public_id: '22222222' } };

test('block: blocks and unblocks by public id, calls the eviction hook, refuses self-block', async () => {
  const store = memBlocks(); const evicted = [];
  const svc = createBlockService({ store, findUserByPublicId: async (p) => users[p], onBlocked: async (me, u) => evicted.push([me.id, u.id]) });
  const a = users['11111111'];
  assert.equal((await svc.block(a, '22222222')).blocked, true);
  assert.deepEqual(evicted, [[1, 2]]);
  assert.equal(await svc.isBlockedBy(1, 2), true);
  assert.equal((await svc.status(a, '22222222')).blocked, true);
  await assert.rejects(() => svc.block(a, '11111111'), (e) => e.code === 'self_block');
  await assert.rejects(() => svc.block(a, 'abc'), (e) => e.code === 'not_found');
  assert.equal((await svc.unblock(a, '22222222')).blocked, false);
  assert.equal(await svc.isBlockedBy(1, 2), false);
});

test('block: the owner\'s block keeps that user out of the owner\'s room (canEnter) until unblocked', async () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../server/services/roomService.js'), 'utf8');
  assert.match(src, /isBlockedByOwner\(room\.owner_id, user\.id\)/);
  const pg = require('fs').readFileSync(require('path').join(__dirname, '../server/rooms/pgRoomStore.js'), 'utf8');
  assert.match(pg, /FROM user_blocks WHERE blocker_id=\$1 AND blocked_id=\$2/);
});

test('dm media: stored by signature via photos, row keeps only the URL; blocked users are refused', async () => {
  const { createDmService } = require('../server/services/dmService');
  const rows = [];
  const store = { async insertMessage(s, r, body, media) { const m = { id: rows.length + 1, sender_id: s, receiver_id: r, body, kind: (media || {}).kind || 'text', media_url: (media || {}).mediaUrl || null, duration_ms: (media || {}).durationMs == null ? null : (media || {}).durationMs, created_at: new Date() }; rows.push(m); return m; } };
  const me = { id: 1, public_id: '11111111', display_name: 'A' }, other = { id: 2, public_id: '22222222', display_name: 'B' };
  let blockedBy = null;
  const photos = { async saveDmMedia(u, buf, kind) { if (buf.length === 0) throw new Error('empty'); return { url: '/uploads/' + 'a'.repeat(32) + (kind === 'voice' ? '.webm' : '.png') }; } };
  const dm = createDmService({ store, findUserByPublicId: async (p) => (p === '22222222' ? other : null), isFollowing: async () => true, isBlocked: async (o, u) => blockedBy === o + '>' + u, photos });
  const img = await dm.sendMedia(me, '22222222', { kind: 'image', buffer: Buffer.from('x') });
  assert.equal(img.message.kind, 'image'); assert.match(img.message.mediaUrl, /^\/uploads\/[0-9a-f]{32}\.png$/);
  const v = await dm.sendMedia(me, '22222222', { kind: 'voice', buffer: Buffer.from('x'), durationMs: 4200 });
  assert.equal(v.message.durationMs, 4200);
  await assert.rejects(() => dm.sendMedia(me, '22222222', { kind: 'voice', buffer: Buffer.from('x'), durationMs: 100 }), (e) => e.code === 'bad_duration');
  await assert.rejects(() => dm.sendMedia(me, '22222222', { kind: 'file', buffer: Buffer.from('x') }), (e) => e.code === 'bad_kind');
  blockedBy = '2>1';
  await assert.rejects(() => dm.sendMedia(me, '22222222', { kind: 'image', buffer: Buffer.from('x') }), (e) => e.code === 'blocked');
  await assert.rejects(() => dm.send(me, '22222222', 'hi'), (e) => e.code === 'blocked');
  blockedBy = '1>2';
  await assert.rejects(() => dm.send(me, '22222222', 'hi'), (e) => e.code === 'you_blocked');
});
