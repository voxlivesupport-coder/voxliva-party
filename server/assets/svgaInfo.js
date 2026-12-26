'use strict';
// Reads the header facts of an SVGA 2.x movie (size, fps, frame count, audio) WITHOUT decoding any picture.
// Used by the admin upload so the panel can show "720x1280, 15 fps, 6.0 s, has sound" and so we can refuse an empty movie.
// SVGA 1.x (zip) files return null: they still play, we just have no header facts for them.
const zlib = require('zlib');

function varint(b, i) { let r = 0, s = 0; for (;;) { if (i >= b.length) throw new Error('truncated'); const c = b[i++]; r += (c & 0x7f) * 2 ** s; s += 7; if (c < 0x80) return [r, i]; } }

function* fieldsOf(b) {
  let i = 0;
  while (i < b.length) {
    let k; [k, i] = varint(b, i); const f = Math.floor(k / 8), t = k & 7;
    if (t === 0) { let v; [v, i] = varint(b, i); yield { f, t, v }; }
    else if (t === 2) { let l; [l, i] = varint(b, i); if (i + l > b.length) throw new Error('truncated'); yield { f, t, v: b.subarray(i, i + l) }; i += l; }
    else if (t === 5) { yield { f, t, v: b.subarray(i, i + 4) }; i += 4; }
    else if (t === 1) { yield { f, t, v: b.subarray(i, i + 8) }; i += 8; }
    else throw new Error('bad wire type');
  }
}

function inspectSvga(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer[0] !== 0x78) return null;                // SVGA 2.x only
  let movie; try { movie = zlib.inflateSync(buffer, { maxOutputLength: 64 * 1024 * 1024 }); } catch (_) { return null; }
  const info = { width: null, height: null, fps: null, frames: null, hasAudio: false, images: 0, sprites: 0 };
  try {
    for (const { f, t, v } of fieldsOf(movie)) {
      if (f === 2 && t === 2) {
        for (const p of fieldsOf(v)) {
          if (p.f === 1 && p.t === 5) info.width = Math.round(p.v.readFloatLE(0));
          else if (p.f === 2 && p.t === 5) info.height = Math.round(p.v.readFloatLE(0));
          else if (p.f === 3 && p.t === 0) info.fps = p.v;
          else if (p.f === 4 && p.t === 0) info.frames = p.v;
        }
      } else if (f === 3 && t === 2) info.images++;
      else if (f === 4 && t === 2) info.sprites++;
      else if (f === 5 && t === 2) info.hasAudio = true;
    }
  } catch (_) { return null; }
  info.seconds = info.fps && info.frames ? Math.round((info.frames / info.fps) * 100) / 100 : null;
  return info;
}
// A still picture for the shop card: the biggest (= busiest) picture from the middle half of the movie, returned as the raw bytes stored inside the file
// (no decoding, so no image library is needed). null when the file is SVGA 1.x or holds no picture.
function extractPoster(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer[0] !== 0x78) return null;
  let movie; try { movie = zlib.inflateSync(buffer, { maxOutputLength: 64 * 1024 * 1024 }); } catch (_) { return null; }
  const pics = [];
  try {
    for (const { f, t, v } of fieldsOf(movie)) {
      if (f !== 3 || t !== 2) continue;
      let key = '', val = null;
      for (const e of fieldsOf(v)) { if (e.f === 1) key = e.v.toString('utf8'); else if (e.f === 2) val = e.v; }
      if (!val || val.length < 16) continue;
      const mime = val.subarray(0, 4).toString('latin1') === 'RIFF' ? 'image/webp' : (val[0] === 0x89 && val[1] === 0x50 ? 'image/png' : (val[0] === 0xff && val[1] === 0xd8 ? 'image/jpeg' : null));
      if (mime) pics.push({ key, val, mime });
    }
  } catch (_) { return null; }
  if (!pics.length) return null;
  pics.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const mid = pics.slice(Math.floor(pics.length / 4), Math.ceil((pics.length * 3) / 4) || 1);
  const best = (mid.length ? mid : pics).reduce((m, x) => (x.val.length > m.val.length ? x : m));
  return { bytes: Buffer.from(best.val), mime: best.mime };
}
module.exports = { inspectSvga, extractPoster };
