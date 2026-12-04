// Khann is Zerot's sculpt (same triangles, same order, 5 % bigger) with its own UV atlas and paint. Bake
// his paint into ZEROT's UV layout, triangle by triangle, so the game can repaint Zerot as Khann.
//   node tools/khann/bake.mjs "<zerott.glb>" "<khann.glb>" assets/infected/khann_base.jpg [size=2048]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
await MeshoptDecoder.ready;
const [zf, kf, out, size = '2048'] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const prim = async (f) => (await io.read(f)).getRoot().listMeshes()[0].listPrimitives()[0];
const [Z, K] = await Promise.all([prim(zf), prim(kf)]);
const ZU = Z.getAttribute('TEXCOORD_0').getArray(), ZI = Z.getIndices().getArray();
const KU = K.getAttribute('TEXCOORD_0').getArray(), KI = K.getIndices().getArray();
const d = mkdtempSync(tmpdir() + '/khann-');
writeFileSync(d + '/k', K.getMaterial().getBaseColorTexture().getImage());
execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
im=Image.open(sys.argv[1]).convert('RGB'); print(im.size[0]); open(sys.argv[2],'wb').write(im.tobytes())`, d + '/k', d + '/k.rgb']);
const KT = readFileSync(d + '/k.rgb'), KW = Math.round(Math.sqrt(KT.length / 3));
const S = +size, out8 = Buffer.alloc(S * S * 3), got = new Uint8Array(S * S);
const sample = (u, v) => { u -= Math.floor(u); v -= Math.floor(v); const x = Math.min(KW - 1, (u * KW) | 0), y = Math.min(KW - 1, (v * KW) | 0), k = (y * KW + x) * 3; return [KT[k], KT[k + 1], KT[k + 2]]; };
for (let t = 0; t < ZI.length; t += 3) {
  const za = [0, 1, 2].map((k) => [ZU[ZI[t + k] * 2], ZU[ZI[t + k] * 2 + 1]]), ka = [0, 1, 2].map((k) => [KU[KI[t + k] * 2], KU[KI[t + k] * 2 + 1]]);
  const xs = za.map((p) => (p[0] - Math.floor(za[0][0])) * S), ys = za.map((p) => (p[1] - Math.floor(za[0][1])) * S);
  const x0 = Math.floor(Math.min(...xs)) - 1, x1 = Math.ceil(Math.max(...xs)) + 1, y0 = Math.floor(Math.min(...ys)) - 1, y1 = Math.ceil(Math.max(...ys)) + 1;
  if ((x1 - x0) * (y1 - y0) > 20000) continue;
  const den = (ys[1]-ys[2])*(xs[0]-xs[2]) + (xs[2]-xs[1])*(ys[0]-ys[2]); if (Math.abs(den) < 1e-12) continue;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const l1 = ((ys[1]-ys[2])*(x+0.5-xs[2]) + (xs[2]-xs[1])*(y+0.5-ys[2])) / den, l2 = ((ys[2]-ys[0])*(x+0.5-xs[2]) + (xs[0]-xs[2])*(y+0.5-ys[2])) / den, l3 = 1 - l1 - l2;
    if (l1 < -0.15 || l2 < -0.15 || l3 < -0.15) continue;          // a little past the edge: no seams
    const X = ((x % S) + S) % S, Y = ((y % S) + S) % S, q = Y * S + X;
    const inside = l1 >= 0 && l2 >= 0 && l3 >= 0;
    if (got[q] === 2 || (got[q] === 1 && !inside)) continue;
    const c = sample(ka[0][0] * l1 + ka[1][0] * l2 + ka[2][0] * l3, ka[0][1] * l1 + ka[1][1] * l2 + ka[2][1] * l3);
    out8[q * 3] = c[0]; out8[q * 3 + 1] = c[1]; out8[q * 3 + 2] = c[2]; got[q] = inside ? 2 : 1;
  }
}
writeFileSync(d + '/o.rgb', out8);
execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
Image.frombytes('RGB', (int(sys.argv[3]),)*2, open(sys.argv[1],'rb').read()).save(sys.argv[2], 'JPEG', quality=90)`, d + '/o.rgb', out, size]);
console.log('wrote', out, 'texels filled', got.reduce((s, v) => s + (v > 0), 0), '/', S * S);
