// offline: bind the trooper (src/trooper.js) and deform him: rifle aimed (src/riflepose.js), crouched, a leg lifted.
// Reports how far mesh edges stretch (tearing / smearing would show as big ratios) and plots him.
import * as THREE from 'three';
import { readFileSync, writeFileSync } from 'node:fs';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis;
globalThis.Image ??= class { set src(v) { setTimeout(() => this.onload?.(), 0); } get height() { return 1; } };   // (three's WebP check, in Node)
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
const { bindTrooper } = await import(process.cwd() + '/src/trooper.js');
const { attachRailgun } = await import(process.cwd() + '/src/railgun.js');
const { initRifle, updateRifle, setStance } = await import(process.cwd() + '/src/riflepose.js');
const fb = readFileSync('assets/npcs/Fire_Male_07/Fire_Male_07.fbx');
const fbx = new FBXLoader().parse(fb.buffer.slice(fb.byteOffset, fb.byteOffset + fb.byteLength), '');
let box = new THREE.Box3().setFromObject(fbx); fbx.scale.setScalar(1.85 / (box.max.y - box.min.y)); fbx.updateMatrixWorld(true);
box = new THREE.Box3().setFromObject(fbx); fbx.position.y -= box.min.y; fbx.updateMatrixWorld(true);
const gb = readFileSync('assets/npcs/edf_trooper/trooper.glb');
const L = new GLTFLoader(); L.register(() => ({ name: 'EXT_texture_webp', loadTexture: () => Promise.resolve(Object.assign(new THREE.Texture(), { image: { width: 4, height: 4 } })) }));   // (stands in for the WebP plugin: no images in Node)
const g = await L.parseAsync(gb.buffer.slice(gb.byteOffset, gb.byteOffset + gb.byteLength), '');
const S = JSON.parse(readFileSync('assets/npcs/edf_trooper/skin.json', 'utf8'));
const scene = new THREE.Scene(), root = new THREE.Group(); root.add(fbx); scene.add(root);
const made = bindTrooper(fbx, g.scene, S);
console.log('bound', made.length, 'meshes:', made.map((m) => m.name).join(' '));
const rest = []; fbx.traverse((o) => { if (o.isBone) rest.push([o, o.quaternion.clone()]); });
const snap = () => { root.updateMatrixWorld(true); return made.map((m) => { const pa = m.geometry.attributes.position, out = new Float32Array(pa.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld); out.set([v.x, v.y, v.z], i * 3); } return out; }); };
const stretch = (A, B) => { let worst = 1, bad = 0, n = 0; const where = {};
  made.forEach((m, mi) => { const ix = m.geometry.index; const tri = ix ? ix.count : m.geometry.attributes.position.count;
    for (let t = 0; t < tri; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const i = ix ? ix.getX(t + a) : t + a, j = ix ? ix.getX(t + b) : t + b;
      const d0 = Math.hypot(A[mi][i * 3] - A[mi][j * 3], A[mi][i * 3 + 1] - A[mi][j * 3 + 1], A[mi][i * 3 + 2] - A[mi][j * 3 + 2]);
      const d1 = Math.hypot(B[mi][i * 3] - B[mi][j * 3], B[mi][i * 3 + 1] - B[mi][j * 3 + 1], B[mi][i * 3 + 2] - B[mi][j * 3 + 2]);
      if (d0 < 1e-4) continue; const r = Math.max(d1 / d0, d0 / Math.max(d1, 1e-6)); n++; worst = Math.max(worst, r);
      if (r > 2) { bad++; const W = S.meshes[m.name.slice(8)]; const bn = (v) => S.bones[W.idx[v * 4]].replace('Bip01_', ''); const key = m.name.slice(8) + ':' + [bn(i), bn(j)].sort().join('/'); where[key] = (where[key] || 0) + 1; }
    } });
  const top = Object.entries(where).sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k2, c]) => k2 + ' ' + c).join(', ');
  return `worst edge ${worst.toFixed(2)}x, edges stretched over 2x: ${bad} of ${n} (${(bad / n * 100).toFixed(2)}%) -- ${top}`; };
const base = snap();
const npc = { model: fbx, root, type: { height: 1.85 } };
attachRailgun(npc); initRifle(npc);
for (const st of ['ready', 'aim']) {
  setStance(npc, st);
  for (let i = 0; i < 30; i++) { rest.forEach(([o, q]) => o.quaternion.copy(q)); updateRifle(npc, 0.1); }
  console.log(`[${st}]`, stretch(base, snap()));
  if (st === 'aim') { const P = snap(); const rows = []; made.forEach((m, mi) => { for (let i = 0; i < P[mi].length; i += 9) rows.push(`${P[mi][i]} ${P[mi][i + 1]} ${P[mi][i + 2]}`); }); writeFileSync(process.argv[2] || '/dev/null', rows.join('\n')); }
}
// a knee up (walking stride)
rest.forEach(([o, q]) => o.quaternion.copy(q));
const th = fbx.getObjectByName('Bip01_L_Thigh'), ca = fbx.getObjectByName('Bip01_L_Calf');
th.rotateZ(-0.9); ca.rotateZ(1.2);
console.log('[stride]', stretch(base, snap()));
