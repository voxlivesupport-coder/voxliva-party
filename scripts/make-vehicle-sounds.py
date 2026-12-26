#!/usr/bin/env python3
"""Synthesise the three entry sounds (engine / hooves + neigh / neon racer) as MP3 files. No recordings are used: every sample is generated.
Usage: python3 scripts/make-vehicle-sounds.py OUT_DIR   (needs numpy, scipy, ffmpeg)"""
import os, subprocess, sys, wave
import numpy as np
from scipy import signal

SR = 44100
rng = np.random.default_rng(7)


def t_axis(d): return np.arange(int(SR * d)) / SR
def env(t, pts): return np.interp(t, [p[0] for p in pts], [p[1] for p in pts])
def lp(x, fc, order=2): return signal.sosfilt(signal.butter(order, fc, 'low', fs=SR, output='sos'), x)
def hp(x, fc, order=2): return signal.sosfilt(signal.butter(order, fc, 'high', fs=SR, output='sos'), x)
def bp(x, lo, hi, order=2): return signal.sosfilt(signal.butter(order, [lo, hi], 'band', fs=SR, output='sos'), x)
def noise(n): return rng.standard_normal(n)


def engine(t, f0_pts, gain_pts, harmonics=14, rough=0.04):
    f0 = env(t, f0_pts)
    ph = 2 * np.pi * np.cumsum(f0) / SR
    ph += rough * np.sin(2 * np.pi * 23 * t)                       # firing roughness
    x = sum(np.sin(h * ph) / (h ** 0.85) for h in range(1, harmonics + 1))
    x += 0.35 * lp(noise(len(t)), 900)                             # intake / exhaust rumble
    x = np.tanh(1.6 * x)                                           # a little grit
    return x * env(t, gain_pts)


def whoosh(t, lo_pts, hi_pts, gain_pts):
    n = noise(len(t)); out = np.zeros(len(t)); seg = 2048
    for i in range(0, len(t), seg):
        c = i + seg // 2; lo = max(60.0, float(env(t[min(c, len(t) - 1)], lo_pts))); hi = min(SR / 2 - 100, float(env(t[min(c, len(t) - 1)], hi_pts)))
        out[i:i + seg] = bp(n[max(0, i - 512):i + seg], lo, hi)[-len(out[i:i + seg]):] if hi > lo * 1.2 else 0
    return out * env(t, gain_pts)


def finish(x, d, name, out_dir, peak=0.85, fade_out=0.35, fade_in=0.01):
    n = len(x); x = x / (np.max(np.abs(x)) + 1e-9) * peak
    fo = int(SR * fade_out); fi = int(SR * fade_in)
    x[-fo:] *= np.linspace(1, 0, fo); x[:fi] *= np.linspace(0, 1, fi)
    wav = os.path.join(out_dir, name + '.wav')
    with wave.open(wav, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '96k', os.path.join(out_dir, name + '.mp3')], check=True)
    os.remove(wav)


def lime_supercar(out):              # 5 s: idle -> hard rev -> second pull -> whoosh away
    d = 5.0; t = t_axis(d)
    e = engine(t, [(0, 38), (0.8, 40), (1.3, 95), (2.1, 150), (2.4, 85), (2.8, 140), (3.8, 210), (5, 120)],
               [(0, 0.35), (0.8, 0.45), (1.3, 0.8), (2.1, 1.0), (2.4, 0.7), (3.8, 1.0), (4.6, 0.4), (5, 0.0)])
    w = whoosh(t, [(0, 300), (3, 400), (5, 2500)], [(0, 1200), (3, 3500), (5, 9000)], [(0, 0), (2.8, 0.25), (3.9, 0.9), (5, 0.0)])
    k = int(2.15 * SR); blip = np.zeros(len(t)); blip[k:k + 6000] = lp(noise(6000), 1800) * np.exp(-np.arange(6000) / 1200) * 0.5   # gear-change burble
    finish(0.9 * e + 0.5 * w + blip, d, 'lime_city_supercar', out)


def hoof(n=int(0.16 * SR)):
    a = np.arange(n) / SR
    thud = np.sin(2 * np.pi * (95 - 40 * a / 0.16) * a) * np.exp(-a / 0.035)
    click = hp(noise(n), 1200) * np.exp(-a / 0.008) * 0.6
    return thud + click


def neigh(d):
    t = t_axis(d)
    f0 = env(t, [(0, 520), (0.15, 900), (0.45, 1250), (0.75, 760), (d, 430)])
    f0 = f0 * (1 + 0.025 * np.sin(2 * np.pi * 7.5 * t)) * (1 + 0.015 * noise(len(t)).clip(-2, 2))
    ph = 2 * np.pi * np.cumsum(f0) / SR
    x = sum(np.sin(h * ph) / h for h in range(1, 20))
    x = bp(x, 450, 3800, 2) * 1.0 + 0.5 * bp(x, 1200, 2600, 2)       # vocal-tract-ish formants
    x += 0.15 * bp(noise(len(t)), 2000, 5000)                         # breath
    return x * env(t, [(0, 0), (0.06, 1), (0.6, 0.9), (d, 0)])


def white_stallion(out):             # 3 s: galloping hooves, rear-up neigh at ~2.0 s
    d = 3.0; t = t_axis(d); x = np.zeros(len(t))
    beat = 0.19; i = 0
    pattern = [0, 0.065, 0.13, 0.36]                                  # 3-beat gallop figure
    cyc = 0
    while True:
        base = 0.05 + cyc * 0.43
        if base > 2.1: break
        for k, off in enumerate(pattern):
            s = int((base + off) * SR); h = hoof() * (1.0 if k != 3 else 0.8) * (0.55 + 0.45 * min(1, cyc / 2))
            x[s:s + len(h)] += h[:len(x) - s]
        cyc += 1
    x = x * env(t, [(0, 0.4), (1.2, 1.0), (2.1, 0.9), (2.5, 0.0), (3, 0.0)])
    nei = neigh(1.0); s = int(1.95 * SR); x[s:s + len(nei)] += 0.9 * nei[:len(x) - s]
    x += 0.15 * whoosh(t, [(0, 400), (3, 900)], [(0, 2500), (3, 6000)], [(0, 0.2), (2.5, 0.5), (3, 0)])
    rev = lp(x, 3500); x = x + 0.25 * np.concatenate([np.zeros(int(0.09 * SR)), rev[:-int(0.09 * SR)]])   # small room echo
    finish(x, d, 'white_stallion', out, fade_out=0.4)


def neon_racer(out):                 # 4 s: synth riser -> car pass -> electric engine
    d = 4.0; t = t_axis(d)
    riser = np.sin(2 * np.pi * np.cumsum(env(t, [(0, 180), (1.3, 1400)])) / SR) * env(t, [(0, 0), (1.2, 0.5), (1.4, 0.0)])
    e = engine(t, [(0, 60), (0.8, 70), (1.4, 110), (2.2, 190), (3.2, 260), (4, 130)], [(0, 0.0), (0.6, 0.3), (1.4, 0.9), (3.2, 1.0), (3.7, 0.5), (4, 0)], harmonics=18, rough=0.02)
    w = whoosh(t, [(0, 400), (4, 1200)], [(0, 2500), (2, 6000), (4, 10000)], [(0, 0.1), (1.5, 0.5), (2.6, 1.0), (4, 0)])
    zap = np.sin(2 * np.pi * np.cumsum(env(t, [(0, 900), (4, 900)]) * (1 + 0.5 * np.sin(2 * np.pi * 6 * t))) / SR) * env(t, [(0, 0), (1.4, 0.0), (1.8, 0.18), (3.4, 0.12), (4, 0)])
    finish(0.9 * e + 0.55 * w + 0.7 * riser + zap, d, 'neon_city_racer', out)


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'; os.makedirs(out, exist_ok=True)
    lime_supercar(out); white_stallion(out); neon_racer(out)
    print('sounds written to', out)
