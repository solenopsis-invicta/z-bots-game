// Rig the new EDF trooper (a static Sketchfab GLB: "Sci-Fi Soldier / Futuristic Combat Trooper", ART_LOLL, CC BY 4.0)
// onto the Rocketbox skeleton the game's human clips are made for (Fire_Male_07's), offline:
//   1. both models normalised the way the game does it (1.85 m, feet on the floor, facing +z);
//   2. the skeleton's arms lowered from its T-pose to the trooper's A-pose (so arm meets arm);
//   3. every trooper vertex takes the blended skin weights of the nearest points on the posed Rocketbox body
//      (finger bones fold into the hand: the gloves are rigid; face bones into the head: the helmet is rigid).
// Writes assets/npcs/edf_trooper/skin.json: the trooper's placement, the bind pose, and per-mesh weights. The
// model itself ships untouched (src/npcs.js binds it at load).
//   node tools/spacesoldier/rig_new.mjs [<trooper.glb>]
import * as THREE from 'three';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis;
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');

const GLB = process.argv[2] || 'assets/npcs/edf_trooper/trooper.glb', FBX = 'assets/npcs/Fire_Male_07/Fire_Male_07.fbx', OUT = 'assets/npcs/edf_trooper/skin.json';
const H = 1.85;
// ---- the skeleton (and the body that carries its weights), normalised like src/npcs.js
const fb = readFileSync(FBX);
const fbx = new FBXLoader().parse(fb.buffer.slice(fb.byteOffset, fb.byteOffset + fb.byteLength), '');
let box = new THREE.Box3().setFromObject(fbx); fbx.scale.setScalar(H / (box.max.y - box.min.y)); fbx.updateMatrixWorld(true);
box = new THREE.Box3().setFromObject(fbx); fbx.position.y -= box.min.y; fbx.updateMatrixWorld(true);
let sm = null; fbx.traverse((o) => { if (o.isSkinnedMesh) sm = o; });
const bones = sm.skeleton.bones, bone = (n) => bones.find((b) => b.name === n);
const restQ = bones.map((b) => b.quaternion.clone());
// ---- the trooper, normalised: 1.85 m, feet at 0, centred
const gb = readFileSync(GLB);
const loader = new GLTFLoader();
loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: () => { const t = new THREE.Texture(); t.image = { width: 4, height: 4 }; return Promise.resolve(t); } }));   // (no images in Node)
loader.register(() => ({ name: 'stubtex', loadTexture: () => { const t = new THREE.Texture(); t.image = { width: 4, height: 4 }; return Promise.resolve(t); } }));
const gltf = await loader.parseAsync(gb.buffer.slice(gb.byteOffset, gb.byteOffset + gb.byteLength), '');
const tr = gltf.scene; tr.updateMatrixWorld(true);
const tb = new THREE.Box3().setFromObject(tr), k = H / (tb.max.y - tb.min.y);
const meshes = []; tr.traverse((o) => { if (o.isMesh) meshes.push(o); });
const TP = meshes.map((o) => { const pa = o.geometry.attributes.position, v = new THREE.Vector3(), out = [];
  for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); out.push(v.clone()); } return out; });
// body-to-body: line the chests up (centre of the slab 1.2-1.45 m) and put the feet on the floor
const raw = (i, v) => v.fromBufferAttribute(sm.geometry.attributes.position, i);
const RB = []; const pose = () => { fbx.updateMatrixWorld(true); RB.length = 0; const v = new THREE.Vector3();
  for (let i = 0; i < sm.geometry.attributes.position.count; i++) { raw(i, v); sm.applyBoneTransform(i, v); RB.push(v.clone().applyMatrix4(sm.matrixWorld)); } };
pose();
const chest = (pts, f = (p) => p) => { const sel = pts.map(f).filter((p) => p.y > 1.2 && p.y < 1.45 && Math.abs(p.x) < 0.2); return sel.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(sel.length || 1); };
const place = (p) => new THREE.Vector3(p.x * k, (p.y - tb.min.y) * k, p.z * k);
const c0 = chest(RB), c1 = chest(TP.flat(), place);
const off = new THREE.Vector3(c0.x - c1.x, -tb.min.y * k, c0.z - c1.z);
const T = TP.map((list) => list.map((p) => new THREE.Vector3(p.x * k + off.x, p.y * k + off.y, p.z * k + off.z)));
console.log('trooper scale', k.toFixed(4), 'offset', off.toArray().map((v) => v.toFixed(3)).join(','), '| chest centres', c0.toArray().map((v) => v.toFixed(2)).join(','));
// ---- the arms: from T-pose down to the trooper's angle (shoulder -> furthest point of the arm)
for (const side of ['L', 'R']) {
  const ua = bone(`Bip01_${side}_UpperArm`), hand = bone(`Bip01_${side}_Hand`);
  fbx.updateMatrixWorld(true); pose();
  const S = new THREE.Vector3().setFromMatrixPosition(ua.matrixWorld), sgn = Math.sign(S.x);
  const tipOf = (pts) => pts.reduce((a, p) => (p.x * sgn > a.x * sgn ? p : a), new THREE.Vector3());
  const rbTip = tipOf(RB), trTip = tipOf(T.flat());
  const q = new THREE.Quaternion().setFromUnitVectors(rbTip.clone().sub(S).normalize(), trTip.clone().sub(S).normalize());
  const pq = ua.parent.getWorldQuaternion(new THREE.Quaternion()), bq = ua.getWorldQuaternion(new THREE.Quaternion());
  ua.quaternion.copy(pq.invert().multiply(q).multiply(bq));
  fbx.updateMatrixWorld(true);
  console.log(`arm ${side}: lowered ${THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(q.w)))).toFixed(0)} deg; hand now at`, new THREE.Vector3().setFromMatrixPosition(hand.matrixWorld).toArray().map((v) => v.toFixed(2)).join(','), '| trooper fingertip', trTip.toArray().map((v) => v.toFixed(2)).join(','));
}
pose();
// ---- weights: each trooper vertex takes the blended weights of its nearest Rocketbox vertices
const fold = (bi) => {                       // fingers -> hand, face bones -> head
  let b = bones[bi];
  while (b && /Finger|Eye|Cheek|Brow|brow|Jaw|Lip|lip|Mouth|Tongue|Nose|Caninus|Masseter/.test(b.name) && b.parent?.isBone) b = b.parent;
  return bones.indexOf(b);
};
const si = sm.geometry.attributes.skinIndex, sw = sm.geometry.attributes.skinWeight;
const CELL = 0.04, grid = new Map(), key = (x, y, z) => `${x},${y},${z}`;
RB.forEach((p, i) => { const kk = key(Math.floor(p.x / CELL), Math.floor(p.y / CELL), Math.floor(p.z / CELL)); (grid.get(kk) || grid.set(kk, []).get(kk)).push(i); });
function nearest(p, n = 6) {
  const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL), cz = Math.floor(p.z / CELL);
  for (let r = 1; r < 40; r++) {
    const found = [];
    for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) for (let z = cz - r; z <= cz + r; z++) for (const i of grid.get(key(x, y, z)) || []) found.push([RB[i].distanceToSquared(p), i]);
    if (found.length >= n) return found.sort((a, b) => a[0] - b[0]).slice(0, n);
  }
  return [];
}
// which part is which (by material): hard parts move as rigid pieces; cloth gets smoothed weights
const KIND = { TECI_helmet: 'hard', gear: 'hard', jumpjet: 'hard', material: 'cloth', torso: 'cloth', pants: 'cloth' };
const HEAD = bones.indexOf(bone('Bip01_Head')), NECK = bones.indexOf(bone('Bip01_Neck'));
const out = { note: 'EDF trooper skin: Sketchfab "Sci-Fi Soldier / Futuristic Combat Trooper" by ART_LOLL (CC BY 4.0), weights transferred from the Rocketbox skeleton by tools/spacesoldier/rig_new.mjs',
  k, off: off.toArray(), bones: bones.map((b) => b.name), pose: bones.map((b) => b.quaternion.toArray().map((x) => +x.toFixed(6))), meshes: {} };
let farthest = 0;
meshes.forEach((o, mi) => {
  const n = T[mi].length, kind = KIND[o.material.name] || 'cloth', helmet = o.material.name === 'TECI_helmet';
  // 1. transfer: a sparse weight map per vertex
  const Wm = T[mi].map((p) => {
    const near = nearest(p); const acc = new Map();
    farthest = Math.max(farthest, Math.sqrt(near[0]?.[0] ?? 0));
    for (const [d2, j] of near) {
      const wv = 1 / (Math.sqrt(d2) + 0.01) ** 2;
      for (let c = 0; c < 4; c++) {
        const bw = sw.getComponent(j, c); if (bw <= 0) continue;
        let b = fold(si.getComponent(j, c));
        if (b === HEAD && !helmet) b = NECK;            // only the helmet rides the head
        acc.set(b, (acc.get(b) || 0) + bw * wv);
      }
    }
    return acc;
  });
  // connectivity (welded by position: UV seams split vertices)
  const pa = o.geometry.attributes.position, ix = o.geometry.index, weld = new Map(), W = new Int32Array(n);
  for (let i = 0; i < n; i++) { const kk = `${pa.getX(i).toFixed(5)},${pa.getY(i).toFixed(5)},${pa.getZ(i).toFixed(5)}`; if (!weld.has(kk)) weld.set(kk, weld.size); W[i] = weld.get(kk); }
  const nbr = Array.from({ length: weld.size }, () => new Set());
  const tri = ix ? ix.count : n, at = (t) => (ix ? ix.getX(t) : t);
  for (let t = 0; t < tri; t += 3) { const a = W[at(t)], b = W[at(t + 1)], c = W[at(t + 2)]; nbr[a].add(b).add(c); nbr[b].add(a).add(c); nbr[c].add(a).add(b); }
  // per welded point: the average of its copies
  let P = Array.from({ length: weld.size }, () => new Map());
  Wm.forEach((m, i) => { for (const [b, x] of m) P[W[i]].set(b, (P[W[i]].get(b) || 0) + x); });
  const norm = (m) => { const t = [...m.values()].reduce((s2, x) => s2 + x, 0) || 1; for (const [b, x] of m) m.set(b, x / t); return m; };
  P.forEach(norm);
  if (kind === 'hard') {
    // 2a. every separate piece moves as one: the piece's average weights
    const par = Int32Array.from({ length: weld.size }, (_, i) => i), find = (x) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
    nbr.forEach((ns, a) => { for (const b of ns) par[find(a)] = find(b); });
    const isl = new Map(); P.forEach((m, i) => { const r = find(i); const acc = isl.get(r) || new Map(); for (const [b, x] of m) acc.set(b, (acc.get(b) || 0) + x); isl.set(r, acc); });
    for (const m of isl.values()) norm(m);
    P = P.map((_, i) => new Map(isl.get(find(i))));
  } else {
    // 2b. cloth: smooth the weights over the surface (a few passes of neighbour averaging)
    for (let pass = 0; pass < 6; pass++) {
      P = P.map((m, i) => { const acc = new Map(); for (const [b, x] of m) acc.set(b, x * 2);
        for (const j of nbr[i]) for (const [b, x] of P[j]) acc.set(b, (acc.get(b) || 0) + x);
        return norm(acc); });
    }
  }
  // 3. top four per vertex, 0..255
  const idx = new Array(n * 4).fill(0), w = new Array(n * 4).fill(0);
  for (let i = 0; i < n; i++) {
    const top = [...P[W[i]]].sort((a2, b2) => b2[1] - a2[1]).slice(0, 4), tot = top.reduce((s2, x) => s2 + x[1], 0) || 1;
    top.forEach(([b2, x], c) => { idx[i * 4 + c] = b2; w[i * 4 + c] = Math.round((x / tot) * 255); });
    w[i * 4] += 255 - (w[i * 4] + w[i * 4 + 1] + w[i * 4 + 2] + w[i * 4 + 3]);
  }
  out.meshes[o.name] = { verts: n, idx, w };
});
console.log('weights for', meshes.length, 'meshes,', T.flat().length, 'vertices; the furthest any trooper vertex sits from the old body:', (farthest * 100).toFixed(1), 'cm');
// keep the transferred pose (bind) separately; restore the skeleton's own rest for anyone else
bones.forEach((b, i) => b.quaternion.copy(restQ[i]));
mkdirSync('assets/npcs/edf_trooper', { recursive: true });
writeFileSync(OUT, JSON.stringify(out));
console.log('wrote', OUT, (JSON.stringify(out).length / 1024).toFixed(0), 'KB');
