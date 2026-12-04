"""Generate the downtown test level as a Quake .map (Valve 220 format).

Output: tools/city/city.map -- open it in TrenchBroom (game: Quake, map format: Valve 220,
textures from tools/city/city.wad) to edit by hand, then run tools/city/build.sh.

Units: Quake units, 32 units = 1 m. Z is up. The robots (~2.65 m = ~85 u) use Quake's large
collision hull (64 x 64 x 88).

Layout (top view, +y north):
    NW  plaza + sunken courtyard (spawn)  |  NE  glass tower + dark tower
    ---- E-W street ----------------------+--------------------------------
    SW  gritty mid-rise + dark tower      |  SE  brick office block
                 N-S avenue runs through the middle
"""
import os, random

random.seed(7)
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'city.map')

# texture -> world size of one tile in units (WAD copies are 128 px, sky/lamp 64 px)
TILE = {
    'facade_glass': 640, 'facade_brick': 576, 'facade_grit': 768, 'facade_dark': 384,
    'road_lanes': 320, 'asphalt': 128, 'sidewalk': 96, 'curb': 64, 'pavers_red': 64,
    'cobble': 48, 'marble_dark': 96, 'stone_block': 96, 'grass': 64, 'wood_bench': 32,
    'metal_dark': 64, 'roof': 128, 'plaster': 96, 'tiles_light': 64, 'sky_day': 64,
    'light_lamp': 16, 'clip': 64,
}
PX = {n: (64 if n in ('sky_day', 'light_lamp', 'clip') else 128) for n in TILE}

brushes, entities = [], []

def face(p1, p2, p3, tex, u, v, uoff=0.0, voff=0.0):
    s = TILE[tex] / PX[tex]
    f = lambda p: '( %g %g %g )' % p
    return '%s %s %s %s [ %g %g %g %g ] [ %g %g %g %g ] 0 %g %g' % (
        f(p1), f(p2), f(p3), tex, *u, uoff, *v, voff, s, s)

def box(x0, y0, z0, x1, y1, z1, tex, top=None, bottom=None, sides=None, top_axes=None, align_z=None):
    """Axis-aligned brush. tex: default for all faces; top/bottom/sides override.
    top_axes: ('x'|'y') which world axis the texture's V runs along on the top face.
    align_z: z where the side texture's tile boundary sits (aligns facade floors)."""
    x0, x1 = sorted((x0, x1)); y0, y1 = sorted((y0, y1)); z0, z1 = sorted((z0, z1))
    t_top, t_bot, t_side = top or tex, bottom or tex, sides or tex
    s_side = TILE[t_side] / PX[t_side]
    voff = ((align_z if align_z is not None else z0) / s_side) % PX[t_side]
    tu, tv = ((1, 0, 0), (0, -1, 0)) if top_axes != 'x' else ((0, 1, 0), (1, 0, 0))
    lines = [
        face((x0, y0, z0), (x0, y0 + 1, z0), (x0, y0, z0 + 1), t_side, (0, -1, 0), (0, 0, -1), 0, voff),   # -X
        face((x0, y0, z0), (x0, y0, z0 + 1), (x0 + 1, y0, z0), t_side, (1, 0, 0), (0, 0, -1), 0, voff),    # -Y
        face((x0, y0, z0), (x0 + 1, y0, z0), (x0, y0 + 1, z0), t_bot, (-1, 0, 0), (0, -1, 0)),             # -Z
        face((x1, y1, z1), (x1, y1 + 1, z1), (x1 + 1, y1, z1), t_top, tu, tv),                             # +Z
        face((x1, y1, z1), (x1 + 1, y1, z1), (x1, y1, z1 + 1), t_side, (-1, 0, 0), (0, 0, -1), 0, voff),   # +Y
        face((x1, y1, z1), (x1, y1, z1 + 1), (x1, y1 + 1, z1), t_side, (0, 1, 0), (0, 0, -1), 0, voff),    # +X
    ]
    brushes.append('{\n' + '\n'.join(lines) + '\n}')

def ent(classname, origin=None, **kv):
    kv = dict(classname=classname, **kv)
    if origin is not None: kv['origin'] = '%g %g %g' % origin
    entities.append('{\n' + '\n'.join('"%s" "%s"' % (k, v) for k, v in kv.items()) + '\n}')

# ------------------------------------------------------------------ dimensions
R = 3072            # half-size of the playable square
AV = 320            # avenue half-width (N-S road, along y)
ST = 256            # street half-width (E-W road, along x)
CURB = 8            # sidewalk height
SKY_R, SKY_TOP = 3700, 4300

# ------------------------------------------------------------------ sky shell (seals the map)
T = 32
box(-SKY_R - T, -SKY_R - T, -96 - T, SKY_R + T, SKY_R + T, -96, 'sky_day')        # floor
box(-SKY_R - T, -SKY_R - T, SKY_TOP, SKY_R + T, SKY_R + T, SKY_TOP + T, 'sky_day')  # ceiling
box(-SKY_R - T, -SKY_R - T, -96, -SKY_R, SKY_R + T, SKY_TOP, 'sky_day')
box(SKY_R, -SKY_R - T, -96, SKY_R + T, SKY_R + T, SKY_TOP, 'sky_day')
box(-SKY_R, -SKY_R - T, -96, SKY_R, -SKY_R, SKY_TOP, 'sky_day')
box(-SKY_R, SKY_R, -96, SKY_R, SKY_R + T, SKY_TOP, 'sky_day')

# sunken courtyard footprint in the NW plaza (the ground and plaza deck get a hole here)
cx0, cy0, cx1, cy1 = -2150, 900, -1100, 1950

def holed(x0, y0, x1, y1, z0, z1, hole, tex, **kw):
    """slab with a rectangular hole: four boxes around `hole`"""
    hx0, hy0, hx1, hy1 = hole
    box(x0, y0, z0, x1, hy0, z1, tex, **kw)
    box(x0, hy1, z0, x1, y1, z1, tex, **kw)
    box(x0, hy0, z0, hx0, hy1, z1, tex, **kw)
    box(hx1, hy0, z0, x1, hy1, z1, tex, **kw)

# ------------------------------------------------------------------ ground: roads
holed(-SKY_R, -SKY_R, SKY_R, SKY_R, -96, 0, (cx0, cy0, cx1, cy1), 'asphalt')
box(cx0, cy0, -96, cx1, cy1, -48, 'curb')            # ground under the courtyard floor
# avenue with lane markings (V runs along y), street with lanes along x; plain asphalt in the junction
box(-AV, ST, -2, AV, SKY_R, 0, 'asphalt', top='road_lanes')
box(-AV, -SKY_R, -2, AV, -ST, 0, 'asphalt', top='road_lanes')
box(AV, -ST, -2, SKY_R, ST, 0, 'asphalt', top='road_lanes', top_axes='x')
box(-SKY_R, -ST, -2, -AV, ST, 0, 'asphalt', top='road_lanes', top_axes='x')

# zebra crossings on all four arms of the junction
for k in range(-AV + 24, AV - 40, 72):
    box(k, ST + 40, 0, k + 40, ST + 200, 1, 'plaster')
    box(k, -ST - 200, 0, k + 40, -ST - 40, 1, 'plaster')
for k in range(-ST + 24, ST - 40, 72):
    box(AV + 40, k, 0, AV + 200, k + 40, 1, 'plaster')
    box(-AV - 200, k, 0, -AV - 40, k + 40, 1, 'plaster')

# ------------------------------------------------------------------ blocks (raised sidewalks)
def block(x0, y0, x1, y1, surface='sidewalk'):
    box(x0, y0, 0, x1, y1, CURB, 'curb', top=surface)

holed(-SKY_R, ST, -AV, SKY_R, 0, CURB, (cx0, cy0, cx1, cy1), 'curb', top='pavers_red')   # NW plaza
block(AV, ST, SKY_R, SKY_R)                      # NE
block(AV, -SKY_R, SKY_R, -ST)                    # SE
block(-SKY_R, -SKY_R, -AV, -ST)                  # SW

# ------------------------------------------------------------------ buildings
def building(x0, y0, x1, y1, h, facade, lobby='marble_dark', lobby_h=224, roof_units=True, setback=None):
    z0 = CURB
    box(x0, y0, z0, x1, y1, z0 + lobby_h, lobby, top='roof')
    box(x0 + 8, y0 + 8, z0 + lobby_h, x1 - 8, y1 - 8, z0 + h, facade, top='roof', align_z=z0 + lobby_h)
    # entrance canopy along the face nearest the junction
    zt = z0 + h
    # parapet
    p = 16
    for (a, b, c, d) in ((x0 + 8, y0 + 8, x1 - 8, y0 + 8 + p), (x0 + 8, y1 - 8 - p, x1 - 8, y1 - 8),
                         (x0 + 8, y0 + 8 + p, x0 + 8 + p, y1 - 8 - p), (x1 - 8 - p, y0 + 8 + p, x1 - 8, y1 - 8 - p)):
        box(a, b, zt, c, d, zt + 40, 'curb')
    if roof_units:
        for _ in range(3):
            w, l = random.randint(96, 224), random.randint(96, 224)
            cx = random.uniform(x0 + 120, x1 - 120 - w); cy = random.uniform(y0 + 120, y1 - 120 - l)
            box(cx, cy, zt, cx + w, cy + l, zt + random.randint(48, 128), 'metal_dark', top='roof')
    if setback:  # stepped crown
        sx, sh = setback
        box(x0 + sx, y0 + sx, zt, x1 - sx, y1 - sx, zt + sh, facade, top='roof', align_z=z0 + lobby_h)

def canopy(x0, y0, x1, y1, z):
    box(x0, y0, z, x1, y1, z + 12, 'metal_dark')

# NE: glass tower + dark tower
building(700, 760, 1900, 1960, 2560, 'facade_glass', setback=(160, 384))
canopy(900, 640, 1700, 760, CURB + 200)
building(2150, 520, 2950, 1800, 1760, 'facade_dark')
building(700, 2200, 2950, 2950, 1100, 'facade_brick', lobby='stone_block')
# SE: brick office block + low cafe
building(720, -2950, 2950, -1450, 1120, 'facade_brick', lobby='stone_block')
building(720, -1250, 1700, -560, 420, 'facade_grit', lobby='stone_block', lobby_h=160)
canopy(720, -560, 1700, -470, CURB + 150)
# SW: gritty mid-rise + dark tower
building(-2950, -2950, -1500, -600, 1400, 'facade_grit', lobby='stone_block')
building(-1300, -2950, -700, -1500, 2100, 'facade_dark')
building(-1300, -1300, -700, -600, 560, 'facade_brick', lobby='stone_block', lobby_h=180)
# NW: plaza framed by a glass tower (north) and a brick block (west)
building(-2950, 2300, -800, 2950, 1900, 'facade_glass')
building(-2950, 600, -2400, 2100, 880, 'facade_brick', lobby='stone_block')
# backdrop buildings closing each road end
building(-900, SKY_R - 560, 900, SKY_R - 40, 2000, 'facade_dark', roof_units=False)
building(-900, -SKY_R + 40, 900, -SKY_R + 560, 1500, 'facade_grit', roof_units=False)
building(SKY_R - 560, -800, SKY_R - 40, 800, 1300, 'facade_brick', lobby='stone_block', roof_units=False)
building(-SKY_R + 40, -800, -SKY_R + 560, 800, 1700, 'facade_glass', roof_units=False)

# ------------------------------------------------------------------ NW plaza details
# sunken courtyard: cobbled floor at z -40, stepped rings up to the plaza
box(cx0, cy0, -48, cx1, cy1, -40, 'curb', top='cobble')
def ring(x0, y0, x1, y1, z0, z1, w, top):
    box(x0, y0, z0, x1, y0 + w, z1, 'curb', top=top)
    box(x0, y1 - w, z0, x1, y1, z1, 'curb', top=top)
    box(x0, y0 + w, z0, x0 + w, y1 - w, z1, 'curb', top=top)
    box(x1 - w, y0 + w, z0, x1, y1 - w, z1, 'curb', top=top)
# steps: three rings, each 16 high and 48 deep
ring(cx0, cy0, cx1, cy1, -40, -24, 144, 'tiles_light')
ring(cx0, cy0, cx1, cy1, -24, -8, 96, 'tiles_light')
ring(cx0, cy0, cx1, cy1, -8, CURB, 48, 'tiles_light')

# central fountain basin + planter islands in the courtyard
fx, fy = (cx0 + cx1) / 2, (cy0 + cy1) / 2
ring(fx - 160, fy - 160, fx + 160, fy + 160, -40, -8, 24, 'stone_block')
box(fx - 136, fy - 136, -40, fx + 136, fy + 136, -36, 'marble_dark')
box(fx - 24, fy - 24, -36, fx + 24, fy + 24, 40, 'stone_block')

def planter(x, y, s=176, h=44, z=CURB, tree=True):
    box(x - s / 2, y - s / 2, z, x + s / 2, y + s / 2, z + h, 'curb', top='grass')
    if tree: ent('misc_tree', (x, y, z + h), angle=random.randint(0, 359))

def bench(x, y, along='x', z=CURB):
    L, Wd = 112, 28
    if along == 'x':
        box(x - L / 2, y - Wd / 2, z + 14, x + L / 2, y + Wd / 2, z + 18, 'wood_bench')
        box(x - L / 2, y + Wd / 2 - 4, z + 18, x + L / 2, y + Wd / 2, z + 34, 'wood_bench')
        for lx in (x - L / 2 + 8, x + L / 2 - 16): box(lx, y - Wd / 2 + 2, z, lx + 8, y + Wd / 2 - 2, z + 14, 'metal_dark')
    else:
        box(x - Wd / 2, y - L / 2, z + 14, x + Wd / 2, y + L / 2, z + 18, 'wood_bench')
        box(x + Wd / 2 - 4, y - L / 2, z + 18, x + Wd / 2, y + L / 2, z + 34, 'wood_bench')
        for ly in (y - L / 2 + 8, y + L / 2 - 16): box(x - Wd / 2 + 2, ly, z, x + Wd / 2 - 2, ly + 8, z + 14, 'metal_dark')

def lamp(x, y, z=CURB, h=176):
    box(x - 4, y - 4, z, x + 4, y + 4, z + h, 'metal_dark')
    box(x - 14, y - 14, z + h, x + 14, y + 14, z + h + 10, 'metal_dark', bottom='light_lamp')
    ent('light', (x, y, z + h - 12), light=220, _color='255 214 160', wait='1.6')

def bollard(x, y, z=CURB):
    box(x - 7, y - 7, z, x + 7, y + 7, z + 34, 'metal_dark')

# courtyard planters + benches facing the fountain
for (px, py) in ((cx0 + 260, cy0 + 260), (cx1 - 260, cy0 + 260), (cx0 + 260, cy1 - 260), (cx1 - 260, cy1 - 260)):
    planter(px, py, s=150, h=40, z=-40)
for (bx, by, al) in ((fx, fy - 260, 'x'), (fx, fy + 260, 'x'), (fx - 260, fy, 'y'), (fx + 260, fy, 'y')):
    bench(bx, by, al, z=-40)

# upper plaza: tree planters with benches, lamps, bollards along the kerb
for (px, py) in ((-700, 700), (-700, 1300), (-700, 1900), (-1300, 2150), (-1900, 2150), (-2300, 1500)):
    planter(px, py)
for (bx, by, al) in ((-700, 820, 'x'), (-700, 1420, 'x'), (-700, 2020, 'x'), (-1300, 2030, 'x'), (-1900, 2030, 'x')):
    bench(bx, by - 230, al)
for k in range(-2900, -400, 420):
    lamp(k, ST + 96)
for k in range(400, 2900, 420):
    lamp(-AV - 96, k)
for k in range(-2800, -500, 160):
    bollard(k, ST + 40)

# sidewalk lamps, benches and street trees on the other blocks
for k in range(500, 2900, 420):
    lamp(k, ST + 96); lamp(k, -ST - 96); lamp(AV + 96, k); lamp(AV + 96, -k)
    lamp(-k, -ST - 96); lamp(-AV - 96, -k)
for k in range(620, 2900, 560):
    planter(k, ST + 300, s=120, h=36); planter(k, -ST - 300, s=120, h=36)
    planter(AV + 330, -k - 200, s=120, h=36); planter(-AV - 330, -k - 200, s=120, h=36)
for (bx, by, al) in ((1100, ST + 180, 'x'), (1900, ST + 180, 'x'), (1300, -ST - 180, 'x'), (-1700, -ST - 180, 'x')):
    bench(bx, by, al)

# ------------------------------------------------------------------ spawns + NPC spots
ent('info_player_start', (-900, 760, CURB + 24), angle=0)
ent('info_robot_start', (-1150, 680, CURB + 24), angle=0)
for _ in range(24):   # wander points for city NPCs (plaza, courtyard, sidewalks)
    x = random.uniform(-2300, -500); y = random.uniform(500, 2200)
    if cx0 < x < cx1 and cy0 < y < cy1: z = -40
    else: z = CURB
    ent('info_npc_spot', (round(x), round(y), z))

# ------------------------------------------------------------------ write
world = {
    'classname': 'worldspawn', 'mapversion': '220', 'wad': 'city.wad',
    'message': 'Downtown test level',
    '_sunlight': '260', '_sun_mangle': '-125 -32 0', '_sunlight_color': '255 222 180',
    '_sunlight2': '150', '_sunlight2_color': '150 178 225',
    '_dirt': '1', '_dirtscale': '1.4', '_dirtdepth': '160',
    '_bounce': '1', '_bouncescale': '1.1', 'light': '6', '_minlight_color': '120 140 170',
}
with open(OUT, 'w') as f:
    f.write('// Game: Quake\n// Format: Valve\n// generated by tools/city/gen_city.py\n')
    f.write('{\n' + '\n'.join('"%s" "%s"' % kv for kv in world.items()) + '\n')
    f.write('\n'.join(brushes) + '\n}\n')
    f.write('\n'.join(entities) + '\n')
print(f'{len(brushes)} brushes, {len(entities)} entities -> {OUT}')
