#!/usr/bin/env python3
"""Builds public/assets/levels/lv<tier>.webp (animated, transparent) from the owner's badge art.
The number painted in the art is removed (each row is refilled from the plate on both sides) so the app can write the REAL level.
usage: python3 scripts/make-level-badges.py <folder with the 11 source PNGs>"""
import sys, json, os, numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops
SRC = sys.argv[1]; OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'levels')
#        tier: (file, painted text box x0, y0, x1, y1)
T = {1:('1161',1158,480,1578,674), 10:('1163',1140,492,1552,650), 20:('1165',1105,478,1566,640), 30:('1167',1110,478,1606,655),
     40:('1169',1110,478,1636,658), 50:('1171',1130,490,1586,652), 60:('1173',1130,478,1666,660), 70:('1175',1120,498,1516,643),
     80:('1180',1000,262,1768,534), 90:('1177',1120,492,1530,648), 100:('1179',1108,510,1656,676)}
def fill_holes(img):
    """The Lv.100 art has see-through blotches inside the gem and wings (a background-removal fault): paint them from the pixels around."""
    rgba = np.array(img).astype(float); al = rgba[..., 3]
    mask = Image.fromarray(np.where(al > 200, 255, 0).astype(np.uint8))
    pad = Image.new('L', (mask.width+2, mask.height+2), 0); pad.paste(mask, (1, 1)); ImageDraw.floodfill(pad, (0, 0), 128)
    hole = np.array(pad)[1:-1, 1:-1] == 0
    known = al > 200; col = rgba[..., :3] * known[..., None]
    todo = hole.copy()
    for radius in (4, 8, 16, 32):
        w = np.array(Image.fromarray((known*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius))).astype(float)/255
        c = np.array(Image.fromarray(col.astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius))).astype(float)
        ok = todo & (w > .15); rgba[ok, :3] = np.clip(c[ok] / w[ok][:, None], 0, 255); rgba[ok, 3] = 255; todo &= ~ok
    return Image.fromarray(rgba.astype(np.uint8), 'RGBA')
H, N, meta = 128, 18, {}
for tier,(f,x0,y0,x1,y1) in T.items():
    src = Image.open(os.path.join(SRC, f + '.png')).convert('RGBA')
    if tier == 100: src = fill_holes(src)
    a = np.array(src).astype(float)
    L = np.median(a[y0:y1, x0-10:x0], axis=1); R = np.median(a[y0:y1, x1:x1+10], axis=1)
    w = np.linspace(0, 1, x1-x0)[None, :, None]
    a[y0:y1, x0:x1] = L[:, None, :]*(1-w) + R[:, None, :]*w
    im = Image.fromarray(a.astype(np.uint8), 'RGBA')
    bb = im.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox(); im = im.crop(bb)
    bw, bh = im.size; W = round(bw*H/bh); im = im.resize((W, H), Image.LANCZOS)
    meta[tier] = {'r': round(W/H, 3), 'box': [round(100*(x0-bb[0])/bw, 1), round(100*(y0-bb[1])/bh, 1), round(100*(x1-x0)/bw, 1), round(100*(y1-y0)/bh, 1)]}
    alpha = im.getchannel('A'); frames = []
    for k in range(N):
        g = Image.new('L', (W, H), 0); d = ImageDraw.Draw(g)
        if k < 11:                                   # a light sweep crosses the badge, then it rests
            x = -60 + (W+120)*k/10
            d.polygon([(x, 0), (x+26, 0), (x-14, H), (x-40, H)], fill=150)
            g = g.filter(ImageFilter.GaussianBlur(6))
        for n,(sx,sy) in enumerate([(.13,.22), (.36,.12), (.93,.34), (.62,.82)]):   # twinkles
            s = max(0, 1-abs(((k - n*4.5) % N) - 3)/3)*11
            if s > 1:
                cx, cy = sx*W, sy*H
                d.polygon([(cx-s,cy),(cx-s*.18,cy-s*.18),(cx,cy-s),(cx+s*.18,cy-s*.18),(cx+s,cy),(cx+s*.18,cy+s*.18),(cx,cy+s),(cx-s*.18,cy+s*.18)], fill=255)
        fr = Image.composite(Image.new('RGBA', (W,H), (255,255,240,255)), im, ImageChops.multiply(g, alpha)); fr.putalpha(alpha); frames.append(fr)
    frames[0].save(os.path.join(OUT, f'lv{tier}.webp'), save_all=True, append_images=frames[1:], duration=[70]*(N-1)+[900], loop=0, quality=82, method=4)
print(json.dumps(meta, separators=(',', ':')))
