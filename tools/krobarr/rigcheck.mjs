// offline rig check for Krobarr (no browser): rigs assets/enemies/krobarr.glb with src/krobarr_rig.js,
// prints the worst skin stretch per pose and writes posed renders (PPM).   node tools/krobarr/rigcheck.mjs <outdir>
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { rigKrobarr } from '../../src/krobarr_rig.js';
await MeshoptDecoder.ready;
const out = process.argv[2];
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read('assets/enemies/krobarr.glb');
const node = doc.getRoot().listNodes().find((n) => n.getMesh()), prim = node.getMesh().listPrimitives()[0];
const toF = (acc) => { const n = acc.getCount(), s = acc.getElementSize(), a = new Float32Array(n * s), e = []; for (let i = 0; i < n; i++) { acc.getElement(i, e); for (let k = 0; k < s; k++) a[i * s + k] = e[k]; } return a; };
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(toF(prim.getAttribute('POSITION')), 3));
geo.setAttribute('uv', new THREE.BufferAttribute(toF(prim.getAttribute('TEXCOORD_0')), 2));
geo.setIndex(new THREE.BufferAttribute(new Uint32Array(prim.getIndices().getArray()), 1));
writeFileSync(out + '/k.img', prim.getMaterial().getBaseColorTexture().getImage());
execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
im=Image.open(sys.argv[1]).convert('RGBA'); open(sys.argv[2],'wb').write(im.tobytes())`, out + '/k.img', out + '/k.rgba']);
const D = readFileSync(out + '/k.rgba'), W = Math.round(Math.sqrt(D.length / 4));
const map = { image: { width: W, height: W }, flipY: false };
// the rig reads paint through a canvas; in node, hand it the pixels
globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data: D }) }) }) };
const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial()); mesh.material.map = map;
mesh.matrix.fromArray(node.getWorldMatrix()); mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
const root = new THREE.Group(); root.add(mesh);
let cut = null; try { cut = JSON.parse(readFileSync('assets/enemies/krobarr_cut.json', 'utf8')); } catch { /* none */ }
const rig = rigKrobarr(root, { cut });
let sm; root.traverse((o) => { if (o.isSkinnedMesh) sm = o; });
const g2 = sm.geometry, pos = g2.attributes.position, I = g2.index.array, n = pos.count;
const REST = Float32Array.from({ length: n * 3 }, (_, i) => pos.getComponent(Math.floor(i / 3), i % 3));
const texCol = (i) => { const u = g2.attributes.uv.getX(i), w = g2.attributes.uv.getY(i); const X = Math.min(W - 1, ((u - Math.floor(u)) * W) | 0), Y = Math.min(W - 1, ((w - Math.floor(w)) * W) | 0), k = (Y * W + X) * 4; return [D[k], D[k + 1], D[k + 2]]; };
function posed() { root.updateMatrixWorld(true); sm.skeleton.update(); const Q = new Float32Array(n * 3), v = new THREE.Vector3(); for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i); sm.applyBoneTransform(i, v); Q[i*3] = v.x; Q[i*3+1] = v.y; Q[i*3+2] = v.z; } return Q; }
function stretch(name, Q) {
  let worst = 0, cnt = 0; const where = {};
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = I[t + e], b = I[t + (e + 1) % 3];
    const r = Math.hypot(REST[a*3]-REST[b*3], REST[a*3+1]-REST[b*3+1], REST[a*3+2]-REST[b*3+2]) * mesh.scale.x, q = Math.hypot(Q[a*3]-Q[b*3], Q[a*3+1]-Q[b*3+1], Q[a*3+2]-Q[b*3+2]) * mesh.scale.x;
    const gr = q - r; if (gr > worst) worst = gr;
    if (gr > 0.03) { cnt++; const k = [sm.skeleton.bones[g2.attributes.skinIndex.getX(a)].name, sm.skeleton.bones[g2.attributes.skinIndex.getX(b)].name].sort().join('-'); where[k] = Math.max(where[k] || 0, +gr.toFixed(3)); }
  }
  console.log(name.padEnd(8), 'worst', worst.toFixed(3), 'n>3cm', cnt, JSON.stringify(Object.entries(where).sort((x, y) => y[1] - x[1]).slice(0, 4)));
}
function render(name, Q, view) {
  const S = 600, sc = S / 2.3, zb = new Float32Array(S * S).fill(-1e9), im = Buffer.alloc(S * S * 3, 18), s = mesh.scale.x;
  const f = { front: (x, y, z) => [x, y, z], side: (x, y, z) => [z, y, -x], q: (x, y, z) => [x * 0.8 + z * 0.6, y, z * 0.8 - x * 0.6] }[view];
  for (let t = 0; t < I.length; t += 3) {
    const [A, B, C] = [I[t], I[t+1], I[t+2]].map((k) => f(Q[k*3]*s + mesh.position.x, Q[k*3+1]*s + mesh.position.y, Q[k*3+2]*s + mesh.position.z));
    const nz = (B[0]-A[0])*(C[1]-A[1]) - (B[1]-A[1])*(C[0]-A[0]), nl = Math.hypot((B[1]-A[1])*(C[2]-A[2])-(B[2]-A[2])*(C[1]-A[1]), (B[2]-A[2])*(C[0]-A[0])-(B[0]-A[0])*(C[2]-A[2]), nz) || 1;
    const sh = 0.35 + 0.65 * Math.abs(nz / nl), col = texCol(I[t]);
    const xs = [A, B, C].map((p) => S / 2 + p[0] * sc), ys = [A, B, C].map((p) => S / 2 - p[1] * sc);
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
for (const [st, secs, view] of [['idle', 1, 'q'], ['walk', 0.8, 'side'], ['run', 0.6, 'side'], ['fire', 1, 'q'], ['roar', 1.2, 'front'], ['death', 2.5, 'q']]) {
  rig.state = st; rig.update(0); for (let k = 0; k < secs * 60; k++) rig.update(1 / 60);
  const Q = posed(); stretch(st, Q); render('K_' + st, Q, view);
}
