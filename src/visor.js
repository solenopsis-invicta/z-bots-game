// A silver scanner visor for a human NPC: a curved band of brushed metal across the eyes, wrapping round the
// face, with a red light slit along it and a bright scan spot sweeping side to side.
// Fitted at spawn from the character's own head: the vertices skinned to the head bone are measured in the
// head bone's frame (forward/up taken from the character root), the band is wrapped round the front of the
// face at eye level, then parented to the head bone so it rides every animation.
import * as THREE from 'three';

const EYE_UP = 0.078;        // eye level above the head bone (m, at 1.85 m; measured on Fire_Male_07 by
                             // tools/spacesoldier/headprobe.mjs: nose tip +6 cm, helmet brim from +10 cm)
const BAND_H = 0.036;        // band height (m): fits under the helmet brim
const BAND_T = 0.007;        // band thickness (m)
const ARC = 100;             // band wraps +-ARC degrees round from straight ahead
const SLIT_ARC = 72, SLIT_H = 0.0075;
const SWEEP_HZ = 0.55;       // full left-right-left scans per second

/** sweep a cross-section (pairs [out, up] in metres) along an elliptical arc. Returns a BufferGeometry
 *  whose uv.x runs 0..1 along the arc. frame: centre c, unit right r, forward f, up u (all Vector3). */
function sweep(c, r, f, u, a, b, deg, profile, segs = 48) {
  const pos = [], uv = [], idx = [], P = profile.length;
  for (let i = 0; i <= segs; i++) {
    const th = THREE.MathUtils.degToRad(-deg + (2 * deg * i) / segs);
    const s = Math.sin(th), co = Math.cos(th);
    const p = c.clone().addScaledVector(r, a * s).addScaledVector(f, b * co);
    // the outward normal of the ellipse at th
    const n = r.clone().multiplyScalar(s / a).addScaledVector(f, co / b).normalize();
    for (let k = 0; k < P; k++) {
      const [o, h] = profile[k];
      const q = p.clone().addScaledVector(n, o).addScaledVector(u, h);
      pos.push(q.x, q.y, q.z); uv.push(i / segs, k / (P - 1));
    }
  }
  for (let i = 0; i < segs; i++) for (let k = 0; k < P - 1; k++) {
    const A = i * P + k, B = A + 1, C = A + P, D = C + 1;
    idx.push(A, C, B, B, C, D);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** fit and attach the visor; returns the visor group (or null if no head bone) */
export function addVisor(npc, { scale = null } = {}) {
  const model = npc.model;
  npc.root.updateMatrixWorld(true);
  let head = null, meshes = [];
  model.traverse((o) => {
    if (o.isBone && !head && /head/i.test(o.name) && !/nub|end|top/i.test(o.name)) head = o;
    if (o.isSkinnedMesh) meshes.push(o);
  });
  if (!head) { console.warn('visor: no head bone'); return null; }
  const S = scale ?? (npc.type?.height ?? 1.85) / 1.85;

  // the head's frame, in head-bone space: up and forward from the character root
  const inv = head.matrixWorld.clone().invert();
  // the body's up/forward in the head bone's frame, taken from the REST pose (the bind matrices), not the pose he
  // happens to be in at spawn -- spawning mid look-around would otherwise wrap the band round the side of his head
  const sk = meshes.find((m) => m.skeleton.bones.includes(head));
  const restInv = sk ? sk.skeleton.boneInverses[sk.skeleton.bones.indexOf(head)] : inv;
  const restRot = new THREE.Matrix4().extractRotation(restInv);
  const toLocalDir = (v) => v.clone().applyMatrix4(restRot).normalize();
  const up = toLocalDir(new THREE.Vector3(0, 1, 0));
  let fwd = toLocalDir(new THREE.Vector3(0, 0, 1));
  fwd.addScaledVector(up, -fwd.dot(up)).normalize();
  const right = new THREE.Vector3().crossVectors(up, fwd).normalize();   // character's left; sign doesn't matter for a symmetric band
  // bone-space units per metre (the model is scaled to the character's height)
  const wScale = new THREE.Vector3().setFromMatrixScale(head.matrixWorld).x;
  const m = 1 / wScale;

  // the head's vertices (skinned mostly to the head bone), in head-bone space, current pose
  const pts = [];
  const v = new THREE.Vector3();
  for (const sm of meshes) {
    const hi = sm.skeleton.bones.indexOf(head); if (hi < 0) continue;
    const si = sm.geometry.attributes.skinIndex, sw = sm.geometry.attributes.skinWeight, n = si.count;
    for (let i = 0; i < n; i++) {
      let w = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === hi) w += sw.getComponent(i, k);
      if (w < 0.6) continue;
      // rest-pose position in the head's rest frame (the raw vertex -- NOT getVertexPosition, which on a
      // SkinnedMesh already applies the current pose -- -> bind space -> head bone): pose-independent
      v.fromBufferAttribute(sm.geometry.attributes.position, i).applyMatrix4(sm.bindMatrix).applyMatrix4(sm.skeleton.boneInverses[hi]);
      pts.push(v.clone());
    }
  }
  // the slab of the head at eye level: its centre, half-width and how far forward the face (mask) comes
  const eye = EYE_UP * S * m;
  const slab = pts.filter((p) => Math.abs(p.dot(up) - eye) < 0.015 * S * m);
  let cx = 0, cz = 0, a = 0.085 * S * m, b = 0.11 * S * m;
  if (slab.length > 20) {
    const xs = slab.map((p) => p.dot(right)), zs = slab.map((p) => p.dot(fwd));
    const xmin = Math.min(...xs), xmax = Math.max(...xs), zmin = Math.min(...zs), zmax = Math.max(...zs);
    cx = (xmin + xmax) / 2; cz = (zmin + zmax) / 2;
    a = (xmax - xmin) / 2; b = zmax - cz;
  } else console.warn('visor: head not measured, using defaults', pts.length);
  if (globalThis.VISOR_DEBUG) console.log("visor fit", { wScale, S, m, eye, a, b, cx, cz, slab: slab.length, up: up.toArray(), fwd: fwd.toArray(), sc: new THREE.Vector3().setFromMatrixScale(head.matrixWorld).toArray() });
  const gap = 0.006 * S * m;
  a += gap; b += gap;
  const centre = new THREE.Vector3().addScaledVector(right, cx).addScaledVector(fwd, cz).addScaledVector(up, eye);

  const vis = new THREE.Group(); vis.name = 'visor';
  // the band: brushed silver, chamfered edges
  const h = (BAND_H * S * m) / 2, t = BAND_T * S * m, ch = 0.003 * S * m;
  const band = sweep(centre, right, fwd, up, a, b, ARC, [[0, -h], [t - ch, -h], [t, -h + ch], [t, h - ch], [t - ch, h], [0, h], [0, -h]]);
  const silver = new THREE.MeshStandardMaterial({ color: 0xc9cdd3, metalness: 1, roughness: 0.28, side: THREE.DoubleSide });
  const bandMesh = new THREE.Mesh(band, silver); bandMesh.castShadow = true;
  vis.add(bandMesh);
  // the slit: a dark red channel with the scan spot running along it
  const sh = (SLIT_H * S * m) / 2, so = t + 0.0006 * S * m;
  const slit = sweep(centre, right, fwd, up, a, b, SLIT_ARC, [[so, -sh], [so, sh]]);
  const uTime = { value: 0 };
  const slitMat = new THREE.ShaderMaterial({
    uniforms: { uTime },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; varying vec2 vUv;
      void main() {
        float x = 0.5 - 0.5 * cos(uTime * ${(SWEEP_HZ * Math.PI * 2).toFixed(4)});   // eases at each end, like a servo
        float d = abs(vUv.x - x);
        float spot = exp(-d * d * 900.0) + 0.45 * exp(-d * d * 60.0);        // hot core + soft trail
        float edge = 1.0 - smoothstep(0.25, 0.5, abs(vUv.y - 0.5));          // brighter down the middle of the slit
        vec3 base = vec3(0.30, 0.0, 0.01);
        vec3 col = base + vec3(1.0, 0.10, 0.06) * spot * 2.2 * edge + vec3(1.0, 0.75, 0.7) * exp(-d * d * 4000.0) * edge;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide, toneMapped: false,
  });
  const slitMesh = new THREE.Mesh(slit, slitMat);
  slitMesh.renderOrder = 2;
  vis.add(slitMesh);
  // a small red light that rides the spot (no shadows: cheap)
  const glow = new THREE.PointLight(0xff1a1a, 0.5, 0.6 * S, 2);
  vis.add(glow);
  const t0 = performance.now();
  slitMesh.onBeforeRender = () => {
    const T = (performance.now() - t0) / 1000; uTime.value = T;
    const x = 0.5 - 0.5 * Math.cos(T * SWEEP_HZ * Math.PI * 2);
    const th = THREE.MathUtils.degToRad(-SLIT_ARC + 2 * SLIT_ARC * x);
    glow.position.copy(centre).addScaledVector(right, (a + t * 3) * Math.sin(th)).addScaledVector(fwd, (b + t * 3) * Math.cos(th));
  };
  slitMesh.frustumCulled = false; bandMesh.frustumCulled = false;
  head.add(vis);
  npc.visor = vis;
  return vis;
}
