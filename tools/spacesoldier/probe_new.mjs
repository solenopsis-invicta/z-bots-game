// offline: the new soldier GLB as the game loads it -- size, axes, its parts, and a front / side silhouette
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { readFileSync, writeFileSync } from 'node:fs';
globalThis.self ??= globalThis;
const [inp, outPts] = process.argv.slice(2);
const buf = readFileSync(inp);
const loader = new GLTFLoader();
loader.register(() => ({ name: 'stubtex', loadTexture: () => { const t = new THREE.Texture(); t.image = { width: 4, height: 4 }; return Promise.resolve(t); } }));
const g = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
const m = g.scene; m.updateMatrixWorld(true);
const box = new THREE.Box3().setFromObject(m), sz = box.getSize(new THREE.Vector3());
console.log('size (units):', sz.toArray().map((v) => v.toFixed(3)).join(' x '), ' min', box.min.toArray().map((v) => v.toFixed(2)).join(','), ' max', box.max.toArray().map((v) => v.toFixed(2)).join(','));
const pts = [];
m.traverse((o) => {
  if (!o.isMesh) return;
  const b = new THREE.Box3().setFromObject(o);
  console.log(' part', o.name.padEnd(28), 'mat', (o.material.name || '').padEnd(14), 'verts', o.geometry.attributes.position.count, 'y', b.min.y.toFixed(2), '..', b.max.y.toFixed(2), 'x', b.min.x.toFixed(2), '..', b.max.x.toFixed(2), 'z', b.min.z.toFixed(2), '..', b.max.z.toFixed(2));
  const pa = o.geometry.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pa.count; i += 3) { v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); pts.push(`${v.x.toFixed(4)} ${v.y.toFixed(4)} ${v.z.toFixed(4)}`); }
});
if (outPts) writeFileSync(outPts, pts.join('\n'));
