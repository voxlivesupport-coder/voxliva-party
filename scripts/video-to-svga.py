#!/usr/bin/env python3
"""Convert an "alpha-packed" MP4 (VAP style) into a normal transparent SVGA 2.1 file, with optional sound.

Layout of the supplied videos (1136x1632): colour picture = left 752 px (full height, colour is pre-multiplied by the mask),
alpha mask = grey picture at HALF size right after it (376x816). Nothing else is needed from the MP4.

Usage:
  python3 scripts/video-to-svga.py IN.mp4 OUT.svga [--audio sound.mp3] [--fps 20] [--scale 0.75]
         [--max-seconds 5] [--fade 0.5] [--split 752] [--quality 72]
Needs: python3, Pillow, numpy, ffmpeg on PATH.  The vehicle player stops an entry effect after 5 s, so --max-seconds 5 is the default.
"""
import argparse, glob, io, os, struct, subprocess, sys, tempfile, zlib
import numpy as np
from PIL import Image


def wv(n):
    out = bytearray()
    while True:
        c = n & 0x7f; n >>= 7
        if n: out.append(c | 0x80)
        else: out.append(c); return bytes(out)
def tag(f, t): return wv((f << 3) | t)
def f32(f, v): return tag(f, 5) + struct.pack('<f', v)
def vint(f, v): return tag(f, 0) + wv(v)
def ld(f, b): return tag(f, 2) + wv(len(b)) + b
def string(f, s): return ld(f, s.encode())


def load_parts(path, split):
    img = Image.open(path).convert('RGB'); W, H = img.size
    mw = split // 2
    return img.crop((0, 0, split, H)), img.crop((split, 0, split + mw, H // 2)), (W, H)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src'); ap.add_argument('dst')
    ap.add_argument('--audio'); ap.add_argument('--fps', type=int, default=20); ap.add_argument('--scale', type=float, default=0.75)
    ap.add_argument('--max-seconds', type=float, default=5.0); ap.add_argument('--fade', type=float, default=0.5)
    ap.add_argument('--split', type=int, default=752); ap.add_argument('--quality', type=int, default=72)
    a = ap.parse_args()
    tmp = tempfile.mkdtemp()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', a.src, '-t', str(a.max_seconds), '-vf', 'fps=%d' % a.fps, '-vsync', '0', os.path.join(tmp, '%04d.png')], check=True)
    files = sorted(glob.glob(os.path.join(tmp, '*.png')))
    n = len(files)
    c0, m0, (W, H) = load_parts(files[0], a.split)
    tw, th = round(a.split * a.scale), round(H * a.scale)
    # pass 1: union bounding box of everything visible (from the masks only)
    x0, y0, x1, y1 = tw, th, 0, 0
    for p in files:
        _, m, _ = load_parts(p, a.split)
        al = np.asarray(m.resize((tw, th), Image.BILINEAR).convert('L'))
        ys, xs = np.where(al > 6)
        if len(xs): x0, x1, y0, y1 = min(x0, xs.min()), max(x1, xs.max()), min(y0, ys.min()), max(y1, ys.max())
    x0, y0 = max(0, x0 - 2), max(0, y0 - 2); x1, y1 = min(tw, x1 + 3), min(th, y1 + 3)
    bw, bh = x1 - x0, y1 - y0
    fade_n = int(round(a.fade * a.fps))
    images, sprites = [], []
    total = 0
    for i, p in enumerate(files):
        c, m, _ = load_parts(p, a.split)
        col = np.asarray(c.resize((tw, th), Image.LANCZOS)).astype(np.float32)
        al = np.asarray(m.resize((tw, th), Image.BILINEAR).convert('L')).astype(np.float32)
        rgb = np.clip(col / (np.maximum(al, 1)[..., None] / 255.0), 0, 255)
        rgb[al < 3] = 0; al[al < 3] = 0
        if fade_n and i >= n - fade_n: al = al * ((n - 1 - i) / float(fade_n))
        rgba = np.dstack([rgb, al]).astype(np.uint8)[y0:y1, x0:x1]
        buf = io.BytesIO(); Image.fromarray(rgba, 'RGBA').save(buf, 'WEBP', quality=a.quality, alpha_quality=a.quality, method=4)
        images.append(buf.getvalue()); total += len(images[-1])
    ident = f32(1, 1.0) + f32(4, 1.0)
    layout = ld(2, f32(1, float(x0)) + f32(2, float(y0)) + f32(3, float(bw)) + f32(4, float(bh)))
    on = f32(1, 1.0) + layout + ld(3, ident)
    off = f32(1, 0.0)
    movie = bytearray(string(1, '2.1.0'))
    movie += ld(2, f32(1, float(tw)) + f32(2, float(th)) + vint(3, a.fps) + vint(4, n))
    for i, b in enumerate(images): movie += ld(3, string(1, 'f%04d' % i) + ld(2, b))
    for i in range(n):
        movie += ld(4, string(1, 'f%04d' % i) + b''.join(ld(2, on if j == i else off) for j in range(n)))
    if a.audio:
        mp3 = open(a.audio, 'rb').read()
        movie += ld(3, string(1, 'audio_0') + ld(2, mp3))
        movie += ld(5, string(1, 'audio_0') + vint(2, 0) + vint(3, n) + vint(4, 0) + vint(5, int(n * 1000 / a.fps)))
    out = zlib.compress(bytes(movie), 9)
    open(a.dst, 'wb').write(out)
    print('%s: %d frames @%dfps, viewBox %dx%d, crop %dx%d, images %.2f MB, file %.2f MB, audio=%s' % (os.path.basename(a.dst), n, a.fps, tw, th, bw, bh, total / 1048576, len(out) / 1048576, bool(a.audio)))


if __name__ == '__main__':
    main()
