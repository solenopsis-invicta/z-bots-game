#!/usr/bin/env python3
"""Where Krobarr's hand cannons touch his trouser legs, his mesh is fused into one surface. Find the
smallest touching area between each arm and leg -- a minimum cut (max-flow) on the mesh graph,
restricted to the zone beside the hips so it can't cut through the torso instead -- and write which
side of it every vertex there is on: assets/enemies/krobarr_cut.json. src/krobarr_rig.js splits the mesh
along that cut (the only cut on him). Run by bake.py after every bake; by hand:
  python3 -I tools/krobarr/armcut.py
"""
import os, sys, json, subprocess, tempfile
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import maximum_flow, breadth_first_order

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
S = 1.0          # the white production unit: joints are in the GLB's raw space
J = dict(elbowR=(-0.57, 0.02, -0.17), handR=(-0.6, -0.08, 0.13), tipR=(-0.62, -0.15, 0.42), thighR=(-0.22, -0.12, -0.1), kneeR=(-0.31, -0.5, -0.08), footR=(-0.32, -0.8, -0.16),
         elbowL=(0.56, 0.03, -0.18), handL=(0.57, -0.11, 0.1), tipL=(0.6, -0.3, 0.37), thighL=(0.2, -0.12, -0.08), kneeL=(0.25, -0.5, -0.04), footL=(0.21, -0.8, -0.1))
Q = 1000          # key resolution: raw units * Q, rounded

def seg(p, a, b):
    a = np.array(a); b = np.array(b); ab = b - a; t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)

def main():
    tmp = tempfile.mkdtemp()
    subprocess.run(['node', os.path.join(HERE, 'dumpbody.mjs'), os.path.join(ROOT, 'assets/enemies/krobarr.glb'), tmp], check=True, cwd=ROOT)
    Praw = np.fromfile(f'{tmp}/body.P.f32', np.float32).reshape(-1, 3).astype(np.float64); P = Praw / S
    I = np.fromfile(f'{tmp}/body.I.u32', np.uint32).reshape(-1, 3)
    key = np.round(P * 2e4).astype(np.int64); _, grp = np.unique(key, axis=0, return_inverse=True); grp = grp.ravel(); G = grp.max() + 1
    GP = np.zeros((G, 3)); GP[grp] = P
    E = np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]]); E = grp[E]; E = E[E[:, 0] != E[:, 1]]
    out = []
    for sd in 'RL':
        sgn = -1 if sd == 'R' else 1
        zone = (GP[:, 0] * sgn > 0.34) & (GP[:, 1] > -0.85) & (GP[:, 1] < 0.15)
        zi = np.nonzero(zone)[0]; loc = -np.ones(G, np.int64); loc[zi] = np.arange(len(zi)); n = len(zi)
        e = E[zone[E[:, 0]] & zone[E[:, 1]]]
        cap = np.maximum(1, (np.linalg.norm(GP[e[:, 0]] - GP[e[:, 1]], axis=1) * 1e5).astype(np.int64))
        dF = np.minimum(seg(GP[zi], J['elbow' + sd], J['hand' + sd]), seg(GP[zi], J['hand' + sd], J['tip' + sd]))
        dL = np.minimum(seg(GP[zi], J['thigh' + sd], J['knee' + sd]), seg(GP[zi], J['knee' + sd], J['foot' + sd]))
        armS = np.nonzero(((dF < 0.12) & (dL > 0.28)) | (GP[zi, 1] > 0.08))[0]
        legS = np.nonzero(((dL < 0.12) & (dF > 0.28)) | (GP[zi, 1] < -0.78))[0]
        s, t, BIG = n, n + 1, 2 ** 30
        rows = np.concatenate([loc[e[:, 0]], loc[e[:, 1]], np.full(len(armS), s), legS])
        cols = np.concatenate([loc[e[:, 1]], loc[e[:, 0]], armS, np.full(len(legS), t)])
        caps = np.concatenate([cap, cap, np.full(len(armS), BIG), np.full(len(legS), BIG)])
        M = coo_matrix((caps, (rows, cols)), shape=(n + 2, n + 2)).tocsr(); M.sum_duplicates()
        M.data = np.minimum(M.data, 2 ** 31 - 1).astype(np.int32)
        res = maximum_flow(M, s, t)
        R = (M - res.flow).tocsr(); R.data[R.data < 0] = 0; R.eliminate_zeros()
        armSide = np.zeros(n + 2, bool); armSide[breadth_first_order(R, s, directed=True, return_predecessors=False)] = True
        legSide = np.zeros(n + 2, bool); legSide[breadth_first_order(R.T.tocsr(), t, directed=True, return_predecessors=False)] = True
        # only the zone beside the hips is forced (shoulders etc. keep their normal weights)
        low = GP[zi, 1] < -0.05
        a = zi[armSide[:n] & low]; l = zi[legSide[:n] & ~armSide[:n] & low]
        for g_, sidev in ((a, 1), (l, 2)):
            for p in GP[g_] * S: out.append([int(round(p[0] * Q)), int(round(p[1] * Q)), int(round(p[2] * Q)), sidev])
        print(f'{sd}: zone {n}, min cut flow {res.flow_value}, arm {len(a)} / leg {len(l)} vertices')
    json.dump({'q': Q, 'v': [x for r in out for x in r]}, open(os.path.join(ROOT, 'assets/enemies/krobarr_cut.json'), 'w'), separators=(',', ':'))
    print('wrote assets/enemies/krobarr_cut.json', len(out), 'vertices')

if __name__ == '__main__': main()
