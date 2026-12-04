// offline: connected pieces of a raw GLB (welded by position) with bounds and their main paint colour
//   node tools/zoo/parts.mjs <in.glb> [minVerts=500]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
await MeshoptDecoder.ready;
const [inp, minV = '500'] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const prim = (await io.read(inp)).getRoot().listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute('POSITION').getArray(), UV = prim.getAttribute('TEXCOORD_0').getArray(), I = prim.getIndices().getArray(), n = P.length / 3;
const d = mkdtempSync(tmpdir() + '/parts-'); writeFileSync(d + '/b', prim.getMaterial().getBaseColorTexture().getImage());
execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
Image.open(sys.argv[1]).convert('RGB').resize((256,256)).save(sys.argv[2],'PPM')`, d + '/b', d + '/b.ppm']);
const raw = readFileSync(d + '/b.ppm'), T = raw.subarray(raw.length - 256 * 256 * 3);
const key = new Map(), g = new Int32Array(n); let G = 0;
for (let i = 0; i < n; i++) { const k = `${Math.round(P[i*3]*2e4)},${Math.round(P[i*3+1]*2e4)},${Math.round(P[i*3+2]*2e4)}`; let v = key.get(k); if (v === undefined) { v = G++; key.set(k, v); } g[i] = v; }
const par = new Int32Array(G).map((_, i) => i), f = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
for (let t = 0; t < I.length; t += 3) { const a = f(g[I[t]]); par[f(g[I[t+1]])] = a; par[f(g[I[t+2]])] = a; }
const C = new Map();
for (let i = 0; i < n; i++) {
  const r = f(g[i]); let c = C.get(r); if (!c) C.set(r, c = { n: 0, mn: [9, 9, 9], mx: [-9, -9, -9], s: [0, 0, 0], col: [0, 0, 0] });
  c.n++; for (let k = 0; k < 3; k++) { const v = P[i*3+k]; c.mn[k] = Math.min(c.mn[k], v); c.mx[k] = Math.max(c.mx[k], v); c.s[k] += v; }
  let u = UV[i*2], w = UV[i*2+1]; u -= Math.floor(u); w -= Math.floor(w); const q = ((Math.min(255, w * 256 | 0)) * 256 + Math.min(255, u * 256 | 0)) * 3; c.col[0] += T[q]; c.col[1] += T[q+1]; c.col[2] += T[q+2];
}
const L = [...C.values()].filter((c) => c.n >= +minV).sort((a, b) => b.n - a.n);
console.log('verts', n, 'pieces', C.size, 'shown', L.length);
for (const c of L) console.log(String(c.n).padStart(7), 'c', c.s.map((v) => (v / c.n).toFixed(2)).join(','), ' min', c.mn.map((v) => v.toFixed(2)).join(','), ' max', c.mx.map((v) => v.toFixed(2)).join(','), ' rgb', c.col.map((v) => Math.round(v / c.n)).join(','));
