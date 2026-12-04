// offline multi-view of a raw collection GLB (front/back/side/sideR/top, 0.1-unit grid) for fitting a rig
//   node tools/zoo/views.mjs <in.glb> <outdir> [filter-expr on x,y,z] [zoom cx cy]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
await MeshoptDecoder.ready;
const [inp, out, filt = 'true', zoom = '1', CX = '0', CY = '0'] = process.argv.slice(2);
const F = new Function('x', 'y', 'z', 'return ' + filt);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(inp);
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute('POSITION').getArray(), UV = prim.getAttribute('TEXCOORD_0').getArray(), I = prim.getIndices().getArray();
writeFileSync(out + '/_b.img', prim.getMaterial().getBaseColorTexture().getImage());
execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
Image.open(sys.argv[1]).convert('RGB').resize((1024,1024)).save(sys.argv[2], 'PPM')`, out + '/_b.img', out + '/_b.ppm']);
const raw = readFileSync(out + '/_b.ppm'), T = raw.subarray(raw.length - 1024 * 1024 * 3), TW = 1024;
const views = { front: (x, y, z) => [x, y, z], back: (x, y, z) => [-x, y, -z], side: (x, y, z) => [z, y, -x], sideR: (x, y, z) => [-z, y, x], top: (x, y, z) => [x, -z, y] };
const S = 700, zm = +zoom, cx = +CX, cy = +CY, sc = S / 2 * 0.98 * zm;
for (const [name, f] of Object.entries(views)) {
  const zb = new Float32Array(S * S).fill(-1e9), im = Buffer.alloc(S * S * 3, 18);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (!F(P[a*3], P[a*3+1], P[a*3+2])) continue;
    const A = f(P[a*3], P[a*3+1], P[a*3+2]), B = f(P[b*3], P[b*3+1], P[b*3+2]), C = f(P[c*3], P[c*3+1], P[c*3+2]);
    const nx = (B[1]-A[1])*(C[2]-A[2]) - (B[2]-A[2])*(C[1]-A[1]), ny = (B[2]-A[2])*(C[0]-A[0]) - (B[0]-A[0])*(C[2]-A[2]), nz = (B[0]-A[0])*(C[1]-A[1]) - (B[1]-A[1])*(C[0]-A[0]);
    const sh = 0.35 + 0.65 * Math.max(0, (nz * 0.8 + ny * 0.3) / (Math.hypot(nx, ny, nz) || 1));
    const u = (UV[a*2] + UV[b*2] + UV[c*2]) / 3, v = (UV[a*2+1] + UV[b*2+1] + UV[c*2+1]) / 3;
    const k = ((Math.min(TW - 1, Math.max(0, ((v - Math.floor(v)) * TW) | 0))) * TW + Math.min(TW - 1, Math.max(0, ((u - Math.floor(u)) * TW) | 0))) * 3;
    for (const Q of [[(A[0]+B[0]+C[0])/3, (A[1]+B[1]+C[1])/3, (A[2]+B[2]+C[2])/3], A, B, C]) {
      const i = Math.round(S / 2 + (Q[0] - cx) * sc), j = Math.round(S / 2 - (Q[1] - cy) * sc);
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= S || jj >= S) continue; const q = jj * S + ii; if (Q[2] > zb[q]) { zb[q] = Q[2]; im[q*3] = T[k]*sh; im[q*3+1] = T[k+1]*sh; im[q*3+2] = T[k+2]*sh; } }
    }
  }
  for (let g = -1; g <= 1.0001; g += 0.1) {
    const p = Math.round(S / 2 + (g - cx) * sc), q = Math.round(S / 2 - (g - cy) * sc), br = Math.abs(g) < 1e-6 ? 200 : 70;
    for (let k = 0; k < S; k += 3) { if (p >= 0 && p < S) { const o = (k * S + p) * 3; im[o + 2] = Math.max(im[o + 2], br); } if (q >= 0 && q < S) { const o = (q * S + k) * 3; im[o] = Math.max(im[o], br); } }
  }
  writeFileSync(`${out}/${name}${process.env.TAG || ''}.ppm`, Buffer.concat([Buffer.from(`P6 ${S} ${S} 255\n`), im]));
}
