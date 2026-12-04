"""Build the city texture set.

Copies the chosen CC0 ambientCG colour maps into assets/textures/city/<name>.jpg (what the
game renders) and writes:
  tools/city/city.wad                 256-colour WAD2 used by qbsp (names + sizes) and TrenchBroom
  tools/city/game/id1/gfx/palette.lmp our own palette (point TrenchBroom's Quake game path at
                                      tools/city/game to see the textures while editing)
All source textures are CC0 from ambientCG.com.

usage: python3 -I tools/city/textures.py <ambientcg-extract-dir>
"""
import os, sys, struct, glob
from PIL import Image

SRC = sys.argv[1]
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT_TEX = os.path.join(ROOT, 'assets/textures/city')
OUT_WAD = os.path.join(ROOT, 'tools/city/city.wad')
PAL_DIR = os.path.join(ROOT, 'tools/city/game/id1/gfx')

# game texture name (<= 15 chars) -> ambientCG asset id
TEXTURES = {
    'facade_glass': 'Facade006',
    'facade_brick': 'Facade018A',
    'facade_grit':  'Facade017',
    'facade_dark':  'Facade001',
    'road_lanes':   'Road007',
    'asphalt':      'Asphalt031',
    'sidewalk':     'Concrete046',
    'curb':         'Concrete034',
    'pavers_red':   'PavingStones092',
    'cobble':       'PavingStones115B',
    'marble_dark':  'Marble006',
    'stone_block':  'Bricks113A',
    'grass':        'Grass004',
    'wood_bench':   'Wood049',
    'metal_dark':   'Metal046B',
    'roof':         'Concrete048',
    'plaster':      'Plaster001',
    'tiles_light':  'Tiles141',
}
WAD_SIZE = 128  # pixel size of the palettised copies (only names/sizes matter to the game)

os.makedirs(OUT_TEX, exist_ok=True); os.makedirs(PAL_DIR, exist_ok=True)
images = {}
for name, aid in TEXTURES.items():
    src = glob.glob(os.path.join(SRC, aid, '*_Color.jpg'))[0]
    im = Image.open(src).convert('RGB')
    im.save(os.path.join(OUT_TEX, name + '.jpg'), quality=88)
    images[name] = im

# special textures: sky (qbsp treats sky* as sky), lamp glass (rendered fullbright), clip/trigger helpers
images['sky_day'] = Image.new('RGB', (64, 64), (150, 190, 235))
images['light_lamp'] = Image.new('RGB', (64, 64), (255, 225, 170))
images['clip'] = Image.new('RGB', (64, 64), (200, 60, 200))
for n in ('sky_day', 'light_lamp'):
    images[n].save(os.path.join(OUT_TEX, n + '.jpg'), quality=90)

# shared 256-colour palette from a montage of everything
thumbs = [im.resize((64, 64)) for im in images.values()]
montage = Image.new('RGB', (64 * len(thumbs), 64))
for i, t in enumerate(thumbs): montage.paste(t, (i * 64, 0))
pal_img = montage.quantize(colors=255, method=Image.Quantize.MEDIANCUT)
pal = pal_img.getpalette()[:255 * 3] + [159, 91, 83]   # index 255 kept as Quake's "transparent" slot
open(os.path.join(PAL_DIR, 'palette.lmp'), 'wb').write(bytes(pal))
ref = Image.new('P', (1, 1)); ref.putpalette(pal)

def miptex(name, im):
    w = h = WAD_SIZE if name not in ('sky_day',) else 64
    if name in ('light_lamp', 'clip'): w = h = 64
    levels = []
    base = im.resize((w, h), Image.LANCZOS).quantize(palette=ref, dither=Image.Dither.FLOYDSTEINBERG)
    for k in range(4):
        lv = base if k == 0 else im.resize((w >> k, h >> k), Image.LANCZOS).quantize(palette=ref, dither=Image.Dither.NONE)
        levels.append(bytes(lv.getdata()))
    head = struct.pack('<16sII4I', name.encode()[:15], w, h, 40, 40 + len(levels[0]),
                       40 + len(levels[0]) + len(levels[1]), 40 + len(levels[0]) + len(levels[1]) + len(levels[2]))
    return head + b''.join(levels)

lumps = [(n, miptex(n, im)) for n, im in images.items()]
data = b''; dir_entries = []
ofs = 12
for n, blob in lumps:
    dir_entries.append(struct.pack('<iiibbh16s', ofs, len(blob), len(blob), 0x44, 0, 0, n.encode()[:15]))
    data += blob; ofs += len(blob)
with open(OUT_WAD, 'wb') as f:
    f.write(b'WAD2' + struct.pack('<ii', len(lumps), 12 + len(data)))
    f.write(data); f.write(b''.join(dir_entries))
print(f'{len(lumps)} textures -> {OUT_WAD} ({os.path.getsize(OUT_WAD)//1024} KB); colour maps in {OUT_TEX}')
