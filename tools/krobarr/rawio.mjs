// Raw mesh I/O for the Krobarr face sculpt (tools/krobarr/sculpt.py does the maths).
//   node tools/krobarr/rawio.mjs dump  <in.glb> <dir>          -> pos.f32 uv.f32 idx.u32 nrm.f32 base.img mr.img ntex.img
//   node tools/krobarr/rawio.mjs apply <in.glb> <dir> <out.glb> <- pos.out.f32 nrm.out.f32 [+ base.out.jpg mr.out.png ntex.out.png]
//   node tools/krobarr/rawio.mjs overlay <game.glb> <dir> <out.glb>   original game model untouched + face (and lens) as new nodes
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { join } from 'node:path';

const [mode, inp, dir, out] = process.argv.slice(2);
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp);
if (mode === 'overlay') {
  // the face (and lens) as their own nodes at the scene root, in raw-model space (= the game model's
  // scene space: its own node maps its packed vertices back to raw space)
  const cfg = JSON.parse(readFileSync(join(dir, 'face.json'), 'utf8'));
  const buf = doc.getRoot().listBuffers()[0], scene = doc.getRoot().listScenes()[0];
  const u32 = (f) => { const b = readFileSync(join(dir, f)); return new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
  const addNode = (prefix, mat, colors) => {
    if (!existsSync(join(dir, prefix + '.pos.f32'))) return;
    const p = doc.createPrimitive().setMaterial(mat)
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(f32(prefix + '.pos.f32').slice()).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(f32(prefix + '.nrm.f32').slice()).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(u32(prefix + '.idx.u32')).setBuffer(buf));
    if (colors && existsSync(join(dir, prefix + '.col.f32'))) p.setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(f32(prefix + '.col.f32').slice()).setBuffer(buf));
    scene.addChild(doc.createNode('krobarr_' + prefix).setMesh(doc.createMesh('krobarr_' + prefix).addPrimitive(p)));
    console.log('added', prefix, p.getAttribute('POSITION').getCount(), 'verts');
  };
  const steel = (n) => doc.createMaterial(n).setBaseColorFactor([...cfg.color, 1]).setMetallicFactor(cfg.metal).setRoughnessFactor(cfg.rough);
  addNode('face', steel('krobarr_face'), true);
  addNode('jaw', steel('krobarr_jaw_face'), true);
  addNode('lens', doc.createMaterial('krobarr_lens_face').setBaseColorFactor([0.01, 0.01, 0.012, 1]).setMetallicFactor(0.2).setRoughnessFactor(0.15), false);
  await io.write(out, doc);
  console.log('wrote', out);
  process.exit(0);
}
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL');
function f32(file) { const b = readFileSync(join(dir, file)); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); }
if (mode === 'dump') {
  writeFileSync(join(dir, 'pos.f32'), Buffer.from(new Float32Array(P.getArray()).buffer));
  writeFileSync(join(dir, 'nrm.f32'), Buffer.from(new Float32Array(N.getArray()).buffer));
  writeFileSync(join(dir, 'uv.f32'), Buffer.from(new Float32Array(prim.getAttribute('TEXCOORD_0').getArray()).buffer));
  writeFileSync(join(dir, 'idx.u32'), Buffer.from(new Uint32Array(prim.getIndices().getArray()).buffer));
  const mat = prim.getMaterial();
  writeFileSync(join(dir, 'base.img'), mat.getBaseColorTexture().getImage());
  writeFileSync(join(dir, 'mr.img'), mat.getMetallicRoughnessTexture().getImage());
  writeFileSync(join(dir, 'ntex.img'), mat.getNormalTexture().getImage());
  console.log('dumped', P.getCount(), 'verts');
} else if (mode === 'apply') {
  P.setArray(f32('pos.out.f32').slice());
  N.setArray(f32('nrm.out.f32').slice());
  if (existsSync(join(dir, 'idx.out.u32'))) { const b = readFileSync(join(dir, 'idx.out.u32')); prim.getIndices().setArray(new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))); console.log('indices from idx.out.u32'); }
  // repainted textures (tools/krobarr/sculpt.py KB_PAINT)
  const mat = prim.getMaterial();
  for (const [file, tex, mime] of [['base.out.jpg', mat.getBaseColorTexture(), 'image/jpeg'], ['mr.out.png', mat.getMetallicRoughnessTexture(), 'image/png'], ['ntex.out.png', mat.getNormalTexture(), 'image/png']]) {
    if (existsSync(join(dir, file))) { tex.setImage(readFileSync(join(dir, file))).setMimeType(mime); console.log('texture', file); }
  }
  // the new steel head shell + face + black lens (tools/krobarr/mask.py); names ending in _face are kept
  // at full detail by prep_enemy
  if (existsSync(join(dir, 'face.json'))) {
    const cfg = JSON.parse(readFileSync(join(dir, 'face.json'), 'utf8'));
    const buf = doc.getRoot().listBuffers()[0];
    const u32 = (f) => { const b = readFileSync(join(dir, f)); return new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
    const mesh = doc.getRoot().listMeshes()[0];
    const add = (prefix, mat, colors = true) => {
      if (!existsSync(join(dir, prefix + '.pos.f32'))) return;
      const p = doc.createPrimitive().setMaterial(mat)
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(f32(prefix + '.pos.f32').slice()).setBuffer(buf))
        .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(f32(prefix + '.nrm.f32').slice()).setBuffer(buf))
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(u32(prefix + '.idx.u32')).setBuffer(buf));
      if (colors && existsSync(join(dir, prefix + '.col.f32'))) p.setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(f32(prefix + '.col.f32').slice()).setBuffer(buf));
      mesh.addPrimitive(p); console.log('added', prefix, p.getAttribute('POSITION').getCount(), 'verts');
    };
    const steel = (n) => doc.createMaterial(n).setBaseColorFactor([...cfg.color, 1]).setMetallicFactor(cfg.metal).setRoughnessFactor(cfg.rough);
    add('shell', process.env.KB_SHELLRED ? doc.createMaterial('krobarr_shell_face').setBaseColorFactor([1, 0.1, 0.1, 1]) : steel('krobarr_shell_face'));
    add('face', steel('krobarr_face'));
    add('lens', doc.createMaterial('krobarr_lens_face').setBaseColorFactor([0.01, 0.01, 0.012, 1]).setMetallicFactor(0.2).setRoughnessFactor(0.15), false);
  }
  await io.write(out, doc);
  console.log('wrote', out);
}
