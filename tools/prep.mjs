// Prepare a raw character GLB for the pipeline: weld/dedup, downscale texture, meshopt.
// node tools/prep.mjs <in.glb> <out.glb> [maxTextureSize=1024]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const [inp, out, maxSize = '1024'] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp);
// texture downscale via Python/Pillow (no sharp in this project)
const dir = mkdtempSync(join(tmpdir(), 'prep-'));
for (const [i, t] of doc.getRoot().listTextures().entries()) {
  const src = join(dir, `t${i}.png`), dst = join(dir, `t${i}.out.png`);
  writeFileSync(src, t.getImage());
  execFileSync('python3', ['-I', '-c', `import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]); m=int(sys.argv[3])\nif max(im.size)>m: im=im.resize((m,m), Image.LANCZOS)\nim.save(sys.argv[2], optimize=True)`, src, dst, maxSize]);
  t.setImage(readFileSync(dst)).setMimeType('image/png');
}
await doc.transform(dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(out, doc);
console.log('written', out);
