#!/usr/bin/env python3
"""Unpack "alpha-packed" SVGA files into normal transparent SVGA files.

Some SVGA exporters / optimizers store each frame as ONE opaque JPEG that holds the colour picture AND a grey alpha mask side by side
(the "VAP" idea). A normal SVGA player shows that raw sheet (picture + a white mask panel). This tool rebuilds real RGBA frames
(WebP with alpha, widely supported) and writes a standard SVGA 2.x file that the normal player (and the admin panel) accepts.

Layouts (--layout):
  vap-right  colour = left 2/3 of the sheet (full height), alpha mask = top of the right 1/3 (half scale)
  alpha-left alpha mask = left half, colour = right half
  (vap-right takes --mask-dy N: rows the mask panel is shifted down, default 0)
  none       frames already carry their own alpha: file is copied unchanged

Usage:  python3 scripts/unpack-svga.py IN.svga OUT.svga --layout vap-right [--quality 78]
Needs:  Python 3 + Pillow (+ numpy).  Audio, timing and sprite layout are kept byte-for-byte.
"""
import argparse, io, sys, zlib
import numpy as np
from PIL import Image


def rv(b, i):
    r = s = 0
    while True:
        c = b[i]; i += 1; r |= (c & 0x7f) << s; s += 7
        if c < 0x80:
            return r, i


def wv(n):
    out = bytearray()
    while True:
        c = n & 0x7f; n >>= 7
        if n: out.append(c | 0x80)
        else: out.append(c); return bytes(out)


def split_fields(b):
    """-> list of (field, wiretype, raw_bytes_of_whole_field, payload)"""
    i, out = 0, []
    while i < len(b):
        st = i; k, i = rv(b, i); f, t = k >> 3, k & 7
        if t == 0: _, i = rv(b, i); pl = None
        elif t == 2:
            l, i = rv(b, i); pl = b[i:i + l]; i += l
        elif t == 5: pl = b[i:i + 4]; i += 4
        elif t == 1: pl = b[i:i + 8]; i += 8
        else: raise ValueError('bad wire type %d' % t)
        out.append((f, t, b[st:i], pl))
    return out


def unpack_frame(img, layout, mask_dy=0):
    W, H = img.size
    a = img.convert('RGB')
    if layout == 'vap-right':
        cw = round(W * 2 / 3)
        color = a.crop((0, 0, cw, H))
        # mask_dy: some exporters start the mask panel a few rows below the top (measure it with --fit-mask)
        mask = Image.new('RGB', (W - cw, H // 2)); mask.paste(a.crop((cw, max(0, mask_dy), W, max(0, mask_dy) + H // 2)), (0, 0))
    elif layout == 'alpha-left':
        h = W // 2
        mask = a.crop((0, 0, h, H)); color = a.crop((h, 0, W, H))
    else:
        raise ValueError(layout)
    color = np.asarray(color.resize((W, H), Image.LANCZOS)).astype(np.float32)
    alpha = np.asarray(mask.convert('L').resize((W, H), Image.LANCZOS)).astype(np.float32)
    # colour is stored pre-multiplied by the mask: undo it so a normal "straight alpha" blend gives the same picture
    safe = np.maximum(alpha, 1.0)[..., None] / 255.0
    rgb = np.clip(color / safe, 0, 255)
    rgb[alpha < 3] = 0
    alpha[alpha < 3] = 0
    return Image.fromarray(np.dstack([rgb, alpha]).astype(np.uint8), 'RGBA')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src'); ap.add_argument('dst')
    ap.add_argument('--layout', required=True, choices=['vap-right', 'alpha-left', 'none'])
    ap.add_argument('--mask-dy', type=int, default=0)
    ap.add_argument('--quality', type=int, default=78)
    ap.add_argument('--alpha-quality', type=int, default=80)
    a = ap.parse_args()
    raw = open(a.src, 'rb').read()
    if a.layout == 'none':
        open(a.dst, 'wb').write(raw); print('copied unchanged'); return
    movie = zlib.decompress(raw)
    out, n = bytearray(), 0
    for f, t, whole, pl in split_fields(movie):
        if f != 3:
            out += whole; continue
        ent = split_fields(pl); key = [p for ff, tt, w, p in ent if ff == 1][0]; val = [p for ff, tt, w, p in ent if ff == 2][0]
        if val[:2] == b'\xff\xd8' or val[:4] == b'\x89PNG':          # a picture (audio stays untouched)
            buf = io.BytesIO()
            unpack_frame(Image.open(io.BytesIO(val)), a.layout, a.mask_dy).save(buf, 'WEBP', quality=a.quality, alpha_quality=a.alpha_quality, method=4)
            val = buf.getvalue(); n += 1
        e = b'\x0a' + wv(len(key)) + key + b'\x12' + wv(len(val)) + val
        out += b'\x1a' + wv(len(e)) + e
    open(a.dst, 'wb').write(zlib.compress(bytes(out), 9))
    print('unpacked %d frames -> %s (%.2f MB)' % (n, a.dst, len(zlib.compress(bytes(out), 9)) / 1048576))


if __name__ == '__main__':
    main()
