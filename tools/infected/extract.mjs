// Infected robots are recolours of the same sculpt (same mesh, same UVs): pull the recolour's textures,
// at the game asset's size and format, so the game can repaint its robot with them.
//   node tools/infected/extract.mjs "<raw recolour.glb>" <name> <size> <webp|png>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
await MeshoptDecoder.ready;
const [inp, name, size = '1024', fmt = 'webp'] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const m = (await io.read(inp)).getRoot().listMaterials()[0];
const d = mkdtempSync(tmpdir() + '/inf-');
for (const [slot, t] of Object.entries({ base: m.getBaseColorTexture(), mr: m.getMetallicRoughnessTexture(), normal: m.getNormalTexture() })) {
  if (!t) continue;
  writeFileSync(d + '/t', t.getImage());
  const out = `assets/infected/${name}_${slot}.${fmt}`;
  execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
im=Image.open(sys.argv[1]).convert('RGB').resize((int(sys.argv[3]),)*2, Image.LANCZOS)
if sys.argv[4]=='webp': im.save(sys.argv[2], 'WEBP', quality=90)
else: im.save(sys.argv[2], 'PNG', optimize=True)`, d + '/t', out, size, fmt]);
  console.log(out);
}
