// Dump Krobarr's body mesh (raw-model space positions + indices) for tools/krobarr/armcut.py
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { writeFileSync } from 'node:fs';
await MeshoptDecoder.ready;
const [inp, out] = process.argv.slice(2);
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(inp);
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue; const m = node.getWorldMatrix();
  for (const p of mesh.listPrimitives()) {
    if (p.getMaterial()?.getName()) continue;     // the body (the face mask parts are named)
    const A = p.getAttribute('POSITION'), n = A.getCount(), a = [], P = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { A.getElement(i, a); for (let k = 0; k < 3; k++) P[i * 3 + k] = m[k] * a[0] + m[4 + k] * a[1] + m[8 + k] * a[2] + m[12 + k]; }
    writeFileSync(out + '/body.P.f32', Buffer.from(P.buffer));
    writeFileSync(out + '/body.I.u32', Buffer.from(new Uint32Array(p.getIndices().getArray()).buffer));
  }
}
