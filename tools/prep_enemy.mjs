// Prepare a raw (~1M triangle) robot GLB from the collection as a game enemy:
// weld -> simplify to a triangle budget -> downscale textures (Pillow) -> dedup/prune -> meshopt.
//   node tools/prep_enemy.mjs "<in.glb>" <out.glb> [targetTris=120000] [maxTex=1024]
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const [inp, out, target = '120000', maxTex = '1024'] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp);
const count = () => { let t = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const i = p.getIndices(); t += (i ? i.getCount() : p.getAttribute('POSITION').getCount()) / 3; } return t; };
const before = count();
// primitives whose material name ends in '_face' (e.g. Krobarr's new face) are kept at full detail
const held = [];
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) if (/_face$/.test(p.getMaterial()?.getName() || '')) { held.push([m, p]); m.removePrimitive(p); }
await doc.transform(weld());
const ratio = Math.min(1, Number(target) / before);
await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.004, lockBorder: false }));
for (const [m, p] of held) m.addPrimitive(p);
// textures: downscale, store as JPEG (colour) -- these are opaque robot skins
const dir = mkdtempSync(join(tmpdir(), 'prepe-'));
for (const [i, t] of doc.getRoot().listTextures().entries()) {
  const src = join(dir, `t${i}.bin`), dst = join(dir, `t${i}.out`);
  writeFileSync(src, t.getImage());
  const fmt = execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
im=Image.open(sys.argv[1]); m=int(sys.argv[3])
if max(im.size)>m: im=im.resize((m,m), Image.LANCZOS)
if im.mode in ('RGBA','LA') and im.getextrema()[-1][0] < 250:
    im.save(sys.argv[2], 'PNG', optimize=True); print('png')
else:
    im.convert('RGB').save(sys.argv[2], 'JPEG', quality=88); print('jpg')`, src, dst, maxTex]).toString().trim();
  t.setImage(readFileSync(dst)).setMimeType(fmt === 'png' ? 'image/png' : 'image/jpeg');
}
// materials are not merged: named ones (e.g. krobarr_face) are looked up by the viewer
await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(out, doc);
console.log(`${out}: ${Math.round(before / 1000)}k -> ${Math.round(count() / 1000)}k triangles`);
