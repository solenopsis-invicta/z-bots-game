// offline: vertex / triangle counts of raw GLBs (recolours of one sculpt share them exactly)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const f of process.argv.slice(2)) {
  const ms = (await io.read(f)).getRoot().listMeshes(); let v = 0, t = 0;
  for (const m of ms) for (const p of m.listPrimitives()) { v += p.getAttribute('POSITION').getCount(); t += (p.getIndices()?.getCount() || 0) / 3; }
  console.log(String(v).padStart(8), String(t).padStart(8), f.split('/').pop());
}
