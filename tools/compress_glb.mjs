// re-encode a GLB's textures as WebP (same resolution; geometry, materials, UVs untouched) -- for load time
//   node tools/compress_glb.mjs <in.glb> <out.glb> [quality=88] [maxSize, e.g. 2048: larger textures are scaled down]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { textureCompress } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import { statSync } from 'node:fs';
await MeshoptDecoder.ready;
const [inp, out, q = '88', max] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(inp);
await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', quality: +q, ...(max ? { resize: [+max, +max] } : {}) }));
await io.write(out, doc);
console.log(inp.split('/').pop(), (statSync(inp).size / 1e6).toFixed(1), 'MB ->', (statSync(out).size / 1e6).toFixed(1), 'MB');
