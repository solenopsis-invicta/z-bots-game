// fewer triangles, same look from a distance (meshoptimizer): for scenery
//   node tools/simplify_glb.mjs <in.glb> <out.glb> [ratio=0.15] [error=0.002]
// Glowing parts (emissive materials: neon strips, lights) are never simplified -- thin strips collapse.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, dedup, prune } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptDecoder } from 'meshoptimizer';
import { statSync } from 'node:fs';
await MeshoptSimplifier.ready; await MeshoptDecoder.ready;
const [inp, out, ratio = '0.15', error = '0.002'] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(inp);
const tris = () => { let t = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) t += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3; return Math.round(t); };
const t0 = tris();
await doc.transform(dedup(), weld());
// simplify the plain surfaces only: anything that glows keeps every triangle
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
  const mat = p.getMaterial(), glows = mat && mat.getEmissiveFactor().some((x) => x > 0.01);
  const idx = p.getIndices(); if (glows || !idx) continue;
  const pa = p.getAttribute('POSITION'), P = new Float32Array(pa.getCount() * 3), el = [];
  for (let i = 0; i < pa.getCount(); i++) { pa.getElement(i, el); P[i * 3] = el[0]; P[i * 3 + 1] = el[1]; P[i * 3 + 2] = el[2]; }
  const I = Uint32Array.from(idx.getArray());
  const [lo] = MeshoptSimplifier.simplify(I, P, 3, Math.max(3, Math.floor(I.length * +ratio / 3) * 3), +error);
  idx.setArray(lo);
}
await doc.transform(prune());
await io.write(out, doc);
console.log(inp.split('/').pop(), t0, 'tris ->', tris(), '|', (statSync(inp).size / 1e6).toFixed(1), 'MB ->', (statSync(out).size / 1e6).toFixed(1), 'MB');
