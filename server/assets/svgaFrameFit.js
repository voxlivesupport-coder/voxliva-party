'use strict';
// Automatic avatar-frame fitting for animated (.svga, SVGA 2.x) frames.
//
// A frame is a decorative ring with a transparent OPENING that must sit exactly on the profile photo. The client draws the photo as a circle
// of diameter P and the frame box as P * fit.size, with the photo centre at (fit.cx, fit.cy) of that box (see public/js/vox-frame.js).
// Until now an admin had to guess size/cx/cy by hand; a wrong guess leaves an empty gap around the photo (the "ফাঁকা" ring bug).
// This module measures the opening from the file itself so every uploaded frame lands on the photo automatically:
//   1. decode the movie (images + per-frame sprite transforms) and composite ONLY the alpha channel of a few evenly spaced frames,
//   2. treat pixels that are almost fully opaque as "frame art", everything else as open,
//   3. take the open region around the middle of the canvas that does not touch the canvas border (this is the photo opening),
//   4. size = canvas / widest row of the opening, cx = centre of the widest rows, cy = mean(centre of widest rows, centre of the bounding box).
// The result is the median over the sampled frames, so a particle drifting through the opening in one frame does not move it.
// Pure Node (zlib only, no image library). Returns null whenever the movie cannot be measured confidently - callers then keep the old default.
const zlib = require('zlib');

const SOLID_ALPHA = 245;      // alpha (0-255) from which a pixel counts as frame art
const MAX_WORK_PX = 640;      // measurement canvas is never larger than this
const MAX_SAMPLES = 9;        // frames sampled across the animation
const MIN_SIZE = 1.05, MAX_SIZE = 3.5; // plausible fit.size range; anything else = measurement failed

// ---------- protobuf (just enough of SVGA 2.x: MovieEntity) ----------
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
const f32 = (b) => b.readFloatLE(0);

function parseMovie(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer[0] !== 0x78) return null;
  let movie; try { movie = zlib.inflateSync(buffer, { maxOutputLength: 96 * 1024 * 1024 }); } catch (_) { return null; }
  const mv = { width: 0, height: 0, frames: 0, images: new Map(), sprites: [] };
  for (const { f, t, v } of fieldsOf(movie)) {
    if (f === 2 && t === 2) {
      for (const p of fieldsOf(v)) {
        if (p.f === 1 && p.t === 5) mv.width = f32(p.v); else if (p.f === 2 && p.t === 5) mv.height = f32(p.v); else if (p.f === 4 && p.t === 0) mv.frames = p.v;
      }
    } else if (f === 3 && t === 2) {
      let key = null, val = null;
      for (const e of fieldsOf(v)) { if (e.f === 1) key = e.v.toString('utf8'); else if (e.f === 2) val = e.v; }
      if (key !== null && val) mv.images.set(key, val);
    } else if (f === 4 && t === 2) {
      let key = '', frames = [];
      for (const s of fieldsOf(v)) {
        if (s.f === 1 && s.t === 2) key = s.v.toString('utf8');
        else if (s.f === 2 && s.t === 2) {
          const fr = { alpha: 0, layout: null, m: [1, 0, 0, 1, 0, 0] };
          for (const x of fieldsOf(s.v)) {
            if (x.f === 1 && x.t === 5) fr.alpha = f32(x.v);
            else if (x.f === 2 && x.t === 2) { const d = {}; for (const y of fieldsOf(x.v)) if (y.t === 5) d[y.f] = f32(y.v); fr.layout = [d[1] || 0, d[2] || 0, d[3] || 0, d[4] || 0]; }
            else if (x.f === 3 && x.t === 2) { const d = {}; for (const y of fieldsOf(x.v)) if (y.t === 5) d[y.f] = f32(y.v); fr.m = [d[1] === undefined ? 1 : d[1], d[2] || 0, d[3] || 0, d[4] === undefined ? 1 : d[4], d[5] || 0, d[6] || 0]; }
          }
          frames.push(fr);
        }
      }
      mv.sprites.push({ key, frames });
    }
  }
  return mv;
}

// ---------- PNG -> alpha plane (8-bit, non-interlaced) ----------
function pngAlpha(png) {
  if (png.length < 33 || png.readUInt32BE(0) !== 0x89504e47 || png.readUInt32BE(4) !== 0x0d0a1a0a) return null;
  let w = 0, h = 0, bd = 0, ct = 0, il = 0, trns = null; const idat = [];
  for (let i = 8; i + 8 <= png.length;) {
    const len = png.readUInt32BE(i), type = png.toString('latin1', i + 4, i + 8), d = png.subarray(i + 8, i + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); bd = d[8]; ct = d[9]; il = d[12]; }
    else if (type === 'tRNS') trns = d;
    else if (type === 'IDAT') idat.push(d);
    else if (type === 'IEND') break;
    i += 12 + len;
  }
  if (!w || !h || bd !== 8 || il !== 0 || w * h > 4096 * 4096) return null;
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct]; if (!ch) return null;
  let raw; try { raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: w * h * 4 + h + 1024 }); } catch (_) { return null; }
  const stride = w * ch; if (raw.length < (stride + 1) * h) return null;
  const cur = Buffer.alloc(stride), prev = Buffer.alloc(stride), a = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const L = x >= ch ? cur[x - ch] : 0, U = prev[x], UL = x >= ch ? prev[x - ch] : 0; let v = line[x];
      if (ft === 1) v += L; else if (ft === 2) v += U; else if (ft === 3) v += (L + U) >> 1;
      else if (ft === 4) { const p = L + U - UL, pa = Math.abs(p - L), pb = Math.abs(p - U), pc = Math.abs(p - UL); v += pa <= pb && pa <= pc ? L : pb <= pc ? U : UL; }
      else if (ft !== 0) return null;
      cur[x] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      let al = 255;
      if (ct === 6) al = cur[x * 4 + 3]; else if (ct === 4) al = cur[x * 2 + 1];
      else if (ct === 3) al = trns && cur[x] < trns.length ? trns[cur[x]] : 255;
      a[y * w + x] = al;
    }
    cur.copy(prev);
  }
  return { w, h, a };
}

// ---------- compositing of the alpha channel ----------
function renderAlpha(mv, frameIndex, W, H, scale, planes) {
  const out = new Float32Array(W * H);          // 0..1, "over" accumulation
  for (const sp of mv.sprites) {
    const fr = sp.frames[frameIndex]; if (!fr || !(fr.alpha > 0.001) || !fr.layout) continue;
    const pl = planes.get(sp.key); if (!pl) continue;
    const [, , lw, lh] = fr.layout; if (!(lw > 0) || !(lh > 0)) continue;
    const sx = lw / pl.w, sy = lh / pl.h, [a, b, c, d, tx, ty] = fr.m;
    // image px -> canvas px: x' = (a*sx*u + c*sy*v + tx)*scale ; y' = (b*sx*u + d*sy*v + ty)*scale
    const A = a * sx * scale, B = c * sy * scale, C = tx * scale, D = b * sx * scale, E = d * sy * scale, F = ty * scale, det = A * E - B * D;
    if (Math.abs(det) < 1e-9) continue;
    const ia = E / det, ib = -B / det, ic = (B * F - C * E) / det, id = -D / det, ie = A / det, iff = (C * D - A * F) / det;
    const xs = [0, pl.w, 0, pl.w].map((u, k) => A * u + B * (k < 2 ? 0 : pl.h) + C), ys = [0, pl.w, 0, pl.w].map((u, k) => D * u + E * (k < 2 ? 0 : pl.h) + F);
    const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(W - 1, Math.ceil(Math.max(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(H - 1, Math.ceil(Math.max(...ys)));
    const al = fr.alpha > 1 ? 1 : fr.alpha;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const u = ia * (x + 0.5) + ib * (y + 0.5) + ic - 0.5, v = id * (x + 0.5) + ie * (y + 0.5) + iff - 0.5;
        if (u < -0.5 || v < -0.5 || u > pl.w - 0.5 || v > pl.h - 0.5) continue;
        const ux = Math.floor(u), vy = Math.floor(v), fx = u - ux, fy = v - vy;
        const g = (xx, yy) => pl.a[Math.min(pl.h - 1, Math.max(0, yy)) * pl.w + Math.min(pl.w - 1, Math.max(0, xx))];
        const s = ((g(ux, vy) * (1 - fx) + g(ux + 1, vy) * fx) * (1 - fy) + (g(ux, vy + 1) * (1 - fx) + g(ux + 1, vy + 1) * fx) * fy) / 255 * al;
        if (s > 0) out[y * W + x] = s + out[y * W + x] * (1 - s);
      }
    }
  }
  return out;
}

// ---------- the opening ----------
// `open` is a Uint8Array(W*H), 1 = open (transparent enough). Returns metrics of the photo opening or null.
function erode5(src, W, H) { const t = new Uint8Array(W * H), o = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let ok = 1; for (let k = -2; k <= 2 && ok; k++) { const xx = x + k; if (xx < 0 || xx >= W || !src[y * W + xx]) ok = 0; } t[y * W + x] = ok; } for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let ok = 1; for (let k = -2; k <= 2 && ok; k++) { const yy = y + k; if (yy < 0 || yy >= H || !t[yy * W + x]) ok = 0; } o[y * W + x] = ok; } return o; }
function dilate5(src, W, H) { const t = new Uint8Array(W * H), o = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let ok = 0; for (let k = -2; k <= 2 && !ok; k++) { const xx = x + k; if (xx >= 0 && xx < W && src[y * W + xx]) ok = 1; } t[y * W + x] = ok; } for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let ok = 0; for (let k = -2; k <= 2 && !ok; k++) { const yy = y + k; if (yy >= 0 && yy < H && t[yy * W + x]) ok = 1; } o[y * W + x] = ok; } return o; }

function openingMetrics(open, W, H) {
  const op = dilate5(erode5(open, W, H), W, H), lab = new Int32Array(W * H), stack = new Int32Array(W * H);
  let best = null, id = 0;
  for (let s = 0; s < W * H; s++) {
    if (!op[s] || lab[s]) continue;
    id++; let sp = 0, n = 0, minX = W, maxX = -1, minY = H, maxY = -1, border = false; stack[sp++] = s; lab[s] = id;
    while (sp) {
      const p = stack[--sp], x = p % W, y = (p / W) | 0; n++;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) border = true;
      if (x > 0 && op[p - 1] && !lab[p - 1]) { lab[p - 1] = id; stack[sp++] = p - 1; }
      if (x < W - 1 && op[p + 1] && !lab[p + 1]) { lab[p + 1] = id; stack[sp++] = p + 1; }
      if (y > 0 && op[p - W] && !lab[p - W]) { lab[p - W] = id; stack[sp++] = p - W; }
      if (y < H - 1 && op[p + W] && !lab[p + W]) { lab[p + W] = id; stack[sp++] = p + W; }
    }
    if (border) continue;
    const cxm = (minX + maxX + 1) / 2 / W, cym = (minY + maxY + 1) / 2 / H, score = n * (1 - 2 * Math.hypot(cxm - 0.5, cym - 0.5));
    if (!best || score > best.score) best = { score, id, n, minX, maxX, minY, maxY };
  }
  if (!best || best.n < W * H * 0.03) return null;
  const rows = []; let wmax = 0;
  for (let y = best.minY; y <= best.maxY; y++) {
    let a = -1, b = -1; for (let x = best.minX; x <= best.maxX; x++) if (lab[y * W + x] === best.id) { if (a < 0) a = x; b = x + 1; }
    if (a >= 0) { rows.push({ y, a, b }); if (b - a > wmax) wmax = b - a; }
  }
  const good = rows.filter((r) => r.b - r.a >= 0.9 * wmax); if (!good.length) return null;
  const rowCy = (good[0].y + good[good.length - 1].y + 1) / 2, boxCy = (best.minY + best.maxY + 1) / 2, cx = good.reduce((s, r) => s + (r.a + r.b) / 2, 0) / good.length;
  return { wmax: wmax / W, cx: cx / W, cy: (rowCy + boxCy) / 2 / H };
}
const median = (xs) => { const s = xs.slice().sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Core: alphaFrames = array of Float32Array(W*H) in 0..1 (one per sampled frame). Exported so tests can feed synthetic art.
function fitFromAlphaFrames(alphaFrames, W, H) {
  const per = [];
  for (const al of alphaFrames) {
    const open = new Uint8Array(W * H), lim = SOLID_ALPHA / 255; for (let i = 0; i < open.length; i++) open[i] = al[i] < lim ? 1 : 0;
    const m = openingMetrics(open, W, H); if (m) per.push(m);
  }
  if (!per.length || per.length < Math.ceil(alphaFrames.length / 2)) return null;
  const wmax = median(per.map((m) => m.wmax)), size = 1 / wmax, cx = median(per.map((m) => m.cx)), cy = median(per.map((m) => m.cy));
  if (!(size >= MIN_SIZE && size <= MAX_SIZE) || cx < 0.3 || cx > 0.7 || cy < 0.2 || cy > 0.8) return null;
  const r3 = (x) => Math.round(x * 1000) / 1000;
  return { fitSize: r3(size), fitCx: r3(cx), fitCy: r3(cy) };
}

// buffer = the .svga file. Returns { fitSize, fitCx, fitCy, nativePx } or null (cannot measure -> keep the default).
function measureFrameFit(buffer) {
  try {
    const mv = parseMovie(buffer); if (!mv || !(mv.width > 0) || !(mv.height > 0) || !mv.frames || !mv.sprites.length) return null;
    const ratio = mv.width / mv.height; if (ratio < 0.8 || ratio > 1.25) return null;
    const scale = Math.min(1, MAX_WORK_PX / Math.max(mv.width, mv.height)), W = Math.round(mv.width * scale), H = Math.round(mv.height * scale);
    const used = new Set(); mv.sprites.forEach((s) => used.add(s.key));
    const planes = new Map(); for (const k of used) { const img = mv.images.get(k); if (!img) continue; const p = pngAlpha(img); if (p) planes.set(k, p); }
    if (!planes.size) return null;                       // WebP/JPEG/interlaced movies: not measurable here
    const n = Math.min(MAX_SAMPLES, mv.frames), idx = []; for (let i = 0; i < n; i++) idx.push(Math.min(mv.frames - 1, Math.floor((i * mv.frames) / n)));
    const fit = fitFromAlphaFrames(idx.map((i) => renderAlpha(mv, i, W, H, scale, planes)), W, H);
    return fit ? { ...fit, nativePx: Math.round(mv.width) } : null;
  } catch (_) { return null; }
}

module.exports = { measureFrameFit, fitFromAlphaFrames, parseMovie, pngAlpha };
