#!/usr/bin/env python3
r"""Give Krobarr a whole new face: one continuous smooth steel shell over the front and sides of his
head, shaped like his dome with a human face rising out of it.

The face is the Lee Perry-Smith head scan (CC BY 3.0, see LeePerrySmith_License.txt) at true
proportions, facing dead forward, eyes level with his, right eye behind the yellow scouter lens.
  * the shell is a single surface (no layers to flicker): per direction from the dome centre its
    radius is the dome sphere, smoothly blended up to the face wherever the face stands out;
  * the yellow helmet and scouter stay on top: the shell always passes under the helmet;
  * at its border the shell sinks into the old dome, so there is no visible rim;
  * every old (non-yellow) surface under it -- lumps, steps, paint patches -- is pressed behind it.

Rebuild: the Bake button in the viewer (enemy.html?m=krobarr), or `python3 tools/krobarr/bake.py`.
Settings via environment: KB_S (face size, 0.118), KB_MIDX / KB_EYEY (placement), KB_PROUD (how far the
face stands out of the dome), KB_BLEND (softness where face meets dome), KB_R/G/B, KB_METAL, KB_ROUGH.
"""
import sys, os, json, struct
import numpy as np
from scipy import ndimage
from PIL import Image

D = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
Image.MAX_IMAGE_PIXELS = None
# settings: environment > tools/krobarr/mask_params.json (written by the viewer's Bake button) > defaults
_PF = os.path.join(HERE, 'mask_params.json')
_PJ = json.load(open(_PF)) if os.path.exists(_PF) else {}
env = lambda k, d: float(os.environ.get(k, _PJ.get(k, d)))

S, T = 0.9508745074272156, np.array([-0.000266999, -0.000528514, 0.000033006])   # raw -> game-model space
C, R = np.array([0.0062, 0.7335, 0.0867]), 0.2092                                 # head dome (sphere fit)
SC = env('KB_S', 0.118); MIDX = env('KB_MIDX', 0.045); EYEY = env('KB_EYEY', 0.672)
PROUD = env('KB_PROUD', 0.010)
RSH = R * env('KB_CAPR', 1.014)                    # shell sphere radius (just outside the old dome)
LEE_MID, LEE_EYE = -0.1, 1.68
# what to build besides the face (all off = the original model with just the face mask on top)
DO_SHELL, DO_PRESS, DO_LENS = env('KB_SHELL', 0) > 0.5, env('KB_PRESS', 0) > 0.5, env('KB_LENS', 0) > 0.5

# ------------------------------------------------------------------ Krobarr
pos = np.fromfile(f'{D}/pos.f32', np.float32).reshape(-1, 3).astype(np.float64)
uv = np.fromfile(f'{D}/uv.f32', np.float32).reshape(-1, 2)
idx = np.fromfile(f'{D}/idx.u32', np.uint32).reshape(-1, 3)
nrm = np.fromfile(f'{D}/nrm.f32', np.float32).reshape(-1, 3)
G = (pos - T) / S
img = np.asarray(Image.open(f'{D}/base.img').convert('RGB'))
H, W, _ = img.shape
col = img[np.clip((uv[:, 1] * H).astype(int), 0, H - 1), np.clip((uv[:, 0] * W).astype(int), 0, W - 1)].astype(int)
yellow = (col[:, 0] > 120) & (col[:, 1] > 120) & ((col[:, 0] + col[:, 1]) / 2 - col[:, 2] > 45)   # incl. pale/shaded yellow
key = np.round(G * 2e4).astype(np.int64)
_, grp = np.unique(key, axis=0, return_inverse=True); grp = grp.ravel()
yellow_strict = (col[:, 0] > 150) & (col[:, 1] > 150) & (col[:, 2] < 110)
yellow_strict = np.bincount(grp, weights=yellow_strict.astype(float))[grp] > 0
yellow = np.bincount(grp, weights=yellow.astype(float))[grp] > 0   # wide: used to keep the shell/face under the helmet
dist = np.linalg.norm(G - C, axis=1)

def sph(P):
    d = P - C; r = np.linalg.norm(d, axis=-1)
    return np.arctan2(d[..., 0], d[..., 2]), np.arcsin(np.clip(d[..., 1] / np.maximum(r, 1e-12), -1, 1)), r

# ------------------------------------------------------------------ the face (scan -> his head)
def read_glb(path):
    b = open(path, 'rb').read()
    jl = struct.unpack_from('<I', b, 12)[0]; js = json.loads(b[20:20 + jl]); off = 20 + jl
    bl = struct.unpack_from('<I', b, off)[0]; binb = b[off + 8: off + 8 + bl]
    def acc(i):
        a = js['accessors'][i]; bv = js['bufferViews'][a['bufferView']]
        n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        dt = {5126: np.float32, 5125: np.uint32, 5123: np.uint16}[a['componentType']]
        st = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        arr = np.frombuffer(binb, dt, a['count'] * n, st)
        return arr.reshape(a['count'], n) if n > 1 else arr
    pr = js['meshes'][0]['primitives'][0]
    return acc(pr['attributes']['POSITION']).astype(np.float64), acc(pr['indices']).astype(np.int64).reshape(-1, 3)
LP, LI = read_glb(os.path.join(HERE, 'LeePerrySmith.glb'))
ex = (LP[:, 0] - LEE_MID) / env('KB_HALFW', 1.55)
ey = (LP[:, 1] - 1.05) / np.where(LP[:, 1] > 1.05, env('KB_UP', 3.4), env('KB_DOWN', 1.5))
oval = np.hypot(ex, ey)
keep = (oval < 1.0) & (LP[:, 2] > -0.2)
mp = -np.ones(len(LP), np.int64); mp[keep] = np.arange(keep.sum())
ftri = mp[LI[keep[LI].all(1)]]
FP = LP[keep]; ov = oval[keep]
FX = np.stack([MIDX + (FP[:, 0] - LEE_MID) * SC, EYEY + (FP[:, 1] - LEE_EYE) * SC, FP[:, 2] * SC], 1)
shz = lambda x, y: C[2] + np.sqrt(np.clip(RSH ** 2 - (x - C[0]) ** 2 - (y - C[1]) ** 2, 0, None))
core = ov < 0.5
OZ = np.median((shz(FX[:, 0], FX[:, 1]) - FX[:, 2])[core]) + PROUD
FX[:, 2] += OZ
# tilt (degrees, + = top of the face forward / chin back) about the eyes
TILT = env('KB_TILT', 0.0)
ROLL = env('KB_ROLL', 0.0)                            # spin about the depth axis (+ = counter-clockwise seen from the front)
PZ = OZ + 1.92 * SC                                   # pivot depth: eye level on the scan
if ROLL:   # roll first, then tilt (the viewer's live preview uses the same order)
    b_ = np.radians(ROLL); dx, dy = FX[:, 0] - MIDX, FX[:, 1] - EYEY
    FX[:, 0] = MIDX + dx * np.cos(b_) - dy * np.sin(b_)
    FX[:, 1] = EYEY + dx * np.sin(b_) + dy * np.cos(b_)
if TILT:
    a_ = np.radians(TILT); dy, dz = FX[:, 1] - EYEY, FX[:, 2] - PZ
    FX[:, 1] = EYEY + dy * np.cos(a_) - dz * np.sin(a_)
    FX[:, 2] = PZ + dy * np.sin(a_) + dz * np.cos(a_)
# edges sink under the shell sphere so the blend below starts from the plain dome
E0 = env('KB_EDGE', 0.84)
t = np.clip((ov - E0) / (1 - E0), 0, 1); t = t * t * (3 - 2 * t)
# (radially, toward the dome centre: the shell is the dome above and a neck column below it)
_d = FX - C; _rr = np.linalg.norm(_d, axis=1); _el = np.arcsin(np.clip(_d[:, 1] / _rr, -1, 1))
_shell = np.maximum(RSH, env('KB_NECK', 0.13) / np.maximum(np.cos(_el), 1e-3))
_tuck = np.minimum(_rr, _shell - 0.014)
FX = C + _d * ((_rr * (1 - t) + _tuck * t) / _rr)[:, None]

# ------------------------------------------------------------------ angular node grid (fine on the face)
def axis(lo, hi, flo, fhi, fine, coarse):
    a = np.arange(lo, flo, coarse); b = np.arange(flo, fhi, fine); c = np.arange(fhi, hi + 1e-9, coarse)
    return np.radians(np.concatenate([a, b, c]))
AZ = axis(-180, 180 - 1.6, -66, 66, env('KB_FINE', 1.0), 1.6)      # all the way round (wraps at the back)
EL = axis(env('KB_NECKEND', -63 if DO_SHELL else -78), 86, -55, 66, env('KB_FINE', 1.0), 1.6)   # mask-only: the jaw fill reaches down the neck
naz, nel = len(AZ), len(EL)
fi_az = lambda a: np.interp(a, AZ, np.arange(naz)); fi_el = lambda e: np.interp(e, EL, np.arange(nel))
AZg, ELg = np.meshgrid(AZ, EL)
DIR = np.stack([np.cos(ELg) * np.sin(AZg), np.sin(ELg), np.cos(ELg) * np.cos(AZg)], -1)

# face radius per node: rasterise the face triangles in (az, el) node-index space
faz, fel, fr = sph(FX)
fu, fv = fi_az(faz), fi_el(fel)
faceR = np.full((nel, naz), -np.inf); ovN = np.full((nel, naz), 9.0)
for a, b, c in ftri:
    u = fu[[a, b, c]]; v = fv[[a, b, c]]; r = fr[[a, b, c]]
    u0, u1 = int(np.ceil(u.min())), int(np.floor(u.max())); v0, v1 = int(np.ceil(v.min())), int(np.floor(v.max()))
    if u1 < u0 or v1 < v0: continue
    uu, vv = np.meshgrid(np.arange(u0, u1 + 1), np.arange(v0, v1 + 1))
    d = (v[1] - v[2]) * (u[0] - u[2]) + (u[2] - u[1]) * (v[0] - v[2])
    if abs(d) < 1e-12: continue
    l1 = ((v[1] - v[2]) * (uu - u[2]) + (u[2] - u[1]) * (vv - v[2])) / d
    l2 = ((v[2] - v[0]) * (uu - u[2]) + (u[0] - u[2]) * (vv - v[2])) / d
    l3 = 1 - l1 - l2
    m = (l1 >= -1e-6) & (l2 >= -1e-6) & (l3 >= -1e-6)
    z = l1 * r[0] + l2 * r[1] + l3 * r[2]
    faceR[vv[m], uu[m]] = np.maximum(faceR[vv[m], uu[m]], z[m])
    ovN[vv[m], uu[m]] = np.minimum(ovN[vv[m], uu[m]], (l1 * ov[a] + l2 * ov[b] + l3 * ov[c])[m])
print('face nodes', int(np.isfinite(faceR).sum()))

# helmet inner surface per node (min radius of yellow in a small cone around the node)
yel = yellow & (G[:, 1] > env('KB_HELMLOW', 0.56)) & (dist < 1.9 * R) & (dist > 0.6 * R)   # the helmet never reaches below the dome
yaz, yel_e, yr = sph(G[yel])
yu, yv = np.round(fi_az(yaz)).astype(int) % naz, np.round(fi_el(yel_e)).astype(int)
ok = (yel_e > EL[0]) & (yel_e < EL[-1])
helm = np.full((nel, naz), np.inf); np.minimum.at(helm, (yv[ok], yu[ok]), yr[ok])
helm_raw = helm.copy()
helmX = np.full((nel, naz), -np.inf); np.maximum.at(helmX, (yv[ok], yu[ok]), yr[ok])
helm = ndimage.minimum_filter(helm, size=5, mode='wrap')

# ------------------------------------------------------------------ the shell radius
# a plain sphere, dipping well under the face wherever the face stands proud; in the face's narrow
# edge band the face dives under this sphere, so the two cross once along a clean line
proudN = np.isfinite(faceR) & (ovN < E0)
r = np.full((nel, naz), RSH)
r = np.where(proudN, np.minimum(r, faceR - 0.012), r)
r = ndimage.grey_erosion(r, size=3, mode='nearest')                         # keep the dip a little wider than the proud area
r = ndimage.gaussian_filter(r, 1.0, mode=['nearest', 'wrap'])
r = np.where(proudN, np.minimum(r, faceR - 0.006), r)
# below the dome the shell narrows into a neck column that ends inside the collar (border hidden)
NECK = env('KB_NECK', 0.13)
cyl = NECK / np.maximum(np.cos(ELg), 1e-3)
Kn = 0.02
hN = np.clip(0.5 + 0.5 * (cyl - r) / Kn, 0, 1)
rN = cyl * hN + r * (1 - hN) + Kn * hN * (1 - hN)          # smooth max(head, neck)
r = np.where(ELg < np.radians(-40), rN, r)
ew = np.ones_like(r)
# helmet on top: always pass under its inner surface (smoothly)
hs = ndimage.gaussian_filter(np.where(np.isfinite(helm), helm, 9.0), 1.2, mode=['nearest', 'wrap'])
near = np.isfinite(ndimage.minimum_filter(helm, size=3, mode='wrap'))
r = np.where(near, np.minimum(r, hs - 0.005), r)
r = np.where(np.isfinite(helm), np.minimum(r, helm - 0.003), r)
SH = C + DIR * r[..., None]

# ------------------------------------------------------------------ press the old surface behind it
_az0 = np.degrees(np.arctan2(G[:, 0] - C[0], G[:, 2] - C[2]))
_pr = np.where(np.abs(_az0) < 75, env('KB_PRESSR', 1.12), env('KB_PRESSRB', 1.32))   # front: only near the head (spare the scouter); back: the dome bulges more   # front: only near the head (spare the scouter); back: the dome bulges more
mvh = ~yellow_strict & (G[:, 1] > env('KB_PRESSY', 0.49)) & (dist < _pr * R) & (dist > 0.5 * R)
paz, pel, pr_ = sph(G[mvh])
inside = (pel > EL[0]) & (pel < EL[-1])
coords = [fi_el(pel), fi_az(paz)]
lim = ndimage.map_coordinates(r, coords, order=1, mode='nearest') - 0.004
w_ = ndimage.map_coordinates(ew, coords, order=1, mode='nearest')
act = inside & (w_ > 0.98)
scale = np.where(act, np.minimum(pr_, lim) / np.maximum(pr_, 1e-12), 1.0)
sel = np.nonzero(mvh)[0]
mnS = np.ones(grp.max() + 1); np.minimum.at(mnS, grp[sel], scale)
G2 = G.copy()
if DO_PRESS: G2[sel] = C + (G[sel] - C) * mnS[grp[sel]][:, None]
else: mnS[:] = 1.0
moved = mnS[grp] < 0.99999
print(f'pressed {int(moved.sum())} old surface points behind the shell')
tr = idx[moved[idx].any(1)]
a, b, c = G2[tr[:, 0]], G2[tr[:, 1]], G2[tr[:, 2]]
fn = np.cross(b - a, c - a); accn = np.zeros((grp.max() + 1, 3))
for k in range(3): np.add.at(accn, grp[tr[:, k]], fn)
n2 = accn[grp]; ln = np.linalg.norm(n2, axis=1, keepdims=True)
newn = nrm.astype(np.float64).copy(); okn = moved & (ln[:, 0] > 1e-12); newn[okn] = n2[okn] / ln[okn]
(G2 * S + T).astype(np.float32).tofile(f'{D}/pos.out.f32')
newn.astype(np.float32).tofile(f'{D}/nrm.out.f32')

# ------------------------------------------------------------------ face mesh (under the helmet where it is in front)
faz2, fel2, fr2 = sph(FX)
_h3 = ndimage.minimum_filter(helm_raw, size=3, mode='wrap'); _h9 = ndimage.minimum_filter(helm_raw, size=int(env('KB_HGAP', 11)), mode='wrap')
hr = ndimage.map_coordinates(np.where(np.isfinite(_h3), _h3, 9.0), [fi_el(fel2), fi_az(faz2)], order=0, mode='constant', cval=9.0)
hr9 = ndimage.map_coordinates(np.where(np.isfinite(_h9), _h9, 9.0), [fi_el(fel2), fi_az(faz2)], order=0, mode='constant', cval=9.0)
# the scouter box sits over the face like a real scouter: no squashing the face under it
ring0 = np.isfinite(helm_raw)
win0 = ndimage.binary_fill_holes(ndimage.binary_closing(ring0, iterations=2)) & ~ring0 & (np.abs(AZg) < np.radians(70))
box = ndimage.binary_dilation(win0, iterations=int(env('KB_BOXZONE', 22)))
inbox = ndimage.map_coordinates(box.astype(float), [fi_el(fel2), fi_az(faz2)], order=0, mode='constant', cval=0.0) > 0.5
wel = np.median(EL[np.nonzero(win0)[0]]) if win0.any() else 0.0
hr = np.where(fel2 >= wel, np.minimum(hr, hr9), hr)    # above the lens centre also close gaps between box and helmet
clamp = (hr < 9.0) & ~(inbox & (fel2 < wel))          # free only below the lens centre (nose/cheek)
fr2 = np.where(clamp, np.minimum(fr2, hr - 0.004), fr2)
FXc = C + (FX - C) / np.maximum(np.linalg.norm(FX - C, axis=1, keepdims=True), 1e-12) * fr2[:, None]
fa, fb, fc = FXc[ftri[:, 0]], FXc[ftri[:, 1]], FXc[ftri[:, 2]]
ftn = np.cross(fb - fa, fc - fa)
if np.mean(ftn[:, 2]) < 0: ftri = ftri[:, [0, 2, 1]]; ftn = -ftn
fvn = np.zeros_like(FXc)
for k in range(3): np.add.at(fvn, ftri[:, k], ftn)
fvn /= np.maximum(np.linalg.norm(fvn, axis=1, keepdims=True), 1e-12)
# creases a touch darker (curvature from the neighbour average)
lapf = np.zeros_like(FXc); cnt = np.zeros(len(FXc))
for i, j in ((0, 1), (1, 2), (2, 0), (1, 0), (2, 1), (0, 2)):
    np.add.at(lapf, ftri[:, i], FXc[ftri[:, j]]); np.add.at(cnt, ftri[:, i], 1)
lapf = lapf / np.maximum(cnt, 1)[:, None] - FXc
for _ in range(2):
    smf = np.zeros_like(lapf)
    for i, j in ((0, 1), (1, 2), (2, 0), (1, 0), (2, 1), (0, 2)): np.add.at(smf, ftri[:, i], lapf[ftri[:, j]])
    lapf = smf / np.maximum(cnt, 1)[:, None]
fshade = 1 - 0.45 * np.clip(np.sum(lapf * fvn, 1) / 0.0009, 0, 1)
print(f'face: {len(FXc)} verts, {len(ftri)} tris, {int(clamp.sum())} tucked under the helmet')

# ------------------------------------------------------------------ jaw: close the space under/behind the chin
# The mask is a thin shell, open underneath. Its lower border is extended into a skirt that sweeps back
# and down into the neck, like a jaw line, so nothing shows behind the chin or between chin and head.
if env('KB_SKIRT', 0) > 0.5:   # (older idea, off: a skirt lofted from the jaw line)
    from collections import defaultdict
    ecount = defaultdict(int)
    for a, b, c in ftri:
        for u_, v_ in ((a, b), (b, c), (c, a)): ecount[(min(u_, v_), max(u_, v_))] += 1
    bedges = [e for e, n in ecount.items() if n == 1]
    LOWY = EYEY - env('KB_JAWFROM', 0.05)               # only the border below roughly the nose
    jedges = [(a, b) for a, b in bedges if FXc[a, 1] < LOWY and FXc[b, 1] < LOWY]
    jv = sorted({v for e in jedges for v in e})
    if jv:
        NR = env('KB_JAWNECK', 0.085)                   # neck radius the jaw sweeps into (inside his own neck)
        NY = env('KB_JAWY', 0.50)                       # how low it reaches
        # a smooth jaw line: the border's distance from the neck axis and its height, per 2-degree
        # bearing around the neck, median-filtered and smoothed (the scan's border itself zigzags)
        Pj = FXc[jv]; phi = np.degrees(np.arctan2(Pj[:, 0] - C[0], Pj[:, 2] - C[2]))
        hj = np.hypot(Pj[:, 0] - C[0], Pj[:, 2] - C[2])
        B = np.arange(np.floor(phi.min() / 2) * 2, phi.max() + 2, 2.0)
        hb = np.full(len(B), np.nan); yb = np.full(len(B), np.nan)
        for i, b0 in enumerate(B):
            m = np.abs(phi - b0) <= 2
            if m.any(): hb[i] = np.median(hj[m]); yb[i] = np.median(Pj[m, 1])
        ok_ = ~np.isnan(hb)
        hb = np.interp(B, B[ok_], hb[ok_]); yb = np.interp(B, B[ok_], yb[ok_])
        hb = ndimage.gaussian_filter1d(hb, 2, mode='nearest'); yb = ndimage.gaussian_filter1d(yb, 2, mode='nearest')
        RINGS = 10
        grid = np.zeros((len(B), RINGS + 1, 3))
        for i, b0 in enumerate(B):
            d2 = np.array([np.sin(np.radians(b0)), np.cos(np.radians(b0))])
            h0, y0 = hb[i] - 0.006, yb[i] + 0.006        # start just inside the face's rim (the rim covers it)
            for k in range(RINGS + 1):
                f = k / RINGS
                h = h0 * (1 - f) + NR * f
                y = y0 * (1 - f) + (min(y0, NY) - 0.03) * f - 0.015 * np.sin(np.pi * f)   # rounded under-jaw
                h += 0.25 * (h0 - NR) * np.sin(np.pi * f) * (1 - f)                          # full, not a flat ramp
                grid[i, k] = [C[0] + d2[0] * h, y, C[2] + d2[1] * h]
        newP = grid.reshape(-1, 3); base_i = len(FXc)
        gid = np.arange(len(newP)).reshape(len(B), RINGS + 1) + base_i
        A_, B_, C_, D_ = gid[:-1, :-1], gid[1:, :-1], gid[:-1, 1:], gid[1:, 1:]
        jt = np.concatenate([np.stack([A_.ravel(), B_.ravel(), D_.ravel()], 1), np.stack([A_.ravel(), D_.ravel(), C_.ravel()], 1)])
        allP = np.concatenate([FXc, newP])
        tn_ = np.cross(allP[jt[:, 1]] - allP[jt[:, 0]], allP[jt[:, 2]] - allP[jt[:, 0]])
        cen_ = allP[jt].mean(1); outw = np.stack([cen_[:, 0] - C[0], np.full(len(cen_), -0.3), cen_[:, 2] - C[2]], 1)
        if np.mean(np.sum(tn_ * outw, 1)) < 0: jt = jt[:, [0, 2, 1]]
        # normals for the jaw from its own triangles only (the face keeps its smooth normals)
        jn = np.zeros_like(allP)
        tnj = np.cross(allP[jt[:, 1]] - allP[jt[:, 0]], allP[jt[:, 2]] - allP[jt[:, 0]])
        for k in range(3): np.add.at(jn, jt[:, k], tnj)
        jn = jn[base_i:]; jn /= np.maximum(np.linalg.norm(jn, axis=1, keepdims=True), 1e-12)
        fvn = np.concatenate([fvn, jn]); FXc = allP; ftri = np.concatenate([ftri, jt])
        fshade = np.concatenate([fshade, np.full(len(newP), 0.88)])
        jedges = B
        print(f'jaw: {len(B)} bearings -> {len(newP)} verts, {len(jt)} tris')

# ------------------------------------------------------------------ shell mesh
vid = np.arange(nel * naz).reshape(nel, naz)
vw = np.concatenate([vid, vid[:, :1]], 1)                 # last column joins the first (no seam at the back)
A_, B_, C_, D_ = vw[:-1, :-1], vw[:-1, 1:], vw[1:, :-1], vw[1:, 1:]
tri = np.concatenate([np.stack([A_.ravel(), D_.ravel(), B_.ravel()], 1), np.stack([A_.ravel(), C_.ravel(), D_.ravel()], 1)])
P = SH.reshape(-1, 3)
tn = np.cross(P[tri[:, 1]] - P[tri[:, 0]], P[tri[:, 2]] - P[tri[:, 0]])
if np.mean(np.sum(tn * (P[tri].mean(1) - C), 1)) < 0: tri = tri[:, [0, 2, 1]]; tn = -tn
vn = np.zeros_like(P)
for k in range(3): np.add.at(vn, tri[:, k], tn)
vn /= np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-12)
# vertex colour: a touch darker in creases/sockets so the features read
lap = ndimage.uniform_filter(SH, size=(5, 5, 1)) - SH
conc = np.sum(lap.reshape(-1, 3) * vn, 1)
shade = 1 - 0.5 * np.clip(conc / 0.0012, 0, 1)
VC = np.concatenate([np.repeat(np.ones_like(shade)[:, None], 3, 1), np.ones((len(P), 1))], 1)
def dump(prefix, P_, N_, C_, I_):
    ((P_ * S + T).astype(np.float32)).tofile(f'{D}/{prefix}.pos.f32')
    N_.astype(np.float32).tofile(f'{D}/{prefix}.nrm.f32')
    C_.astype(np.float32).tofile(f'{D}/{prefix}.col.f32')
    I_.astype(np.uint32).tofile(f'{D}/{prefix}.idx.u32')
if DO_SHELL: dump('shell', P, vn, VC, tri)
elif env('KB_JAW', 1) > 0.5:
    # just the lower part of the shell: the bottom of the dome and the neck, behind and under the jaw.
    # Its upper and side borders sink into the old dome (no rim); the face's edge tucks under it.
    JTOP, JAZ = np.radians(env('KB_JAWTOP', -22)), np.radians(env('KB_JAWAZ', 115))
    fade = np.minimum(np.clip((JTOP - ELg) / np.radians(16), 0, 1), np.clip((JAZ - np.abs(AZg)) / np.radians(12), 0, 1))
    fade = fade * fade * (3 - 2 * fade)
    # a plain rounded surface (dome sphere widening into the neck) -- not hollowed under the face
    hNj = np.clip(0.5 + 0.5 * (cyl - RSH) / Kn, 0, 1)
    rb = np.where(ELg < np.radians(-40), cyl * hNj + RSH * (1 - hNj) + Kn * hNj * (1 - hNj), RSH)
    # wrap his real lower head (it bulges well past the sphere): outermost old surface per direction,
    # gaps closed and smoothed, plus a few millimetres
    oh = ~yellow_strict & (dist < env('KB_JAWWRAP', 1.33) * R) & (G[:, 1] > 0.45)
    oaz, oel, orr = sph(G[oh])
    ou, ov_ = np.round(fi_az(oaz)).astype(int) % naz, np.round(fi_el(oel)).astype(int)
    okk = (oel > EL[0]) & (oel < EL[-1])
    outer = np.full((nel, naz), -1.0); np.maximum.at(outer, (ov_[okk], ou[okk]), orr[okk])
    outer = np.where(outer > 0, outer, np.nan)                  # no old surface in that direction: fill in
    _ii = ndimage.distance_transform_edt(np.isnan(outer), return_distances=False, return_indices=True)
    outer = outer[tuple(_ii)] if np.isfinite(outer).any() else np.full((nel, naz), R)
    outer = ndimage.grey_closing(outer, size=(5, 5), mode='wrap')
    outer = ndimage.maximum_filter(outer, size=3, mode='wrap')
    outer = ndimage.gaussian_filter(outer, 2.0, mode=['nearest', 'wrap'])
    rb = np.maximum(rb, outer + env('KB_JAWGAP', 0.006))
    rb = np.where(np.isfinite(helm), np.minimum(rb, helm - 0.003), rb)
    # bottom border too (into the collar), and every border slips just under the old surface rather than
    # diving steeply (no ridge where the fill ends)
    fade = np.minimum(fade, np.clip((ELg - EL[0]) / np.radians(8), 0, 1) ** 2 * (3 - 2 * np.clip((ELg - EL[0]) / np.radians(8), 0, 1)))
    rj = rb * fade + (outer - 0.012) * (1 - fade)
    keepN = (ELg < JTOP + np.radians(2)) & (np.abs(AZg) < JAZ + np.radians(2))
    PJ = (C + DIR * rj[..., None]).reshape(-1, 3)
    kq = keepN.reshape(-1)
    tj = tri[kq[tri].all(1)]
    nj = np.zeros_like(PJ); tnj = np.cross(PJ[tj[:, 1]] - PJ[tj[:, 0]], PJ[tj[:, 2]] - PJ[tj[:, 0]])
    for k in range(3): np.add.at(nj, tj[:, k], tnj)
    nj /= np.maximum(np.linalg.norm(nj, axis=1, keepdims=True), 1e-12)
    used = np.unique(tj); remap = -np.ones(len(PJ), np.int64); remap[used] = np.arange(len(used))
    dump('jaw', PJ[used], nj[used], VC[used], remap[tj])
    print(f'jaw: {len(used)} verts, {len(tj)} tris (lower shell behind the chin)')
FC = np.concatenate([np.repeat(fshade[:, None], 3, 1), np.ones((len(FXc), 1))], 1)
dump('face', FXc, fvn, FC, ftri)
# what the viewer needs to preview moving the face before baking (raw-space anchor of the current fit)
json.dump({'KB_S': SC, 'KB_MIDX': MIDX, 'KB_EYEY': EYEY, 'KB_PROUD': PROUD, 'KB_TILT': TILT, 'KB_ROLL': ROLL, 'KB_SHELL': int(DO_SHELL), 'KB_PRESS': int(DO_PRESS), 'KB_LENS': int(DO_LENS), 'OZ': OZ, 'PZ': PZ, 'S': S, 'T': T.tolist()},
          open(os.path.join(HERE, '..', '..', 'assets', 'enemies', 'krobarr_mask.json'), 'w'), indent=1)
# ------------------------------------------------------------------ solid black scouter lens
# the window of the lens box: directions with no yellow, enclosed by yellow, at the front
ring = np.isfinite(helm_raw)
win = ndimage.binary_fill_holes(ndimage.binary_closing(ring, iterations=2)) & ~ring & (np.abs(AZg) < np.radians(70))
win = ndimage.binary_opening(win, iterations=1)
lab, nlab = ndimage.label(win)
if nlab and DO_LENS:
    sizes = ndimage.sum(win, lab, range(1, nlab + 1)); win = lab == (1 + int(np.argmax(sizes)))
    winD = ndimage.binary_dilation(win, iterations=3)                  # tuck under the frame (no gaps)
    fr_ = ndimage.maximum_filter(np.where(np.isfinite(helmX), helmX, -1.0), size=15)   # frame front radius nearby
    lr = np.where(winD, fr_ - env('KB_LENSIN', 0.012), np.nan)
    lv = -np.ones((nel, naz), np.int64); lv[winD] = np.arange(winD.sum())
    LPp = (C + DIR * lr[..., None])[winD]
    A2, B2, C2, D2 = lv[:-1, :-1], lv[:-1, 1:], lv[1:, :-1], lv[1:, 1:]
    okq = (A2 >= 0) & (B2 >= 0) & (C2 >= 0) & (D2 >= 0)
    ltri = np.concatenate([np.stack([A2[okq], D2[okq], B2[okq]], 1), np.stack([A2[okq], C2[okq], D2[okq]], 1)])
    ltn = np.cross(LPp[ltri[:, 1]] - LPp[ltri[:, 0]], LPp[ltri[:, 2]] - LPp[ltri[:, 0]])
    if np.mean(np.sum(ltn * (LPp[ltri].mean(1) - C), 1)) < 0: ltri = ltri[:, [0, 2, 1]]
    lnrm = (LPp - C) / np.linalg.norm(LPp - C, axis=1, keepdims=True)
    ((LPp * S + T).astype(np.float32)).tofile(f'{D}/lens.pos.f32')
    lnrm.astype(np.float32).tofile(f'{D}/lens.nrm.f32')
    ltri.astype(np.uint32).tofile(f'{D}/lens.idx.u32')
    print(f'lens: {len(LPp)} verts, {len(ltri)} tris, window {int(win.sum())} nodes')
elif DO_LENS:
    print('lens window not found')
json.dump({'color': [env('KB_R', 0.74), env('KB_G', 0.76), env('KB_B', 0.80)], 'metal': env('KB_METAL', 0.9), 'rough': env('KB_ROUGH', 0.3)}, open(f'{D}/face.json', 'w'))
print(f'shell: {"on" if DO_SHELL else "off"}, press: {"on" if DO_PRESS else "off"}, lens: {"on" if DO_LENS else "off"}; shell {len(P)} verts, {len(tri)} tris; face OZ {OZ:.4f}')
