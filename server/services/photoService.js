'use strict';
// Profile photo upload: validates by magic bytes (never trusts client Content-Type), size-limited, random filenames.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class UploadError extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; } }

function detectImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  const head6 = buf.slice(0, 6).toString('latin1');
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return { ext: 'gif', mime: 'image/gif' };   // animated profile pictures; an <img> never runs script
  return null; // SVG/HTML etc. are rejected on purpose (script-capable)
}

// Voice notes: container signature only (the browser records WebM/Ogg/MP4); the stored file is served as a static asset, never executed.
function detectAudioType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return { ext: 'webm', mime: 'audio/webm' };
  if (buf.slice(0, 4).toString('latin1') === 'OggS') return { ext: 'ogg', mime: 'audio/ogg' };
  if (buf.slice(4, 8).toString('latin1') === 'ftyp') return { ext: 'm4a', mime: 'audio/mp4' };
  if (buf.slice(0, 3).toString('latin1') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return { ext: 'mp3', mime: 'audio/mpeg' };
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WAVE') return { ext: 'wav', mime: 'audio/wav' };
  return null;
}

function createPhotoService({ config, store, fsImpl = fs }) {
  const dir = path.resolve(config.storage.dir);
  return {
    dir,
    // Stores an image file and returns its URL WITHOUT touching the user's profile (room cover photos).
    async saveImage(user, buffer) {
      if (user.dp_banned) throw new UploadError('dp_banned', 'Photo uploads are disabled for this account', 403);
      if (config.storage.driver !== 'local') throw new UploadError('storage_unsupported', 'Only local storage driver is implemented', 501);
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new UploadError('empty_upload', 'No image data received. Please choose a JPEG, PNG, WebP or GIF photo.');
      if (buffer.length > config.storage.maxBytes) throw new UploadError('too_large', 'Image too large', 413);
      const t = detectImageType(buffer);
      if (!t) throw new UploadError('bad_type', 'Only JPEG, PNG, WebP or GIF images are allowed', 415);
      const name = `${crypto.randomBytes(16).toString('hex')}.${t.ext}`;
      await fsImpl.promises.mkdir(dir, { recursive: true });
      await fsImpl.promises.writeFile(path.join(dir, name), buffer, { mode: 0o644 });
      return { photoUrl: `/uploads/${name}` };
    },
    // Profile background picture (same validation as the avatar; JPEG/PNG/WebP/GIF).
    async saveBackground(user, buffer) {
      const { photoUrl } = await this.saveImage(user, buffer);
      const old = user.profile_bg_url;
      const updated = await store.updateProfile(user.id, { profile_bg_url: photoUrl });
      if (old && /^\/uploads\/[0-9a-f]{32}\.(jpg|png|webp|gif)$/.test(old)) fsImpl.promises.unlink(path.join(dir, path.basename(old))).catch(() => {});
      return { backgroundUrl: updated.profile_bg_url };
    },
    async clearBackground(user) {
      const old = user.profile_bg_url;
      await store.updateProfile(user.id, { profile_bg_url: null });
      if (old && /^\/uploads\/[0-9a-f]{32}\.(jpg|png|webp|gif)$/.test(old)) fsImpl.promises.unlink(path.join(dir, path.basename(old))).catch(() => {});
      return { backgroundUrl: null };
    },
    // Private-message attachment: kind 'image' | 'voice'. Returns the stored URL only; the DM row is written by dmService.
    async saveDmMedia(user, buffer, kind) {
      if (config.storage.driver !== 'local') throw new UploadError('storage_unsupported', 'Only local storage driver is implemented', 501);
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new UploadError('empty_upload', 'No file data received.');
      if (kind === 'image') {
        if (user.dp_banned) throw new UploadError('dp_banned', 'Photo uploads are disabled for this account', 403);
        if (buffer.length > config.storage.maxBytes) throw new UploadError('too_large', 'Image too large', 413);
        const t = detectImageType(buffer); if (!t) throw new UploadError('bad_type', 'Only JPEG, PNG, WebP or GIF images are allowed', 415);
        return this._writeFile(buffer, t);
      }
      if (kind === 'voice') {
        if (buffer.length > 3 * 1024 * 1024) throw new UploadError('too_large', 'Voice message too large', 413);
        const t = detectAudioType(buffer); if (!t) throw new UploadError('bad_type', 'Unsupported audio format', 415);
        return this._writeFile(buffer, t);
      }
      throw new UploadError('bad_kind', 'Unknown attachment type');
    },
    async _writeFile(buffer, t) {
      const name = `${crypto.randomBytes(16).toString('hex')}.${t.ext}`;
      await fsImpl.promises.mkdir(dir, { recursive: true });
      await fsImpl.promises.writeFile(path.join(dir, name), buffer, { mode: 0o644 });
      return { url: `/uploads/${name}`, mime: t.mime };
    },
    async savePhoto(user, buffer) {
      if (user.dp_banned) throw new UploadError('dp_banned', 'Profile photo uploads are disabled for this account', 403);
      if (config.storage.driver !== 'local') throw new UploadError('storage_unsupported', 'Only local storage driver is implemented', 501);
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new UploadError('empty_upload', 'No image data received. Please choose a JPEG, PNG, WebP or GIF photo.');
      if (buffer.length > config.storage.maxBytes) throw new UploadError('too_large', 'Image too large', 413);
      const t = detectImageType(buffer);
      if (!t) throw new UploadError('bad_type', 'Only JPEG, PNG, WebP or GIF images are allowed', 415);
      const name = `${crypto.randomBytes(16).toString('hex')}.${t.ext}`;
      await fsImpl.promises.mkdir(dir, { recursive: true });
      await fsImpl.promises.writeFile(path.join(dir, name), buffer, { mode: 0o644 });
      const old = user.photo_url;
      const updated = await store.updateProfile(user.id, { photo_url: `/uploads/${name}` });
      if (old && /^\/uploads\/[0-9a-f]{32}\.(jpg|png|webp|gif)$/.test(old)) fsImpl.promises.unlink(path.join(dir, path.basename(old))).catch(() => {});
      return { photoUrl: updated.photo_url };
    }
  };
}
module.exports = { createPhotoService, detectImageType, detectAudioType, UploadError };
