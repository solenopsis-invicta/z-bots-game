// triangles per mesh (by material), to compare a simplified GLB with its original
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2]), out = {};
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const k = p.getMaterial()?.getName() || '?'; out[k] = (out[k] || 0) + Math.round((p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3); }
console.log(JSON.stringify(out));
