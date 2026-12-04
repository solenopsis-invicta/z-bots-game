"""Build a Super Melee arena from a Quetoo map (github.com/jdolan/quetoo-data, CC BY-SA 3.0 maps), retextured
as a gritty Earth warzone.

  python3 -I tools/arenas/build.py longyard [--fast]
  python3 -I tools/arenas/build.py rounding [--fast]

Every source texture is replaced: each brush face gets a CC0 war material (Poly Haven, shared with
tools/tokays) chosen by what the face is -- floor, wall or ceiling, by its normal -- and by keywords in the
original name (lights, trims, grates, jump pads). Quetoo tool textures keep only their compile flags, decals
and light beams become invisible. No original artwork ships: the build stops if any source texture is left.

Steps: fetch the map + its license/readme -> retexture + translate Quetoo lights + seal in a caulk box ->
.wal header stubs -> qbsp + vis + light (ericw-tools) -> stage into assets/maps/<name>/ with the license and
credits (the derived map stays CC BY-SA 3.0).
"""
import os, re, sys, json, struct, shutil, subprocess, hashlib, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
NAME = sys.argv[1]
SRC = os.path.join(HERE, 'src')
WAR_SRC = os.path.join(ROOT, 'tools/tokays/src/textures/war')       # the CC0 set + our own (built by tools/tokays)
GAME = os.path.join(HERE, 'game')
OUT = os.path.join(ROOT, 'assets/maps', NAME)
ERICW = os.path.abspath(os.path.join(ROOT, '..', 'tools/quake-tools/ericw-tools'))
FAST = '--fast' in sys.argv
QUETOO = 'https://raw.githubusercontent.com/jdolan/quetoo-data/main/target/default'
UA = {'User-Agent': 'map-build-script'}

def fetch(url, path, optional=False):
    if os.path.exists(path): return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r: data = r.read()
    except Exception:
        if optional: return None
        raise
    open(path, 'wb').write(data); return path

fetch(f'{QUETOO}/maps/{NAME}.map', os.path.join(SRC, f'{NAME}.map'))
LIC = fetch(f'{QUETOO}/docs/maps-{NAME}.license.txt', os.path.join(SRC, f'maps-{NAME}.license.txt'), optional=True)
# (Rounding Error's license file upstream is filed under its instagib variant, insta-rounding)
LIC = LIC or fetch(f'{QUETOO}/docs/maps-insta-{NAME}.license.txt', os.path.join(SRC, f'maps-insta-{NAME}.license.txt'), optional=True)
DOC = fetch(f'{QUETOO}/docs/maps-{NAME}.txt', os.path.join(SRC, f'maps-{NAME}.txt'), optional=True)
if not LIC: raise SystemExit(f'{NAME}: no license file upstream -- not building it')
if not os.path.isdir(WAR_SRC): raise SystemExit('run tools/tokays/build.py once first (it fetches the CC0 war materials)')

# ------------------------------------------------------------------ retexture, face by face
FLOOR = ['anti_slip_concrete', 'dirty_concrete', 'metal_plate_02', 'concrete_debris', 'burned_ground_01']
WALL = ['rusty_metal_02', 'rusty_metal_03', 'metal_plate', 'concrete_block_wall', 'rusty_metal_sheet', 'green_metal_rust', 'chipped_concrete']
CEIL = ['rusty_corrugated_iron', 'chipped_concrete', 'metal_plate']
INVISIBLE = 'common/dust'                                               # no-draw, not solid
def pick(lst, key): return lst[int(hashlib.md5(key.encode()).hexdigest(), 16) % len(lst)]

def war_for(tex, nz):
    t = tex.lower()
    if t.startswith('common/'): return tex
    if 'sky' in t: return 'common/sky'
    if t.startswith('decals/') or 'lightbeam' in t or t.startswith('effects/'): return INVISIBLE
    if 'slime' in t or 'water' in t or 'lava' in t: return 'war/water'
    if re.search(r'light|lamp|baselt|blume|lt_', t): return 'war/lamp'
    if re.search(r'pad|wpadg', t): return 'war/hazard'
    if re.search(r'grate|gr8|grat|holes|vnt|glass|wndow|ribs', t): return 'war/metal_grate_rusty'
    if 'trim' in t or 'edge' in t: return 'war/rust_coarse_01'
    if nz > 0.7: return 'war/' + pick(FLOOR, tex)
    if nz < -0.7: return 'war/' + pick(CEIL, tex)
    return 'war/' + pick(WALL, tex)

FACE = re.compile(r'^(\s*\(\s*([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)\s*\)\s*\(\s*([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)\s*\)\s*\(\s*([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)\s*\)\s*)(\S+)(.*)$')
def face_nz(g):
    p = [list(map(float, g[i:i + 3])) for i in (1, 4, 7)]
    v1 = [p[0][k] - p[1][k] for k in range(3)]; v2 = [p[2][k] - p[1][k] for k in range(3)]   # qbsp: normal = (p0-p1) x (p2-p1)
    n = [v1[1] * v2[2] - v1[2] * v2[1], v1[2] * v2[0] - v1[0] * v2[2], v1[0] * v2[1] - v1[1] * v2[0]]
    L = sum(c * c for c in n) ** 0.5 or 1
    return n[2] / L

lines, used = [], {}
for line in open(os.path.join(SRC, f'{NAME}.map'), errors='replace').read().replace('\r', '').split('\n'):
    m = FACE.match(line)
    if m:
        g = m.groups()
        new = war_for(g[10], face_nz(g))
        used[g[10]] = new
        line = g[0] + new + g[11]
    lines.append(line)
text = '\n'.join(lines)
left = sorted(set(re.findall(r'\)\s+([A-Za-z0-9_/\-.]+)\s+\[', text)) - {t for t in set(used.values())})
bad = [t for t in set(re.findall(r'\)\s+([A-Za-z0-9_/\-.]+)\s+\[', text)) if not (t.startswith('war/') or t.startswith('common/'))]
if bad: raise SystemExit(f'source textures left: {bad}')

SURF = dict(LIGHT=0x1, SKY=0x4, WARP=0x8, TRANS33=0x10, TRANS66=0x20, NODRAW=0x80)
CONT = dict(SOLID=0x1, WINDOW=0x2, WATER=0x20, MIST=0x40, PLAYERCLIP=0x10000, MONSTERCLIP=0x20000, ORIGIN=0x1000000, DETAIL=0x8000000, TRANSLUCENT=0x10000000)
SPECIAL = {
    'common/caulk': (SURF['NODRAW'], CONT['SOLID']), 'common/clip': (SURF['NODRAW'], CONT['PLAYERCLIP'] | CONT['MONSTERCLIP']),
    'common/trigger': (SURF['NODRAW'], CONT['MIST']), 'common/dust': (SURF['NODRAW'], CONT['MIST']),
    'common/origin': (SURF['NODRAW'], CONT['ORIGIN']), 'common/sky': (SURF['SKY'], CONT['SOLID']),
    'war/water': (SURF['WARP'] | SURF['TRANS66'], CONT['WATER'] | CONT['TRANSLUCENT']),
    'war/lamp': (SURF['LIGHT'], CONT['SOLID']),
}

# entities: Quetoo lights -> ericw lights, worldspawn lighting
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
        kv.update({'light': '22', '_minlight_color': '170 150 130', '_dirt': '1', '_dirtscale': '1.5', '_dirtdepth': '96',
                   '_sunlight': '190', '_sun_mangle': '35 -50 0', '_sunlight_color': '255 196 150', '_sunlight2': '70', '_sunlight2_color': '150 140 135'})
    pieces.append(''.join('"%s" "%s"\n' % i for i in kv.items()))
    last = e
pieces.append(text[last:])
text = ''.join(pieces)

# seal in a hollow caulk box just outside the real extents
pts = [tuple(map(float, p)) for p in re.findall(r'\(\s*([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)\s*\)', text)]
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
MAP = os.path.join(HERE, f'{NAME}_q2.map'); open(MAP, 'w').write(text)
textures = sorted(set(re.findall(r'\)\s+([A-Za-z0-9_/\-.]+)\s+\[', text)))
print(f'{NAME}: {len(used)} source textures -> {len(textures)} war/tool textures, bounds {(X1 - X0) / 32:.0f} x {(Y1 - Y0) / 32:.0f} x {(Z1 - Z0) / 32:.0f} m')

# .wal header stubs
def find_image(t):
    if not t.startswith('war/'): return None
    for ext in ('.jpg', '.png'):
        p = os.path.join(WAR_SRC, t[4:] + ext)
        if os.path.exists(p): return p
    return None
dims, files = {}, {}
for t in textures:
    img = find_image(t)
    w, h = (128, 128) if t.startswith('war/') and t != 'war/lamp' else (64, 64)
    if t == 'war/lamp': w = h = 128
    dims[t] = [w, h]; files[t] = img
    flags, contents = SPECIAL.get(t, (0, CONT['SOLID']))
    wal = os.path.join(GAME, 'textures', t + '.wal'); os.makedirs(os.path.dirname(wal), exist_ok=True)
    with open(wal, 'wb') as f: f.write(struct.pack('<32sII4I32siii', t.encode(), w, h, 100, 100, 100, 100, b'', flags, contents, 0))
    if not img and not t.startswith('common/'): raise SystemExit(f'no image for {t}')

env = dict(os.environ, LD_LIBRARY_PATH=ERICW)
BSP = os.path.join(HERE, f'{NAME}.bsp')
q = dict(stdout=subprocess.DEVNULL)
subprocess.run([f'{ERICW}/qbsp', '-q2bsp', '-basedir', HERE, '-gamedir', GAME, MAP, BSP], check=True, env=env, **q)
subprocess.run([f'{ERICW}/vis'] + (['-fast'] if FAST else []) + [BSP], check=True, env=env, **q)
subprocess.run([f'{ERICW}/light', '-basedir', HERE, '-gamedir', GAME] + ([] if FAST else ['-extra']) + [BSP], check=True, env=env, **q)

# stage
# keep a sky that was made for this arena (e.g. Longest Yard's deep space, tools/arenas/starsky.mjs) across rebuilds
kept_env = None
if os.path.isdir(os.path.join(OUT, 'env')) and os.path.exists(os.path.join(OUT, 'env', 'KEEP')):
    import tempfile; kept_env = tempfile.mkdtemp(); shutil.copytree(os.path.join(OUT, 'env'), os.path.join(kept_env, 'env'))
if os.path.isdir(OUT): shutil.rmtree(OUT)
os.makedirs(OUT)
shutil.copy(BSP, os.path.join(OUT, f'{NAME}.bsp'))
shutil.copy(LIC, os.path.join(OUT, 'LICENSE-map.txt'))
if DOC: shutil.copy(DOC, os.path.join(OUT, f'README-{NAME}.txt'))
for t, img in files.items():
    if not img: continue
    dst = os.path.join(OUT, 'textures', t + os.path.splitext(img)[1]); os.makedirs(os.path.dirname(dst), exist_ok=True); shutil.copy(img, dst)
for extra in ('burned_ground_01', 'concrete_block_wall'):     # the game's floor under the map + sky walls use these
    files.setdefault('war/' + extra, os.path.join(WAR_SRC, extra + '.jpg'))
    dst = os.path.join(OUT, 'textures/war', extra + '.jpg'); os.makedirs(os.path.dirname(dst), exist_ok=True); shutil.copy(files['war/' + extra], dst)
ext = {t: os.path.splitext(files[t])[1] for t in files if files[t]}
json.dump({'dims': dims, 'ext': ext}, open(os.path.join(OUT, 'textures.json'), 'w'), indent=1)
env_src = os.path.join(kept_env, 'env') if kept_env else os.path.join(ROOT, 'assets/maps/tokays/env')
shutil.copytree(env_src, os.path.join(OUT, 'env'))
author = re.search(r'"author"\s+"([^"]*)"', text); message = re.search(r'"message"\s+"([^"]*)"', text)
clean = lambda s: re.sub(r'\^\d', '', s)
open(os.path.join(OUT, 'CREDITS.txt'), 'w').write(
    f"{clean(message.group(1)) if message else NAME}{(' (' + clean(author.group(1)) + ')' if ' by ' in author.group(1) else ' by ' + clean(author.group(1))) if author else ''} -- from Quetoo (github.com/jdolan/quetoo-data),\n"
    f"licensed CC BY-SA 3.0 (LICENSE-map.txt). This retextured build is a derivative and is shared under the same license.\n"
    "Materials: Poly Haven (polyhaven.com), CC0. Hazard stripes and lamp panels: procedural, made for this game.\n"
    + ("\nSky (env/): NASA/Goddard Space Flight Center Scientific Visualization Studio, \"Deep Star Maps 2020\"\n"
       "(https://svs.gsfc.nasa.gov/4851/). Gaia DR2: ESA/Gaia/DPAC. Converted to a cube map by tools/arenas/starsky.mjs.\n" if kept_env else
       "Sky: procedural, made for this game.\n"))
print('staged ->', OUT)
