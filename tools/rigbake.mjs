// Bake the rigs offline: load each bot's game model exactly as the browser does (three's GLTFLoader), rig it
// with its real paint (the base colour texture, decoded here), and write the result next to the model as
// <model>.rig (src/rigcache.js). The game then rebuilds the skinned model from that file instead of rigging
// at run time. Re-run after changing a model or a rig:
//   node tools/rigbake.mjs            (all)        node tools/rigbake.mjs zerot dicer
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder as MD, MeshoptSimplifier } from 'meshoptimizer';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureRig, fingerprint } from '../src/rigcache.js';
import { rigKrobarr } from '../src/krobarr_rig.js';
import { rigZerot } from '../src/zerot_rig.js';
import { rigDicer } from '../src/dicer_rig.js';

globalThis.self ??= globalThis;
await MD.ready; await MeshoptSimplifier.ready;
const BOTS = {
  krobarr: { file: 'assets/enemies/krobarr.glb', rig: (m, px) => rigKrobarr(m, { cut: JSON.parse(readFileSync('assets/enemies/krobarr_cut.json', 'utf8')) }), viaCanvas: true },
  zerot: { file: 'assets/enemies/zerot.glb', rig: (m, px) => rigZerot(m, { pixels: () => px }) },
  dicer: { file: 'assets/enemies/dicer.glb', rig: (m, px) => rigDicer(m, { pixels: () => px, variant: 'dicer' }) },
  attaxor: { file: 'assets/enemies/attaxor.glb', rig: (m, px) => rigDicer(m, { pixels: () => px, variant: 'attaxor' }) },
};
const want = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(BOTS);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MD });

for (const id of want) {
  const B = BOTS[id]; if (!B) { console.warn('unknown bot', id); continue; }
  const t0 = Date.now();
  // the paint: the base colour texture as RGBA bytes (what the browser reads through a canvas)
  const tex = (await io.read(B.file)).getRoot().listMaterials()[0].getBaseColorTexture();
  const d = mkdtempSync(join(tmpdir(), 'rigbake-'));
  writeFileSync(join(d, 'b'), tex.getImage());
  execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
im=Image.open(sys.argv[1]).convert('RGBA'); open(sys.argv[2],'wb').write(im.tobytes())`, join(d, 'b'), join(d, 'b.rgba')]);
  const D = readFileSync(join(d, 'b.rgba')), W = Math.round(Math.sqrt(D.length / 4));
  const px = { w: W, h: W, d: D, flip: false };
  // the model, as the browser loads it (textures stubbed: only their size matters here)
  const buf = readFileSync(B.file);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'stubtex', loadTexture: () => { const t = new THREE.Texture(); t.image = { width: W, height: W }; t.flipY = false; return Promise.resolve(t); } }));
  const g = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  const m = g.scene;
  let n0 = 0, print = null; m.traverse((o) => { if (o.isMesh) { n0 = o.geometry.attributes.position.count; print = fingerprint(o.geometry); } });
  if (B.viaCanvas) globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data: D }) }) }) };
  const rig = B.rig(m, px);
  delete globalThis.document;
  // the low-spec triangle list per skinned mesh (src/tier.js): the same vertices (so the same weights), ~1/4 of the
  // triangles; borders locked so the cuts at the joints stay closed
  const indexLo = [];
  m.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const pa = o.geometry.attributes.position, P = new Float32Array(pa.count * 3);
    for (let i = 0; i < pa.count; i++) { P[i * 3] = pa.getX(i); P[i * 3 + 1] = pa.getY(i); P[i * 3 + 2] = pa.getZ(i); }
    const I = Uint32Array.from(o.geometry.index.array);
    const [lo] = MeshoptSimplifier.simplify(I, P, 3, Math.max(3, Math.floor(I.length * 0.25 / 3) * 3), 0.02, ['LockBorder']);
    indexLo.push(lo);
  });
  const out = captureRig(m, n0, { groupParts: rig.parts, counts: rig.counts, indexLo }, print);
  console.log(`  ${id} low-spec triangles: ` + indexLo.map((x, i) => x.length / 3).join(' + '));
  const file = B.file.replace(/\.glb$/, '.rig');
  writeFileSync(file, Buffer.from(out));
  console.log(`${id}: ${file} ${(out.byteLength / 1048576).toFixed(2)} MB, ${rig.skeleton.bones.length} bones, rigged in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
