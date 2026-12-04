// offline: a GLB's materials and the size of each texture they use
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const d = mkdtempSync(tmpdir() + '/tex-');
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f);
  console.log('==', f.split('/').pop(), 'meshes', doc.getRoot().listMeshes().length, 'nodes', doc.getRoot().listNodes().length);
  for (const m of doc.getRoot().listMaterials()) {
    const slots = { base: m.getBaseColorTexture(), mr: m.getMetallicRoughnessTexture(), normal: m.getNormalTexture(), emis: m.getEmissiveTexture() };
    const desc = Object.entries(slots).filter(([, t]) => t).map(([k, t]) => { writeFileSync(d + '/t', t.getImage()); const sz = execFileSync('python3', ['-I', '-c', 'import sys\nfrom PIL import Image\nprint(Image.open(sys.argv[1]).size)', d + '/t']).toString().trim(); return `${k}:${t.getMimeType()} ${sz}`; });
    console.log('  mat', JSON.stringify(m.getName()), desc.join(' | '));
  }
}
