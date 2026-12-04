"""Build the Super Melee warzone: Tokay's Towers, retextured as a gritty Earth warzone.

Map: "Tokay's Towers" by Panjoo (+ TRaK), Quetoo's remake of Quake 2's q2dm2
(github.com/jdolan/quetoo-data, target/default/maps/tokays.map). The author's readme ships with it
(assets/maps/tokays/README-tokays.txt) as its terms ask.

Every texture from Quetoo's id-derived "quake2" set is replaced by CC0 materials (Poly Haven,
polyhaven.com, CC0) or our own procedural ones (hazard stripes, lamp panels, murky water, the sky).
Quetoo's tool textures (caulk, clip, dust, sky) only carry compile flags and are never drawn.

Steps: fetch sources -> retexture + translate Quetoo lights + seal the map in a caulk box -> .wal
header stubs (sizes + Quake 2 surface/contents flags) -> qbsp + vis + light (ericw-tools) -> stage
into assets/maps/tokays/.
  python3 -I tools/tokays/build.py [--fast]
"""
import os, re, sys, json, struct, shutil, subprocess, math, random, urllib.request, io
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(HERE, 'src')
GAME = os.path.join(HERE, 'game')                        # fake Quake 2 game dir for qbsp
OUT = os.path.join(ROOT, 'assets/maps/tokays')
ERICW = os.path.abspath(os.path.join(ROOT, '..', 'tools/quake-tools/ericw-tools'))
FAST = '--fast' in sys.argv
QUETOO = 'https://raw.githubusercontent.com/jdolan/quetoo-data/main/target/default'
UA = {'User-Agent': 'map-build-script'}

def fetch(url, path):
    if os.path.exists(path): return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r: data = r.read()
    open(path, 'wb').write(data); return path

# ------------------------------------------------------------------ sources
fetch(f'{QUETOO}/maps/tokays.map', os.path.join(SRC, 'tokays.map'))
fetch(f'{QUETOO}/docs/maps-tokays.txt', os.path.join(SRC, 'maps-tokays.txt'))

# CC0 materials (Poly Haven, 1k diffuse)
PH = ['rusty_metal_02', 'rusty_metal_03', 'rusty_metal_sheet', 'metal_plate', 'metal_plate_02', 'green_metal_rust', 'rust_coarse_01',
      'metal_grate_rusty', 'rusty_corrugated_iron', 'chipped_concrete', 'concrete_debris', 'burned_ground_01', 'dirty_concrete',
      'anti_slip_concrete', 'concrete_block_wall']
def polyhaven(asset):
    path = os.path.join(SRC, 'textures/war', asset + '.jpg')
    if os.path.exists(path): return path
    info = json.load(urllib.request.urlopen(urllib.request.Request(f'https://api.polyhaven.com/files/{asset}', headers=UA), timeout=60))
    url = info['Diffuse']['1k']['jpg']['url']
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r: im = Image.open(io.BytesIO(r.read())).convert('RGB')
    im = im.resize((512, 512), Image.LANCZOS)
    os.makedirs(os.path.dirname(path), exist_ok=True); im.save(path, quality=90)
    print('  polyhaven', asset)
    return path
for a in PH: polyhaven(a)

# our own: worn hazard stripes, lamp panel, murky water
def make_own():
    d = os.path.join(SRC, 'textures/war'); os.makedirs(d, exist_ok=True)
    rnd = random.Random(7)
    p = os.path.join(d, 'hazard.jpg')
    if not os.path.exists(p):
        im = Image.new('RGB', (256, 256), (22, 20, 18)); g = ImageDraw.Draw(im)
        for k in range(-256, 512, 64): g.polygon([(k, 0), (k + 32, 0), (k + 32 + 256, 256), (k + 256, 256)], fill=(176, 138, 32))
        px = im.load()
        for _ in range(9000):                                       # grime, chips and scuffs
            x, y = rnd.randrange(256), rnd.randrange(256); c = px[x, y]; f = rnd.uniform(0.45, 0.9)
            px[x, y] = tuple(int(v * f) for v in c)
        dirt = Image.effect_noise((256, 256), 40).convert('RGB').filter(ImageFilter.GaussianBlur(3))
        im = Image.blend(im, Image.eval(dirt, lambda v: v // 3), 0.35); im.save(p, quality=90)
    p = os.path.join(d, 'lamp.jpg')
    if not os.path.exists(p):
        im = Image.new('RGB', (128, 128), (30, 32, 34)); g = ImageDraw.Draw(im)
        g.rectangle([8, 20, 119, 107], fill=(60, 58, 52)); g.rectangle([14, 30, 113, 97], fill=(255, 214, 150))
        for x in range(14, 114, 10): g.line([(x, 30), (x, 97)], fill=(120, 100, 70), width=2)
        im.filter(ImageFilter.GaussianBlur(0.6)).save(p, quality=92)
    p = os.path.join(d, 'water.jpg')
    if not os.path.exists(p):
        n = Image.effect_noise((128, 128), 60).convert('L').filter(ImageFilter.GaussianBlur(2.5))
        im = Image.merge('RGB', [n.point(lambda v: 18 + v // 6), n.point(lambda v: 26 + v // 5), n.point(lambda v: 20 + v // 7)]); im.save(p, quality=90)
make_own()

# quake2/* -> war materials (by what each surface is in the map)
REPLACE = {
    'metal23_3': 'rusty_metal_02', 'metal20_1': 'rusty_metal_sheet', 'metal20_2': 'rusty_metal_sheet', 'metal20_3': 'rusty_metal_03',
    'metal13_1': 'metal_plate', 'metal2_1': 'green_metal_rust', 'metal15_2': 'rusty_metal_03', 'metal16_2': 'metal_plate_02',
    'metal17_1': 'rusty_metal_02', 'metal17_2': 'rusty_metal_02', 'metal21_1': 'metal_plate', 'metal21_2': 'metal_plate',
    'metal14_1': 'rusty_metal_03', 'ringu': 'rust_coarse_01',
    'metal16trim': 'rust_coarse_01', 'metal21_2trim': 'rust_coarse_01', 'metal14_1edge': 'rust_coarse_01',
    'fmet1_2': 'metal_grate_rusty', 'fmet2_3': 'anti_slip_concrete', 'fmet3_5': 'metal_plate_02',
    'stflr1_4': 'dirty_concrete', 'stflr1_3': 'dirty_concrete', 'bed3_3': 'concrete_debris', 'bed4_1': 'burned_ground_01',
    'troof4_5': 'rusty_corrugated_iron', 'troof4_2': 'rusty_corrugated_iron', 'ceil1_28': 'chipped_concrete', 'ceil1_aqua': 'chipped_concrete',
    'yellow1_4': 'hazard', 'metal21_2lamp': 'lamp', 'water2': 'water',
}

SURF = dict(LIGHT=0x1, SKY=0x4, WARP=0x8, TRANS33=0x10, TRANS66=0x20, NODRAW=0x80)
CONT = dict(SOLID=0x1, WINDOW=0x2, WATER=0x20, MIST=0x40, PLAYERCLIP=0x10000, MONSTERCLIP=0x20000, ORIGIN=0x1000000, DETAIL=0x8000000, TRANSLUCENT=0x10000000)
SPECIAL = {
    'common/caulk': (SURF['NODRAW'], CONT['SOLID']), 'common/clip': (SURF['NODRAW'], CONT['PLAYERCLIP'] | CONT['MONSTERCLIP']),
    'common/trigger': (SURF['NODRAW'], CONT['MIST']), 'common/dust': (SURF['NODRAW'], CONT['MIST']),
    'common/origin': (SURF['NODRAW'], CONT['ORIGIN']), 'common/sky': (SURF['SKY'], CONT['SOLID']),
    'war/water': (SURF['WARP'] | SURF['TRANS66'], CONT['WATER'] | CONT['TRANSLUCENT']),
    'war/lamp': (SURF['LIGHT'], CONT['SOLID']),
}

# ------------------------------------------------------------------ parse + rewrite the map
text = open(os.path.join(SRC, 'tokays.map')).read().replace('\r', '')
for a, b in REPLACE.items(): text = re.sub(rf'(\)\s+)quake2/{re.escape(a)}(\s)', rf'\1war/{b}\2', text)
text = re.sub(r'(\)\s+)decals/\S+(\s)', r'\1war/concrete_block_wall\2', text)
left = sorted(set(re.findall(r'\)\s+(quake2/\S+)\s', text)))
if left: raise SystemExit(f'unmapped quake2 textures: {left}')

ents = []
for m in re.finditer(r'^\{\n((?:"[^"\n]*" "[^"\n]*"\n)+)', text, re.M):
    ents.append((m.start(1), m.end(1), dict(re.findall(r'"([^"]*)" "([^"]*)"', m.group(1)))))
masters = {kv.get('team'): kv for _, _, kv in ents if kv.get('classname') == 'light' and kv.get('team_master')}
def vec(s, n=3): return [float(x) for x in s.split()[:n]] if s else None
def q2light(kv):
    m = masters.get(kv.get('team')) if kv.get('team') else None
    radius = float(kv.get('radius') or (m and m.get('radius')) or kv.get('light') or 300)
    color = vec(kv.get('color') or kv.get('_color')) or (m and vec(m.get('color'))) or [1, 1, 1]
    if color == [0, 0, 0]: color = [1, 1, 1]
    inten = float(kv.get('intensity') or (m and m.get('intensity')) or 1)
    mx = max(color) or 1
    # a little warmer and dirtier than the original: sodium lamps and fires in a burnt-out base
    c = [color[0] / mx, color[1] / mx * 0.9, color[2] / mx * 0.75]
    out = {k: v for k, v in kv.items() if k in ('classname', 'origin', 'targetname', 'target')}
    out['light'] = '%d' % round(radius * 0.85 * inten)
    out['_color'] = '%d %d %d' % tuple(round(255 * v) for v in c)
    return out
pieces, last = [], 0
for s, e, kv in ents:
    pieces.append(text[last:s])
    if kv.get('classname') == 'light': kv = q2light(kv)
    elif kv.get('classname') == 'worldspawn':
        kv = dict(kv); kv.pop('_tb_textures', None); kv.pop('sky', None)
        # smoky daylight from the sky, dusty fill, contact darkening in the corners
        kv.update({'light': '18', '_minlight_color': '170 150 130', '_dirt': '1', '_dirtscale': '1.5', '_dirtdepth': '96',
                   '_sunlight': '170', '_sun_mangle': '35 -50 0', '_sunlight_color': '255 196 150', '_sunlight2': '60', '_sunlight2_color': '150 140 135'})
    pieces.append(''.join('"%s" "%s"\n' % i for i in kv.items()))
    last = e
pieces.append(text[last:])
text = ''.join(pieces)

# seal the map in a hollow caulk box just outside its real extents
pts = [tuple(map(float, p)) for p in re.findall(r'\( ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) \)', text)]
xs, ys, zs = zip(*pts)
X0, Y0, Z0, X1, Y1, Z1, T = min(xs) - 64, min(ys) - 64, min(zs) - 64, max(xs) + 64, max(ys) + 64, max(zs) + 64, 32
def caulk_box(x0, y0, z0, x1, y1, z1):
    f = lambda a, b, c: '( %g %g %g ) ( %g %g %g ) ( %g %g %g ) common/caulk [ 1 0 0 0 ] [ 0 -1 0 0 ] 0 1 1' % (*a, *b, *c)
    return '{\n' + '\n'.join([
        f((x0, y0, z0), (x0, y0 + 1, z0), (x0, y0, z0 + 1)), f((x0, y0, z0), (x0, y0, z0 + 1), (x0 + 1, y0, z0)),
        f((x0, y0, z0), (x0 + 1, y0, z0), (x0, y0 + 1, z0)), f((x1, y1, z1), (x1, y1 + 1, z1), (x1 + 1, y1, z1)),
        f((x1, y1, z1), (x1 + 1, y1, z1), (x1, y1, z1 + 1)), f((x1, y1, z1), (x1, y1, z1 + 1), (x1, y1 + 1, z1))]) + '\n}\n'
shell = (caulk_box(X0 - T, Y0 - T, Z0 - T, X1 + T, Y1 + T, Z0) + caulk_box(X0 - T, Y0 - T, Z1, X1 + T, Y1 + T, Z1 + T) +
         caulk_box(X0 - T, Y0 - T, Z0, X0, Y1 + T, Z1) + caulk_box(X1, Y0 - T, Z0, X1 + T, Y1 + T, Z1) +
         caulk_box(X0, Y0 - T, Z0, X1, Y0, Z1) + caulk_box(X0, Y1, Z0, X1, Y1 + T, Z1))
m = re.search(r'\n\}\n(?=//\s*entity 1|\{\n"classname")', text)
if not m: raise SystemExit('could not find end of worldspawn')
text = text[:m.start() + 1] + shell + text[m.start() + 1:]
MAP = os.path.join(HERE, 'tokays_q2.map'); open(MAP, 'w').write(text)
textures = sorted(set(re.findall(r'\)\s+([a-z0-9_/\-]+)\s+\[', text)))
print(f'{len(textures)} textures, {sum(1 for _, _, k in ents if k.get("classname") == "light")} lights, bounds x {X0:.0f}..{X1:.0f} y {Y0:.0f}..{Y1:.0f} z {Z0:.0f}..{Z1:.0f}')

# ------------------------------------------------------------------ .wal header stubs (sizes + flags)
def find_image(name):
    for ext in ('.jpg', '.png', '.tga'):
        p = os.path.join(SRC, 'textures', name + ext)
        if os.path.exists(p): return p
    return None
dims, files = {}, {}
for t in textures:
    img = find_image(t)
    w, h = (Image.open(img).size if img else (64, 64))
    # world scale: Quake 2 textures are 64-128 units per tile; our 512 px CC0 ones would tile too large -> declare them 128
    if t.startswith('war/') and t not in ('war/lamp',): w = h = 128
    dims[t] = [w, h]; files[t] = img
    flags, contents = SPECIAL.get(t, (0, CONT['SOLID']))
    wal = os.path.join(GAME, 'textures', t + '.wal'); os.makedirs(os.path.dirname(wal), exist_ok=True)
    with open(wal, 'wb') as f: f.write(struct.pack('<32sII4I32siii', t.encode(), w, h, 100, 100, 100, 100, b'', flags, contents, 0))
    if not img and not t.startswith('common/'): print('  (no image for', t + ')')

# ------------------------------------------------------------------ compile
env = dict(os.environ, LD_LIBRARY_PATH=ERICW)
BSP = os.path.join(HERE, 'tokays.bsp')
q = dict(stdout=subprocess.DEVNULL) if '--quiet' in sys.argv else {}
subprocess.run([f'{ERICW}/qbsp', '-q2bsp', '-basedir', HERE, '-gamedir', GAME, MAP, BSP], check=True, env=env, **q)
subprocess.run([f'{ERICW}/vis'] + (['-fast'] if FAST else []) + [BSP], check=True, env=env, **q)
subprocess.run([f'{ERICW}/light', '-basedir', HERE, '-gamedir', GAME] + ([] if FAST else ['-extra']) + [BSP], check=True, env=env, **q)

# ------------------------------------------------------------------ stage for the game
os.makedirs(OUT, exist_ok=True)
shutil.copy(BSP, os.path.join(OUT, 'tokays.bsp'))
shutil.copy(os.path.join(SRC, 'maps-tokays.txt'), os.path.join(OUT, 'README-tokays.txt'))
for t, img in files.items():
    if not img: continue
    dst = os.path.join(OUT, 'textures', t + os.path.splitext(img)[1]); os.makedirs(os.path.dirname(dst), exist_ok=True); shutil.copy(img, dst)
ext = {t: os.path.splitext(files[t])[1] for t in files if files[t]}
json.dump({'dims': dims, 'ext': ext, 'glow': {'war/lamp': 'war/lamp.jpg'}}, open(os.path.join(OUT, 'textures.json'), 'w'), indent=1)

# sky: smoke and haze over a burning horizon (our own), six cube faces
def sky_face(name, size=512):
    rnd = random.Random(hash(name) & 0xffff)
    im = Image.new('RGB', (size, size)); px = im.load()
    if name == 'up':
        base = Image.effect_noise((size, size), 70).convert('L').filter(ImageFilter.GaussianBlur(14))
        return Image.merge('RGB', [base.point(lambda v: 40 + v // 4), base.point(lambda v: 36 + v // 4), base.point(lambda v: 34 + v // 4)])
    if name == 'dn': return Image.new('RGB', (size, size), (20, 16, 14))
    smoke = Image.effect_noise((size, size), 90).convert('L').filter(ImageFilter.GaussianBlur(10))
    sp = smoke.load()
    for y in range(size):
        k = y / size                                                        # 0 top .. 1 horizon
        for x in range(size):
            s = sp[x, y] / 255
            glow = max(0, (k - 0.55) / 0.45) ** 2                           # fires on the horizon
            r = 46 + 60 * s + 150 * glow; g = 40 + 48 * s + 70 * glow; b = 38 + 40 * s + 20 * glow
            px[x, y] = (min(255, int(r)), min(255, int(g)), min(255, int(b)))
    # ruined skyline silhouettes along the bottom
    g2 = ImageDraw.Draw(im); x = 0
    while x < size:
        w = rnd.randint(14, 46); h = rnd.randint(10, 70); g2.rectangle([x, size - h, x + w, size], fill=(14, 11, 10))
        if rnd.random() < 0.3: g2.rectangle([x + w // 3, size - h - rnd.randint(6, 30), x + w // 3 + 3, size - h], fill=(14, 11, 10))
        x += w + rnd.randint(0, 6)
    return im
os.makedirs(os.path.join(OUT, 'env'), exist_ok=True)
for n in ('up', 'dn', 'lf', 'rt', 'ft', 'bk'): sky_face(n).save(os.path.join(OUT, 'env', n + '.jpg'), quality=88)
open(os.path.join(OUT, 'CREDITS.txt'), 'w').write(
    "Tokay's Towers by Panjoo (+ TRaK), Quetoo remake of Quake 2's q2dm2 -- see README-tokays.txt.\n"
    "Retextured for Z-Bots: materials from Poly Haven (polyhaven.com), CC0: " + ', '.join(PH) + ".\n"
    "Hazard stripes, lamp panels, water and sky: procedural, made for this game.\n")
print('staged ->', OUT)
