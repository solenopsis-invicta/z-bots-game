// offline smoke test of REDCOAT's fighter logic (src/marine.js): stance, full auto, bolts hitting a dummy, the K.O. fall
import * as THREE from 'three';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis;
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { attachRailgun } = await import(process.cwd() + '/src/railgun.js');
const { initRifle } = await import(process.cwd() + '/src/riflepose.js');
const M = await import(process.cwd() + '/src/marine.js');
import { readFileSync } from 'node:fs';
const b = readFileSync('assets/npcs/Fire_Male_07/Fire_Male_07.fbx');
const fbx = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
const box = new THREE.Box3().setFromObject(fbx); fbx.scale.setScalar(1.85 / (box.max.y - box.min.y));
const scene = new THREE.Scene();
const rest = []; fbx.traverse((o) => { if (o.isBone) rest.push([o, o.quaternion.clone()]); });
const mkNpc = () => { const root = new THREE.Group(); root.add(fbx); scene.add(root); const npc = { model: fbx, root, type: { height: 1.85 }, actions: { idle: { timeScale: 1 }, walk: { timeScale: 1 }, run: { timeScale: 1 } }, mixer: { update() { rest.forEach(([o, q]) => o.quaternion.copy(q)); } } }; attachRailgun(npc); initRifle(npc); return npc; };
const hits = [];
const dummy = { root: { visible: true }, dead: false, onMoon: true, pos: new THREE.Vector3(0, 0, 12), char: { id: 'xeno', height: 2 } };
const squad = { scene, robots: [dummy], list: [], audio: null, getCollider: () => null, xlight: new THREE.PointLight(), onBoltHit: (t) => hits.push(t),
  humans: { templates: { spacer_m: 1 }, npcs: [], spawn: () => mkNpc(), play(n, k) { n.current = k; } }, damage() {} };
const v = M.spawnMarine(squad, { id: 'marine', hp: 100 }, new THREE.Vector3(0, 0, 0));
squad.list.push(v);
v.fireHeld = true; v.aimFn = () => dummy.pos.clone().add(new THREE.Vector3(0, 1.1, 0));
let shots = 0; const count = () => squad.bolts.length + hits.length;
for (let i = 0; i < 90; i++) { M.animateMarine(squad, v, 1 / 60); M.updateBolts(squad, 1 / 60); }
console.log('stance', v.npc.rifle.stance, 'aim blend', v.npc.rifle.aim.toFixed(2), '| bolts in flight', squad.bolts.length, '| hits on the dummy', hits.length, '| sparks alive', squad._sparkSys?.live ?? 0, '| bolt pool', (squad._boltPool || []).length);
const fired = Math.round((v.t - 0) * 0); 
v.fireHeld = false; for (let i = 0; i < 60; i++) { M.animateMarine(squad, v, 1 / 60); M.updateBolts(squad, 1 / 60); }
console.log('after releasing F + 1 s: stance', v.npc.rifle.stance, '| bolts left', squad.bolts.length, '| total hits', hits.length);
{ // crouch
  const P = (n) => { v.root.updateMatrixWorld(true); return new THREE.Vector3().setFromMatrixPosition(fbx.getObjectByName(n).matrixWorld); };
  for (let i = 0; i < 5; i++) M.animateMarine(squad, v, 1 / 60);
  const f0 = P('Bip01_L_Foot'), h0 = P('Bip01_Pelvis'), k0 = P('Bip01_L_Calf');
  v.crouch = true; for (let i = 0; i < 60; i++) M.animateMarine(squad, v, 1 / 60);
  const f1 = P('Bip01_L_Foot'), h1 = P('Bip01_Pelvis'), k1 = P('Bip01_L_Calf');
  console.log('crouch: hips', h0.y.toFixed(2), '->', h1.y.toFixed(2), 'm | left foot moved', (f0.distanceTo(f1) * 100).toFixed(1), 'cm | knee forward by', ((k1.z - k0.z) * 100).toFixed(0), 'cm | hitbox height', v.char.height.toFixed(2), 'm | rifle aim still', v.npc.rifle.stance);
  v.crouch = false; for (let i = 0; i < 60; i++) M.animateMarine(squad, v, 1 / 60);
  console.log('stand up: hips back to', P('Bip01_Pelvis').y.toFixed(2), 'm');
}
M.marineDown(v, squad); v.dead = true;
const head = () => { v.root.updateMatrixWorld(true); return new THREE.Vector3().setFromMatrixPosition(fbx.getObjectByName('Bip01_Head').matrixWorld); };
for (const t of [0.3, 0.6, 1.0, 3.0]) {
  while (v._tt === undefined || v._tt < t) { v._tt = (v._tt || 0) + 1 / 60; M.animateMarine(squad, v, 1 / 60); }
  const g = v.npc.gun.position;
  console.log(`K.O. +${t}s: head at ${head().y.toFixed(2)} m, topple ${(v.fall.ang * 57.3).toFixed(0)} deg (bounces ${v.fall.bounces}, settled ${v.fall.settled}), rifle at height ${g.y.toFixed(2)} m, ${Math.hypot(g.x - v.pos.x, g.z - v.pos.z).toFixed(1)} m from him (resting ${v.gunFall.rest})`);
}
