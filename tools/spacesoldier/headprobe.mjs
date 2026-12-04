import * as THREE from 'three';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el };
globalThis.self = globalThis; globalThis.window = globalThis;
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
import { readFileSync } from 'node:fs';
const b = readFileSync(process.argv[2]);
const fbx = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
const box = new THREE.Box3().setFromObject(fbx); const s = 1.85 / (box.max.y - box.min.y); fbx.scale.setScalar(s); fbx.updateMatrixWorld(true);
let head = null, meshes = [];
fbx.traverse((o) => { if (o.isBone && !head && /head/i.test(o.name) && !/nub|end|top/i.test(o.name)) head = o; if (o.isSkinnedMesh) meshes.push(o); });
console.log('head bone', head?.name, 'meshes', meshes.map((m) => m.name + ':' + [].concat(m.material).map((x) => x.name).join('/')));
const hp = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld); console.log('head bone world', hp.toArray().map((x) => x.toFixed(3)));
// (Probe: where the space marine's face is, for src/visor.js.)  node tools/spacesoldier/headprobe.mjs <fbx>
// head-weighted vertices in world (bind pose), split by material: forward reach and width per height band
const sm = meshes[0], mats = [].concat(sm.material).map((m) => m.name);
const matOf = new Int8Array(sm.geometry.attributes.position.count).fill(-1);
const ix = sm.geometry.index;
for (const g of sm.geometry.groups) for (let j = g.start; j < g.start + g.count; j++) matOf[ix ? ix.getX(j) : j] = g.materialIndex;
const hi = sm.skeleton.bones.indexOf(head), si = sm.geometry.attributes.skinIndex, sw = sm.geometry.attributes.skinWeight;
const rows = {}, v = new THREE.Vector3();
for (let i = 0; i < si.count; i++) { let w = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === hi) w += sw.getComponent(i, k); if (w < 0.5) continue;
  v.fromBufferAttribute(sm.geometry.attributes.position, i); sm.applyBoneTransform(i, v); v.applyMatrix4(sm.matrixWorld);
  const y = Math.round((v.y - hp.y) * 100), mn = (mats[matOf[i]] || '?').replace('m139_', '');
  const r = (rows[y] ||= {})[mn] ||= { zmax: -9, xmax: 0, n: 0 }; r.zmax = Math.max(r.zmax, v.z - hp.z); r.xmax = Math.max(r.xmax, Math.abs(v.x - hp.x)); r.n++; }
for (const y of Object.keys(rows).map(Number).sort((a, b) => a - b)) console.log(String(y).padStart(3), 'cm', Object.entries(rows[y]).map(([k, r]) => `${k}[front ${(r.zmax*100).toFixed(1)} half-w ${(r.xmax*100).toFixed(1)} n${r.n}]`).join('  '));
