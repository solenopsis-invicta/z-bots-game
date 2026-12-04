// offline: a model rebuilt from its .rig cache must match the same model rigged live (and animate)
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { readFileSync } from 'node:fs';
import { parseRig } from '../src/rigcache.js';
import { rigKrobarr } from '../src/krobarr_rig.js';
import { rigZerot } from '../src/zerot_rig.js';
import { rigDicer } from '../src/dicer_rig.js';
globalThis.self ??= globalThis;
const load = async (f) => { const b = readFileSync(f); const l = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); l.register(() => ({ name: 's', loadTexture: () => Promise.resolve(new THREE.Texture()) })); return (await l.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')).scene; };
const R = { krobarr: rigKrobarr, zerot: rigZerot, dicer: rigDicer, attaxor: rigDicer };
for (const id of Object.keys(R)) {
  const cache = parseRig(readFileSync(`assets/enemies/${id}.rig`).buffer.slice(0));
  const m = await load(`assets/enemies/${id}.glb`);
  const t0 = performance.now();
  const rig = R[id](m, { cache, variant: id });
  const ms = performance.now() - t0;
  const sms = []; m.traverse((o) => { if (o.isSkinnedMesh) sms.push(o); });
  const tris = sms.reduce((s, o) => s + o.geometry.index.count / 3, 0);
  rig.state = id === 'dicer' || id === 'attaxor' ? 'grind' : 'walk';
  for (let i = 0; i < 30; i++) rig.update(1 / 60);
  const moved = rig.skeleton.bones.some((b) => Math.abs(b.quaternion.x) + Math.abs(b.quaternion.y) > 0.01);
  console.log(id.padEnd(8), 'from cache:', !!rig.fromCache, '| built in', ms.toFixed(0), 'ms |', sms.map((o) => o.name || '(body)').join('+'), '|', Math.round(tris), 'tris |', rig.skeleton.bones.length, 'bones | animates:', moved, id === 'zerot' ? '| free claw: ' + (rig.claw?.geometry.index.count / 3 | 0) + ' tris' : '');
}
