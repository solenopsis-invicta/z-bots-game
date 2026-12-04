"""Build the "gehenna" level from Quetoo's source map.

gehenna by Steve "Jester" Veihl & Panjoo, made for Quetoo (github.com/jdolan/quetoo-data).
Map: CC BY 3.0 (docs/maps-gehenna.license.txt). Textures: Quetoo data, CC BY-SA 4.0.

Quetoo compiles maps to its own BSP v84 with runtime lighting. We instead compile the source
.map ourselves as a standard Quake 2 BSP with baked lightmaps (ericw-tools), so the game's
existing Quake 2 loader, lighting and collision handle it:

  1. read gehenna.map (Valve 220), translate Quetoo light entities (radius/color/intensity,
     team-master inheritance) into Quake 2/ericw lights ("light", "_color")
  2. replace the two textures from Quetoo's uncertain "quake2" set:
       quake2/brlava -> gehenna_x/lava  (our own procedural lava, + red lights above it)
       quake2/grate1 -> prototype/grid  (Quetoo's own)
     and give the missing q4power/wires1_d a stand-in
  3. write .wal header stubs (size + Quake 2 surface/contents flags) so qbsp knows texture
     sizes and which faces are nodraw/clip/sky/glass -- Quetoo keeps those in .mat files
  4. qbsp -q2bsp + vis + light (ericw-tools), then stage everything into assets/maps/gehenna/

usage: python3 -I tools/gehenna/build.py <quetoo-download-dir>
  <dir>/gehenna.map, <dir>/textures/..., <dir>/sky/gehenna.jpg (from quetoo-data target/default)
"""
import os, re, sys, json, struct, shutil, subprocess, math, random
from PIL import Image

SRC = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
GAME = os.path.join(HERE, 'game')                       # fake Quake 2 game dir for qbsp
OUT = os.path.join(ROOT, 'assets/maps/gehenna')
ERICW = os.path.abspath(os.path.join(ROOT, '..', 'tools/quake-tools/ericw-tools'))
FAST = '--fast' in sys.argv

REPLACE = {'quake2/brlava': 'gehenna_x/lava', 'quake2/grate1': 'prototype/grid', 'q4power/wires1_d': 'q4power/glue1'}

# Quake 2 flags
SURF = dict(LIGHT=0x1, SKY=0x4, WARP=0x8, TRANS33=0x10, TRANS66=0x20, NODRAW=0x80)
CONT = dict(SOLID=0x1, WINDOW=0x2, LAVA=0x8, MIST=0x40, PLAYERCLIP=0x10000, MONSTERCLIP=0x20000,
            ORIGIN=0x1000000, DETAIL=0x8000000, TRANSLUCENT=0x10000000)
SPECIAL = {
    'common/caulk':   (SURF['NODRAW'], CONT['SOLID']),
    'common/clip':    (SURF['NODRAW'], CONT['PLAYERCLIP'] | CONT['MONSTERCLIP']),
    'common/trigger': (SURF['NODRAW'], CONT['MIST']),
    'common/dust':    (SURF['NODRAW'], CONT['MIST']),
    'common/origin':  (SURF['NODRAW'], CONT['ORIGIN']),
    'common/sky':     (SURF['SKY'], CONT['SOLID']),
    'gehenna/glass':  (SURF['TRANS66'], CONT['WINDOW'] | CONT['DETAIL'] | CONT['TRANSLUCENT']),
    'gehenna/glass2': (SURF['TRANS33'], CONT['WINDOW'] | CONT['TRANSLUCENT']),
    'gehenna_x/lava': (SURF['WARP'], CONT['SOLID']),   # Quetoo lets the lava brush seal the pit floor
}

# ------------------------------------------------------------------ parse map
text = open(os.path.join(SRC, 'gehenna.map')).read()
for a, b in REPLACE.items():
    text = text.replace(f' {a} [', f' {b} [')

ents = []   # (start, end, dict)
for m in re.finditer(r'^\{\n((?:"[^"\n]*" "[^"\n]*"\n)+)', text, re.M):
    kv = dict(re.findall(r'"([^"]*)" "([^"]*)"', m.group(1)))
    ents.append((m.start(1), m.end(1), kv))

masters = {kv.get('team'): kv for _, _, kv in ents if kv.get('classname') == 'light' and kv.get('team_master')}

def vec(s, n=3): return [float(x) for x in s.split()[:n]] if s else None

def q2light(kv):
    m = masters.get(kv.get('team')) if kv.get('team') else None
    radius = float(kv.get('radius') or (m and m.get('radius')) or 300)
    color = vec(kv.get('color')) or (m and vec(m.get('color'))) or [1, 1, 1]
    if color == [0, 0, 0]: color = [1, 1, 1]
    inten = float(kv.get('intensity') or (m and m.get('intensity')) or 1)
    mx = max(color) or 1
    out = {k: v for k, v in kv.items() if k in ('classname', 'origin', 'targetname', 'target')}
    out['light'] = '%d' % round(radius * 0.9 * inten)
    out['_color'] = '%d %d %d' % tuple(round(255 * c / mx) for c in color)
    return out

# rebuild the text with translated light entities and an adjusted worldspawn
pieces, last = [], 0
for s, e, kv in ents:
    pieces.append(text[last:s])
    if kv.get('classname') == 'light':
        kv = q2light(kv)
    elif kv.get('classname') == 'worldspawn':
        kv = dict(kv)
        kv.pop('_tb_textures', None)
        kv.update({'light': '24', '_minlight_color': '150 160 175', '_dirt': '1', '_dirtscale': '1.3', '_dirtdepth': '96'})
    pieces.append(''.join('"%s" "%s"\n' % i for i in kv.items()))
    last = e
pieces.append(text[last:])
text = ''.join(pieces)

# red lights over the lava: one per lava brush, at the top of its bounds
lava_lights = []
for b in re.finditer(r'\{\n((?:\([^\n]*\n)+)\}', text):
    body = b.group(1)
    if ' gehenna_x/lava [' not in body: continue
    pts = [tuple(map(float, p)) for p in re.findall(r'\( ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) \)', body)]
    xs, ys, zs = zip(*pts)
    cx, cy, top = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, max(zs)
    if all(math.dist((cx, cy), l[:2]) > 160 for l in lava_lights):
        lava_lights.append((cx, cy, top + 40))
text += ''.join('{\n"classname" "light"\n"origin" "%g %g %g"\n"light" "260"\n"_color" "255 70 25"\n}\n' % l for l in lava_lights)

# seal: Quetoo's compiler treats clip brushes as structural, ericw treats them as detail, so
# the lower south area leaks past them. Enclose the whole map in a hollow box of caulk just
# outside its real extents (x -1312..1120, y -1728..1388, z -224..848).
def caulk_box(x0, y0, z0, x1, y1, z1):
    f = lambda a, b, c: '( %g %g %g ) ( %g %g %g ) ( %g %g %g ) common/caulk [ 1 0 0 0 ] [ 0 -1 0 0 ] 0 1 1' % (*a, *b, *c)
    return '{\n' + '\n'.join([
        f((x0, y0, z0), (x0, y0 + 1, z0), (x0, y0, z0 + 1)), f((x0, y0, z0), (x0, y0, z0 + 1), (x0 + 1, y0, z0)),
        f((x0, y0, z0), (x0 + 1, y0, z0), (x0, y0 + 1, z0)), f((x1, y1, z1), (x1, y1 + 1, z1), (x1 + 1, y1, z1)),
        f((x1, y1, z1), (x1 + 1, y1, z1), (x1, y1, z1 + 1)), f((x1, y1, z1), (x1, y1, z1 + 1), (x1, y1 + 1, z1))]) + '\n}\n'
X0, Y0, Z0, X1, Y1, Z1, T = -1440, -1856, -352, 1248, 1536, 1024, 32
shell = (caulk_box(X0 - T, Y0 - T, Z0 - T, X1 + T, Y1 + T, Z0) + caulk_box(X0 - T, Y0 - T, Z1, X1 + T, Y1 + T, Z1 + T) +
         caulk_box(X0 - T, Y0 - T, Z0, X0, Y1 + T, Z1) + caulk_box(X1, Y0 - T, Z0, X1 + T, Y1 + T, Z1) +
         caulk_box(X0, Y0 - T, Z0, X1, Y0, Z1) + caulk_box(X0, Y1, Z0, X1, Y1 + T, Z1))
# insert the shell brushes into worldspawn (just before the first entity after it)
ws_end = text.index('\n}\n// entity 1') if '\n}\n// entity 1' in text else None
if ws_end is None: raise SystemExit('could not find end of worldspawn')
text = text[:ws_end + 1] + shell + text[ws_end + 1:]

os.makedirs(HERE, exist_ok=True)
MAP = os.path.join(HERE, 'gehenna_q2.map')
open(MAP, 'w').write(text)
textures = sorted(set(re.findall(r'\) ([a-z0-9_/\-]+) \[', text)))
print(f'{len(textures)} textures, {sum(1 for _,_,k in ents if k.get("classname")=="light")} lights (+{len(lava_lights)} lava)')

# ------------------------------------------------------------------ our own lava texture
def make_lava(path, size=128):
    rnd = random.Random(42)
    im = Image.new('RGB', (size, size))
    px = im.load()
    blobs = [(rnd.uniform(0, size), rnd.uniform(0, size), rnd.uniform(8, 26)) for _ in range(26)]
    for y in range(size):
        for x in range(size):
            v = 0
            for bx, by, r in blobs:   # tileable distance field
                dx = min(abs(x - bx), size - abs(x - bx)); dy = min(abs(y - by), size - abs(y - by))
                v = max(v, max(0, 1 - math.hypot(dx, dy) / r))
            v = v ** 1.6
            px[x, y] = (int(90 + 165 * v), int(14 + 150 * v ** 2), int(6 + 40 * v ** 4))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path)

lava_png = os.path.join(SRC, 'textures/gehenna_x/lava.png')
if not os.path.exists(lava_png): make_lava(lava_png)

# ------------------------------------------------------------------ texture files, sizes, .wal stubs
def find_image(name):
    for ext in ('.jpg', '.png', '.tga'):
        p = os.path.join(SRC, 'textures', name + ext)
        if os.path.exists(p): return p
    return None

dims, files = {}, {}
for t in textures:
    img = find_image(t)
    w, h = (Image.open(img).size if img else (64, 64))
    dims[t] = [w, h]; files[t] = img
    flags, contents = SPECIAL.get(t, (0, CONT['SOLID']))
    wal = os.path.join(GAME, 'textures', t + '.wal')
    os.makedirs(os.path.dirname(wal), exist_ok=True)
    mw, mh = max(1, w // 8), max(1, h // 8)          # tiny mip data: only the header matters
    with open(wal, 'wb') as f:
        f.write(struct.pack('<32sII4I32siii', t.encode(), w, h, 100, 100, 100, 100, b'', flags, contents, 0))
    missing = [] if img else [t]
    if missing: print('  (no image for', t + ')')

# ------------------------------------------------------------------ compile
env = dict(os.environ, LD_LIBRARY_PATH=ERICW)
BSP = os.path.join(HERE, 'gehenna.bsp')
subprocess.run([f'{ERICW}/qbsp', '-q2bsp', '-basedir', HERE, '-gamedir', GAME, MAP, BSP], check=True, env=env,
               stdout=subprocess.DEVNULL if '--quiet' in sys.argv else None)
# visibility (PVS): lets the game hide whatever's behind walls (src/q2bsp.js Q2Vis)
subprocess.run([f'{ERICW}/vis'] + (['-fast'] if FAST else []) + [BSP], check=True, env=env,
               stdout=subprocess.DEVNULL if '--quiet' in sys.argv else None)
light_args = [f'{ERICW}/light', '-basedir', HERE, '-gamedir', GAME] + ([] if FAST else ['-extra4']) + [BSP]
subprocess.run(light_args, check=True, env=env, stdout=subprocess.DEVNULL if '--quiet' in sys.argv else None)

# ------------------------------------------------------------------ stage assets for the game
os.makedirs(OUT, exist_ok=True)
shutil.copy(BSP, os.path.join(OUT, 'gehenna.bsp'))
for t, img in files.items():
    if not img: continue
    dst = os.path.join(OUT, 'textures', t + os.path.splitext(img)[1])
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copy(img, dst)
# additive glow layers for the light panels / machinery (Quetoo .mat "blend src_alpha one" stages)
glow = {}
for t, layer in (('gehenna/light4', 'gehenna/light4_fx'), ('trak5/light2', 'trak5/light2_fx'), ('q4power/mech1', 'q4power/mech1_glow')):
    p = find_image(layer)
    if p:
        dst = os.path.join(OUT, 'textures', layer + os.path.splitext(p)[1])
        os.makedirs(os.path.dirname(dst), exist_ok=True); shutil.copy(p, dst)
        glow[t] = layer + os.path.splitext(p)[1]
ext = {t: os.path.splitext(files[t])[1] for t in files if files[t]}
json.dump({'dims': dims, 'ext': ext, 'glow': glow}, open(os.path.join(OUT, 'textures.json'), 'w'), indent=1)

# sky: Quetoo's 4x3 cube cross -> six faces
sky = Image.open(os.path.join(SRC, 'sky/gehenna.jpg')).convert('RGB')
s = sky.width // 4
cells = {'up': (1, 0), 'lf': (0, 1), 'ft': (1, 1), 'rt': (2, 1), 'bk': (3, 1), 'dn': (1, 2)}
os.makedirs(os.path.join(OUT, 'env'), exist_ok=True)
for n, (cx, cy) in cells.items():
    sky.crop((cx * s, cy * s, cx * s + s, cy * s + s)).save(os.path.join(OUT, 'env', n + '.jpg'), quality=90)
print('staged ->', OUT)
