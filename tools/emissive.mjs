// list a GLB's materials: emissive colour / strength / texture (to compare a simplified copy with its original)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2]);
for (const m of doc.getRoot().listMaterials()) {
  const es = m.getExtension('KHR_materials_emissive_strength');
  console.log(m.getName().padEnd(16), 'emissive', m.getEmissiveFactor().map((x) => x.toFixed(2)).join(','), 'strength', es ? es.getEmissiveStrength() : '-', 'base', m.getBaseColorFactor().map((x) => x.toFixed(2)).join(','), 'meshes using it:', doc.getRoot().listMeshes().filter((me) => me.listPrimitives().some((p) => p.getMaterial() === m)).length);
}
