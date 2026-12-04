// offline: put the rail rifle in Fire_Male_07's right hand with the arm lowered, report where it points
import * as THREE from 'three';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis;
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { attachRailgun, makeRailgun } = await import(process.cwd() + '/src/railgun.js');
import { readFileSync } from 'node:fs';
const g0 = new THREE.Box3().setFromObject(makeRailgun()); console.log('rifle size (m):', g0.getSize(new THREE.Vector3()).toArray().map((v) => v.toFixed(3)).join(' x '), ' z from', g0.min.z.toFixed(2), 'to', g0.max.z.toFixed(2));
const b = readFileSync('assets/npcs/Fire_Male_07/Fire_Male_07.fbx');
const fbx = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
const box = new THREE.Box3().setFromObject(fbx); fbx.scale.setScalar(1.85 / (box.max.y - box.min.y));
const root = new THREE.Group(); root.add(fbx); root.updateMatrixWorld(true);
// lower the right arm (bind is a T-pose)
const ua = fbx.getObjectByName('Bip01_R_UpperArm'), fa = fbx.getObjectByName('Bip01_R_Forearm');
const s0 = new THREE.Vector3().setFromMatrixPosition(ua.matrixWorld), s1 = new THREE.Vector3().setFromMatrixPosition(fa.matrixWorld);
const qw = new THREE.Quaternion().setFromUnitVectors(s1.clone().sub(s0).normalize(), new THREE.Vector3(-0.15, -1, 0).normalize());
const pq = ua.parent.getWorldQuaternion(new THREE.Quaternion()), bq = ua.getWorldQuaternion(new THREE.Quaternion());
ua.quaternion.copy(pq.invert().multiply(qw).multiply(bq)); root.updateMatrixWorld(true);
const gun = attachRailgun({ model: fbx, root, type: { height: 1.85 } }); root.updateMatrixWorld(true);
const o = new THREE.Vector3().setFromMatrixPosition(gun.matrixWorld);
const fwd = new THREE.Vector3(0, 0, 1).transformDirection(gun.matrixWorld), up = new THREE.Vector3(0, 1, 0).transformDirection(gun.matrixWorld);
const hand = new THREE.Vector3().setFromMatrixPosition(fbx.getObjectByName('Bip01_R_Hand').matrixWorld);
const gb = new THREE.Box3().setFromObject(gun, true);
console.log('hand at', hand.toArray().map((v) => v.toFixed(2)).join(' '), '| grip at', o.toArray().map((v) => v.toFixed(2)).join(' '));
console.log('barrel points', fwd.toArray().map((v) => v.toFixed(2)).join(' '), '| gun up', up.toArray().map((v) => v.toFixed(2)).join(' '));
console.log('rifle in the world: y', gb.min.y.toFixed(2), '-', gb.max.y.toFixed(2), ' z', gb.min.z.toFixed(2), '-', gb.max.z.toFixed(2), ' size', gb.getSize(new THREE.Vector3()).toArray().map((v) => v.toFixed(2)).join(' '));
