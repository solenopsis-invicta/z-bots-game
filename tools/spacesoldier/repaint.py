#!/usr/bin/env python3
"""The space soldier: Microsoft Rocketbox's Fire_Male_07 (MIT) -- a firefighter in a full-face mask with a breathing
apparatus, already most of a pressure suit -- repainted as a gritty space marine in red and black. All the grime
is kept:
  suit (navy) -> black; reflective bands + their trim -> black (armour plates cover them: armor.mjs); air tanks ->
  dark red; helmet -> black; the breathing gear's orange fittings -> red. insignia.png: the pads' decal.
  The fire-brigade badges on both shoulders are replaced with a spaceship-triangle insignia (red delta on a black
  shield, silver outline).
Face and mask glass are untouched (the silver scanner visor is geometry: src/visor.js). Converts the .tga set to the .jpg / .png copies the game reads.
  python3 -I tools/spacesoldier/repaint.py <dir with the downloaded .tga files> assets/npcs/Fire_Male_07
"""
import sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)

def hsv(im):
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    mx, mn = im.max(-1), im.min(-1); d = mx - mn
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
    m = d > 1e-6; dd = np.where(m, d, 1)
    h = np.where(m & (mx == r), ((g - b) / dd) % 6, np.where(m & (mx == g), (b - r) / dd + 2, np.where(m, (r - g) / dd + 4, 0))) / 6
    return h, s, mx

def to_rgb(h, s, v):
    h = np.broadcast_to(h, v.shape); s = np.broadcast_to(s, v.shape)
    c = v * s; hp = (h % 1) * 6; x = c * (1 - np.abs(hp % 2 - 1)); m = v - c
    i = np.floor(hp).astype(int) % 6
    out = np.zeros(v.shape + (3,), np.float32)
    for k, (a, b2, c2) in enumerate([(c, x, 0 * c), (x, c, 0 * c), (0 * c, c, x), (0 * c, x, c), (x, 0 * c, c), (c, 0 * c, x)]):
        sel = (i == k)[..., None]
        out = np.where(sel, np.stack([a, b2, c2], -1) + m[..., None], out)
    return out

def load(name): return np.asarray(Image.open(os.path.join(SRC, name + '.tga')).convert('RGB')).astype(np.float32) / 255
def save(name, rgb): Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).save(os.path.join(OUT, name + '.jpg'), 'JPEG', quality=92)
LUM = np.array([0.3, 0.59, 0.11], np.float32)
BLACK = lambda lum: to_rgb(np.float32(0.0), np.float32(0.06), 0.035 + 0.30 * lum)
CRIMSON = lambda lum, lo=0.22, k=0.62: to_rgb(np.float32(0.995), np.float32(0.86), np.clip(lo + k * lum, 0, 0.82))
STEEL = lambda lum: to_rgb(np.float32(0.6), np.float32(0.05), 0.08 + 0.42 * lum)

# ---- the suit
im = load('m139_body_color'); h, s, v = hsv(im); lum = im @ LUM
yellow = (h > 0.10) & (h < 0.20) & (s > 0.35) & (v > 0.35)
silver = (s < 0.18) & (v > 0.55)
red = (im[..., 0] > 0.35) & (im[..., 0] > im[..., 1] * 1.6) & (im[..., 0] > im[..., 2] * 1.6)
ym = Image.fromarray((yellow * 255).astype(np.uint8))
tanks = (np.asarray(ym.filter(ImageFilter.MinFilter(31)).filter(ImageFilter.MaxFilter(41))) > 127) & yellow
trim = yellow & ~tanks
out = BLACK(lum)                                                   # everything cloth: black (grime shows as grey)
# the reflective bands are gone: chunky armour plates sit there now (tools/spacesoldier/armor.mjs), so the strips
# and their trim go black like the rest of the suit (nothing reflective peeks out round a plate)
out = np.where(silver[..., None], BLACK(lum * 0.8), out)
out = np.where(trim[..., None], BLACK(lum * 0.8), out)
out = np.where(tanks[..., None], CRIMSON(lum, 0.14, 0.5), out)
out = np.where(red[..., None], BLACK(lum), out)
# hardware (buckles, frame, gauges: grey metal, low saturation, mid tones) keeps its own look
metal = (s < 0.12) & (v > 0.18) & (v <= 0.4) & ~silver
out = np.where(metal[..., None], im * 0.85, out)
# every band texel (bandmask.py's mask, grown a little) goes black, grime and all
band = np.asarray(Image.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'band_mask.png')).convert('L').resize(im.shape[1::-1])) > 127
band = np.asarray(Image.fromarray((band * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9))) > 127
band &= ~tanks                                       # (the tanks keep their red)
out = np.where(band[..., None], BLACK(lum * 0.7), out)
out[im.max(-1) < 0.02] = 0
img = Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8))

# ---- the insignia: a spaceship triangle on a black shield, on both shoulders (over the old badges)
def insignia(d, cx, cy, w, hgt):
    sx, sy = w / 2, hgt / 2
    shield = [(cx - sx, cy - sy), (cx + sx, cy - sy), (cx + sx, cy + sy * 0.35), (cx, cy + sy), (cx - sx, cy + sy * 0.35)]
    d.polygon(shield, fill=(10, 10, 12)); d.line(shield + [shield[0]], fill=(150, 150, 156), width=3)
    # the ship: a delta pointing up, a chevron cut out of its tail, a silver spine
    tip, tl, tr = (cx, cy - sy * 0.72), (cx - sx * 0.62, cy + sy * 0.42), (cx + sx * 0.62, cy + sy * 0.42)
    notch = (cx, cy + sy * 0.1)
    d.polygon([tip, tr, notch, tl], fill=(196, 18, 28))
    d.line([tip, tr, notch, tl, tip], fill=(210, 210, 216), width=3)
    d.line([tip, (cx, cy + sy * 0.02)], fill=(225, 225, 230), width=3)
    d.polygon([(cx - sx * 0.12, cy + sy * 0.52), (cx + sx * 0.12, cy + sy * 0.52), (cx, cy + sy * 0.72)], fill=(196, 18, 28))   # exhaust
d = ImageDraw.Draw(img)
for (x0, y0, x1, y1) in [(262, 1183, 366, 1313), (1695, 1177, 1798, 1306)]:     # the two old badges (+ their border)
    insignia(d, (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) + 8, (y1 - y0) + 8)
img.save(os.path.join(OUT, 'm139_body_color.jpg'), 'JPEG', quality=92)

# the same insignia on its own (transparent), for the shoulder pads
ins = Image.new('RGBA', (256, 256), (0, 0, 0, 0))
insignia(ImageDraw.Draw(ins), 128, 128, 200, 236)
ins.save(os.path.join(OUT, 'insignia.png'))

# ---- the helmet: black
im = load('m139_helmet_color'); h, s, v = hsv(im); lum = im @ LUM
yellow = (h > 0.08) & (h < 0.22) & (s > 0.3)
out = np.where(yellow[..., None], BLACK(lum * 1.2), im); out[im.max(-1) < 0.02] = 0
save('m139_helmet_color', out)

# ---- the mask and breathing gear: orange fittings to red, the rest as it is
im = load('m139_mask_color'); h, s, v = hsv(im); lum = im @ LUM
orange = (h > 0.01) & (h < 0.11) & (s > 0.45) & (v > 0.3)
out = np.where(orange[..., None], CRIMSON(lum, 0.2, 0.7), im)
save('m139_mask_color', out)

for n in ['m139_head_color', 'm139_flashlight_color', 'm139_body_normal', 'm139_helmet_normal', 'm139_mask_normal', 'm139_head_normal', 'm139_flashlight_normal', 'm139_opacity_normal']:
    Image.open(os.path.join(SRC, n + '.tga')).convert('RGB').save(os.path.join(OUT, n + '.jpg'), 'JPEG', quality=90)
Image.open(os.path.join(SRC, 'm139_opacity_color.tga')).save(os.path.join(OUT, 'm139_opacity_color.png'))
print('wrote', OUT)
