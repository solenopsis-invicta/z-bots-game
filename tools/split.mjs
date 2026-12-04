import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, meshopt, prune, dedup } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { readFileSync, existsSync } from 'node:fs';
import { makeInside } from '../src/sliceshape.js';

// OUT=path to write elsewhere (test builds), DUMP=1 to list body parts near the neck.
// Per-character: CHAR=samur node tools/split.mjs  ->  assets/samur.glb + tools/chars/samur/*.json
const CHAR = process.env.CHAR || 'xeno';
const CFG = `tools/chars/${CHAR}`;
const OUT = process.env.OUT || `assets/${CHAR}_split.glb`;
const OVERRIDES = process.env.PARTS || `${CFG}/head_parts.json`;
const sig = (c) => `${c.n}@${(c.sx/c.n).toFixed(3)},${(c.sy/c.n).toFixed(3)},${(c.sz/c.n).toFixed(3)}`;

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const doc = await io.read(`assets/${CHAR}.glb`);
await doc.transform(dequantize());
const root = doc.getRoot();
const mesh = root.listMeshes()[0];
const prim = mesh.listPrimitives()[0];
let P = prim.getAttribute('POSITION').getArray();
let N = prim.getAttribute('NORMAL').getArray();
let UV = prim.getAttribute('TEXCOORD_0').getArray();
let I = prim.getIndices().getArray();
const nVerts = P.length / 3;
console.log('verts', nVerts, 'tris', I.length / 3);

// union-find over shared triangle vertices
const parent = new Int32Array(nVerts);
for (let i = 0; i < nVerts; i++) parent[i] = i;
function find(x) { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; }
function union(a, b) { a = find(a); b = find(b); if (a !== b) parent[b] = a; }
for (let t = 0; t < I.length; t += 3) {
  union(I[t], I[t+1]); union(I[t+1], I[t+2]);
}

// ---- head region -------------------------------------------------------
// A sphere that follows the neck disc: everything the head is made of
// (shell, mask, jaw, cheek guards, horns) sits inside it; the shoulder
// armour and chest sit outside. A pure horizontal plane cannot work here
// because the shoulder pads rise above the neck.
const HC = [0, 0.73, -0.04];
const HR = 0.43;
const HR2 = HR * HR;
const inside = (i) => {
  const x = P[i*3] - HC[0], y = P[i*3+1] - HC[1], z = P[i*3+2] - HC[2];
  return x*x + y*y + z*z < HR2;
};

// per-component stats
const comps = new Map();
for (let i = 0; i < nVerts; i++) {
  const r = find(i);
  let c = comps.get(r);
  if (!c) { c = { n: 0, in: 0, sx: 0, sy: 0, sz: 0, minx: 1e9, maxx: -1e9, miny: 1e9, maxy: -1e9, minz: 1e9, maxz: -1e9, verts: [] }; comps.set(r, c); }
  const x = P[i*3], y = P[i*3+1], z = P[i*3+2];
  c.n++; c.verts.push(i);
  if (inside(i)) c.in++;
  c.sx += x; c.sy += y; c.sz += z;
  if (x < c.minx) c.minx = x; if (x > c.maxx) c.maxx = x;
  if (y < c.miny) c.miny = y; if (y > c.maxy) c.maxy = y;
  if (z < c.minz) c.minz = z; if (z > c.maxz) c.maxz = z;
}
console.log('components', comps.size);

const headRoots = new Set();
for (const [r, c] of comps) {
  const cy = c.sy / c.n;
  const frac = c.in / c.n;
  if (frac > 0.55 && c.maxy > 0.52 && cy > 0.44) headRoots.add(r);
}

// mirror map so no side is left behind
const roots = [...comps.keys()];
const centroid = new Map(roots.map(r => {
  const c = comps.get(r);
  return [r, [c.sx / c.n, c.sy / c.n, c.sz / c.n, c.n]];
}));
const mirror = new Map();
for (const r of roots) {
  const [cx, cy, cz, cn] = centroid.get(r);
  let best = -1, bestD = 0.06;
  for (const o of roots) {
    if (o === r) continue;
    const [ox, oy, oz, on] = centroid.get(o);
    const d = Math.abs(-cx - ox) + Math.abs(cy - oy) + Math.abs(cz - oz);
    if (d < bestD && Math.abs(on - cn) < Math.max(80, cn * 0.6)) { best = o; bestD = d; }
  }
  mirror.set(r, best);
}
function addMirrors(set) {
  for (const r of [...set]) {
    const m = mirror.get(r);
    if (m >= 0) set.add(m);
  }
}
addMirrors(headRoots);

// NOTE: the face points +z. An old "chin" rule here selected cz < -0.12, which is
// the BACK collar, and dragged shoulder/collar flakes into the head. Removed; the real
// chin block is listed in tools/head_parts.json.

// manual overrides (tools/head_parts.json): parts matched by vertex count + centroid
const over = existsSync(OVERRIDES) ? JSON.parse(readFileSync(OVERRIDES, 'utf8')) : { head: [], body: [] };
function matchSig(str) {
  const [n, rest] = str.split('@'); const [x, y, z] = rest.split(',').map(Number);
  let best = -1, bd = 0.006;
  for (const r of roots) { const c = comps.get(r); if (c.n !== Number(n)) continue;
    const d = Math.hypot(c.sx/c.n - x, c.sy/c.n - y, c.sz/c.n - z); if (d < bd) { bd = d; best = r; } }
  if (best < 0) console.warn('override not matched:', str);
  return best;
}
const forceHead = new Set((over.head || []).map(matchSig).filter(r => r >= 0));
const forceBody = new Set((over.body || []).map(matchSig).filter(r => r >= 0));

// pinch: trim the outermost lower edge that belongs to the pauldron tips
for (const r of [...headRoots]) {
  const [cx, cy] = centroid.get(r);
  if ((Math.abs(cx) > 0.40 && cy < 0.66) || Math.abs(cx) > 0.46) {
    headRoots.delete(r);
    const m = mirror.get(r);
    if (m >= 0) headRoots.delete(m);
  }
}

for (const r of forceHead) headRoots.add(r);
for (const r of forceBody) headRoots.delete(r);

if (process.env.DUMP) {
  const rows = roots.filter(r => !headRoots.has(r)).map(r => ({ r, c: comps.get(r) })).filter(({ c }) =>
    c.maxy > 0.30 && c.miny < 0.75 && c.minx < 0.45 && c.maxx > -0.45 && c.n >= 20);
  rows.sort((a, b) => b.c.n - a.c.n);
  for (const { c } of rows.slice(0, Number(process.env.DUMP) > 1 ? Number(process.env.DUMP) : 60))
    console.log('body', sig(c), `x[${c.minx.toFixed(2)},${c.maxx.toFixed(2)}] y[${c.miny.toFixed(2)},${c.maxy.toFixed(2)}] z[${c.minz.toFixed(2)},${c.maxz.toFixed(2)}]`);
  console.log('head bbox', (() => { const b=[1e9,1e9,1e9,-1e9,-1e9,-1e9]; for (const r of headRoots){const c=comps.get(r); b[0]=Math.min(b[0],c.minx);b[1]=Math.min(b[1],c.miny);b[2]=Math.min(b[2],c.minz);b[3]=Math.max(b[3],c.maxx);b[4]=Math.max(b[4],c.maxy);b[5]=Math.max(b[5],c.maxz);} return b.map(v=>v.toFixed(2)).join(' '); })());
}

// ---- per-triangle sphere slice (tools/head_slice.json, drawn in ?slice=1) ----
// When present this replaces the component rules above: each triangle whose centre lies
// inside the ellipsoid is Head. Parts with <= snapParts vertices snap whole to the side
// holding most of their triangles. Manual part overrides still apply on top.
const SLICE_FILE = process.env.SLICE || `${CFG}/head_slice.json`;
const slice = existsSync(SLICE_FILE) ? JSON.parse(readFileSync(SLICE_FILE, 'utf8')) : null;
let headVerts = 0, headTris = 0, bodyTris = 0;
let triClass = new Uint8Array(I.length / 3);
if (slice) {
  const inside = makeInside(slice);
  const snap = slice.snapParts ?? 300;
  const inC = new Map(), totC = new Map();
  for (let t = 0, k = 0; t < I.length; t += 3, k++) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    triClass[k] = inside((P[a] + P[b] + P[c]) / 3, (P[a + 1] + P[b + 1] + P[c + 1]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3) ? 1 : 0;
    const r = find(I[t]);
    totC.set(r, (totC.get(r) || 0) + 1); inC.set(r, (inC.get(r) || 0) + triClass[k]);
  }
  // ---- trim: decide per PART, not per triangle ----------------------------------
  // The mesh is ~860 loose parts. Cutting parts per triangle leaves jagged flakes, so
  // every part goes whole to the side that holds most of its triangles (parts larger
  // than slice.cutAbove triangles, if any, are still cut per triangle).
  // Then thin horizontal collar/shoulder plates under the helmet rim are returned to
  // the body: they sit inside any head volume but belong to the torso, and taking them
  // tears a hole in the shoulders.
  const cutAbove = slice.cutAbove ?? 4000;
  const rimY = slice.rimY ?? -9;            // tops of collar plates sit below this (opt-in)
  const plateH = slice.plateThickness ?? 0;
  const trimmed = [];
  const facePlates = new Set();
  for (let t = 0, k = 0; t < I.length; t += 3, k++) {
    const r = find(I[t]);
    const c = comps.get(r);
    if (totC.get(r) <= cutAbove) {
      // symmetric: a part and its mirror twin share one decision (average inside fraction)
      let f = inC.get(r) / totC.get(r);
      const m = mirror.get(r);
      if (m >= 0 && totC.has(m)) f = (f + inC.get(m) / totC.get(m)) / 2;
      triClass[k] = f > 0.5 ? 1 : 0;
    }
    if (triClass[k] && c.maxy - c.miny < plateH && c.maxy < rimY) { triClass[k] = 0; trimmed.push(r); }
    // face plane: parts centred on the front of the face (the face points +z) are face plates
    const fcx = c.sx / c.n, fcy = c.sy / c.n, fcz = c.sz / c.n;
    if (!triClass[k] && slice.faceZ !== undefined && fcz > slice.faceZ && fcy > slice.faceY[0] && fcy < slice.faceY[1] && Math.abs(fcx) < slice.faceAbsX) { triClass[k] = 1; facePlates.add(r); }
    if (forceHead.has(r)) triClass[k] = 1;
    if (forceBody.has(r)) triClass[k] = 0;
  }
  console.log('face plates added to head:', [...facePlates].map(r => sig(comps.get(r))).join(' '));
  console.log('collar plates returned to body:', new Set(trimmed).size);
  console.log('slice:', JSON.stringify(slice));
} else {
  for (let t = 0, k = 0; t < I.length; t += 3, k++) triClass[k] = headRoots.has(find(I[t])) ? 1 : 0;
}
// ---- arms (tools/limbs.json) -------------------------------------------------
// The shoulder is a drum whose axis runs along x (axisY, axisZ). Cutting it with the
// plane x = ±cutX (perpendicular to the axis, at the exposed indentation) gives a
// circular seam, so the arm can rotate about the axis without opening a gap.
// triClass: 0 body, 1 head, 2 ArmR (+x), 3 ArmL (-x)
const LIMBS_FILE = process.env.LIMBS || `${CFG}/limbs.json`;
const limbs = existsSync(LIMBS_FILE) ? JSON.parse(readFileSync(LIMBS_FILE, 'utf8')) : null;
const ARM = limbs?.arms;
const cutParts0 = new Set();
let armCutParts = cutParts0;
if (ARM) {
  const tri = (k, q) => (P[I[k*3]*3+q] + P[I[k*3+1]*3+q] + P[I[k*3+2]*3+q]) / 3;
  const armTri = new Map(), allTri = new Map(), drumTri = new Map();
  for (let k = 0; k < I.length / 3; k++) {
    const r = find(I[k*3]);
    allTri.set(r, (allTri.get(r) || 0) + 1);
    if (Math.abs(tri(k, 0)) > ARM.cutX) armTri.set(r, (armTri.get(r) || 0) + 1);
  }
  // drum parts: shells around the axis (centre near the axis) that cross the cut plane
  for (const [r, c] of comps) {
    const cx = c.sx / c.n, rr = Math.hypot(c.sy / c.n - ARM.axisY, c.sz / c.n - ARM.axisZ);
    const crosses = cx > 0 ? (c.minx < ARM.cutX && c.maxx > ARM.cutX) : (c.minx < -ARM.cutX && c.maxx > -ARM.cutX);
    if (rr < ARM.drumRadius && crosses) drumTri.set(r, 1);
  }
  const forceArm = new Set((ARM.head || []).map(matchSig).filter(r => r >= 0));
  const forceArmBody = new Set((ARM.body || []).map(matchSig).filter(r => r >= 0));
  armCutParts = cutParts0;
  let cutParts = armCutParts, armParts = new Set();
  for (let k = 0; k < I.length / 3; k++) {
    if (triClass[k] === 1) continue;
    const r = find(I[k*3]); const c = comps.get(r);
    const cx = c.sx / c.n, cy = c.sy / c.n;
    let frac = (armTri.get(r) || 0) / allTri.get(r);
    const m = mirror.get(r);
    if (m >= 0 && allTri.has(m)) frac = (frac + (armTri.get(m) || 0) / allTri.get(m)) / 2;   // symmetric decision
    let arm;
    if (drumTri.has(r)) { arm = Math.abs(tri(k, 0)) > ARM.cutX; cutParts.add(r); }  // the drum itself: exact plane cut
    else arm = frac > 0.5;
    if (arm && !cutParts.has(r)) {
      // shoulder blades stay on the body: arm parts near the shoulder must sit inside the
      // shoulder block (radius from the axis) and must not reach up into the blade
      const rr = Math.hypot(cy - ARM.axisY, c.sz / c.n - ARM.axisZ);
      if (cy > ARM.maxCentroidY || (cy > ARM.axisY - 0.1 && (rr > ARM.blockRadius || c.maxy > ARM.maxTopY))) arm = false;
    }
    // legs and feet stay on the body (feet flare wider than the legs, hence several bands)
    for (const g of [].concat(ARM.legGuard)) if (arm && cy < g.maxY && Math.abs(cx) < g.maxAbsX) arm = false;
    if (forceArm.has(r)) arm = true;
    if (forceArmBody.has(r)) arm = false;
    if (arm) { triClass[k] = (cutParts.has(r) ? tri(k, 0) : cx) > 0 ? 2 : 3; armParts.add(r); }
  }
  let nR = 0, nL = 0; for (const v of triClass) { if (v === 2) nR++; if (v === 3) nL++; }
  console.log(`arms: R ${nR} tris, L ${nL} tris, ${armParts.size} parts, ${cutParts.size} drum parts cut at x=±${ARM.cutX}`);
  if (process.env.DUMPARM) for (const r of armParts) { const c = comps.get(r); if (c.sy / c.n > 0.25 || cutParts.has(r) || (process.env.DUMPARM === 'low' && c.sy / c.n < -0.3))
    console.log('arm', cutParts.has(r) ? 'CUT' : '   ', sig(c), `x[${c.minx.toFixed(2)},${c.maxx.toFixed(2)}] y[${c.miny.toFixed(2)},${c.maxy.toFixed(2)}] z[${c.minz.toFixed(2)},${c.maxz.toFixed(2)}]`); }
}

// ---- legs (tools/limbs.json "legs") ------------------------------------------
// Same idea as the shoulders: each hip is a drum whose axis runs along x. Leg parts are
// body parts outboard of x = ±cutX and below the waist; the hip drum shells crossing
// the plane are clipped exactly on it. triClass 6 LegR (+x), 7 LegL (-x).
const LEG = limbs?.legs;
const legCutParts = new Set();
if (LEG) {
  const tri = (k, q) => (P[I[k*3]*3+q] + P[I[k*3+1]*3+q] + P[I[k*3+2]*3+q]) / 3;
  const outTri = new Map(), allTri = new Map();
  for (let k = 0; k < I.length / 3; k++) {
    if (triClass[k] !== 0) continue;
    const r = find(I[k*3]);
    allTri.set(r, (allTri.get(r) || 0) + 1);
    // below the knee everything off the centre line is leg (the feet reach in towards x = 0)
    const ax = Math.abs(tri(k, 0)), ty = tri(k, 1);
    if (ty < LEG.topY && (ax > LEG.cutX || (ty < LEG.lowY && ax > 0.005))) outTri.set(r, (outTri.get(r) || 0) + 1);
  }
  for (const [r, c] of comps) {
    if (!allTri.has(r)) continue;
    const cx = c.sx / c.n, rr = Math.hypot(c.sy / c.n - LEG.axisY, c.sz / c.n - LEG.axisZ);
    const crosses = cx > 0 ? (c.minx < LEG.cutX && c.maxx > LEG.cutX) : (c.minx < -LEG.cutX && c.maxx > -LEG.cutX);
    if (rr < LEG.drumRadius && crosses) legCutParts.add(r);
  }
  const forceLeg = new Set((LEG.leg || []).map(matchSig).filter(r => r >= 0));
  const forceLegBody = new Set((LEG.body || []).map(matchSig).filter(r => r >= 0));
  let nR = 0, nL = 0;
  for (let k = 0; k < I.length / 3; k++) {
    if (triClass[k] !== 0) continue;
    const r = find(I[k*3]); const c = comps.get(r);
    const cx = c.sx / c.n, cy = c.sy / c.n;
    let frac = (outTri.get(r) || 0) / allTri.get(r);
    const m = mirror.get(r);
    if (m >= 0 && allTri.has(m)) frac = (frac + (outTri.get(m) || 0) / allTri.get(m)) / 2;
    let leg = legCutParts.has(r) ? Math.abs(tri(k, 0)) > LEG.cutX : frac > 0.5 && cy < LEG.topY;
    if (forceLeg.has(r)) leg = true;
    if (forceLegBody.has(r)) leg = false;
    if (leg) { const side = (legCutParts.has(r) ? tri(k, 0) : cx) > 0; triClass[k] = side ? 6 : 7; side ? nR++ : nL++; }
  }
  console.log(`legs: R ${nR} tris, L ${nL} tris, ${legCutParts.size} hip drum parts cut at x=±${LEG.cutX}`);
}

if (process.env.QUERY) for (const q of process.env.QUERY.split(' ')) { const r = matchSig(q); if (r < 0) continue; const c = comps.get(r);
  const cls = {}; for (let k = 0; k < I.length / 3; k++) if (find(I[k*3]) === r) cls[triClass[k]] = (cls[triClass[k]] || 0) + 1;
  console.log('query', sig(c), `x[${c.minx.toFixed(3)},${c.maxx.toFixed(3)}] y[${c.miny.toFixed(2)},${c.maxy.toFixed(2)}] z[${c.minz.toFixed(2)},${c.maxz.toFixed(2)}] r=${Math.hypot(c.sy/c.n-(ARM?.axisY||0), c.sz/c.n-(ARM?.axisZ||0)).toFixed(3)} classes`, JSON.stringify(cls)); }

const headSet = new Set();
for (let t = 0, k = 0; t < I.length; t += 3, k++) {
  if (triClass[k] === 1) { headTris++; headSet.add(I[t]).add(I[t + 1]).add(I[t + 2]); } else if (triClass[k] === 0) bodyTris++;
}
headVerts = headSet.size;
console.log(slice ? 'mode: shape slice' : 'mode: component rules', 'headVerts', headVerts, 'tris head/body', headTris, bodyTris);

if (process.env.COMPARE) {
  // parts the slice puts in the head that the old component rules kept on the body
  const hp = new Set();
  for (let t = 0, k = 0; t < I.length; t += 3, k++) if (triClass[k] === 1) hp.add(find(I[t]));
  for (const r of hp) if (!headRoots.has(r)) { const c = comps.get(r);
    console.log('new-head', sig(c), `x[${c.minx.toFixed(2)},${c.maxx.toFixed(2)}] y[${c.miny.toFixed(2)},${c.maxy.toFixed(2)}] z[${c.minz.toFixed(2)},${c.maxz.toFixed(2)}] r=${Math.hypot(c.sx/c.n, c.sz/c.n + 0.05).toFixed(2)}`); }
}

if (process.env.DUMPHEAD) {
  // final head parts, lowest first
  const hp = new Map();
  for (let t = 0, k = 0; t < I.length; t += 3, k++) if (triClass[k] === 1) hp.set(find(I[t]), (hp.get(find(I[t])) || 0) + 1);
  const rows = [...hp.keys()].map(r => comps.get(r)).sort((a, b) => a.miny - b.miny);
  for (const c of rows.slice(0, Number(process.env.DUMPHEAD) > 1 ? Number(process.env.DUMPHEAD) : 40))
    console.log('head', sig(c), `x[${c.minx.toFixed(2)},${c.maxx.toFixed(2)}] y[${c.miny.toFixed(2)},${c.maxy.toFixed(2)}] z[${c.minz.toFixed(2)},${c.maxz.toFixed(2)}]`);
}

// ---- exact plane clipping ----------------------------------------------------
// Joints are cut with planes perpendicular to (or containing) their rotation axis.
// Triangles straddling a plane are split ON the plane (new vertices interpolate
// position/normal/uv; shared edges share the new vertex), so each seam is a clean line
// instead of a sawtooth of whole triangles.
//   spec = { axis: 0|1|2, value, s: +1|-1, pos: class where s*(coord-value) > 0, neg: class otherwise }
function clipPass(specFor, label) {
  const Pn = Array.from(P), Nn = Array.from(N), Un = Array.from(UV);
  const In = [], Tn = [];
  const edgeCache = new Map();
  let clipped = 0;
  const cutVert = (a, b, da, db, tag) => {
    const key = (a < b ? `${a}_${b}` : `${b}_${a}`) + tag;
    if (edgeCache.has(key)) return edgeCache.get(key);
    const t = da / (da - db);
    const id = Pn.length / 3;
    for (let q = 0; q < 3; q++) Pn.push(P[a*3+q] + (P[b*3+q] - P[a*3+q]) * t);
    const nx = N[a*3] + (N[b*3] - N[a*3]) * t, ny = N[a*3+1] + (N[b*3+1] - N[a*3+1]) * t, nz = N[a*3+2] + (N[b*3+2] - N[a*3+2]) * t;
    const nl = Math.hypot(nx, ny, nz) || 1; Nn.push(nx / nl, ny / nl, nz / nl);
    for (let q = 0; q < 2; q++) Un.push(UV[a*2+q] + (UV[b*2+q] - UV[a*2+q]) * t);
    edgeCache.set(key, id);
    return id;
  };
  for (let k = 0; k < I.length / 3; k++) {
    const v = [I[k*3], I[k*3+1], I[k*3+2]];
    const sp = specFor(k);
    if (!sp) { In.push(...v); Tn.push(triClass[k]); continue; }
    const d = v.map((i) => sp.s * (P[i*3 + sp.axis] - sp.value));
    const nPos = d.filter((x) => x > 0).length;
    if (nPos === 0 || nPos === 3) { In.push(...v); Tn.push(nPos ? sp.pos : sp.neg); continue; }
    clipped++;
    const lone = nPos === 1 ? d.findIndex((x) => x > 0) : d.findIndex((x) => x <= 0);
    const a = v[lone], b = v[(lone + 1) % 3], c = v[(lone + 2) % 3];
    const da = d[lone], db = d[(lone + 1) % 3], dc = d[(lone + 2) % 3];
    const tag = `|${sp.axis}:${sp.value}`;
    const ab = cutVert(a, b, da, db, tag), ac = cutVert(a, c, da, dc, tag);
    const loneCls = da > 0 ? sp.pos : sp.neg, restCls = da > 0 ? sp.neg : sp.pos;
    In.push(a, ab, ac); Tn.push(loneCls);
    In.push(ab, b, c); Tn.push(restCls);
    In.push(ab, c, ac); Tn.push(restCls);
  }
  const added = Pn.length / 3 - P.length / 3;
  P = Float32Array.from(Pn); N = Float32Array.from(Nn); UV = Float32Array.from(Un);
  I = Uint32Array.from(In); triClass = Uint8Array.from(Tn);
  console.log(`clip ${label}: ${clipped} triangles split, ${added} new vertices`);
}

// pass 1: shoulder + hip drums (selected by part, so it must run on the original indexing)
{
  const spec = new Array(I.length / 3).fill(null);
  for (let k = 0; k < I.length / 3; k++) {
    const r = find(I[k*3]); const c = comps.get(r); const side = c.sx > 0 ? 1 : -1;
    if (ARM && armCutParts.has(r) && (triClass[k] === 0 || triClass[k] === 2 || triClass[k] === 3))
      spec[k] = { axis: 0, value: side * ARM.cutX, s: side, pos: side > 0 ? 2 : 3, neg: 0 };
    if (LEG && legCutParts.has(r) && (triClass[k] === 0 || triClass[k] === 6 || triClass[k] === 7))
      spec[k] = { axis: 0, value: side * LEG.cutX, s: side, pos: side > 0 ? 6 : 7, neg: 0 };
  }
  if (spec.some(Boolean)) clipPass((k) => spec[k], 'shoulder+hip drums');
}
// pass 2: elbows (black rubber ring) and knees — horizontal planes inside each limb
{
  const EL = ARM?.elbow, KN = LEG?.knee;
  clipPass((k) => {
    const t = triClass[k];
    // plane defaults: horizontal (axis y), the part below becomes the child. Characters whose
    // forearm points forward (Samur) use axis z, s +1. yMax limits the child to the low part.
    const plane = (J, t) => {
      const axis = J.axis ?? 1, value = J.value ?? [J.x, J.y, J.z][axis], s = J.s ?? -1;
      if (J.yMax !== undefined) {
        // only the low part becomes the child — except anything well past the plane (e.g. a
        // held weapon rising above the fist), which always goes with the child
        const cy = (P[I[k*3]*3+1] + P[I[k*3+1]*3+1] + P[I[k*3+2]*3+1]) / 3;
        const ca = (P[I[k*3]*3+axis] + P[I[k*3+1]*3+axis] + P[I[k*3+2]*3+axis]) / 3;
        const free = J.freeBeyond !== undefined && s * (ca - J.freeBeyond) > 0;
        if (cy > J.yMax && !free) return null;
      }
      return { axis, value, s, pos: t + 2, neg: t };
    };
    if (EL && (t === 2 || t === 3)) return plane(EL, t);   // -> Forearm (4/5)
    if (KN && (t === 6 || t === 7)) return plane(KN, t);   // -> Shin (8/9)
    return null;
  }, 'elbows+knees');
}

// head node pivot (neck disc)
const PIVOT = slice?.pivot || [0, 0.56, -0.01];

const ARM_PIVOT = (side) => [side * (ARM?.cutX ?? 0), ARM?.axisY ?? 0, ARM?.axisZ ?? 0];
const EL = ARM?.elbow || {}, LG = LEG || {}, KN = LEG?.knee || {};
const PIVOTS = {
  0: [0, 0, 0], 1: PIVOT, 2: ARM_PIVOT(1), 3: ARM_PIVOT(-1),
  4: [EL.x, EL.y, EL.z], 5: [-EL.x, EL.y, EL.z],
  6: [LG.cutX, LG.axisY, LG.axisZ], 7: [-LG.cutX, LG.axisY, LG.axisZ],
  8: [KN.x, KN.y, KN.z], 9: [-KN.x, KN.y, KN.z],
};
const NAMES = { 0: 'Body', 1: 'Head', 2: 'ArmR', 3: 'ArmL', 4: 'ForearmR', 5: 'ForearmL', 6: 'LegR', 7: 'LegL', 8: 'ShinR', 9: 'ShinL' };
const PARENTS = { 4: 'ArmR', 5: 'ArmL', 8: 'LegR', 9: 'LegL' };

function build(which) {
  const idx = [];
  for (let t = 0, k = 0; t < I.length; t += 3, k++) {
    if (triClass[k] !== which) continue;
    idx.push(I[t], I[t+1], I[t+2]);
  }
  const verts = [...new Set(idx)];
  const remap = new Map();
  verts.forEach((v, i) => remap.set(v, i));
  const pos = new Float32Array(verts.length * 3);
  const nor = new Float32Array(verts.length * 3);
  const uv = new Float32Array(verts.length * 2);
  verts.forEach((v, i) => {
    pos[i*3] = P[v*3] - PIVOTS[which][0];
    pos[i*3+1] = P[v*3+1] - PIVOTS[which][1];
    pos[i*3+2] = P[v*3+2] - PIVOTS[which][2];
    nor[i*3] = N[v*3]; nor[i*3+1] = N[v*3+1]; nor[i*3+2] = N[v*3+2];
    uv[i*2] = UV[v*2]; uv[i*2+1] = UV[v*2+1];
  });
  const ind = new Uint32Array(idx.length);
  idx.forEach((v, i) => ind[i] = remap.get(v));
  const buffer = root.listBuffers()[0];
  const aPos = doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buffer);
  const aNor = doc.createAccessor().setType('VEC3').setArray(nor).setBuffer(buffer);
  const aUv = doc.createAccessor().setType('VEC2').setArray(uv).setBuffer(buffer);
  const aInd = doc.createAccessor().setType('SCALAR').setArray(ind).setBuffer(buffer);
  const p = doc.createPrimitive().setAttribute('POSITION', aPos).setAttribute('NORMAL', aNor).setAttribute('TEXCOORD_0', aUv).setIndices(aInd).setMaterial(prim.getMaterial());
  return doc.createMesh(NAMES[which] + 'Mesh').addPrimitive(p);
}

const groups = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((g) => triClass.includes(g));
const meshes = Object.fromEntries(groups.map((g) => [g, build(g)]));

// tear down only the original node/mesh/scene
const origNodes = root.listNodes();
for (const n of origNodes) n.dispose();
mesh.dispose();
for (const s of root.listScenes()) s.dispose();

const xeno = doc.createNode('Xeno');
// meshopt quantization rewrites node transforms, so the true pivot is also stored in extras
for (const g of groups) xeno.addChild(doc.createNode(NAMES[g]).setMesh(meshes[g]).setTranslation(PIVOTS[g]).setExtras({ pivot: PIVOTS[g], parent: PARENTS[g] || null, twist: (g === 4 || g === 5) ? (EL.twist || 'y') : undefined }));
doc.createScene('Scene').addChild(xeno);

await doc.transform(dedup(), prune());
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(OUT, doc);
console.log('written', OUT);
