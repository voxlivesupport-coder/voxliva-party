'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { requireAdmin } = require('../server/middleware/auth');
const { mountSvgAssetRoutes, createSvgAssetHandlers } = require('../server/routes/svgAssets');
const { createAssetService } = require('../server/assets/assetService');
const { createMemoryAssetStore } = require('./helpers/memoryAssetStore');

function capture() {
  const routes = []; const rec = (m) => (path, ...h) => routes.push({ m, path, h });
  const app = { get: rec('GET'), post: rec('POST'), put: rec('PUT'), delete: rec('DELETE') };
  const store = createMemoryAssetStore({ users: [] });
  mountSvgAssetRoutes(app, { authService: { verifyAccessToken() {} }, limiting: { expressLimit: () => (q, r, n) => n(), createLimiter: () => ({}) }, hub: null, express: { raw: () => (q, r, n) => n() }, store, assets: createAssetService({ store }) });
  return routes;
}
test('every /api/admin SVG route carries a server-side permission guard; user routes need auth only', () => {
  const routes = capture(); const admin = routes.filter((r) => r.path.startsWith('/api/admin/'));
  assert.ok(admin.length >= 13);
  for (const r of admin) assert.ok(r.h.some((m) => typeof m.permission === 'string'), r.m + ' ' + r.path + ' lacks a permission guard');
  for (const r of routes.filter((x) => x.path.startsWith('/api/notifications'))) assert.ok(!r.h.some((m) => typeof m.permission === 'string') && r.h.length >= 2);
  assert.ok(routes.some((r) => r.path === '/assets/svg/:name'));
});
test('upload handler passes the raw body + content type to the service; client price is only a field, never a sale price', async () => {
  const store = createMemoryAssetStore({ users: [] }); const assets = createAssetService({ store });
  const h = createSvgAssetHandlers({ assets, hub: null });
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>');
  const r = await h.uploadFrame({ user: { id: 1 }, query: { filename: 'Love_Frame.svg', price: '120', evil: 'x' }, headers: { 'content-type': 'image/svg+xml' }, body: svg });
  assert.equal(r.status, 201); assert.equal(r.body.frame.name, 'Love Frame'); assert.equal(r.body.frame.price, 120);
  await assert.rejects(h.uploadFrame({ user: { id: 1 }, query: { filename: 'a.svg', price: '5' }, headers: { 'content-type': 'text/plain' }, body: svg }), (e) => e.status === 415);
});

test('migration 017 seeds the two supplied SVGA frames (inactive) and their files exist', () => {
  const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
  const sql = fs.readFileSync(path.join(root, 'database/migrations/017_seller_and_gorilla_frames.sql'), 'utf8');
  for (const id of ['seller_treasure', 'super_admin_gorilla']) assert.ok(sql.includes("'" + id + "'"));
  assert.ok(/false, 2\.220/.test(sql));
  for (const f of ['seller_treasure_frame.svga', 'super_admin_gorilla_frame.svga']) assert.ok(fs.statSync(path.join(root, 'public/assets', f)).size > 100000);
});
