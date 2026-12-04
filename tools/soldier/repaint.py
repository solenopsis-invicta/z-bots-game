#!/usr/bin/env python3
"""The Zedd Dynamics trooper: Microsoft Rocketbox's Military_Male_01 (MIT) repainted from present-day ACU camo into
a near-future scheme. Fabric, plate carrier, pouches and helmet go to a deep, cold graphite (the old camo kept as
a faint texture in the weave) with a fine hexagonal tech-weave pressed into the uniform; boots and gloves go to
gunmetal / black. Face, goggles and knife are untouched. Converts the .tga set to the .jpg copies the game reads.
  python3 -I tools/soldier/repaint.py <dir with the downloaded .tga files> assets/npcs/Military_Male_01
"""
import sys, os, colorsys
import numpy as np
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)

def hexweave(h, w, cell=9.0):
    """a fine hexagonal grid (0 on the lines, 1 in the cells)"""
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    q = (x * np.sqrt(3) / 3 - y / 3) / cell; r = (y * 2 / 3) / cell
    # axial -> cube coordinates, distance to the nearest hex centre
    cx, cz = q, r; cy = -cx - cz
    rx, ry, rz = np.round(cx), np.round(cy), np.round(cz)
    dx, dy, dz = np.abs(rx - cx), np.abs(ry - cy), np.abs(rz - cz)
    fix_x = (dx > dy) & (dx > dz); fix_y = ~fix_x & (dy > dz)
    rx = np.where(fix_x, -ry - rz, rx); ry = np.where(fix_y, -rx - rz, ry); rz = np.where(~fix_x & ~fix_y, -rx - ry, rz)
    d = np.maximum(np.maximum(np.abs(rx - cx), np.abs(ry - cy)), np.abs(rz - cz))   # 0 centre .. 0.5 edge
    return np.clip((0.5 - d) / 0.08, 0, 1)

def repaint(name, weave):
    im = np.asarray(Image.open(os.path.join(SRC, name + '.tga')).convert('RGB')).astype(np.float32) / 255
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    mx, mn = im.max(-1), im.min(-1); sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    lum = 0.3 * r + 0.59 * g + 0.11 * b
    blank = mx < 0.02                                                    # unused texture space stays black
    tan = (r > g) & (g > b) & (sat > 0.18) & (lum > 0.35)                 # boots, tan straps
    flagish = sat > 0.45                                                  # the patches' red/blue: dimmed, not kept loud
    # the cold graphite: low, compressed value (camo becomes a faint texture), blue-grey hue
    v = 0.07 + 0.30 * lum ** 1.1
    v = np.where(tan, 0.10 + 0.22 * lum, v)
    v = np.where(flagish, 0.06 + 0.18 * lum, v)
    if weave is not None:
        hw = hexweave(*v.shape)
        v = v * (0.86 + 0.14 * hw)
    hue = np.where(tan, 0.58, 0.6); s = np.where(tan, 0.10, 0.16)
    # HSV -> RGB (vectorised, s and h small)
    c = v * s; hp = hue * 6; x = c * (1 - np.abs(hp % 2 - 1)); m = v - c
    i = np.floor(hp).astype(int) % 6
    rgb = np.zeros_like(im)
    for k, (a, b2, c2) in enumerate([(c, x, 0), (x, c, 0), (0, c, x), (0, x, c), (x, 0, c), (c, 0, x)]):
        sel = i == k
        for ch, val in enumerate((a, b2, c2)):
            vv = val if np.ndim(val) else np.full(v.shape, val)
            rgb[..., ch] = np.where(sel, vv + m, rgb[..., ch])
    rgb[blank] = 0
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).save(os.path.join(OUT, name + '.jpg'), 'JPEG', quality=90)

for n in ['sm002_body_color_acu']: repaint(n, weave=True)
for n in ['sm002_equipment_color_acu', 'sm002_helmet_color_acu']: repaint(n, weave=None)
for n in ['sm002_head_color', 'sm002_combat_knife_color', 'sm002_body_normal', 'sm002_equipment_normal', 'sm002_helmet_normal', 'sm002_head_normal', 'sm002_combat_knife_normal']:
    Image.open(os.path.join(SRC, n + '.tga')).convert('RGB').save(os.path.join(OUT, n + '.jpg'), 'JPEG', quality=90)
print('wrote', OUT)
