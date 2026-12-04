#!/usr/bin/env python3
"""Find the reflective bands (silver strip + its yellow trim lines) in Fire_Male_07's suit texture: long, thin,
horizontal runs -- not the big grey wear patches. Writes a 1-bit mask (white = band) used by armor.mjs (plates
go where the bands were) and repaint.py (blacks the old bands out under the plates).
  python3 -I tools/spacesoldier/bandmask.py <m139_body_color.tga> tools/spacesoldier/band_mask.png"""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd

im = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(np.float32) / 255
mx, mn = im.max(-1), im.min(-1); s = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
r, g, b = im[..., 0], im[..., 1], im[..., 2]
yellow = (r > 0.4) & (g > 0.3) & (b < r * 0.6) & (s > 0.35)
tanks = nd.binary_dilation(nd.binary_opening(yellow, np.ones((31, 31))), np.ones((15, 15)))   # the air tanks: big blobs
trim = yellow & ~tanks
# a band is a silver strip between two parallel trim lines: close the trim vertically across the strip
band = nd.binary_closing(trim, np.ones((70, 1))) | trim
band = nd.binary_opening(band, np.ones((1, 41)))          # long horizontal runs only
band = nd.binary_dilation(band, np.ones((5, 3)))
lab, n = nd.label(band); sizes = nd.sum(band, lab, range(1, n + 1))
band = np.isin(lab, 1 + np.nonzero(sizes > 3000)[0])
sizes = sizes[sizes > 3000]
Image.fromarray((band * 255).astype(np.uint8)).save(sys.argv[2])
print('band pixels', int(band.sum()), 'pieces', len(sizes))
