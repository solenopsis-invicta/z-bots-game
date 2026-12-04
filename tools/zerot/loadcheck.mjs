// offline: load zerot.glb through three's real GLTFLoader (as the browser does) and rig it like src/voids.js
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { readFileSync } from 'node:fs';
import { rigZerot, animateZerot, ZEROT_EYES } from '../../src/zerot_rig.js';
globalThis.self ??= globalThis;
const buf = readFileSync('assets/enemies/zerot.glb');
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
// no images in node: stub texture loading
loader.register?.((parser) => ({ name: 'stubtex', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
const g = await loader.parseAsync(ab, '');
const m = g.scene;
m.traverse((o) => { if (o.isMesh) console.log('mesh', o.name, Object.entries(o.geometry.attributes).map(([k, a]) => `${k}:${a.array.constructor.name}${a.normalized ? 'N' : ''}${a.isInterleavedBufferAttribute ? 'I' : ''}`).join(' ')); });
const box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3());
m.scale.setScalar(2.3 / Math.max(size.x, size.y, size.z));
const holder = new THREE.Group(); holder.add(m); holder.updateMatrixWorld(true);
const rig = rigZerot(m);
m.updateMatrixWorld(true);
const eyes = ['L', 'R'].map((sd) => rig.bones.head.worldToLocal(m.localToWorld(new THREE.Vector3(...ZEROT_EYES[sd]))));
console.log('rig ok', rig.skeleton.bones.length, 'bones · claw', !!rig.claw, '· eyes', eyes.map((e) => e.toArray().map((x) => x.toFixed(2)).join(',')).join(' | '));
const c = cloneSkinned(m), a = animateZerot(c);
a.state = 'slash'; for (let i = 0; i < 40; i++) a.update(1 / 60);
let arm = 0, blended = 0;
c.traverse((o) => { if (!o.isSkinnedMesh || o.name === 'zerot_claw') return; const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
  for (let i = 0; i < si.count; i++) { const b = o.skeleton.bones[si.getX(i)].name; if (/^(shoulder|elbow)/.test(b)) { arm++; if (sw.getX(i) < 0.999) blended++; } } });
console.log('clone animates:', !!a, '· arm verts', arm, 'blended', blended, '· shoulderL rot', c.getObjectByName('shoulderL').rotation.x.toFixed(2));
