// offline: run the rifle stances on Fire_Male_07 (rest pose underneath) and report how well the hands land
import * as THREE from 'three';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis;
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { attachRailgun } = await import(process.cwd() + '/src/railgun.js');
const { initRifle, updateRifle, setStance, fire } = await import(process.cwd() + '/src/riflepose.js');
import { readFileSync } from 'node:fs';
const b = readFileSync('assets/npcs/Fire_Male_07/Fire_Male_07.fbx');
const fbx = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
const box = new THREE.Box3().setFromObject(fbx); fbx.scale.setScalar(1.85 / (box.max.y - box.min.y));
fbx.updateMatrixWorld(true); const b2 = new THREE.Box3().setFromObject(fbx); fbx.position.y -= b2.min.y;
const scene = new THREE.Scene(), root = new THREE.Group(); root.add(fbx); scene.add(root); root.updateMatrixWorld(true);
const npc = { model: fbx, root, type: { height: 1.85 } };
attachRailgun(npc); const R = initRifle(npc);
const rest = fbx.getObjectByName('Bip01_R_Hand') && [];
const bones = []; fbx.traverse((o) => { if (o.isBone) bones.push([o, o.quaternion.clone()]); });
const P = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
const f = (v) => v.toArray().map((x) => x.toFixed(2)).join(' ');
for (const st of ['ready', 'aim']) {
  setStance(npc, st);
  for (let i = 0; i < 40; i++) { bones.forEach(([o, q]) => o.quaternion.copy(q)); updateRifle(npc, 0.05); }   // (the "clip" = rest pose each frame)
  const g = npc.gun; g.updateMatrixWorld(true);
  const gp = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(g.matrixWorld);
  const gripPt = gp(0, -0.035, -0.015), forePt = gp(0, -0.012, 0.17);
  const palmC = (s) => { const h = fbx.getObjectByName(`Bip01_${s}_Hand`); const arm = R[s]; const along = arm.along.clone().transformDirection(h.matrixWorld), palm = arm.palm.clone().transformDirection(h.matrixWorld); return P(h).addScaledVector(along, 0.07).addScaledVector(palm, 0.03); };
  console.log(`[${st}] rifle grip at ${f(gp(0, 0, 0))}, muzzle at ${f(gp(0, 0.044, 0.95))}, butt at ${f(gp(0, 0.018, -0.352))}`);
  console.log(`   right shoulder ${f(P(fbx.getObjectByName('Bip01_R_UpperArm')))}  elbow ${f(P(fbx.getObjectByName('Bip01_R_Forearm')))}  hand->grip miss ${(palmC('R').distanceTo(gripPt) * 100).toFixed(1)} cm`);
  console.log(`   left shoulder  ${f(P(fbx.getObjectByName('Bip01_L_UpperArm')))}  elbow ${f(P(fbx.getObjectByName('Bip01_L_Forearm')))}  hand->foregrip miss ${(palmC('L').distanceTo(forePt) * 100).toFixed(1)} cm`);
  { const h = fbx.getObjectByName('Bip01_Head'); const eyes = [fbx.getObjectByName('Bip01_REye'), fbx.getObjectByName('Bip01_LEye')].map(P); const eye = eyes[0]; console.log(`   right eye ${f(eye)}  scope eyepiece ${f(gp(0, 0.122, -0.09))}  eye-to-scope-line ${((() => { const a = gp(0, 0.122, -0.09), d = gp(0, 0.122, 1).sub(a).normalize(); const v = eye.clone().sub(a); return v.sub(d.multiplyScalar(v.dot(d))).length() * 100; })()).toFixed(1)} cm`); }
}
fire(npc); for (let i = 0; i < 5; i++) updateRifle(npc, 0.05);
console.log('fired: effects live', R.fx.length, ' recoil', R.rec.toFixed(2));

// a clip that doesn't drive the fingers: they must settle into the grip, not keep curling frame after frame
{
  setStance(npc, 'aim');
  const driven = bones.filter(([o]) => !/Finger/.test(o.name));
  const finger = fbx.getObjectByName('Bip01_R_Finger1');
  const snap = [];
  for (let i = 0; i < 60; i++) { driven.forEach(([o, q]) => o.quaternion.copy(q)); updateRifle(npc, 0.05); if (i === 20 || i === 59) snap.push(finger.quaternion.clone()); }
  console.log('finger drift between frame 20 and 60 (should be ~0):', (snap[0].angleTo(snap[1]) * 180 / Math.PI).toFixed(3), 'deg');
  const g = npc.gun; g.updateMatrixWorld(true);
  const gp = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(g.matrixWorld);
  const h = fbx.getObjectByName('Bip01_L_Hand'), arm = R.L;
  const pc = P(h).addScaledVector(arm.along.clone().transformDirection(h.matrixWorld), 0.07).addScaledVector(arm.palm.clone().transformDirection(h.matrixWorld), 0.03);
  console.log('left hand on the foregrip after 3 s:', (pc.distanceTo(gp(0, -0.012, 0.17)) * 100).toFixed(1), 'cm off');
}
