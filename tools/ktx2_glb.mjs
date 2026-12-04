// Re-encode a GLB's textures as KTX2 (Basis Universal), so they stay compressed in GPU memory (about 1/8 of plain
// RGBA) and upload fast -- the win on integrated graphics. Colour (base, emissive): ETC1S, sRGB. Normal maps: UASTC
// (ETC1S smears them). Metal/roughness, occlusion: ETC1S, linear. Geometry is untouched (rigs still fit).
// Uses Khronos' KTX-Software (tools/ktx). Exported for tools/lowspec.mjs; or:  node tools/ktx2_glb.mjs <in.glb> <out.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const KTX = resolve(dirname(fileURLToPath(import.meta.url)), 'ktx/KTX-Software-4.4.2-Linux-x86_64');

export async function ktx2Doc(doc) {
  const root = doc.getRoot(), roles = new Map();
  for (const m of root.listMaterials()) {
    const set = (t, r) => { if (t && !roles.has(t)) roles.set(t, r); };
    set(m.getNormalTexture(), 'normal'); set(m.getBaseColorTexture(), 'srgb'); set(m.getEmissiveTexture(), 'srgb');
    set(m.getMetallicRoughnessTexture(), 'linear'); set(m.getOcclusionTexture(), 'linear');
  }
  const tmp = mkdtempSync(join(tmpdir(), 'ktx2-')); let n = 0;
  for (const t of root.listTextures()) {
    const role = roles.get(t) || 'srgb', src = join(tmp, `t${n}.png`), out = join(tmp, `t${n++}.ktx2`);
    writeFileSync(src, await sharp(Buffer.from(t.getImage())).ensureAlpha().png().toBuffer());   // (no colour profile: ktx wants none)
    const args = role === 'normal'
      ? ['create', '--format', 'R8G8B8A8_UNORM', '--assign-tf', 'linear', '--assign-primaries', 'bt709', '--encode', 'uastc', '--uastc-quality', '2', '--zstd', '18']
      : ['create', '--format', role === 'srgb' ? 'R8G8B8A8_SRGB' : 'R8G8B8A8_UNORM', '--assign-tf', role === 'srgb' ? 'srgb' : 'linear', '--assign-primaries', 'bt709', '--encode', 'basis-lz', '--clevel', '2', '--qlevel', '128'];
    execFileSync(join(KTX, 'bin/ktx'), [...args, '--generate-mipmap', src, out], { env: { ...process.env, LD_LIBRARY_PATH: join(KTX, 'lib') }, stdio: ['ignore', 'ignore', 'pipe'] });
    t.setImage(new Uint8Array(readFileSync(out))).setMimeType('image/ktx2');
  }
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  for (const e of root.listExtensionsUsed()) if (e.extensionName === 'EXT_texture_webp') e.dispose();   // (no WebP left)
  return n;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await MeshoptDecoder.ready; await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const [inp, out] = process.argv.slice(2), doc = await io.read(inp), n = await ktx2Doc(doc);
  await io.write(out, doc);
  console.log(`${inp} -> ${out}: ${n} textures as KTX2,`, (statSync(inp).size / 1e6).toFixed(1), 'MB ->', (statSync(out).size / 1e6).toFixed(1), 'MB');
}
