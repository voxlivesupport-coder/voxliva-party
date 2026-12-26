'use strict';
// Admin API for Custom Video Gifts. All routes need an admin session. Everything is additive: existing gifts, wallets and rooms are never touched.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { wrap } = require('./adapter');
const { requireAuth, requirePermission, requireModule } = require('../middleware/auth');
const db = require('../db');
const cg = require('../gifts/customGift');

const fail = (code, message, status = 400) => Object.assign(new Error(message), { code, message, status });
const COLS = 'id,name,description,diamond_cost,bean_reward,video_url,thumbnail_url,duration_ms,active,created_at';

function createCustomGiftHandlers({ hub, photos, dir, fsImpl = fs, pool = () => db.getPool() }) {
  const audit = (actor, action, target, details = {}) => pool().query('INSERT INTO audit_log(actor_id,action,target,details) VALUES($1,$2,$3,$4::jsonb)', [actor, action, String(target), JSON.stringify(details)]);
  const changed = () => { try { if (hub && typeof hub.broadcastGifts === 'function') hub.broadcastGifts(); } catch (_) { /* clients also re-read the catalog when the gift box opens */ } };
  const unlink = (url) => { if (/^\/uploads\/(gifts\/)?[0-9a-f]{32}\.[a-z0-9]+$/.test(String(url || ''))) fsImpl.promises.unlink(path.join(dir, url.replace(/^\/uploads\//, ''))).catch(() => {}); };
  return {
    list: async () => ({ body: { gifts: (await pool().query(`SELECT ${COLS} FROM gifts_catalog WHERE is_custom AND media_kind='video' AND deleted_at IS NULL ORDER BY created_at DESC, id`)).rows.map(cg.dto) } }),

    uploadVideo: async (c) => {
      const buf = c.body;
      if (!Buffer.isBuffer(buf) || !buf.length) throw fail('empty_upload', 'No video data');
      if (buf.length > cg.MAX_VIDEO_BYTES) throw fail('too_large', 'Video is too large (max 30 MB)', 413);
      const type = cg.detectVideoType(buf);
      if (!type) throw fail('bad_type', 'Only MP4 or WebM videos are allowed', 415);
      let durationMs; try { durationMs = cg.checkDuration(type, buf, c.query.durationMs); } catch (e) { if (e instanceof cg.CustomGiftError) throw fail(e.code, e.message, 400); throw e; }
      const name = `${crypto.randomBytes(16).toString('hex')}.${type.ext}`;
      await fsImpl.promises.mkdir(path.join(dir, 'gifts'), { recursive: true });
      await fsImpl.promises.writeFile(path.join(dir, 'gifts', name), buf, { mode: 0o644 });
      return { status: 201, body: { videoUrl: `/uploads/gifts/${name}`, durationMs, bytes: buf.length } };
    },
    uploadThumbnail: async (c) => {
      try { const r = await photos.saveImage(c.user, c.body); return { status: 201, body: { thumbnailUrl: r.photoUrl } }; }
      catch (e) { throw e; }
    },

    create: async (c) => {
      let v; try { v = cg.validateGiftInput(c.body || {}, true); } catch (e) { throw e instanceof cg.CustomGiftError ? fail(e.code, e.message) : e; }
      const id = cg.newGiftId();
      const r = await pool().query(`INSERT INTO gifts_catalog(id,name,category,diamond_cost,bean_reward,active,is_custom,description,video_url,thumbnail_url,duration_ms,created_by)
        VALUES($1,$2,'customized',$3,$4,$5,true,$6,$7,$8,$9,$10) RETURNING ${COLS}`,
      [id, v.name, v.diamondCost, v.beanReward, c.body.active === false ? false : true, v.description, v.videoUrl, v.thumbnailUrl, Math.min(Math.max(Number(v.durationMs) || 8000, 1000), 15000), c.user.id]);
      await audit(c.user.id, 'gift.custom.create', id, { name: v.name, diamondCost: v.diamondCost });
      changed();
      return { status: 201, body: { gift: cg.dto(r.rows[0]) } };
    },

    update: async (c) => {
      const id = String(c.params.id || '');
      let v; try { v = cg.validateGiftInput(c.body || {}, false); } catch (e) { throw e instanceof cg.CustomGiftError ? fail(e.code, e.message) : e; }
      const cur = (await pool().query(`SELECT video_url, thumbnail_url FROM gifts_catalog WHERE id=$1 AND is_custom AND media_kind='video' AND deleted_at IS NULL`, [id])).rows[0];
      if (!cur) throw fail('not_found', 'Gift not found', 404);
      const sets = [], vals = [id]; const set = (col, val) => { vals.push(val); sets.push(`${col}=$${vals.length}`); };
      if (v.name !== undefined) set('name', v.name);
      if (v.description !== undefined) set('description', v.description);
      if (v.diamondCost !== undefined) set('diamond_cost', v.diamondCost);
      if (v.beanReward !== undefined) set('bean_reward', v.beanReward);
      if (v.videoUrl !== undefined) { set('video_url', v.videoUrl); set('duration_ms', Math.min(Math.max(Number(v.durationMs) || 8000, 1000), 15000)); }
      if (v.thumbnailUrl !== undefined) set('thumbnail_url', v.thumbnailUrl);
      if (!sets.length) throw fail('nothing_to_update', 'Nothing to change');
      const r = await pool().query(`UPDATE gifts_catalog SET ${sets.join(', ')}, updated_at=now() WHERE id=$1 RETURNING ${COLS}`, vals);
      if (v.videoUrl !== undefined && v.videoUrl !== cur.video_url) unlink(cur.video_url);
      if (v.thumbnailUrl !== undefined && v.thumbnailUrl !== cur.thumbnail_url) unlink(cur.thumbnail_url);
      await audit(c.user.id, 'gift.custom.update', id, Object.keys(v).reduce((o, k) => (k === 'videoUrl' || k === 'thumbnailUrl' ? o : { ...o, [k]: v[k] }), {}));
      changed();
      return { body: { gift: cg.dto(r.rows[0]) } };
    },

    setActive: async (c) => {
      const action = String(c.body.action || '');
      if (action !== 'enable' && action !== 'disable') throw fail('invalid_action', 'Unsupported gift action');
      const r = await pool().query(`UPDATE gifts_catalog SET active=$2, updated_at=now() WHERE id=$1 AND is_custom AND media_kind='video' AND deleted_at IS NULL RETURNING ${COLS}`, [String(c.params.id || ''), action === 'enable']);
      if (!r.rowCount) throw fail('not_found', 'Gift not found', 404);
      await audit(c.user.id, 'gift.custom.' + action, c.params.id, {});
      changed();
      return { body: { gift: cg.dto(r.rows[0]) } };
    },

    // Gifts that were ever sent are kept (hidden + disabled) so gift history, rankings and the ledger stay intact; unused gifts are removed completely.
    remove: async (c) => {
      const id = String(c.params.id || '');
      const g = (await pool().query(`SELECT video_url, thumbnail_url FROM gifts_catalog WHERE id=$1 AND is_custom AND media_kind='video' AND deleted_at IS NULL`, [id])).rows[0];
      if (!g) throw fail('not_found', 'Gift not found', 404);
      const used = (await pool().query('SELECT 1 FROM gift_transactions WHERE gift_id=$1 LIMIT 1', [id])).rowCount > 0;
      if (used) await pool().query('UPDATE gifts_catalog SET active=false, deleted_at=now(), updated_at=now() WHERE id=$1', [id]);
      else { await pool().query('DELETE FROM gifts_catalog WHERE id=$1', [id]); unlink(g.video_url); unlink(g.thumbnail_url); }
      await audit(c.user.id, 'gift.custom.delete', id, { kept: used });
      changed();
      return { body: { deleted: true, keptForHistory: used } };
    }
  };
}

function mountCustomGiftRoutes(app, { authService, limiting, hub, photos, express, dir }) {
  const h = createCustomGiftHandlers({ hub, photos, dir });
  const admin = [requireAuth(authService), requireModule('gifts')];
  const lim = limiting.expressLimit(limiting.createLimiter({ windowMs: 60000, max: 60 }), (req) => String(req.user.id));
  const upLim = limiting.expressLimit(limiting.createLimiter({ windowMs: 60000, max: 20 }), (req) => 'up' + req.user.id);
  app.get('/api/admin/custom-gifts', ...admin, wrap(h.list));
  app.post('/api/admin/custom-gifts/video', ...admin, upLim, express.raw({ type: ['video/mp4', 'video/webm'], limit: cg.MAX_VIDEO_BYTES }), wrap(h.uploadVideo));
  app.post('/api/admin/custom-gifts/thumbnail', ...admin, upLim, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '6mb' }), wrap(h.uploadThumbnail));
  app.post('/api/admin/custom-gifts', ...admin, lim, wrap(h.create));
  app.put('/api/admin/custom-gifts/:id', ...admin, lim, wrap(h.update));
  app.post('/api/admin/custom-gifts/:id/action', ...admin, lim, wrap(h.setActive));
  app.delete('/api/admin/custom-gifts/:id', ...admin, lim, wrap(h.remove));
}
module.exports = { mountCustomGiftRoutes, createCustomGiftHandlers };
