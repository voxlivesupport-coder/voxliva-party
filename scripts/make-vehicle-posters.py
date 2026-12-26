#!/usr/bin/env python3
"""Writes a small still picture (<name>.poster.webp) next to every bundled vehicle .svga, cropped to what is visible.
Usage: python3 scripts/make-vehicle-posters.py   (needs Pillow + numpy)"""
import glob, io, os, sys, zlib
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
spec = __import__('importlib.util').util.spec_from_file_location('u', os.path.join(os.path.dirname(__file__), 'unpack-svga.py'))
u = __import__('importlib.util').util.module_from_spec(spec); spec.loader.exec_module(u)
for p in sorted(glob.glob(os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'vehicles', '*.svga'))):
    movie = zlib.decompress(open(p, 'rb').read()); pics = []
    for f, t, whole, pl in u.split_fields(movie):
        if f != 3: continue
        ent = u.split_fields(pl); key = [x for ff, tt, w, x in ent if ff == 1][0].decode(); val = [x for ff, tt, w, x in ent if ff == 2][0]
        if val[:4] == b'RIFF' or val[:4] == b'\x89PNG': pics.append((key, val))
    pics.sort(key=lambda kv: kv[0])
    best = None
    for key, val in pics[len(pics) // 4: (len(pics) * 3) // 4 + 1: max(1, len(pics) // 12)]:       # the busiest frame of the middle half
        im = Image.open(io.BytesIO(val)).convert('RGBA'); a = np.asarray(im)[..., 3]; score = int((a > 40).sum())
        if best is None or score > best[0]: best = (score, im)
    im = best[1]; a = np.asarray(im)[..., 3] > 25; ys, xs = np.where(a)
    pad = 14; box = (max(0, xs.min() - pad), max(0, ys.min() - pad), min(im.width, xs.max() + pad), min(im.height, ys.max() + pad))
    im = im.crop(box); im.thumbnail((420, 420), Image.LANCZOS)
    out = p[:-5] + '.poster.webp'; im.save(out, 'WEBP', quality=82, alpha_quality=90, method=4); print(os.path.basename(out), im.size, os.path.getsize(out))
