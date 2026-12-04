#!/usr/bin/env python3
"""A deep-space skybox in the style of the James Webb Space Telescope's near-infrared images, generated from
scratch (no photographs, so nothing to license):
  * a near-black field with thousands of faint stars, colour by temperature (blue-white to deep orange);
  * bright foreground stars with Webb's six-point diffraction spikes (plus its faint horizontal pair);
  * a band of nebula: rust and gold dust lanes ("cosmic cliffs") over glowing blue-teal ionised gas;
  * a deep field of tiny reddened background galaxies.
Writes the six cube faces three.js expects (rt lf up dn ft bk = +x -x +y -y +z -z).
  python3 -I tools/arenas/spacesky.py assets/maps/longyard/env [size=1024] [seed=7]
"""
import sys, os
import numpy as np
from PIL import Image

OUT = sys.argv[1]; N = int(sys.argv[2]) if len(sys.argv) > 2 else 1024; SEED = int(sys.argv[3]) if len(sys.argv) > 3 else 7
rng = np.random.default_rng(SEED)
FACES = ['rt', 'lf', 'up', 'dn', 'ft', 'bk']

def face_dirs(f):
    a = (np.arange(N) + 0.5) / N * 2 - 1
    u, v = np.meshgrid(a, a)                       # u right, v down (image rows)
    one = np.ones_like(u)
    d = {'rt': (one, -v, -u), 'lf': (-one, -v, u), 'up': (u, one, v), 'dn': (u, -one, -v), 'ft': (u, -v, one), 'bk': (-u, -v, -one)}[f]
    d = np.stack(d, -1); return d / np.linalg.norm(d, axis=-1, keepdims=True)

def dir_to_face(d):
    """direction -> (face index, px, py) for splatting"""
    x, y, z = d; ax, ay, az = abs(x), abs(y), abs(z)
    if ax >= ay and ax >= az:
        f, u, v = (0, -z / ax, -y / ax) if x > 0 else (1, z / ax, -y / ax)
    elif ay >= az:
        f, u, v = (2, x / ay, z / ay) if y > 0 else (3, x / ay, -z / ay)
    else:
        f, u, v = (4, x / az, -y / az) if z > 0 else (5, -x / az, -y / az)
    return f, (u + 1) / 2 * N - 0.5, (v + 1) / 2 * N - 0.5

# ---- smooth 3D value noise (fractal) on directions
P = rng.integers(0, 2 ** 31, 4096, dtype=np.int64)
def hash3(ix, iy, iz):
    h = (ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791)
    return (P[h & 4095] & 0xffff) / 65535.0
def vnoise(p):
    i = np.floor(p).astype(np.int64); f = p - i; f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                out = out + w * hash3(i[..., 0] + dx, i[..., 1] + dy, i[..., 2] + dz)
    return out
def fbm(p, oct=6, lac=2.03, gain=0.52):
    s, a, norm = 0, 1.0, 0
    for o in range(oct):
        s = s + a * vnoise(p + o * 17.31); norm += a; a *= gain; p = p * lac
    return s / norm

# the nebula lives in a band across one side of the sky (tilted, low over the arena's horizon)
BAND_N = np.array([0.25, 0.92, 0.3]); BAND_N /= np.linalg.norm(BAND_N)
NEB_C = np.array([0.8, 0.12, -0.58]); NEB_C /= np.linalg.norm(NEB_C)     # where it's thickest

def sky_face(f):
    d = face_dirs(f)
    band = np.exp(-((d @ BAND_N) / 0.32) ** 2)                            # a soft belt round the sky
    near = np.clip(d @ NEB_C, -1, 1); focus = np.exp((near - 1) * 2.2)    # strongest round NEB_C
    w = band * (0.25 + 0.75 * focus)
    warp = np.stack([fbm(d * 2.1 + 3.1, 4), fbm(d * 2.1 + 9.7, 4), fbm(d * 2.1 + 5.3, 4)], -1)
    q = d * 3.0 + warp * 1.6
    gas = fbm(q, 6)                                                       # ionised gas: soft, glowing
    dust = fbm(q * 1.7 + 11.0, 7)                                         # dust: sharper, ridged edges
    ridge = 1 - np.abs(dust * 2 - 1)
    g = np.clip((gas - 0.42) * 2.6, 0, 1) * w
    k = np.clip((ridge - 0.55) * 3.2, 0, 1) ** 1.5 * w
    cliff = np.clip((dust - 0.5) * 5, 0, 1) * w                           # the bright, sunlit dust walls
    img = np.zeros(d.shape)
    img += np.array([0.010, 0.012, 0.022])                                # deep space: almost black, faintly blue
    img += g[..., None] * np.array([0.10, 0.32, 0.55])                    # blue-teal glow
    img += (g ** 2)[..., None] * np.array([0.25, 0.42, 0.55])             # brighter cores
    img = img * (1 - 0.85 * k[..., None]) + (k * 0.35)[..., None] * np.array([0.30, 0.12, 0.04])   # dark rust lanes
    img += (cliff * k)[..., None] * np.array([0.95, 0.55, 0.20]) * 0.9   # gold-lit cliff edges
    img += (cliff ** 3)[..., None] * np.array([0.55, 0.30, 0.12]) * 0.6
    return img

faces = [sky_face(f) for f in FACES]
print('nebula done')

def splat(f, x, y, col, r):
    img = faces[f]; R = int(np.ceil(r * 3)) + 1
    x0, x1, y0, y1 = max(0, int(x) - R), min(N, int(x) + R + 1), max(0, int(y) - R), min(N, int(y) + R + 1)
    if x0 >= x1 or y0 >= y1: return
    yy, xx = np.mgrid[y0:y1, x0:x1]
    g = np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * r * r))
    img[y0:y1, x0:x1] += g[..., None] * col

def spikes(f, x, y, col, length):
    """Webb's diffraction pattern: six long spikes (60 deg apart, one vertical) and two short faint horizontal"""
    img = faces[f]
    for ang, L, a in [(90, 1, 1), (30, 1, 1), (150, 1, 1), (0, 0.35, 0.35)]:
        t = np.radians(ang); ux, uy = np.cos(t), np.sin(t)
        for s in np.linspace(-length * L, length * L, int(length * L * 4) + 1):
            px, py = x + ux * s, y + uy * s
            if 0 <= px < N and 0 <= py < N:
                fall = (1 - abs(s) / (length * L + 1e-6)) ** 2.2 * a
                img[int(py), int(px)] += col * fall * 0.9
                if 0 <= int(py) + 1 < N: img[int(py) + 1, int(px)] += col * fall * 0.25

def temp_colour(t):
    """t 0 (cool, deep orange) .. 1 (hot, blue-white), Webb-ish palette"""
    stops = [(0, (1.0, 0.45, 0.18)), (0.35, (1.0, 0.75, 0.5)), (0.6, (1.0, 0.95, 0.88)), (1, (0.7, 0.82, 1.0))]
    for (a, ca), (b, cb) in zip(stops, stops[1:]):
        if t <= b:
            k = (t - a) / (b - a); return np.array(ca) * (1 - k) + np.array(cb) * k
    return np.array(stops[-1][1])

def rand_dir():
    v = rng.normal(size=3); return v / np.linalg.norm(v)

# faint field stars (more of them inside the nebula band, like Webb's crowded fields)
for i in range(26000):
    d = rand_dir()
    if rng.random() < np.exp(-((d @ BAND_N) / 0.4) ** 2) * 0.6: d = rand_dir()
    f, x, y = dir_to_face(d)
    b = rng.pareto(2.4) * 0.05 + 0.02
    splat(f, x, y, temp_colour(rng.random()) * min(b, 1.2), 0.55 + min(b, 1) * 0.6)
print('stars done')
# deep-field galaxies: tiny reddened smudges, some elongated
for i in range(1400):
    f, x, y = dir_to_face(rand_dir())
    col = np.array([1.0, 0.55, 0.35]) * (0.03 + rng.random() * 0.08)
    for k in range(3):
        splat(f, x + rng.normal() * 0.9, y + rng.normal() * 0.5, col, 0.9 + rng.random() * 1.2)
# bright foreground stars with diffraction spikes
for i in range(42):
    d = rand_dir(); f, x, y = dir_to_face(d)
    b = 0.6 + rng.pareto(1.6) * 0.6; col = temp_colour(rng.random() * 0.8 + 0.2)
    splat(f, x, y, col * min(b, 4) * 1.4, 1.4 + min(b, 4) * 0.8)
    splat(f, x, y, col * min(b, 4) * 0.25, 6 + min(b, 4) * 3)       # soft halo
    spikes(f, x, y, col * min(b, 3) * 0.35, 30 + min(b, 4) * 28)
print('bright stars done')

os.makedirs(OUT, exist_ok=True)
for f, img in zip(FACES, faces):
    img = 1 - np.exp(-img * 1.6)                                         # filmic-ish: bright cores roll off
    img = np.clip(img, 0, 1) ** (1 / 1.15)
    Image.fromarray((img * 255).astype(np.uint8)).save(os.path.join(OUT, f + '.jpg'), 'JPEG', quality=90)
print('wrote', OUT)
