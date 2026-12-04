// offline thumbnail of a raw collection GLB: front-3/4 view, base colour + simple shading (no browser)
//   node tools/zoo/thumb.mjs <in.glb> <out.ppm> [size]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
await MeshoptDecoder.ready;
const [inp, out, size = '320'] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(inp);
const node = doc.getRoot().listNodes().find((n) => n.getMesh()), Mw = node.getWorldMatrix();
const prim = node.getMesh().listPrimitives()[0];
// decode through the accessors (game models are quantised: normalised ints + a node transform)
const dec = (acc, mat) => { if (!acc) return null; const n = acc.getCount(), sz = acc.getElementSize(), a = new Float32Array(n * sz), e = []; for (let i = 0; i < n; i++) { acc.getElement(i, e); if (mat) { const [x, y, z] = e; e[0] = mat[0]*x+mat[4]*y+mat[8]*z+mat[12]; e[1] = mat[1]*x+mat[5]*y+mat[9]*z+mat[13]; e[2] = mat[2]*x+mat[6]*y+mat[10]*z+mat[14]; } for (let k = 0; k < sz; k++) a[i * sz + k] = e[k]; } return a; };
const P = dec(prim.getAttribute('POSITION'), Mw), UV = dec(prim.getAttribute('TEXCOORD_0')), I = prim.getIndices().getArray();
const tex = prim.getMaterial()?.getBaseColorTexture();
let T = null, TW = 512;
if (tex && UV) {
  const d = mkdtempSync(join(tmpdir(), 'thumb-'));
  writeFileSync(d + '/b.img', process.env.TEX ? readFileSync(process.env.TEX) : tex.getImage());   // TEX=<file>: preview a repaint
  execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
Image.open(sys.argv[1]).convert('RGB').resize((512,512)).save(sys.argv[2], 'PPM')`, d + '/b.img', d + '/b.ppm']);
  const raw = readFileSync(d + '/b.ppm'); T = raw.subarray(raw.length - 512 * 512 * 3);
}
let mn = [9, 9, 9], mx = [-9, -9, -9];
for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], P[i + k]); mx[k] = Math.max(mx[k], P[i + k]); }
const c = mn.map((v, k) => (v + mx[k]) / 2), ext = Math.max(...mx.map((v, k) => v - mn[k]));
const S = +size, sc = S / ext * 0.9, ang = +(process.env.ANG ?? 0.5), ca = Math.cos(ang), sa = Math.sin(ang);
const f = (x, y, z) => { x -= c[0]; y -= c[1]; z -= c[2]; return [x * ca + z * sa, y, -x * sa + z * ca]; };
const zb = new Float32Array(S * S).fill(-1e9), im = Buffer.alloc(S * S * 3, 14);
for (let t = 0; t < I.length; t += 3) {
  const a = I[t], b = I[t + 1], cc = I[t + 2];
  const A = f(P[a*3], P[a*3+1], P[a*3+2]), B = f(P[b*3], P[b*3+1], P[b*3+2]), C = f(P[cc*3], P[cc*3+1], P[cc*3+2]);
  const nx = (B[1]-A[1])*(C[2]-A[2]) - (B[2]-A[2])*(C[1]-A[1]), ny = (B[2]-A[2])*(C[0]-A[0]) - (B[0]-A[0])*(C[2]-A[2]), nz = (B[0]-A[0])*(C[1]-A[1]) - (B[1]-A[1])*(C[0]-A[0]);
  const sh = 0.3 + 0.7 * Math.abs(nz * 0.8 + ny * 0.35) / (Math.hypot(nx, ny, nz) || 1);
  let col = [180, 180, 180];
  if (T) { const u = (UV[a*2] + UV[b*2] + UV[cc*2]) / 3, v = (UV[a*2+1] + UV[b*2+1] + UV[cc*2+1]) / 3; const tx = Math.min(511, Math.max(0, ((u - Math.floor(u)) * 512) | 0)), ty = Math.min(511, Math.max(0, ((v - Math.floor(v)) * 512) | 0)), k = (ty * 512 + tx) * 3; col = [T[k], T[k+1], T[k+2]]; }
  const X = (A[0] + B[0] + C[0]) / 3, Y = (A[1] + B[1] + C[1]) / 3, Z = (A[2] + B[2] + C[2]) / 3;
  const i = Math.round(S / 2 + X * sc), j = Math.round(S / 2 - Y * sc);
  for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= S || jj >= S) continue; const q = jj * S + ii; if (Z > zb[q]) { zb[q] = Z; im[q*3] = col[0]*sh; im[q*3+1] = col[1]*sh; im[q*3+2] = col[2]*sh; } }
}
writeFileSync(out, Buffer.concat([Buffer.from(`P6 ${S} ${S} 255\n`), im]));
