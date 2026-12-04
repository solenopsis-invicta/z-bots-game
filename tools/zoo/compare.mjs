// offline: are two raw GLBs the same mesh (vertex count, bounds, UVs) -- i.e. just a recolour?
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const info = async (f) => {
  const d = await io.read(f), ms = d.getRoot().listMeshes();
  const out = { meshes: ms.length, verts: 0, tris: 0, mn: [9, 9, 9], mx: [-9, -9, -9], uvSum: 0, tex: d.getRoot().listTextures().map((t) => t.getImage()?.byteLength) };
  for (const m of ms) for (const p of m.listPrimitives()) {
    const P = p.getAttribute('POSITION').getArray(); out.verts += P.length / 3; out.tris += (p.getIndices()?.getCount() || 0) / 3;
    for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { out.mn[k] = Math.min(out.mn[k], P[i + k]); out.mx[k] = Math.max(out.mx[k], P[i + k]); }
    const U = p.getAttribute('TEXCOORD_0')?.getArray(); if (U) for (let i = 0; i < U.length; i += 97) out.uvSum += U[i];
  }
  out.mn = out.mn.map((v) => +v.toFixed(3)); out.mx = out.mx.map((v) => +v.toFixed(3)); out.uvSum = +out.uvSum.toFixed(3);
  return out;
};
for (const f of process.argv.slice(2)) console.log(f.split('/').pop().padEnd(22), JSON.stringify(await info(f)));
