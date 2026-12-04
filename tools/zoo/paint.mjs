// offline: where each paint colour sits on a raw GLB, inside named boxes
//   node tools/zoo/paint.mjs <in.glb> '{"name":"expr on x,y,z", ...}'
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
await MeshoptDecoder.ready;
const [inp, boxes] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const prim = (await io.read(inp)).getRoot().listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute('POSITION').getArray(), UV = prim.getAttribute('TEXCOORD_0').getArray(), n = P.length / 3;
const d = mkdtempSync(tmpdir() + '/paint-'); writeFileSync(d + '/b', prim.getMaterial().getBaseColorTexture().getImage());
execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
Image.open(sys.argv[1]).convert('RGB').resize((512,512)).save(sys.argv[2],'PPM')`, d + '/b', d + '/b.ppm']);
const raw = readFileSync(d + '/b.ppm'), T = raw.subarray(raw.length - 512 * 512 * 3);
const cls = (r, g, b) => (r < 60 && g < 60 && b < 60 ? 'black' : g > r * 0.9 && g > 120 ? 'green' : r > 180 && g < 80 && b < 150 ? 'pink' : b > r && b > 100 ? 'purple' : r > 110 && b > 90 && g < 110 ? 'mauve' : 'other');
for (const [name, expr] of Object.entries(JSON.parse(boxes))) {
  const F = new Function('x', 'y', 'z', 'return ' + expr), acc = {};
  for (let i = 0; i < n; i++) {
    const x = P[i*3], y = P[i*3+1], z = P[i*3+2]; if (!F(x, y, z)) continue;
    let u = UV[i*2], w = UV[i*2+1]; u -= Math.floor(u); w -= Math.floor(w); const q = ((Math.min(511, w * 512 | 0)) * 512 + Math.min(511, u * 512 | 0)) * 3;
    const k = cls(T[q], T[q+1], T[q+2]), a = acc[k] ||= { n: 0, s: [0, 0, 0], mn: [9, 9, 9], mx: [-9, -9, -9] };
    a.n++; [x, y, z].forEach((v, j) => { a.s[j] += v; a.mn[j] = Math.min(a.mn[j], v); a.mx[j] = Math.max(a.mx[j], v); });
  }
  console.log('== ' + name);
  for (const [k, a] of Object.entries(acc).sort((p, q) => q[1].n - p[1].n)) if (a.n > 300) console.log('  ', k.padEnd(7), String(a.n).padStart(7), 'c', a.s.map((v) => (v / a.n).toFixed(2)).join(','), ' min', a.mn.map((v) => v.toFixed(2)).join(','), ' max', a.mx.map((v) => v.toFixed(2)).join(','));
}
