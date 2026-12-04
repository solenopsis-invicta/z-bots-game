// Replay the enemy viewer's flatten-brush strokes on Krobarr's finished model (run by bake.py after
// every bake, so sculpting survives re-baking the face mask).
//   node tools/krobarr/sculpt.mjs <model.glb> <sculpt.json>      (edits the model in place)
// Each dab: { m: material name of the mesh it was painted on ('' = body), c: centre, n: surface normal
// under the brush, r: radius, k: strength } -- all in raw-model space. Same maths as enemy.html's dab().
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { readFileSync } from 'node:fs';

const [file, sculptFile] = process.argv.slice(2);
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(file);
const { strokes } = JSON.parse(readFileSync(sculptFile, 'utf8'));
const buf = doc.getRoot().listBuffers()[0];

// meshes by material name, with raw-space positions/normals
const meshes = new Map();
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const m = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const key = prim.getMaterial()?.getName() || '';
    if (meshes.has(key)) continue;
    const PA = prim.getAttribute('POSITION'), NA = prim.getAttribute('NORMAL'), n = PA.getCount();
    const P = new Float64Array(n * 3), N = new Float64Array(n * 3), a = [];
    for (let i = 0; i < n; i++) {
      PA.getElement(i, a);
      for (let k = 0; k < 3; k++) P[i * 3 + k] = m[k] * a[0] + m[4 + k] * a[1] + m[8 + k] * a[2] + m[12 + k];
      NA.getElement(i, a);
      const x = m[0] * a[0] + m[4] * a[1] + m[8] * a[2], y = m[1] * a[0] + m[5] * a[1] + m[9] * a[2], z = m[2] * a[0] + m[6] * a[1] + m[10] * a[2], l = Math.hypot(x, y, z) || 1;
      N[i * 3] = x / l; N[i * 3 + 1] = y / l; N[i * 3 + 2] = z / l;
    }
    const idx = prim.getIndices()?.getArray();
    meshes.set(key, { prim, m, P, N, n, idx, grid: null, cell: 0, dirty: false });
  }
}

function grid(M, cell) {
  if (M.grid && M.cell === cell) return M.grid;
  const g = new Map();
  for (let i = 0; i < M.n; i++) {
    const k = `${Math.floor(M.P[i * 3] / cell)},${Math.floor(M.P[i * 3 + 1] / cell)},${Math.floor(M.P[i * 3 + 2] / cell)}`;
    let a = g.get(k); if (!a) g.set(k, a = []); a.push(i);
  }
  M.grid = g; M.cell = cell; return g;
}
function near(M, c, r) {
  // the grid goes stale as vertices move a little; query one extra cell to be safe
  const cell = M.cell, g = M.grid, out = [], n = Math.ceil(r / cell) + 1;
  const cx = Math.floor(c[0] / cell), cy = Math.floor(c[1] / cell), cz = Math.floor(c[2] / cell);
  for (let x = cx - n; x <= cx + n; x++) for (let y = cy - n; y <= cy + n; y++) for (let z = cz - n; z <= cz + n; z++) {
    const a = g.get(`${x},${y},${z}`); if (!a) continue;
    for (const i of a) { const d = Math.hypot(M.P[i * 3] - c[0], M.P[i * 3 + 1] - c[1], M.P[i * 3 + 2] - c[2]); if (d < r) out.push([i, d]); }
  }
  return out;
}
function dab(M, d, touched) {
  const R = d.r, K = d.k, hn = d.n, pts = near(M, d.c, R);
  if (pts.length < 3) return;
  const cen = [0, 0, 0], nrm = [0, 0, 0], use = []; let ws = 0;
  for (const [i, dist] of pts) {
    const nx = M.N[i * 3], ny = M.N[i * 3 + 1], nz = M.N[i * 3 + 2];
    if (nx * hn[0] + ny * hn[1] + nz * hn[2] < 0.1) continue;
    const w = 1 - dist / R;
    for (let k = 0; k < 3; k++) cen[k] += M.P[i * 3 + k] * w;
    nrm[0] += nx * w; nrm[1] += ny * w; nrm[2] += nz * w; ws += w; use.push([i, dist]);
  }
  if (!ws) return;
  for (let k = 0; k < 3; k++) cen[k] /= ws;
  const l = Math.hypot(...nrm) || 1; for (let k = 0; k < 3; k++) nrm[k] /= l;
  for (const [i, dist] of use) {
    const off = (M.P[i * 3] - cen[0]) * nrm[0] + (M.P[i * 3 + 1] - cen[1]) * nrm[1] + (M.P[i * 3 + 2] - cen[2]) * nrm[2];
    const f = 1 - dist / R, fall = f * f * (3 - 2 * f);
    const mv = (d.mode || 'flatten') === 'flatten' ? -off * K * fall : (d.mode === 'pull' ? 1 : -1) * R * 0.22 * K * fall;
    for (let k = 0; k < 3; k++) M.P[i * 3 + k] += nrm[k] * mv;
    touched.add(i);
  }
  M.dirty = true;
}
// smooth normals again for touched vertices, shared across UV-seam duplicates (as the viewer does)
function renormal(M, touched) {
  if (!touched.size || !M.idx) return;
  const key = (i) => `${M.P[i * 3].toFixed(6)},${M.P[i * 3 + 1].toFixed(6)},${M.P[i * 3 + 2].toFixed(6)}`;
  const keys = new Set([...touched].map(key)), acc = new Map();
  const I = M.idx;
  for (let t = 0; t < I.length; t += 3) {
    const i0 = I[t], i1 = I[t + 1], i2 = I[t + 2];
    const k0 = key(i0), k1 = key(i1), k2 = key(i2);
    if (!keys.has(k0) && !keys.has(k1) && !keys.has(k2)) continue;
    const ax = M.P[i1 * 3] - M.P[i0 * 3], ay = M.P[i1 * 3 + 1] - M.P[i0 * 3 + 1], az = M.P[i1 * 3 + 2] - M.P[i0 * 3 + 2];
    const bx = M.P[i2 * 3] - M.P[i0 * 3], by = M.P[i2 * 3 + 1] - M.P[i0 * 3 + 1], bz = M.P[i2 * 3 + 2] - M.P[i0 * 3 + 2];
    const n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    for (const k of [k0, k1, k2]) if (keys.has(k)) { const s = acc.get(k) || [0, 0, 0]; s[0] += n[0]; s[1] += n[1]; s[2] += n[2]; acc.set(k, s); }
  }
  for (let i = 0; i < M.n; i++) {
    const s = acc.get(key(i)); if (!s) continue;
    const l = Math.hypot(...s); if (l > 0) { M.N[i * 3] = s[0] / l; M.N[i * 3 + 1] = s[1] / l; M.N[i * 3 + 2] = s[2] / l; }
  }
  touched.clear();
}

let dabs = 0, skipped = 0;
for (const stroke of strokes) {
  const touched = new Map();
  for (const d of stroke) {
    const M = meshes.get(d.m); if (!M) { skipped++; continue; }
    grid(M, Math.max(0.02, d.r));
    if (!touched.has(M)) touched.set(M, new Set());
    dab(M, d, touched.get(M)); dabs++;
  }
  for (const [M, t] of touched) { renormal(M, t); M.grid = null; }
}

// write back (raw -> each node's local space)
function inv(m) {   // general 4x4 inverse (column-major)
  const a = m, o = new Array(16);
  const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5],
    b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6], b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12],
    b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
  const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * det; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * det; o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * det; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * det;
  o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * det; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * det; o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * det; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * det;
  o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * det; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * det; o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * det; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * det;
  o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * det; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * det; o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * det; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * det;
  return o;
}
let edited = 0;
for (const [, M] of meshes) {
  if (!M.dirty) continue;
  const q = inv(M.m), P = new Float32Array(M.n * 3), N = new Float32Array(M.n * 3);
  for (let i = 0; i < M.n; i++) {
    const x = M.P[i * 3], y = M.P[i * 3 + 1], z = M.P[i * 3 + 2];
    for (let k = 0; k < 3; k++) P[i * 3 + k] = q[k] * x + q[4 + k] * y + q[8 + k] * z + q[12 + k];
    const nx = M.N[i * 3], ny = M.N[i * 3 + 1], nz = M.N[i * 3 + 2];
    const a = q[0] * nx + q[4] * ny + q[8] * nz, b = q[1] * nx + q[5] * ny + q[9] * nz, c = q[2] * nx + q[6] * ny + q[10] * nz, l = Math.hypot(a, b, c) || 1;
    N[i * 3] = a / l; N[i * 3 + 1] = b / l; N[i * 3 + 2] = c / l;
  }
  M.prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(P).setBuffer(buf));
  M.prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(N).setBuffer(buf));
  edited++;
}
await io.write(file, doc);
console.log(`sculpt: ${strokes.length} strokes, ${dabs} dabs replayed on ${edited} mesh(es)${skipped ? `, ${skipped} dabs skipped (mesh gone)` : ''}`);
