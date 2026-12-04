// The low-spec asset set (src/tier.js loads it on weak / no GPUs): <name>.lo.glb beside each heavy model.
//   rigged robots (zerot, krobarr, dicer, attaxor): textures 2048 -> 1024; geometry untouched (their rigs check it --
//     the lighter triangle lists for them live in the rig files: tools/rigbake.mjs)
//   xeno (rigid parts): ~30% of the triangles (his pivots are in the node extras, kept)
//   trooper, supercomputer: textures -> 1024 (the trooper's skin weights need his exact vertices)
//   every texture then as KTX2 (tools/ktx2_glb.mjs): it stays compressed on the GPU
//   node tools/lowspec.mjs
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { textureCompress, weld, simplify } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { statSync } from 'node:fs';
import { ktx2Doc } from './ktx2_glb.mjs';
await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const tris = (doc) => { let t = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) t += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3; return Math.round(t); };
const JOBS = [
  ...['zerot', 'krobarr', 'dicer', 'attaxor'].map((id) => ({ src: `assets/enemies/${id}.glb`, tex: 1024 })),
  { src: 'assets/xeno_split.glb', simplify: 0.3 },
  { src: 'assets/npcs/edf_trooper/trooper.glb', tex: 1024 },
  { src: 'assets/stage/supercomputer.glb', tex: 1024 },
];
for (const J of JOBS) {
  const doc = await io.read(J.src), t0 = tris(doc), out = J.src.replace(/\.glb$/, '.lo.glb');
  if (J.tex) await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 85, resize: [J.tex, J.tex] }));
  if (J.simplify) await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: J.simplify, error: 0.004 }));
  await ktx2Doc(doc);                                    // GPU-compressed textures (KTX2): the integrated-graphics win
  await io.write(out, doc);
  console.log(out.padEnd(44), `${t0} -> ${tris(doc)} tris,`, (statSync(J.src).size / 1e6).toFixed(1), 'MB ->', (statSync(out).size / 1e6).toFixed(1), 'MB');
}
