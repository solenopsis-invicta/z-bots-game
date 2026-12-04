// The space marine's armour, fitted offline to Fire_Male_07 and baked to assets/npcs/Fire_Male_07/armor.json:
//  * chunky plates where the firefighter's reflective bands were: the band texels (band_mask.png, bandmask.py)
//    pick out the band vertices, those are grouped into rings per bone, and each ring becomes a run of
//    thick, bevelled, segmented plates hugging the surface measured under it;
//  * layered pauldrons (a domed cap + two overlapping lames) over each shoulder, fitted with the arm lowered
//    (most moves are arms-down), riding the clavicle; the insignia sits on the outer face of each.
// Each piece is stored in its bone's local space (by bone name); src/npcs.js parents them at spawn.
//   node tools/spacesoldier/armor.mjs
import * as THREE from 'three';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis;
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');

const FBX = 'assets/npcs/Fire_Male_07/Fire_Male_07.fbx', MASK = 'tools/spacesoldier/band_mask.png', OUT = 'assets/npcs/Fire_Male_07/armor.json';
const b = readFileSync(FBX);
const fbx = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
const box0 = new THREE.Box3().setFromObject(fbx); fbx.scale.setScalar(1.85 / (box0.max.y - box0.min.y));
fbx.updateMatrixWorld(true);
let sm = null; fbx.traverse((o) => { if (o.isSkinnedMesh) sm = o; });
const geo = sm.geometry, N = geo.attributes.position.count, bones = sm.skeleton.bones;
const matNames = [].concat(sm.material).map((m) => m.name);
const IX = (j) => (geo.index ? geo.index.getX(j) : j), NI3 = geo.index ? geo.index.count : N;   // (FBXLoader: unindexed)
const matOf = new Int8Array(N).fill(-1);
for (const g of geo.groups) for (let j = g.start; j < g.start + g.count; j++) matOf[IX(j)] = g.materialIndex;
const BODY = matNames.indexOf('m139_body');
const FACEISH = new Set(['m139_head', 'm139_mask', 'm139_opacity', 'm139_helmet'].map((n) => matNames.indexOf(n)));
const bone = (n) => bones.find((x) => x.name === n);

// world positions of every vertex in the current pose, and each vertex's dominant bone
const P = Array.from({ length: N }, () => new THREE.Vector3());
const pose = () => { fbx.updateMatrixWorld(true); for (let i = 0; i < N; i++) { P[i].fromBufferAttribute(geo.attributes.position, i); sm.applyBoneTransform(i, P[i]); P[i].applyMatrix4(sm.matrixWorld); } };   // (raw vertex: getVertexPosition would skin it twice)
pose();
const DOM = new Int16Array(N);
{ const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  for (let i = 0; i < N; i++) { let bw = -1; for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > bw) { bw = sw.getComponent(i, k); DOM[i] = si.getComponent(i, k); } } }

// ---------- geometry building: pieces made of material groups, each a list of positions + triangles (world)
const pieces = [];
function newPiece(boneName, kind) { const p = { bone: boneName, kind, inv: bone(boneName).matrixWorld.clone().invert(), groups: { plate: { pos: [], idx: [] }, trim: { pos: [], idx: [] }, decal: { pos: [], idx: [], uv: [] } } }; pieces.push(p); return p; }
/** a strip of quads from a grid of points rows[i][j] (i along, j across) into group g; flip reverses winding */
function grid(g, rows, flip = false, uvs = null) {
  const base = g.pos.length / 3, R = rows.length, C = rows[0].length;
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) { g.pos.push(rows[i][j].x, rows[i][j].y, rows[i][j].z); if (uvs) g.uv.push(...uvs(i / (R - 1), j / (C - 1))); }
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) {
    const a = base + i * C + j, b2 = a + 1, c = a + C, d = c + 1;
    if (flip) g.idx.push(a, b2, c, b2, d, c); else g.idx.push(a, c, b2, b2, c, d);
  }
}
/** a convex polygon cap (fan) */
function cap(g, pts, flip = false) {
  const base = g.pos.length / 3; for (const p of pts) g.pos.push(p.x, p.y, p.z);
  for (let k = 1; k < pts.length - 1; k++) if (flip) g.idx.push(base, base + k + 1, base + k); else g.idx.push(base, base + k, base + k + 1);
}

// ================= 1. band plates =================
const mk = mkdtempSync(join(tmpdir(), 'armor-'));
execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
im=Image.open(sys.argv[1]).convert('L'); open(sys.argv[2],'wb').write(im.tobytes()); print(im.size[0])`, MASK, join(mk, 'm')]);
const MB = readFileSync(join(mk, 'm')), MW = Math.round(Math.sqrt(MB.length));
const uv = geo.attributes.uv;
const isBand = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  if (matOf[i] !== BODY) continue;
  const u = uv.getX(i) - Math.floor(uv.getX(i)), v = uv.getY(i) - Math.floor(uv.getY(i));
  const x = Math.min(MW - 1, Math.floor(u * MW)), y = Math.min(MW - 1, Math.floor((1 - v) * MW));
  if (MB[y * MW + x] > 127) isBand[i] = 1;
}
const TORSO = /Spine|Pelvis/;
// the ring frame for a bone: origin, axis (torso rings: vertical)
function frameFor(bi) {
  const bn = bones[bi], o = new THREE.Vector3().setFromMatrixPosition(bn.matrixWorld);
  if (TORSO.test(bn.name)) return { o, a: new THREE.Vector3(0, 1, 0), torso: true };
  const ch = bn.children.find((c) => c.isBone && !/Nub/i.test(c.name));
  const a = new THREE.Vector3().setFromMatrixPosition(ch.matrixWorld).sub(o).normalize();
  return { o, a };
}
const mode = (arr) => { const c = new Map(); for (const x of arr) c.set(x, (c.get(x) || 0) + 1); return [...c].sort((x, y) => y[1] - x[1])[0][0]; };
// band vertices grouped by region (the torso as one, each limb bone on its own), then split into rings along
// the region's axis wherever there's a gap
const SPINE1 = bones.indexOf(bone('Bip01_Spine1'));
const regions = new Map();
for (let i = 0; i < N; i++) if (isBand[i]) { const r = TORSO.test(bones[DOM[i]].name) ? SPINE1 : DOM[i]; if (!regions.has(r)) regions.set(r, []); regions.get(r).push(i); }
let rings = [];
for (const [bi, vs] of regions) {
  const F = frameFor(bi);
  const tv = vs.map((i) => [P[i].clone().sub(F.o).dot(F.a), i]).sort((x, y) => x[0] - y[0]);
  let cur = [tv[0]];
  const flush = () => {
    if (cur.length >= 20) {
      const ts = cur.map((x) => x[0]);
      const ring = { bi, F, vs: cur.map((x) => x[1]), t0: ts[Math.floor(ts.length * 0.03)], t1: ts[Math.floor(ts.length * 0.97)] };
      // torso rings ride the spine bone nearest their height
      if (F.torso) { const ab = mode(ring.vs.map((i) => DOM[i])); if (TORSO.test(bones[ab].name)) { ring.bi = ab; ring.F = frameFor(ab); const ts2 = ring.vs.map((i) => P[i].clone().sub(ring.F.o).dot(ring.F.a)).sort((x, y) => x - y); ring.t0 = ts2[Math.floor(ts2.length * 0.03)]; ring.t1 = ts2[Math.floor(ts2.length * 0.97)]; } }
      rings.push(ring);
    }
  };
  for (let k = 1; k < tv.length; k++) { if (tv[k][0] - tv[k - 1][0] > (F.torso ? 0.04 : 0.09)) { flush(); cur = []; } cur.push(tv[k]); }
  flush();
}
// the suit is symmetric: a limb ring the mask only caught on one side is mirrored to the other
for (const R of [...rings]) {
  const nm = bones[R.bi].name, m = nm.match(/_([LR])_/); if (!m) continue;
  const other = bone(nm.replace(`_${m[1]}_`, `_${m[1] === 'L' ? 'R' : 'L'}_`)); if (!other) continue;
  const oi = bones.indexOf(other);
  if (rings.some((Q) => Q.bi === oi && Math.min(Q.t1, R.t1) - Math.max(Q.t0, R.t0) > -0.02)) continue;
  rings.push({ ...R, bi: oi, F: frameFor(oi), vs: [], mirrored: true });
}
if (process.env.DIAG) for (const R of rings) console.log('ring', bones[R.bi].name, R.vs.length, 'verts', ((R.t1 - R.t0) * 100).toFixed(1), 'cm', 't', R.t0.toFixed(3), R.t1.toFixed(3), R.mirrored ? '(mirrored)' : '');
// the band triangles (two or more band corners), for angular coverage
const bandTris = [];
for (let j = 0; j < NI3; j += 3) { const t = [IX(j), IX(j + 1), IX(j + 2)]; if (isBand[t[0]] + isBand[t[1]] + isBand[t[2]] >= 2) bandTris.push(t); }
const BINS = 48, SO = 0.004;
const TANKS = new Set();   // the back bins left open on the torso plates (shared, so the openings line up)
const thOf = (k) => -Math.PI + ((k + 0.5) / BINS) * 2 * Math.PI;   // a bin's centre angle (e1 = forward for the torso)
function hull2(pts) {                                               // convex hull (monotone chain), CCW
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function rayHull(H, dx, dy) {                                       // distance from the origin along (dx,dy) to the hull's edge
  let best = NaN;
  for (let i = 0; i < H.length; i++) {
    const [px, py] = H[i], [qx, qy] = H[(i + 1) % H.length], ex = qx - px, ey = qy - py;
    const den = dx * ey - dy * ex; if (Math.abs(den) < 1e-12) continue;
    const t = (px * ey - py * ex) / den, u = (px * dy - py * dx) / den;
    if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6 && !(best >= t)) best = t;
  }
  return best;
}
function flattenFront(Rs) {
  const pts = [];
  for (let k = 0; k < BINS; k++) if (!isNaN(Rs[k])) pts.push([Rs[k] * Math.cos(thOf(k)), Rs[k] * Math.sin(thOf(k))]);
  let H = hull2(pts);
  const halfW = Math.max(...H.map((p) => Math.abs(p[1])));
  const front = Math.max(...H.filter((p) => Math.abs(p[1]) < halfW * 0.6).map((p) => p[0]));
  const W = halfW * 0.72;                                           // the flat runs most of the way across the chest
  H = hull2([...H, [front, W], [front, -W]]);
  for (let k = 0; k < BINS; k++) if (!isNaN(Rs[k])) Rs[k] = rayHull(H, Math.cos(thOf(k)), Math.sin(thOf(k)));
}
for (const pass of [0, 1]) for (const R of rings) {   // (pass 0: torso rings only, to agree the open span over the tanks)
  const { o, a, torso } = R.F;
  if (pass === 0 && !torso) continue;
  const ref = Math.abs(a.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const e1 = ref.clone().addScaledVector(a, -ref.dot(a)).normalize(), e2 = new THREE.Vector3().crossVectors(a, e1);
  const polar = (p) => { const d = p.clone().sub(o), t = d.dot(a), x = d.dot(e1), y = d.dot(e2); return { t, r: Math.hypot(x, y), th: Math.atan2(y, x) }; };
  const binOf = (th) => ((Math.floor(((th + Math.PI) / (2 * Math.PI)) * BINS) % BINS) + BINS) % BINS;
  // the surface under the ring: every vertex of this limb (or of the torso) in the ring's span, all the way round
  const mine = torso ? (i) => TORSO.test(bones[DOM[i]].name) : (i) => DOM[i] === R.bi;
  const Rm = new Float32Array(BINS).fill(NaN);
  for (let i = 0; i < N; i++) {
    if (FACEISH.has(matOf[i]) || !mine(i)) continue;
    const q = polar(P[i]); if (q.t < R.t0 - 0.02 || q.t > R.t1 + 0.02) continue;
    const k = binOf(q.th); if (!(Rm[k] >= q.r)) Rm[k] = q.r;
  }
  // the air tanks and their frame stand far off the back: leave the plate open there
  const known = [...Rm].filter((v) => !isNaN(v)).sort((x, y) => x - y);
  if (known.length < 6) { console.log('  skipped ring on', bones[R.bi].name, '-- only', known.length, 'bins measured'); continue; }
  const med = known[Math.floor(known.length / 2)];
  if (process.env.DIAG) console.log('  radii', bones[R.bi].name, 'median', (med * 100).toFixed(1), 'cm, max', (known[known.length - 1] * 100).toFixed(1), 'min', (known[0] * 100).toFixed(1));
  // the air tanks and frame stand far off the torso: leave the plate open there; on a limb a stray far vertex is
  // just noise: drop it and interpolate
  for (let k = 0; k < BINS; k++) if (Rm[k] > med * 1.3) Rm[k] = torso ? -1 : NaN;
  if (torso) {
    // across the back the tanks and their frame start closer in: open the plate wherever anything stands off,
    // the same span for every torso plate (so the openings line up), plus a bin either side
    const back = []; for (let k = 0; k < BINS; k++) if (Math.cos(thOf(k)) < 0.1) back.push(k);
    const bad = new Set();
    for (const k of back) if (Rm[k] > med * 1.12 || TANKS.has(k)) bad.add(k);
    for (const k of [...bad]) { bad.add((k + 1) % BINS); bad.add((k - 1 + BINS) % BINS); }
    for (const k of bad) { Rm[k] = -1; TANKS.add(k); }
  }
  // fill empty bins round the ring by interpolation (open slots stay open)
  for (let k = 0; k < BINS; k++) if (isNaN(Rm[k])) {
    let l = 1, r = 1; while (l < BINS && isNaN(Rm[(k - l + BINS) % BINS])) l++; while (r < BINS && isNaN(Rm[(k + r) % BINS])) r++;
    const A = Rm[(k - l + BINS) % BINS], B = Rm[(k + r) % BINS];
    Rm[k] = A < 0 || B < 0 ? -1 : A + (B - A) * l / (l + r);
  }
  for (let k = 0; k < BINS; k++) if (Rm[k] < 0) Rm[k] = NaN;
  const Rs = Float32Array.from(Rm, (v, k) => { if (isNaN(v)) return NaN; let s = 0, n = 0; for (const d of [-1, 0, 1]) { const w = Rm[(k + d + BINS) % BINS]; if (!isNaN(w)) { s += w * (d ? 1 : 2); n += d ? 1 : 2; } } return s / n; });
  // torso: no following every strap and buckle -- the plate's outline is the convex hull of the body under it,
  // with a flat face across the front of the chest
  if (torso) flattenFront(Rs);
  const covered = [...Rs].map((v) => !isNaN(v));
  // limbs: leave the inner side open, like a bracer -- arms: the underside in the T-pose bind (it faces the torso
  // once the arm is down); legs: the side facing the other leg
  if (!torso) {
    const nm = bones[R.bi].name, arm = /Arm|Forearm/.test(nm);
    const inner = arm ? new THREE.Vector3(0, -1, 0) : new THREE.Vector3(-Math.sign(o.x), 0, 0);
    for (let k = 0; k < BINS; k++) { const th = -Math.PI + ((k + 0.5) / BINS) * 2 * Math.PI; const d = e1.clone().multiplyScalar(Math.cos(th)).addScaledVector(e2, Math.sin(th)); if (d.dot(inner) > (arm ? 0.55 : 0.75)) covered[k] = false; }
  }
  const nCov = covered.filter(Boolean).length; if (nCov < 4) continue;
  const rAt = (th) => { const f = ((th + Math.PI) / (2 * Math.PI)) * BINS - 0.5, k0 = Math.floor(f), w = f - k0; const A = Rs[((k0 % BINS) + BINS) % BINS], B = Rs[(((k0 + 1) % BINS) + BINS) % BINS]; return isNaN(A) ? B : isNaN(B) ? A : A + (B - A) * w; };
  // runs of covered bins -> plate segments of ~6 bins with small gaps
  let start = covered.indexOf(false); const full = start < 0; if (full) start = 0;
  const runs = []; let cur = null;
  for (let s = 0; s < BINS; s++) { const k = (start + s) % BINS; if (covered[k]) { if (!cur) cur = [start + s, start + s]; else cur[1] = start + s; } else if (cur) { runs.push(cur); cur = null; } }
  if (cur) runs.push(cur);
  const T = torso ? 0.017 : 0.015, BV = 0.0055, t0 = R.t0 - 0.004, t1 = R.t1 + 0.004;
  if (pass === 0) continue;
  const piece = newPiece(bones[R.bi].name, 'band');
  const prof = [[t0, 0], [t0, T - BV], [t0 + BV, T], [t1 - BV, T], [t1, T - BV], [t1, 0]];   // (t, lift) round the outside
  for (const [b0, b1] of runs) {
    const len = b1 - b0 + 1, nseg = torso ? 1 : Math.max(1, Math.round(len / 6)), GAP = full || nseg > 1 ? 0.12 : 0;
    for (let s = 0; s < nseg; s++) {
      const ba = b0 + (len * s) / nseg + GAP, bb = b0 + (len * (s + 1)) / nseg - GAP;
      const thA = -Math.PI + (ba / BINS) * 2 * Math.PI, thB = -Math.PI + (bb / BINS) * 2 * Math.PI;
      const steps = Math.max(3, Math.ceil((thB - thA) / THREE.MathUtils.degToRad(3)));
      const pt = (th, t, lift) => { const r = rAt(th) + SO + lift; return o.clone().addScaledVector(a, t).addScaledVector(e1, Math.cos(th) * r).addScaledVector(e2, Math.sin(th) * r); };
      // outer faces (each profile edge its own strip: hard bevels), inner face, end caps
      for (let e = 0; e < prof.length - 1; e++) {
        const rows = []; for (let k = 0; k <= steps; k++) { const th = thA + ((thB - thA) * k) / steps; rows.push([pt(th, ...prof[e]), pt(th, ...prof[e + 1])]); }
        grid(e === 2 ? piece.groups.plate : piece.groups.trim, rows, true);
      }
      { const rows = []; for (let k = 0; k <= steps; k++) { const th = thA + ((thB - thA) * k) / steps; rows.push([pt(th, t0, 0), pt(th, t1, 0)]); } grid(piece.groups.plate, rows, false); }
      cap(piece.groups.trim, prof.map(([t, l]) => pt(thA, t, l)), true);
      cap(piece.groups.trim, prof.map(([t, l]) => pt(thB, t, l)), false);
    }
  }
  console.log(`band plate on ${bones[R.bi].name}: ${nCov}/${BINS} round, ${((R.t1 - R.t0) * 100).toFixed(1)} cm wide, ${runs.length} run(s)`);
}

// ================= 2. pauldrons =================
// lower the arms (bind pose is a T-pose) so the pads fit the shoulder as it mostly is
for (const side of ['L', 'R']) {
  const ua = bone(`Bip01_${side}_UpperArm`), fa = bone(`Bip01_${side}_Forearm`);
  const s0 = new THREE.Vector3().setFromMatrixPosition(ua.matrixWorld), s1 = new THREE.Vector3().setFromMatrixPosition(fa.matrixWorld);
  const dir = s1.clone().sub(s0).normalize(), out = new THREE.Vector3(Math.sign(dir.x), 0, 0);
  const want = new THREE.Vector3(0, -1, 0).addScaledVector(out, 0.3).normalize();
  const qw = new THREE.Quaternion().setFromUnitVectors(dir, want);
  const pq = new THREE.Quaternion(); ua.parent.getWorldQuaternion(pq);
  const bq = new THREE.Quaternion(); ua.getWorldQuaternion(bq);
  ua.quaternion.copy(pq.clone().invert().multiply(qw).multiply(bq));
}
pose();
const insigniaUV = (i, j) => [j, 1 - i];
for (const side of ['L', 'R']) {
  const cl = bone(`Bip01_${side}_Clavicle`), ua = bone(`Bip01_${side}_UpperArm`);
  const C = new THREE.Vector3().setFromMatrixPosition(ua.matrixWorld);
  const out = new THREE.Vector3(Math.sign(C.x), 0, 0), up = new THREE.Vector3(0, 1, 0), down = up.clone().negate(), inward = out.clone().negate();
  const k = up.clone().multiplyScalar(0.8).addScaledVector(out, 0.6).normalize();          // the pad's pole
  const e1 = out.clone().addScaledVector(k, -out.dot(k)).normalize();                       // psi = 0: the outer face
  const e2 = new THREE.Vector3().crossVectors(k, e1);
  const dirOf = (phi, psi) => k.clone().multiplyScalar(Math.cos(phi)).addScaledVector(e1, Math.sin(phi) * Math.cos(psi)).addScaledVector(e2, Math.sin(phi) * Math.sin(psi));
  // the shoulder's surface round C: per direction, how far out the body is (shoulder, clavicle, upper back/chest)
  const near = [];
  const OK = new Set(['Clavicle', 'UpperArm', 'Spine2', 'Neck', 'Spine1'].map((n) => n));
  for (let i = 0; i < N; i++) {
    if (FACEISH.has(matOf[i])) continue;
    const d = P[i].clone().sub(C), r = d.length(); if (r > 0.16 || r < 0.01) continue;
    const bn = bones[DOM[i]].name.replace(/^Bip01_([LR]_)?/, '');
    if (!OK.has(bn)) continue;
    if (/Clavicle|UpperArm/.test(bones[DOM[i]].name) && !bones[DOM[i]].name.includes(`_${side}_`)) continue;
    near.push([d.divideScalar(r), r]);
  }
  const PHI = 14, PSI = 48;
  const surf = (phi, psi) => { const u = dirOf(phi, psi); let best = 0; for (const [d, r] of near) if (d.dot(u) > 0.975 && r > best) best = r; return best; };
  const phiMax = [];
  for (let j = 0; j < PSI; j++) {
    const psi = (j / PSI) * 2 * Math.PI; let pm = THREE.MathUtils.degToRad(20);
    for (let ph = 20; ph <= 82; ph += 2) { const u = dirOf(THREE.MathUtils.degToRad(ph), psi); if (u.dot(inward) > 0.42 || u.dot(down) > 0.32) break; pm = THREE.MathUtils.degToRad(ph); }
    phiMax.push(pm);
  }
  // smooth the outline
  const pmS = phiMax.map((_, j) => (phiMax[(j - 1 + PSI) % PSI] + 2 * phiMax[j] + phiMax[(j + 1) % PSI]) / 4);
  const Sgrid = [];
  for (let i = 0; i <= PHI; i++) { const row = []; for (let j = 0; j < PSI; j++) row.push(surf((i / PHI) * pmS[j], (j / PSI) * 2 * Math.PI)); Sgrid.push(row); }
  // fill holes and smooth the radius map; the shell is a smooth dome over the max of what's under it
  for (let pass = 0; pass < 3; pass++) for (let i = 0; i <= PHI; i++) for (let j = 0; j < PSI; j++) {
    const nb = [Sgrid[i][(j + 1) % PSI], Sgrid[i][(j - 1 + PSI) % PSI], Sgrid[Math.max(0, i - 1)][j], Sgrid[Math.min(PHI, i + 1)][j]].filter((v) => v > 0);
    if (!(Sgrid[i][j] > 0)) Sgrid[i][j] = nb.length ? Math.max(...nb) : 0.07;
    else Sgrid[i][j] = Math.max(Sgrid[i][j], 0.5 * Sgrid[i][j] + 0.5 * (nb.reduce((s, v) => s + v, 0) / Math.max(1, nb.length)));
  }
  { const all = Sgrid.flat().sort((x, y) => x - y), med = all[Math.floor(all.length / 2)];
    for (const row of Sgrid) for (let j = 0; j < PSI; j++) row[j] = Math.min(Math.max(row[j], med * 0.7), med * 1.35); }
  const rAt = (f, psi) => { const jf = ((psi / (2 * Math.PI)) * PSI + PSI) % PSI, j0 = Math.floor(jf), w = jf - j0, i = Math.min(PHI, Math.max(0, Math.round(f * PHI)));
    return Sgrid[i][j0 % PSI] * (1 - w) + Sgrid[i][(j0 + 1) % PSI] * w; };
  const piece = newPiece(cl.name, 'pauldron');
  // tiers: [from, to] as fractions of the outline, lift off the shoulder, thickness. Upper tiers sit proud of
  // lower ones (shingled), and the cap's dome crowns a little higher.
  const TIERS = [[0, 0.46, 0.026, 0.016], [0.40, 0.74, 0.017, 0.014], [0.68, 1.0, 0.009, 0.013]];
  const PS = 96;
  for (const [fa, fb, lift, T] of TIERS) {
    const NI = fa === 0 ? 7 : 5;
    const at = (f, psi, l) => { const j = Math.round((psi / (2 * Math.PI)) * PSI) % PSI; const phi = f * pmS[(j + PSI) % PSI]; return C.clone().addScaledVector(dirOf(phi, psi), rAt(f, psi) + l); };
    const outer = [], inner = [];
    for (let i = 0; i <= NI; i++) {
      const f = fa + ((fb - fa) * i) / NI, ro = [], ri = [];
      for (let j = 0; j <= PS; j++) { const psi = (j / PS) * 2 * Math.PI; ro.push(at(f, psi, lift + T + (fa === 0 ? 0.008 * (1 - f / fb) : 0))); ri.push(at(f, psi, lift)); }
      outer.push(ro); inner.push(ri);
    }
    grid(piece.groups.plate, outer, true);
    grid(piece.groups.plate, inner, false);
    // the lower lip: a chamfered crimson edge; the upper edge (hidden under the tier above) plain
    const lo = outer[NI], li = inner[NI];
    const lip = lo.map((p, j) => { const q = p.clone().lerp(li[j], 0.5); return q.addScaledVector(q.clone().sub(C).normalize(), 0.003); });
    grid(piece.groups.trim, [lo, lip], true);
    grid(piece.groups.trim, [lip, li], true);
    if (fa > 0) grid(piece.groups.plate, [inner[0], outer[0]], true);
    // the insignia on the middle tier's outer face
    if (fa === 0.40) {
      const rows = [];
      const FI = 6, FJ = 6, half = 0.42;
      for (let i = 0; i <= FI; i++) { const f = fa + 0.06 + ((fb - fa - 0.12) * i) / FI; const row = []; for (let j = 0; j <= FJ; j++) { const psi = -half + (2 * half * j) / FJ; row.push(at(f, psi, lift + T + 0.0012)); } rows.push(row); }
      grid(piece.groups.decal, rows, true, insigniaUV);
    }
  }
  console.log(`pauldron ${side}: outline ${Math.round(THREE.MathUtils.radToDeg(Math.min(...pmS)))}-${Math.round(THREE.MathUtils.radToDeg(Math.max(...pmS)))} deg, shoulder radius ${(Math.min(...Sgrid.flat()) * 100).toFixed(1)}-${(Math.max(...Sgrid.flat()) * 100).toFixed(1)} cm`);
}

// ---------- to bone-local space (each piece's own bone, in the pose it was fitted in) and out
const outJ = { note: 'Space marine armour for Fire_Male_07 -- generated by tools/spacesoldier/armor.mjs; positions in each bone\'s local space', pieces: [] };
for (const pc of pieces) {
  const inv = pc.inv;
  const groups = {};
  for (const [name, g] of Object.entries(pc.groups)) {
    if (!g.idx.length) continue;
    const pos = []; const v = new THREE.Vector3();
    for (let i = 0; i < g.pos.length; i += 3) { v.set(g.pos[i], g.pos[i + 1], g.pos[i + 2]).applyMatrix4(inv); pos.push(+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)); }
    groups[name] = { pos, idx: g.idx, ...(g.uv?.length ? { uv: g.uv.map((x) => +x.toFixed(3)) } : {}) };
  }
  outJ.pieces.push({ bone: pc.bone, kind: pc.kind, groups });
}
writeFileSync(OUT, JSON.stringify(outJ));
console.log('wrote', OUT, (JSON.stringify(outJ).length / 1024).toFixed(0), 'KB,', outJ.pieces.length, 'pieces');

// PREVIEW=<file>: dump the body (arms-down pose) and the armour (riding its bones in that pose) as points for a quick plot
if (process.env.PREVIEW) {
  const rows = [];
  for (let i = 0; i < N; i += 1) rows.push(`${P[i].x.toFixed(4)} ${P[i].y.toFixed(4)} ${P[i].z.toFixed(4)} 0`);
  for (const pc of outJ.pieces) {
    const M = bone(pc.bone).matrixWorld, v = new THREE.Vector3();
    for (const [name, g] of Object.entries(pc.groups)) {
      const code = name === 'plate' ? 1 : name === 'trim' ? 2 : 3;
      for (let i = 0; i < g.idx.length; i += 3) for (const c of [0, 1, 2]) {   // triangle-filled samples
        const A = g.idx[i], B = g.idx[i + 1], Cc = g.idx[i + 2];
        const w = [[0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6]][c];
        v.set(0, 0, 0); for (const [k, ww] of [[A, w[0]], [B, w[1]], [Cc, w[2]]]) v.x += g.pos[k * 3] * ww, v.y += g.pos[k * 3 + 1] * ww, v.z += g.pos[k * 3 + 2] * ww;
        v.applyMatrix4(M); rows.push(`${v.x.toFixed(4)} ${v.y.toFixed(4)} ${v.z.toFixed(4)} ${code}`);
      }
    }
  }
  writeFileSync(process.env.PREVIEW, rows.join('\n'));
}
