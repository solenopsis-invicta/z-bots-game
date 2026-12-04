import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2]); const R = doc.getRoot();
console.log('asset:', JSON.stringify(R.getAsset()).slice(0, 600));
console.log('extensions:', R.listExtensionsUsed().map((e) => e.extensionName).join(', '));
let tris = 0; for (const m of R.listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
console.log('meshes', R.listMeshes().length, 'tris', Math.round(tris), 'materials', R.listMaterials().length, 'textures', R.listTextures().length, 'skins', R.listSkins().length, 'animations', R.listAnimations().length, 'nodes', R.listNodes().length);
for (const t of R.listTextures()) console.log('  tex', t.getName(), t.getMimeType(), t.getSize()?.join('x'), (t.getImage()?.byteLength / 1e6).toFixed(1) + 'MB');
for (const m of R.listMaterials()) console.log('  mat', m.getName(), 'base', !!m.getBaseColorTexture(), 'normal', !!m.getNormalTexture(), 'mr', !!m.getMetallicRoughnessTexture(), 'emis', !!m.getEmissiveTexture());
for (const s of R.listSkins()) console.log('  skin', s.getName(), 'joints', s.listJoints().length, s.listJoints().slice(0, 60).map((j) => j.getName()).join(' '));
for (const a of R.listAnimations()) { const ch = a.listChannels(); let dur = 0; for (const c of ch) { const inp = c.getSampler().getInput(); dur = Math.max(dur, inp.getMax([])[0]); } console.log('  anim', JSON.stringify(a.getName()), 'channels', ch.length, 'dur', dur.toFixed(2) + 's'); }
for (const sc of R.listScenes()) console.log('scene', sc.getName(), 'roots', sc.listChildren().map((n) => n.getName()).join(', '));
