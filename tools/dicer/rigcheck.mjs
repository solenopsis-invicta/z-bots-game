// offline rig check for Dicer (no browser): rigs the game model, counts each piece, renders the pieces in
// colour and a few poses (PPM).   node tools/dicer/rigcheck.mjs <outdir>
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { rigDicer, DICER_PARTS } from '../../src/dicer_rig.js';
await MeshoptDecoder.ready;
const out = process.argv[2], VARIANT = process.argv[3] || 'dicer';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(`assets/enemies/${VARIANT}.glb`);
const node = doc.getRoot().listNodes().find((n) => n.getMesh()), prim = node.getMesh().listPrimitives()[0];
const toF = (acc) => { const n = acc.getCount(), s = acc.getElementSize(), a = new Float32Array(n * s), e = []; for (let i = 0; i < n; i++) { acc.getElement(i, e); for (let k = 0; k < s; k++) a[i * s + k] = e[k]; } return a; };
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(toF(prim.getAttribute('POSITION')), 3));
geo.setAttribute('uv', new THREE.BufferAttribute(toF(prim.getAttribute('TEXCOORD_0')), 2));
geo.setIndex(new THREE.BufferAttribute(new Uint32Array(prim.getIndices().getArray()), 1));
writeFileSync(out + '/g.img', prim.getMaterial().getBaseColorTexture().getImage());
execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
im=Image.open(sys.argv[1]).convert('RGBA'); open(sys.argv[2],'wb').write(im.tobytes())`, out + '/g.img', out + '/g.rgba']);
const D = readFileSync(out + '/g.rgba'), W = Math.round(Math.sqrt(D.length / 4));
const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial()); mesh.material.map = { flipY: false };
mesh.matrix.fromArray(node.getWorldMatrix()); mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
const root = new THREE.Group(); root.add(mesh);
const rig = rigDicer(root, { pixels: () => ({ w: W, h: W, d: D, flip: false }), variant: VARIANT });
console.log('pieces', JSON.stringify(rig.counts));
let sm; root.traverse((o) => { if (o.isSkinnedMesh) sm = o; });
const part = sm.userData.parts, pos = geo.attributes.position, I = geo.index.array, n = pos.count;
const COL = { base: [120, 120, 130], waist: [220, 220, 220], head: [255, 220, 60], shoulderL: [60, 140, 255], elbowL: [80, 220, 255], sawL: [255, 255, 255], shoulderR: [255, 80, 80], elbowR: [255, 160, 60], sawR: [255, 255, 255] };
const texCol = (i) => { const u = geo.attributes.uv.getX(i), w = geo.attributes.uv.getY(i); const X = Math.min(W - 1, ((u - Math.floor(u)) * W) | 0), Y = Math.min(W - 1, ((w - Math.floor(w)) * W) | 0), k = (Y * W + X) * 4; return [D[k], D[k + 1], D[k + 2]]; };
function render(name, view, colorFn) {
  root.updateMatrixWorld(true); sm.skeleton.update();
  const Pp = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i); sm.applyBoneTransform(i, v); v.applyMatrix4(sm.matrixWorld); Pp[i * 3] = v.x; Pp[i * 3 + 1] = v.y; Pp[i * 3 + 2] = v.z; }
  const S = 600, sc = S / 2.3, zb = new Float32Array(S * S).fill(-1e9), im = Buffer.alloc(S * S * 3, 18);
  const f = { front: (x, y, z) => [x, y, z], side: (x, y, z) => [z, y, -x], q: (x, y, z) => [x * 0.8 + z * 0.6, y, z * 0.8 - x * 0.6], top: (x, y, z) => [x, -z, y] }[view];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const A = f(Pp[a*3], Pp[a*3+1], Pp[a*3+2]), B = f(Pp[b*3], Pp[b*3+1], Pp[b*3+2]), C = f(Pp[c*3], Pp[c*3+1], Pp[c*3+2]);
    const nz = (B[0]-A[0])*(C[1]-A[1]) - (B[1]-A[1])*(C[0]-A[0]);
    const nl = Math.hypot((B[1]-A[1])*(C[2]-A[2])-(B[2]-A[2])*(C[1]-A[1]), (B[2]-A[2])*(C[0]-A[0])-(B[0]-A[0])*(C[2]-A[2]), nz) || 1;
    const sh = 0.35 + 0.65 * Math.abs(nz / nl), col = colorFn(a);
    const xs = [A, B, C].map((p) => S / 2 + p[0] * sc), ys = [A, B, C].map((p) => S / 2 - (p[1] - 0.1) * sc);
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
const pc = (i) => COL[DICER_PARTS[part[i]]];
render('L_front', 'front', pc); render('L_side', 'side', pc); render('L_q', 'q', pc); render('L_top', 'top', pc);
const pose = (state, secs, name, view) => { rig.state = state; rig.update(0); for (let k = 0; k < secs * 60; k++) rig.update(1 / 60); render(name, view, texCol); };
pose('idle', 1, 'P_idle', 'q'); pose('saw', 0.55, 'P_saw', 'side'); pose('grind', 0.3, 'P_grind', 'q'); pose('whirl', 1.0, 'P_whirl', 'q');
pose('roar', 1, 'P_roar', 'front'); pose('death', 2.5, 'P_death', 'q'); pose('charge', 1, 'P_charge', 'side');
// torso/base surface that sits out where only arms should be (stays behind when the arms move)
{
  const v = new THREE.Vector3(), s = mesh.scale.x, hist = {};
  for (let i = 0; i < n; i++) {
    const pn = DICER_PARTS[part[i]]; if (pn !== 'base' && pn !== 'waist') continue;
    v.fromBufferAttribute(pos, i).multiplyScalar(s).add(mesh.position);
    if (v.x < 0.6 && v.x > -0.47) continue;
    const k = `${pn} x${v.x.toFixed(1)} y${v.y.toFixed(1)} z${v.z.toFixed(1)}`; hist[k] = (hist[k] || 0) + 1;
  }
  console.log('outliers', Object.entries(hist).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, c]) => c + ' ' + k).join(' | '));
}
// Attaxor's head flipped open on its hinge
rig.headOpen = 1; pose('idle', 0.5, 'P_headopen', 'side'); rig.headOpen = 0;
