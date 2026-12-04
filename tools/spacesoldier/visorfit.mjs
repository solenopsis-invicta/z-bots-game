// offline: fit the visor on the bind pose and report its size and position
import * as THREE from 'three';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis; globalThis.performance ??= { now: Date.now };
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { addVisor } = await import(process.cwd() + '/src/visor.js');
import { readFileSync } from 'node:fs';
const b = readFileSync('assets/npcs/Fire_Male_07/Fire_Male_07.fbx');
const fbx = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
const box = new THREE.Box3().setFromObject(fbx); fbx.scale.setScalar(1.85 / (box.max.y - box.min.y));
const root = new THREE.Group(); root.add(fbx); root.updateMatrixWorld(true);

const vis = addVisor({ model: fbx, root, type: { height: 1.85 } });
root.updateMatrixWorld(true);
const vb = new THREE.Box3().setFromObject(vis.children[0], true);
console.log('visor world box (m): x', vb.min.x.toFixed(3), vb.max.x.toFixed(3), ' y', vb.min.y.toFixed(3), vb.max.y.toFixed(3), ' z', vb.min.z.toFixed(3), vb.max.z.toFixed(3));

// the fit must not depend on the pose at spawn: turn + tilt the neck, refit, compare in the head's own frame
{
  const HEAD = vis.parent; const local = (v) => { const g = v.children[0].geometry; g.computeBoundingBox(); return g.boundingBox.getCenter(new THREE.Vector3()); };   // in head space
  const c0 = local(vis);
  vis.parent.remove(vis);
  const neck = fbx.getObjectByName('Bip01_Neck');
  neck.rotateY(0.7); neck.rotateX(0.35); root.updateMatrixWorld(true);
  const vis2 = addVisor({ model: fbx, root, type: { height: 1.85 } }); root.updateMatrixWorld(true);
  const c1 = local(vis2);
  console.log('visor centre in head space: rest pose', c0.toArray().map((x) => x.toFixed(2)).join(' '), '| neck turned 40 deg + tilted 20 deg', c1.toArray().map((x) => x.toFixed(2)).join(' '), '| moved', c0.distanceTo(c1).toFixed(3), '(head units, ~cm)');
}
