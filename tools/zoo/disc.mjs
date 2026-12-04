// offline: fit a disc (centre, normal, radius) to the vertices of one paint colour inside a box
//   node tools/zoo/disc.mjs <in.glb> '<box expr>' '<colour test on r,g,b>'
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
await MeshoptDecoder.ready;
const [inp, box, col] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const prim = (await io.read(inp)).getRoot().listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute('POSITION').getArray(), UV = prim.getAttribute('TEXCOORD_0').getArray(), n = P.length / 3;
const d = mkdtempSync(tmpdir() + '/disc-'); writeFileSync(d + '/b', prim.getMaterial().getBaseColorTexture().getImage());
execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
Image.open(sys.argv[1]).convert('RGB').resize((512,512)).save(sys.argv[2],'PPM')`, d + '/b', d + '/b.ppm']);
const raw = readFileSync(d + '/b.ppm'), T = raw.subarray(raw.length - 512 * 512 * 3);
const B = new Function('x', 'y', 'z', 'return ' + box), C = new Function('r', 'g', 'b', 'return ' + col);
const pts = [];
for (let i = 0; i < n; i++) {
  const x = P[i*3], y = P[i*3+1], z = P[i*3+2]; if (!B(x, y, z)) continue;
  let u = UV[i*2], w = UV[i*2+1]; u -= Math.floor(u); w -= Math.floor(w); const q = ((Math.min(511, w * 512 | 0)) * 512 + Math.min(511, u * 512 | 0)) * 3;
  if (C(T[q], T[q+1], T[q+2])) pts.push([x, y, z]);
}
const m = [0, 0, 0]; for (const p of pts) for (let k = 0; k < 3; k++) m[k] += p[k] / pts.length;
const cov = [[0,0,0],[0,0,0],[0,0,0]];
for (const p of pts) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) cov[a][b] += (p[a] - m[a]) * (p[b] - m[b]) / pts.length;
// smallest eigenvector by power iteration on (tr*I - cov)
const tr = cov[0][0] + cov[1][1] + cov[2][2]; let v = [0.3, 0.5, 0.8];
for (let it = 0; it < 200; it++) { const nv = [0, 1, 2].map((a) => tr * v[a] - (cov[a][0] * v[0] + cov[a][1] * v[1] + cov[a][2] * v[2])); const l = Math.hypot(...nv); v = nv.map((x) => x / l); }
const rad = pts.map((p) => { const dd = p.map((x, k) => x - m[k]), h = dd[0]*v[0] + dd[1]*v[1] + dd[2]*v[2]; return Math.hypot(dd[0] - h*v[0], dd[1] - h*v[1], dd[2] - h*v[2]); }).sort((a, b) => a - b);
const thick = pts.map((p) => Math.abs((p[0]-m[0])*v[0] + (p[1]-m[1])*v[1] + (p[2]-m[2])*v[2])).sort((a, b) => a - b);
console.log('n', pts.length, 'centre', m.map((x) => x.toFixed(3)).join(','), 'normal', v.map((x) => x.toFixed(3)).join(','), 'radius p50/p95/max', [0.5, 0.95, 1].map((f) => rad[Math.min(rad.length - 1, Math.floor(rad.length * f))].toFixed(3)).join('/'), 'half-thick p95', thick[Math.floor(thick.length * 0.95)].toFixed(3));
