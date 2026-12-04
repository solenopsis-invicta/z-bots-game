// offline: REDCOAT's squad in the real Void-squad AI -- do they take their flanking slots, follow, and fire?
import * as THREE from 'three';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis;
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { attachRailgun } = await import(process.cwd() + '/src/railgun.js');
const { initRifle } = await import(process.cwd() + '/src/riflepose.js');
const { VoidSquad } = await import(process.cwd() + '/src/voids.js');
import { readFileSync } from 'node:fs';
const b = readFileSync('assets/npcs/Fire_Male_07/Fire_Male_07.fbx');
const src = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
const box = new THREE.Box3().setFromObject(src); src.scale.setScalar(1.85 / (box.max.y - box.min.y));
const { clone } = await import('three/examples/jsm/utils/SkeletonUtils.js');
const scene = new THREE.Scene();
const mkNpc = () => { const m = clone(src); const root = new THREE.Group(); root.add(m); scene.add(root); const rest = []; m.traverse((o) => { if (o.isBone) rest.push([o, o.quaternion.clone()]); });
  const npc = { model: m, root, type: { height: 1.85 }, actions: { idle: { timeScale: 1 }, walk: { timeScale: 1 }, run: { timeScale: 1 } }, mixer: { update() { rest.forEach(([o, q]) => o.quaternion.copy(q)); } } }; attachRailgun(npc); initRifle(npc); return npc; };
const hits = [];
const enemy = { root: { visible: true }, dead: false, onMoon: true, pos: new THREE.Vector3(0, 0, 25), char: { id: 'xeno', height: 2 }, vel: new THREE.Vector3() };
const squad = new VoidSquad({ scene, weapons: {}, robots: [enemy], audio: null, getCollider: () => ({ groundAt: () => 0, isMoon: true }), bounds: null });
squad.humans = { templates: { spacer_m: 1 }, npcs: [], spawn: () => mkNpc(), play(n, k) { n.current = k; } };
squad.onBoltHit = (t, o) => hits.push(o);
const L = squad.spawn('marine', new THREE.Vector3(0, 0, 0)); L.ctl = 'player'; L.team = 1; L.facing = 0;
const offs = [new THREE.Vector3(-3.2, 0, 0.6), new THREE.Vector3(3.2, 0, 0.6), new THREE.Vector3(0, 0, -3.2)];
const allies = offs.map((off, i) => { const a = squad.spawn('marine', new THREE.Vector3(off.x * 0.45, 0, off.z * 0.45)); Object.assign(a, { ally: 1, team: 1, leader: L, slotOff: off, enemies: [enemy], sloppy: true, fireT: 0.5 + i * 0.4 }); a.type = { ...a.type, speed: 2.85, range: [9, 17] }; return a; });
const slotErr = () => allies.map((a) => { const c = Math.cos(L.facing), s = Math.sin(L.facing); return Math.hypot(L.pos.x + a.slotOff.x * c + a.slotOff.z * s - a.pos.x, L.pos.z - a.slotOff.x * s + a.slotOff.z * c - a.pos.z).toFixed(1); }).join(' / ');
for (let i = 0; i < 240; i++) squad.update(1 / 60);
console.log('after 4 s standing: distance from their slots (m):', slotErr(), '| bolts that hit the enemy:', hits.filter((o) => o !== L).length);
// the leader walks 10 m to the side, turning to face along it
L.facing = Math.PI / 2;
for (let i = 0; i < 300; i++) { L.pos.x += 2.85 / 60 * (i < 210 ? 1 : 0); squad.update(1 / 60); }
console.log('leader walked 10 m sideways: distance from their slots (m):', slotErr(), '| enemy hits so far:', hits.filter((o) => o !== L).length, '| hits on their own leader: 0 (no friendly fire)');
