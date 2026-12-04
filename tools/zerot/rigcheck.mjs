// offline rig check for Zerot (no browser): rigs the game model, prints the worst skin stretch per pose and
// writes part-label + posed renders (PPM).   node tools/zerot/rigcheck.mjs assets/enemies/zerot.glb <outdir>
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { rigZerot } from '../../src/zerot_rig.js';
await MeshoptDecoder.ready;
const [inp, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(inp);
const node = doc.getRoot().listNodes().find((n) => n.getMesh());
const prim = node.getMesh().listPrimitives()[0];
const geo = new THREE.BufferGeometry();
const toF = (acc) => { const n = acc.getCount(), s = acc.getElementSize(), a = new Float32Array(n * s), e = []; for (let i = 0; i < n; i++) { acc.getElement(i, e); for (let k = 0; k < s; k++) a[i * s + k] = e[k]; } return a; };
geo.setAttribute('position', new THREE.BufferAttribute(toF(prim.getAttribute('POSITION')), 3));
geo.setAttribute('uv', new THREE.BufferAttribute(toF(prim.getAttribute('TEXCOORD_0')), 2));
geo.setIndex(new THREE.BufferAttribute(new Uint32Array(prim.getIndices().getArray()), 1));
const img = prim.getMaterial().getBaseColorTexture().getImage();
writeFileSync(out + '/g_base.img', img);
execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
im=Image.open(sys.argv[1]).convert('RGBA'); open(sys.argv[2],'wb').write(im.tobytes()); print(im.size)`, out + '/g_base.img', out + '/g_base.rgba']);
const TW = 2048, D = readFileSync(out + '/g_base.rgba'); const W = Math.round(Math.sqrt(D.length / 4));
const map = { flipY: false };
const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial()); mesh.material.map = map;
mesh.matrix.fromArray(node.getWorldMatrix()); mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
const root = new THREE.Group(); root.add(mesh);
const t0 = Date.now();
const rig = rigZerot(root, { pixels: () => ({ w: W, h: W, d: D, flip: false }) });
let _cm; root.traverse((o) => { if (o.name === 'zerot_claw') _cm = o; }); console.log('claw mesh tris', _cm?.geometry.index.count / 3, 'free copy tris', rig.claw?.geometry.index.count / 3, 'centre', rig.claw?.center.toArray().map((x) => x.toFixed(3)).join(','));
console.log('joint radii', JSON.stringify(rig.jointR));
console.log('rigged in', Date.now() - t0, 'ms', rig.skeleton.bones.length, 'bones');
let sm; root.traverse((o) => { if (o.isSkinnedMesh) sm = o; });
const part = rig.parts[0], cnt = {}; for (const p of part) cnt[rig.partNames[p]] = (cnt[rig.partNames[p]] || 0) + 1; console.log(cnt);
const COL = [[200, 200, 200], [255, 220, 60], [60, 140, 255], [255, 80, 80], [80, 230, 120], [230, 90, 230]];
const pos = geo.attributes.position, I = geo.index.array, n = pos.count;
function render(name, view, colorFn) {
  root.updateMatrixWorld(true); sm.skeleton.update();
  const P = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i); sm.applyBoneTransform(i, v); v.applyMatrix4(sm.matrixWorld); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; }
  const S = 600, sc = S / 2.3, zb = new Float32Array(S * S).fill(-1e9), im = Buffer.alloc(S * S * 3, 18);
  const f = { front: (x, y, z) => [x, y, z], side: (x, y, z) => [z, y, -x], sideL: (x, y, z) => [-z, y, x], q: (x, y, z) => [x * 0.7 + z * 0.7, y, z * 0.7 - x * 0.7] }[view];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const A = f(P[a*3], P[a*3+1], P[a*3+2]), B = f(P[b*3], P[b*3+1], P[b*3+2]), C = f(P[c*3], P[c*3+1], P[c*3+2]);
    let nz = (B[0]-A[0])*(C[1]-A[1]) - (B[1]-A[1])*(C[0]-A[0]); const nl = Math.hypot((B[1]-A[1])*(C[2]-A[2])-(B[2]-A[2])*(C[1]-A[1]), (B[2]-A[2])*(C[0]-A[0])-(B[0]-A[0])*(C[2]-A[2]), nz) || 1;
    const sh = 0.35 + 0.65 * Math.abs(nz / nl), col = colorFn(a);
    // rasterise the triangle
    const xs = [A, B, C].map((p) => S / 2 + p[0] * sc), ys = [A, B, C].map((p) => S / 2 - (p[1] + 0.1) * sc);
    const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(S - 1, Math.ceil(Math.max(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(S - 1, Math.ceil(Math.max(...ys)));
    const den = (ys[1]-ys[2])*(xs[0]-xs[2]) + (xs[2]-xs[1])*(ys[0]-ys[2]); if (Math.abs(den) < 1e-9) continue;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const l1 = ((ys[1]-ys[2])*(x-xs[2]) + (xs[2]-xs[1])*(y-ys[2])) / den, l2 = ((ys[2]-ys[0])*(x-xs[2]) + (xs[0]-xs[2])*(y-ys[2])) / den, l3 = 1 - l1 - l2;
      if (l1 < -0.01 || l2 < -0.01 || l3 < -0.01) continue;
      const z = l1 * A[2] + l2 * B[2] + l3 * C[2], q = y * S + x;
      if (z > zb[q]) { zb[q] = z; im[q*3] = col[0]*sh; im[q*3+1] = col[1]*sh; im[q*3+2] = col[2]*sh; }
    }
  }
  writeFileSync(`${out}/${name}.ppm`, Buffer.concat([Buffer.from(`P6 ${S} ${S} 255\n`), im]));
}
const texCol = (i) => { const u = geo.attributes.uv.getX(i), w = geo.attributes.uv.getY(i); const X = Math.min(W-1, ((u - Math.floor(u)) * W) | 0), Y = Math.min(W-1, ((w - Math.floor(w)) * W) | 0), k = (Y * W + X) * 4; return [D[k], D[k+1], D[k+2]]; };
const hb = [rig.skeleton.bones.findIndex(b=>b.name==='handL'), rig.skeleton.bones.findIndex(b=>b.name==='handR')];
const partCol = (i) => (hb.includes(geo.attributes.skinIndex.getX(i)) && geo.attributes.skinWeight.getX(i) > 0.999) ? [255,255,255] : COL[part[i]];
render('L_front', 'front', partCol); render('L_side', 'side', partCol); render('L_sideL', 'sideL', partCol);
// poses: run the animation to a point in time
const REST = Float32Array.from(pos.array);
function stretch(name) {
  root.updateMatrixWorld(true); sm.skeleton.update();
  const Q = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i); sm.applyBoneTransform(i, v); Q[i*3]=v.x; Q[i*3+1]=v.y; Q[i*3+2]=v.z; }
  const bad = []; let worst = 0;
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = I[t+e], b = I[t+(e+1)%3];
    const r = Math.hypot(REST[a*3]-REST[b*3], REST[a*3+1]-REST[b*3+1], REST[a*3+2]-REST[b*3+2]) * mesh.scale.x, q = Math.hypot(Q[a*3]-Q[b*3], Q[a*3+1]-Q[b*3+1], Q[a*3+2]-Q[b*3+2]) * mesh.scale.x;
    const gr = q - r; if (gr > worst) worst = gr; if (gr > 0.03) bad.push([a, b, r, q, gr]);
  }
  const where = {}; for (const [a, b, , , gr] of bad) { const pa = [rig.partNames[part[a]], rig.partNames[part[b]]].sort().join('/'), ba = [sm.skeleton.bones[geo.attributes.skinIndex.getX(a)].name, sm.skeleton.bones[geo.attributes.skinIndex.getX(b)].name].sort().join('-'); const k = pa + ' ' + ba; where[k] = Math.max(where[k] || 0, +gr.toFixed(3)); }
  const top = Object.entries(where).sort((x, y) => y[1] - x[1]).slice(0, 5);
  console.log(name.padEnd(13), 'worst', worst.toFixed(3), 'n>3cm', bad.length, JSON.stringify(top));
}
const pose = (state, secs, name, view) => { rig.state = state; rig.update(0); for (let k = 0; k < secs * 60; k++) rig.update(1 / 60); stretch(name); render(name, view, texCol); };
pose('idle', 1, 'P_idle', 'q');
pose('slash', 0.45, 'P_slash_up', 'q'); pose('slash', 0.3, 'P_slash_down', 'q');
pose('claw', 0.53, 'P_claw', 'side');
pose('walk', 0.9, 'P_walk', 'side');
pose('fire', 1, 'P_fire', 'side');
pose('roar', 1, 'P_roar', 'front');
pose('death', 2.5, 'P_death', 'side');
// leftovers: vertices near the left fist / forearm that aren't on the arm
{
  rig.state = 'idle'; for (let k = 0; k < 120; k++) rig.update(1/60);
  const s = mesh.scale.x, stats = {};
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i)*s, y = pos.getY(i)*s, z = pos.getZ(i)*s;
    if (x < 0.3 || y > -0.3 || y < -0.75 || z < -0.2) continue;
    const pn = rig.partNames[part[i]], c = texCol(i), pt = c[0] > 165 && c[1] < 70 && c[2] < 90 ? 'red' : c[0] < 120 && c[2] > 105 ? 'violet' : 'other';
    const k = pn + ':' + pt; (stats[k] ||= { n: 0, mn: [9,9,9], mx: [-9,-9,-9] }); const st = stats[k]; st.n++; [x,y,z].forEach((q, j) => { st.mn[j] = Math.min(st.mn[j], q); st.mx[j] = Math.max(st.mx[j], q); });
  }
  for (const [k, st] of Object.entries(stats)) console.log(k.padEnd(18), st.n, st.mn.map(v=>v.toFixed(2)).join(','), '..', st.mx.map(v=>v.toFixed(2)).join(','));
}
// arms must be rigid: every arm vertex on exactly one bone
{
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, cnt = {};
  for (let i = 0; i < n; i++) {
    const pn = rig.partNames[part[i]]; if (!pn.startsWith('arm')) continue;
    const b = sm.skeleton.bones[si.getX(i)].name, rigid = sw.getX(i) > 0.999;
    const k = pn + ' ' + b + (rigid ? '' : ' (BLENDED)'); cnt[k] = (cnt[k] || 0) + 1;
  }
  console.log('arm weights', JSON.stringify(cnt));
}
{
  const { zerotJoint: JP } = await import('../../src/zerot_rig.js');
  const segD = (p, a, b) => { const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq())); return p.distanceTo(a.clone().addScaledVector(ab, t)); };
  const out = {}, v = new THREE.Vector3(), s = mesh.scale.x;
  for (let i = 0; i < n; i++) {
    const pn = rig.partNames[part[i]]; if (!pn.startsWith('arm')) continue;
    const sd = pn.slice(3); v.fromBufferAttribute(geo.attributes.position, i).multiplyScalar(s).add(mesh.position);
    const d = Math.min(segD(v, JP('shoulder' + sd), JP('elbow' + sd)), segD(v, JP('elbow' + sd), JP('hand' + sd)), segD(v, JP('hand' + sd), JP('tip' + sd)));
    const sk = geo.attributes.skinIndex.getX(i), hb = sm.skeleton.bones[sk].name.startsWith('hand'); if (d > 0.22 && !hb) { const k = `${pn} y${(Math.round(v.y * 10) / 10).toFixed(1)} x${(Math.round(v.x * 10) / 10).toFixed(1)}`; out[k] = (out[k] || 0) + 1; }
  }
  console.log('arm verts far from the arm:', JSON.stringify(out));
}
{
  const { zerotJoint: JP } = await import('../../src/zerot_rig.js');
  const segD = (p, a, b) => { const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq())); return p.distanceTo(a.clone().addScaledVector(ab, t)); };
  const v = new THREE.Vector3(), s = mesh.scale.x, hist = {};
  for (let i = 0; i < n; i++) {
    if (rig.partNames[part[i]] !== 'armR') continue;
    v.fromBufferAttribute(geo.attributes.position, i).multiplyScalar(s).add(mesh.position);
    if (v.x < -0.46 || v.x > -0.28 || v.y > 0.05 || v.y < -0.35) continue;
    const c = texCol(i), b = sm.skeleton.bones[geo.attributes.skinIndex.getX(i)].name;
    const k = `${b} z${(Math.round(v.z * 10) / 10).toFixed(1)} rgb${c.map((q) => Math.round(q / 40) * 40).join('/')} dTip${segD(v, JP('handR'), JP('tipR')).toFixed(1)} dFore${segD(v, JP('elbowR'), JP('handR')).toFixed(1)}`;
    hist[k] = (hist[k] || 0) + 1;
  }
  console.log(Object.entries(hist).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, c]) => c + ' ' + k).join('\n'));
}
