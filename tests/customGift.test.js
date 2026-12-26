'use strict';
const test = require('node:test');
const assert = require('node:assert');
const cg = require('../server/gifts/customGift');
const { createCustomGiftHandlers } = require('../server/routes/customGifts');

function box(type, payload) { const b = Buffer.alloc(8 + payload.length); b.writeUInt32BE(b.length, 0); b.write(type, 4, 'latin1'); payload.copy(b, 8); return b; }
function mp4(ms, timescale = 1000) {
  const mv = Buffer.alloc(100); mv.writeUInt32BE(timescale, 12); mv.writeUInt32BE(Math.round(ms * timescale / 1000), 16);
  return Buffer.concat([box('ftyp', Buffer.from('isom0000isom', 'latin1')), box('moov', box('mvhd', mv)), box('mdat', Buffer.alloc(64))]);
}
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(40)]);

test('detects video type by magic bytes, not by name', () => {
  assert.strictEqual(cg.detectVideoType(mp4(8000)).ext, 'mp4');
  assert.strictEqual(cg.detectVideoType(WEBM).ext, 'webm');
  assert.strictEqual(cg.detectVideoType(Buffer.from('<html><script>alert(1)</script></html>')), null);
});
test('reads mp4 duration from mvhd (also with another timescale)', () => {
  assert.strictEqual(cg.mp4DurationMs(mp4(8000)), 8000);
  assert.strictEqual(cg.mp4DurationMs(mp4(9500, 90000)), 9500);
  assert.strictEqual(cg.mp4DurationMs(Buffer.alloc(50)), null);
});
test('duration must be 7-10 s (mp4: real value wins over the declared one)', () => {
  const t = { ext: 'mp4' };
  assert.strictEqual(cg.checkDuration(t, mp4(8000), 1), 8000);
  assert.throws(() => cg.checkDuration(t, mp4(3000), 8000), /7 to 10/);
  assert.throws(() => cg.checkDuration(t, mp4(15000), 8000), /7 to 10/);
  assert.strictEqual(cg.checkDuration({ ext: 'webm' }, WEBM, 9000), 9000);
  assert.throws(() => cg.checkDuration({ ext: 'webm' }, WEBM, 12000), /7 to 10/);
  assert.throws(() => cg.checkDuration({ ext: 'webm' }, WEBM, undefined), /length/);
});
test('input validation: price, name, media paths', () => {
  const ok = { name: ' Rose ', description: 'd', diamondCost: 500, videoUrl: '/uploads/gifts/' + 'a'.repeat(32) + '.mp4', thumbnailUrl: '/uploads/' + 'b'.repeat(32) + '.png', durationMs: 8000 };
  const v = cg.validateGiftInput(ok, true);
  assert.strictEqual(v.name, 'Rose'); assert.strictEqual(v.beanReward, 0); assert.strictEqual(v.diamondCost, 500);
  for (const bad of [{ diamondCost: 0 }, { diamondCost: -5 }, { diamondCost: 1.5 }, { diamondCost: '12abc' }, { name: '   ' }, { videoUrl: 'https://evil.example/x.mp4' }, { videoUrl: '/uploads/gifts/../../etc/passwd' }, { thumbnailUrl: '/uploads/gifts/' + 'a'.repeat(32) + '.mp4' }, { videoUrl: '/uploads/' + 'b'.repeat(32) + '.png' }]) {
    assert.throws(() => cg.validateGiftInput({ ...ok, ...bad }, true), cg.CustomGiftError, JSON.stringify(bad));
  }
  assert.deepStrictEqual(cg.validateGiftInput({ diamondCost: 20 }, false), { diamondCost: 20 });
});

function fakeEnv() {
  const calls = []; const files = new Map(); let used = false;
  const pool = { query: async (sql, vals) => { calls.push([sql, vals]); if (/FROM gift_transactions/.test(sql)) return { rowCount: used ? 1 : 0, rows: [] };
    if (/^INSERT INTO gifts_catalog/.test(sql.trim())) return { rowCount: 1, rows: [{ id: vals[0], name: vals[1], description: vals[5], diamond_cost: vals[2], bean_reward: vals[3], video_url: vals[6], thumbnail_url: vals[7], duration_ms: vals[8], active: vals[4] }] };
    if (/^SELECT video_url/.test(sql.trim())) return { rowCount: 1, rows: [{ video_url: '/uploads/gifts/' + 'a'.repeat(32) + '.mp4', thumbnail_url: '/uploads/' + 'b'.repeat(32) + '.png' }] };
    return { rowCount: 1, rows: [] }; } };
  const fsImpl = { promises: { mkdir: async () => {}, writeFile: async (p, b) => files.set(p, b), unlink: async (p) => { files.delete(p); } } };
  let bc = 0; const hub = { broadcastGifts: () => { bc++; } };
  const h = createCustomGiftHandlers({ hub, photos: { saveImage: async () => ({ photoUrl: '/uploads/' + 'c'.repeat(32) + '.png' }) }, dir: '/tmp/up', fsImpl, pool: () => pool });
  return { h, calls, files, hub, bc: () => bc, setUsed: (u) => { used = u; } };
}
test('video upload stores the file under gifts/ and rejects bad type / length / size', async () => {
  const e = fakeEnv();
  const r = await e.h.uploadVideo({ body: mp4(8000), query: {}, user: { id: 1 } });
  assert.match(r.body.videoUrl, /^\/uploads\/gifts\/[0-9a-f]{32}\.mp4$/); assert.strictEqual(r.body.durationMs, 8000); assert.strictEqual(e.files.size, 1);
  await assert.rejects(() => e.h.uploadVideo({ body: Buffer.from('not a video at all, plain text'), query: {}, user: { id: 1 } }), { code: 'bad_type' });
  await assert.rejects(() => e.h.uploadVideo({ body: mp4(2000), query: {}, user: { id: 1 } }), { code: 'bad_duration' });
  await assert.rejects(() => e.h.uploadVideo({ body: {}, query: {}, user: { id: 1 } }), { code: 'empty_upload' });
  assert.strictEqual(e.files.size, 1);
});
test('create publishes as an active "customized" gift, writes an audit row and tells clients', async () => {
  const e = fakeEnv();
  const r = await e.h.create({ user: { id: 7 }, body: { name: 'Fire', description: 'x', diamondCost: 600000, videoUrl: '/uploads/gifts/' + 'a'.repeat(32) + '.mp4', thumbnailUrl: '/uploads/' + 'b'.repeat(32) + '.png', durationMs: 8200 } });
  assert.strictEqual(r.status, 201); assert.match(r.body.gift.id, /^cg_[0-9a-f]{16}$/); assert.strictEqual(r.body.gift.active, true); assert.strictEqual(r.body.gift.diamondCost, 600000);
  assert.ok(e.calls.some(([s]) => /INSERT INTO audit_log/.test(s))); assert.strictEqual(e.bc(), 1);
  await assert.rejects(() => e.h.create({ user: { id: 7 }, body: { name: 'x', diamondCost: 0 } }), { code: 'invalid_price' });
});
test('delete: unused gift is removed with its files, a gift that was sent is kept hidden', async () => {
  const e = fakeEnv();
  e.files.set('/tmp/up/gifts/' + 'a'.repeat(32) + '.mp4', Buffer.alloc(1));
  let r = await e.h.remove({ user: { id: 1 }, params: { id: 'cg_1' } });
  assert.strictEqual(r.body.keptForHistory, false); assert.ok(e.calls.some(([s]) => /^DELETE FROM gifts_catalog/.test(s)));
  const e2 = fakeEnv(); e2.setUsed(true);
  r = await e2.h.remove({ user: { id: 1 }, params: { id: 'cg_1' } });
  assert.strictEqual(r.body.keptForHistory, true); assert.ok(!e2.calls.some(([s]) => /^DELETE FROM gifts_catalog/.test(s))); assert.ok(e2.calls.some(([s]) => /SET active=false, deleted_at=now\(\)/.test(s)));
});
test('enable / disable only accept those two actions', async () => {
  const e = fakeEnv();
  await assert.rejects(() => e.h.setActive({ user: { id: 1 }, params: { id: 'cg_1' }, body: { action: 'drop' } }), { code: 'invalid_action' });
});
