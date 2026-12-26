'use strict';
// Pure helpers for admin-uploaded video gifts (no I/O, unit-tested).
const crypto = require('crypto');

const MIN_MS = 7000, MAX_MS = 10000, TOLERANCE_MS = 250;   // container timestamps are rounded; 6.75 s .. 10.25 s is accepted
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;

class CustomGiftError extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; } }

// Magic-byte detection (the client Content-Type is never trusted).
function detectVideoType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null;
  if (buf.slice(4, 8).toString('latin1') === 'ftyp') return { ext: 'mp4', mime: 'video/mp4' };
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return { ext: 'webm', mime: 'video/webm' };
  return null;
}

// Reads the movie duration (ms) from an MP4 'moov/mvhd' box. Returns null when it cannot be read (e.g. 'moov' at the very end of a huge file is still found: we walk top-level boxes).
function mp4DurationMs(buf) {
  try {
    const find = (start, end, type) => {
      let p = start;
      while (p + 8 <= end) {
        let size = buf.readUInt32BE(p); const t = buf.slice(p + 4, p + 8).toString('latin1'); let hdr = 8;
        if (size === 1) { size = Number(buf.readBigUInt64BE(p + 8)); hdr = 16; } else if (size === 0) size = end - p;
        if (size < hdr || p + size > end) return null;
        if (t === type) return { start: p + hdr, end: p + size };
        p += size;
      }
      return null;
    };
    const moov = find(0, buf.length, 'moov'); if (!moov) return null;
    const mvhd = find(moov.start, moov.end, 'mvhd'); if (!mvhd) return null;
    const v = buf[mvhd.start];
    let timescale, duration;
    if (v === 1) { timescale = buf.readUInt32BE(mvhd.start + 20); duration = Number(buf.readBigUInt64BE(mvhd.start + 24)); }
    else { timescale = buf.readUInt32BE(mvhd.start + 12); duration = buf.readUInt32BE(mvhd.start + 16); }
    if (!timescale) return null;
    return Math.round((duration / timescale) * 1000);
  } catch (_) { return null; }
}

// The duration that is stored: the real value read from the file when the container exposes it (mp4), otherwise the value the admin page measured in the browser.
function checkDuration(type, buf, declaredMs) {
  const real = type.ext === 'mp4' ? mp4DurationMs(buf) : null;
  const ms = real != null ? real : Number(declaredMs);
  if (!Number.isFinite(ms)) throw new CustomGiftError('duration_unknown', 'Could not determine the video length');
  if (ms < MIN_MS - TOLERANCE_MS || ms > MAX_MS + TOLERANCE_MS) throw new CustomGiftError('bad_duration', `Video must be 7 to 10 seconds long (this one is ${(ms / 1000).toFixed(1)} s)`);
  return Math.min(Math.max(Math.round(ms), 1000), 15000);
}

const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const MEDIA_URL = /^\/uploads\/(gifts\/[0-9a-f]{32}\.(mp4|webm)|[0-9a-f]{32}\.(jpg|png|webp))$/;

function newGiftId() { return 'cg_' + crypto.randomBytes(8).toString('hex'); }

// Validates the JSON body of create (full = true) / edit (full = false). Returns only the fields that were supplied on edit.
function validateGiftInput(b, full) {
  const out = {};
  const has = (k) => b[k] !== undefined;
  if (full || has('name')) { out.name = clean(b.name, 60); if (out.name.length < 1) throw new CustomGiftError('invalid_name', 'Gift name is required'); }
  if (full || has('description')) out.description = clean(b.description, 300);
  if (full || has('diamondCost')) { const c = Number(b.diamondCost); if (!Number.isSafeInteger(c) || c < 1 || c > 1e9) throw new CustomGiftError('invalid_price', 'Diamond price must be a whole number from 1 to 1,000,000,000'); out.diamondCost = c; }
  if (has('beanReward')) { const r = Number(b.beanReward); if (!Number.isSafeInteger(r) || r < 0 || r > 1e9) throw new CustomGiftError('invalid_reward', 'Bean reward must be a whole number >= 0'); out.beanReward = r; } else if (full) out.beanReward = 0;
  for (const [k, label] of [['videoUrl', 'Video'], ['thumbnailUrl', 'Thumbnail']]) {
    if (full || has(k)) { const u = String(b[k] || ''); if (!MEDIA_URL.test(u)) throw new CustomGiftError('invalid_media', `${label} must be uploaded first`); out[k] = u; }
  }
  if (out.videoUrl && !/^\/uploads\/gifts\//.test(out.videoUrl)) throw new CustomGiftError('invalid_media', 'Video must be uploaded first');
  if (out.thumbnailUrl && /^\/uploads\/gifts\//.test(out.thumbnailUrl)) throw new CustomGiftError('invalid_media', 'Thumbnail must be an image');
  if (has('durationMs')) { const d = Number(b.durationMs); if (!Number.isFinite(d)) throw new CustomGiftError('invalid_duration', 'Invalid duration'); out.durationMs = Math.round(d); }
  return out;
}

const dto = (g) => ({ id: g.id, name: g.name, description: g.description || '', diamondCost: Number(g.diamond_cost), beanReward: Number(g.bean_reward), videoUrl: g.video_url, thumbnailUrl: g.thumbnail_url, durationMs: g.duration_ms == null ? null : Number(g.duration_ms), active: !!g.active, createdAt: g.created_at });

module.exports = { MIN_MS, MAX_MS, MAX_VIDEO_BYTES, CustomGiftError, detectVideoType, mp4DurationMs, checkDuration, validateGiftInput, newGiftId, MEDIA_URL, dto };
