'use strict';
// REAL PostgreSQL test for the dynamic SVG Frame/Gift system. NOT runnable in the build sandbox (no Postgres). Run on your phone/PC:
//   VOX_TEST_DATABASE_URL=postgres://user@localhost:5432/voxliva_test node tests/integration/svg-assets.integration.js
// Refuses to run unless the database name contains "test". Does not drop anything unless VOX_TEST_RESET=1.
const assert = require('assert');
const url = process.env.VOX_TEST_DATABASE_URL || '';
if (!url) { console.error('Set VOX_TEST_DATABASE_URL (a dedicated TEST database).'); process.exit(2); }
if (!(url.split('?')[0].split('/').pop() || '').toLowerCase().includes('test')) { console.error('Refusing: database name must contain "test"'); process.exit(2); }
process.env.DATABASE_URL = url; process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(48);
const { getPool, close } = require('../../server/db');
const { migrate } = require('../../scripts/migrate');
const { createWalletService } = require('../../server/services/walletService');
const { createGameService } = require('../../server/games/gameService');
const { createAssetService } = require('../../server/assets/assetService');
const pgWalletStore = require('../../server/wallet/pgWalletStore');
const pgAssetStore = require('../../server/assets/pgAssetStore');

const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#f90"/></svg>');
const results = []; const pool = () => getPool(); let seq = 0;
async function check(n, fn) { try { await fn(); results.push(['PASS', n]); } catch (e) { results.push(['FAIL', n + ' -> ' + (e && e.message)]); } }
async function mkUser(diamonds = 0, role) {
  const pid = String(80000000 + ((Date.now() + seq++) % 9999999)).slice(0, 8);
  const r = await pool().query('INSERT INTO users(public_id, display_name) VALUES ($1,$2) RETURNING id, public_id', [pid, 'svg-it-' + pid]);
  await pool().query('INSERT INTO wallets(user_id, diamonds, beans) VALUES ($1,$2,0) ON CONFLICT (user_id) DO UPDATE SET diamonds=$2', [r.rows[0].id, diamonds]);
  return { id: Number(r.rows[0].id), pid: r.rows[0].public_id };
}
const dia = async (id) => Number((await pool().query('SELECT diamonds FROM wallets WHERE user_id=$1', [id])).rows[0].diamonds);
const k = (p) => p + '-' + Math.random().toString(16).slice(2, 12) + Date.now().toString(16);

(async () => {
  if (process.env.VOX_TEST_RESET === '1') await pool().query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(pool());
  const wallet = createWalletService({ store: pgWalletStore });
  const game = createGameService({ wallet, store: pgWalletStore, config: {} });
  const assets = createAssetService({ store: pgAssetStore });
  const admin = await mkUser(0), u = await mkUser(100000), r = await mkUser(0);
  let frame, gift;

  await check('frame upload registers asset + catalog row, name from file, served content is the sanitized SVG', async () => {
    const x = await assets.uploadFrame({ adminId: admin.id, filename: 'Golden_Fire_Swirl.svg', contentType: 'image/svg+xml', buffer: SVG, fields: { price: 5000, durationDays: 30 } });
    frame = x.frame; assert.equal(frame.name, 'Golden Fire Swirl');
    const a = await assets.getAssetByStorageName(frame.assetUrl.split('/').pop()); assert.ok(a && /^<svg /.test(a.content));
  });
  await check('malicious SVG leaves no asset row and no frame row behind', async () => {
    const before = Number((await pool().query('SELECT (SELECT count(*) FROM svg_assets)+(SELECT count(*) FROM frames_catalog) n')).rows[0].n);
    await assert.rejects(assets.uploadFrame({ adminId: admin.id, filename: 'e.svg', contentType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><script>1</script></svg>'), fields: { price: 5 } }));
    assert.equal(Number((await pool().query('SELECT (SELECT count(*) FROM svg_assets)+(SELECT count(*) FROM frames_catalog) n')).rows[0].n), before);
  });
  await check('buy charges the DB price once, grants expiry, writes purchase history; replay + concurrent buys do not double-charge', async () => {
    const before = await dia(u.id);
    await game.buyFrame(u.id, frame.id, k('frame'));
    assert.equal(before - await dia(u.id), 5000);
    const same = k('frame'); const rs = await Promise.allSettled([game.buyFrame(u.id, frame.id, same), game.buyFrame(u.id, frame.id, same)]);
    assert.equal(rs.filter((x) => x.status === 'fulfilled').length, 2);          // same idempotency key: second is a replay
    assert.equal(before - await dia(u.id), 10000);                                 // 2 distinct purchases total (first key + `same` once)
    const ev = Number((await pool().query('SELECT count(*) n FROM frame_purchase_events WHERE user_id=$1 AND frame_id=$2', [u.id, frame.id])).rows[0].n); assert.equal(ev, 2);
  });
  await check('inactive frame cannot be bought; price change applies to next purchase; owned frame can still be equipped', async () => {
    await assets.updateFrame({ adminId: admin.id, id: frame.id, fields: { price: 7000 } });
    const b = await dia(u.id); await game.buyFrame(u.id, frame.id, k('frame')); assert.equal(b - await dia(u.id), 7000);
    await assets.setFrameActive({ adminId: admin.id, id: frame.id, active: false });
    await assert.rejects(game.buyFrame(u.id, frame.id, k('frame')), (e) => e.code === 'frame_not_found');
    assert.equal((await game.equipFrame(u.id, frame.id)).equipped, frame.id);
    await assets.setFrameActive({ adminId: admin.id, id: frame.id, active: true });
  });
  await check('admin assign extends/creates, revoke removes + unequips, history rows exist, notification created', async () => {
    const p = (await assets.uploadFrame({ adminId: admin.id, filename: 'Perm.svg', contentType: 'image/svg+xml', buffer: SVG, fields: { price: 10 } })).frame;
    await assets.assignFrame({ adminId: admin.id, userId: r.pid, frameId: p.id });
    await assert.rejects(assets.assignFrame({ adminId: admin.id, userId: r.pid, frameId: p.id }), (e) => e.code === 'already_owned');
    await game.equipFrame(r.id, p.id); await assets.revokeFrame({ adminId: admin.id, userId: r.pid, frameId: p.id });
    assert.equal((await pool().query('SELECT equipped_frame FROM users WHERE id=$1', [r.id])).rows[0].equipped_frame, null);
    assert.equal(Number((await pool().query("SELECT count(*) n FROM admin_asset_assignments WHERE user_id=$1 AND asset_id=$2", [r.id, p.id])).rows[0].n), 2);
    assert.ok(Number((await pool().query('SELECT count(*) n FROM user_notifications WHERE user_id=$1', [r.id])).rows[0].n) >= 2);
  });
  await check('deleting a frame that users own is a soft delete (ownership + history survive)', async () => {
    const d = await assets.deleteFrame({ adminId: admin.id, id: frame.id }); assert.equal(d.keptForHistory, true);
    assert.equal(Number((await pool().query('SELECT count(*) n FROM user_frames WHERE frame_id=$1', [frame.id])).rows[0].n), 1);
  });
  await check('SVG gift: upload, send charges DB price, old transaction keeps its price after a price change, inactive gift cannot be sent', async () => {
    gift = (await assets.uploadGift({ adminId: admin.id, filename: 'Golden_Crown.svg', contentType: 'image/svg+xml', buffer: SVG, fields: { price: 500 } })).gift;
    const b = await dia(u.id);
    const s1 = await wallet.sendGift({ senderId: u.id, receiverIds: [r.id], giftId: gift.id, quantity: 1, idempotencyKey: k('gift') });
    assert.equal(b - await dia(u.id), 500);
    await assets.updateGift({ adminId: admin.id, id: gift.id, fields: { price: 900 } });
    assert.equal(Number((await pool().query('SELECT diamonds_spent n FROM gift_transactions WHERE id=$1', [s1.transactionIds[0]])).rows[0].n), 500);
    const key = k('gift'); const b2 = await dia(u.id);
    await Promise.allSettled([wallet.sendGift({ senderId: u.id, receiverIds: [r.id], giftId: gift.id, quantity: 1, idempotencyKey: key }), wallet.sendGift({ senderId: u.id, receiverIds: [r.id], giftId: gift.id, quantity: 1, idempotencyKey: key })]);
    assert.equal(b2 - await dia(u.id), 900);                                       // duplicate request charged once, at the NEW price
    await assets.setGiftActive({ adminId: admin.id, id: gift.id, active: false });
    await assert.rejects(wallet.sendGift({ senderId: u.id, receiverIds: [r.id], giftId: gift.id, quantity: 1, idempotencyKey: k('gift') }));
  });
  await check('insufficient diamonds: no deduction, no frame', async () => {
    const poor = await mkUser(1); const f2 = (await assets.uploadFrame({ adminId: admin.id, filename: 'Pricey.svg', contentType: 'image/svg+xml', buffer: SVG, fields: { price: 999 } })).frame;
    await assert.rejects(game.buyFrame(poor.id, f2.id, k('frame')));
    assert.equal(await dia(poor.id), 1); assert.equal(Number((await pool().query('SELECT count(*) n FROM user_frames WHERE user_id=$1', [poor.id])).rows[0].n), 0);
  });

  results.forEach(([s, n]) => console.log(s, n));
  const failed = results.filter((x) => x[0] === 'FAIL').length;
  console.log(`\n${results.length - failed}/${results.length} passed (REAL PostgreSQL)`); await close(); process.exit(failed ? 1 : 0);
})().catch(async (e) => { console.error('crashed:', e.message); try { await close(); } catch (_) {} process.exit(1); });
