// offline: the low-spec files still fit -- same geometry fingerprint as their rigs, Xeno's joint pivots kept
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { readFileSync } from 'node:fs';
import { fingerprint } from '../src/rigcache.js';
globalThis.self ??= globalThis;
const load = async (f) => { const b = readFileSync(f); const l = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  for (const name of ['EXT_texture_webp', 'KHR_texture_basisu', 's']) l.register(() => ({ name, loadTexture: () => Promise.resolve(new THREE.Texture()) }));   // (no images in Node)
  return (await l.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')).scene; };
const fp = (s) => { let p = null; s.traverse((o) => { if (o.isMesh && !p) p = fingerprint(o.geometry); }); return p; };
for (const id of ['zerot', 'krobarr', 'dicer', 'attaxor']) {
  const a = fp(await load(`assets/enemies/${id}.glb`)), b = fp(await load(`assets/enemies/${id}.lo.glb`));
  console.log(id.padEnd(8), a === b ? 'same geometry: its rig fits' : `GEOMETRY CHANGED (${a} vs ${b})`);
}
const piv = async (f) => { const s = await load(f), out = []; s.traverse((o) => { if (o.isMesh) out.push(o.name + (o.userData.pivot ? '*' : '')); }); return out.sort().join(' '); };
const [xa, xb] = [await piv('assets/xeno_split.glb'), await piv('assets/xeno_split.lo.glb')];
console.log('xeno parts + pivots (*):', xa === xb ? 'identical: ' + xa : `DIFFER\n  ${xa}\n  ${xb}`);
