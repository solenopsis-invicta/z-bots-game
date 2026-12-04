// Zerot's rig: a skeleton fitted inside his (single, fused) mesh, smooth skin weights, and procedural
// animation. Zerot is a squat horned brute: a red sword in his left fist, a tan claw-blade wrapped
// round his right hand.
//   idle (heavy breathing, weight shifts, sword bobbing), walk / run (short, stomping, rolling stride),
//   slash (sword wind-up over the shoulder, chop down across the body), claw (right-hand lunge and stab),
//   fire (both weapons levelled at the target), roar, hit, death.
// Skinning: every vertex is first given a body part (head, torso, either arm, either leg) by distance
// ALONG THE SURFACE from that part's core, so where the mesh is fused (fist beside the boot, collar
// under the helmet) nothing gets dragged by the wrong limb; then the paint decides the weapons: red or
// tan on an arm is the sword / claw and moves rigidly with the hand.
//   const rig = rigZerot(modelRoot);   rig.state = 'walk';   rig.update(dt);
import * as THREE from 'three';
import { applyRig } from './rigcache.js';

/** a free-flying copy of the claw (rest pose, raw-model space, centred on its middle) from its triangles */
function freeClaw(g, clawI, V, N, material, mesh) {
  const used = new Map(), pos = [], nrm = [], uvs = [], idx = [], na = g.attributes.normal, ua = g.attributes.uv, nm = new THREE.Matrix3().getNormalMatrix(N), nv = new THREE.Vector3();
  const center = new THREE.Vector3(); let cn = 0;
  for (const i of clawI) {
    let j = used.get(i);
    if (j === undefined) {
      j = used.size; used.set(i, j);
      pos.push(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]); center.x += V[i * 3]; center.y += V[i * 3 + 1]; center.z += V[i * 3 + 2]; cn++;
      if (na) { nv.fromBufferAttribute(na, i).applyMatrix3(nm).normalize(); nrm.push(nv.x, nv.y, nv.z); }
      if (ua) uvs.push(ua.getX(i), ua.getY(i));
    }
    idx.push(j);
  }
  center.divideScalar(cn);
  for (let k = 0; k < pos.length; k += 3) { pos[k] -= center.x; pos[k + 1] -= center.y; pos[k + 2] -= center.z; }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (nrm.length) fg.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); else fg.computeVertexNormals();
  if (uvs.length) fg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  fg.setIndex(idx);
  return { geometry: fg, center, material, mesh };
}

// joints in Zerot's raw model space (height ±0.95, x+ is his left, z+ forward; the GLB's own node maps
// its packed vertices back to this space)
const J = {
  hips: [-0.03, -0.22, -0.27], spine: [-0.03, -0.05, -0.27], chest: [-0.03, 0.15, -0.28], neck: [-0.03, 0.31, -0.27],
  head: [-0.03, 0.4, -0.26], headTop: [-0.03, 0.85, -0.26],
  shoulderL: [0.45, 0.14, -0.29], elbowL: [0.55, -0.23, -0.31], handL: [0.46, -0.49, -0.01], tipL: [0.83, 0.58, 0.47],
  shoulderR: [-0.5, 0.14, -0.29], elbowR: [-0.64, -0.21, -0.17], handR: [-0.65, -0.07, 0.19], tipR: [-0.64, 0.12, 0.52],
  thighL: [0.27, -0.3, -0.25], kneeL: [0.27, -0.56, -0.22], footL: [0.26, -0.78, -0.28], toeL: [0.29, -0.93, 0.02],
  thighR: [-0.31, -0.3, -0.27], kneeR: [-0.34, -0.56, -0.23], footR: [-0.35, -0.78, -0.28], toeR: [-0.33, -0.93, 0.02],
};
const P = (k) => new THREE.Vector3(...J[k]);
/** his eyes (the laser muzzles), raw model space: in the sockets under the brows, a hair in front */
export const ZEROT_EYES = { L: [0.009, 0.493, -0.07], R: [-0.127, 0.493, -0.095] };
/** a joint in the rigged model's own (raw) space */
export const zerotJoint = (k) => P(k);

// bones: name, parent, joint (head of the bone), tail joint (for the skin weights)
const BONES = [
  ['hips', null, 'hips', 'spine'], ['spine', 'hips', 'spine', 'chest'], ['chest', 'spine', 'chest', 'neck'],
  ['neck', 'chest', 'neck', 'head'], ['head', 'neck', 'head', 'headTop'],
  ['shoulderL', 'chest', 'shoulderL', 'elbowL'], ['elbowL', 'shoulderL', 'elbowL', 'handL'], ['handL', 'elbowL', 'handL', 'tipL'],
  ['shoulderR', 'chest', 'shoulderR', 'elbowR'], ['elbowR', 'shoulderR', 'elbowR', 'handR'], ['handR', 'elbowR', 'handR', 'tipR'],
  ['thighL', 'hips', 'thighL', 'kneeL'], ['kneeL', 'thighL', 'kneeL', 'footL'], ['footL', 'kneeL', 'footL', 'toeL'],
  ['thighR', 'hips', 'thighR', 'kneeR'], ['kneeR', 'thighR', 'kneeR', 'footR'], ['footR', 'kneeR', 'footR', 'toeR'],
];
// body parts and the bones each may use
const PARTS = {
  torso: ['chest'],                          // one rigid piece (a machine's hull doesn't bend)
  head: ['head', 'neck'],
  armL: ['shoulderL', 'elbowL', 'handL'], armR: ['shoulderR', 'elbowR', 'handR'],
  legL: ['thighL', 'kneeL', 'footL'], legR: ['thighR', 'kneeR', 'footR'],
};
const PART_NAMES = Object.keys(PARTS);
// where a part hangs off its parent: vertices of the part close to this joint blend in the parent bone
const ROOT = { legL: ['thighL', 'chest'], legR: ['thighR', 'chest'], head: ['neck', 'chest'] };

function segDist(p, a, b) {
  const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq()));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

/** paint under a vertex: red (sword, fist, toes, trim), tan (claw), violet (forearms), body magenta */
export function zerotPaint(rgb) {
  if (!rgb) return null;
  const [r, g, b] = rgb;
  if (r > 165 && g < 70 && b < 90) return 'red';
  if (r > 100 && g > 75 && b < 125 && Math.abs(r - g) < 70) return 'tan';
  if (r < 120 && b > 105) return 'violet';
  return 'body';
}

/** certain places to start each body part from (part index into PART_NAMES, or -1): the rest of the
 *  surface goes to whichever part reaches it first along the mesh */
const LEG_X = { L: 0.27, R: -0.33 };
// the middle of the claw (when the paint can't be read to find it)
const CLAW_HUB = [-0.631, 0.066, 0.242];
const HAND_SPIN = 18;   // rad/s, the right hand's constant spin
// the shoulder cut: centre (x, z) of each shoulder ball, its radius, the disc height, and the elbow height below which it stops
// the elbow's cutting disc: through the elbow joint, square to the bend (halfway between upper arm and forearm)
const ELBOW_N = Object.fromEntries(['L', 'R'].map((sd) => [sd, P('elbow' + sd).sub(P('shoulder' + sd)).normalize().add(P('hand' + sd).sub(P('elbow' + sd)).normalize()).normalize()]));
const SHOULDER_BALL = { L: [0.49, -0.296], R: [-0.54, -0.288] }, SHOULDER_R = 0.23, SHOULDER_DISC_Y = 0.11, SHOULDER_INNER = 0.12, FOREARM_R = 0.22;
// the left fist hangs under the wrist, its pommel right beside the knee
const FIST_L = new THREE.Vector3(0.42, -0.6, -0.02);
function seedPart(v, paint) {
  const x = v.x, y = v.y, z = v.z, cx = x + 0.03, ax = Math.abs(cx);
  const weapon = paint === 'red' || paint === 'tan';
  const nearHand = (sd) => segDist(v, P('hand' + sd), P('tip' + sd)) < 0.1 || v.distanceTo(P('hand' + sd)) < 0.16 || (sd === 'L' && v.distanceTo(FIST_L) < 0.13);
  // the weapons and fists, and the violet forearms: arms
  if (weapon && (nearHand('L') || nearHand('R'))) return PART_NAMES.indexOf(cx > 0 ? 'armL' : 'armR');
  // the legs are magenta down to the red toe caps: red or tan beside them, above the toes, is fist / weapon
  if (weapon && ax > 0.28 && y > -0.8 && y < 0.3) return PART_NAMES.indexOf(cx > 0 ? 'armL' : 'armR');
  if (paint === 'violet' && ax > 0.35 && y < 0.05) return PART_NAMES.indexOf(cx > 0 ? 'armL' : 'armR');
  // the outside of the upper arms, under the shoulder plates
  if (ax > 0.58 && y < 0.08 && y > -0.3 && z < -0.1 && !weapon) return PART_NAMES.indexOf(cx > 0 ? 'armL' : 'armR');
  // helmet, face and horns
  if (y > 0.5 || (y > 0.37 && ax < 0.22)) return PART_NAMES.indexOf('head');
  // chest, belly, back, and the shoulder plates
  if ((ax < 0.25 && y > -0.25 && y < 0.3) || (y > 0.2 && y < 0.34 && ax < 0.5)) return PART_NAMES.indexOf('torso');
  // legs: the trousers and boots, well clear of the fists
  for (const sd of ['L', 'R']) {
    const dx = Math.abs(x - LEG_X[sd]);
    if (!weapon && paint !== 'violet' && y < -0.32 && y > -0.88 && dx < 0.15 && z < 0) return PART_NAMES.indexOf('leg' + sd);
    if (y < -0.85 && dx < 0.25 && z < 0.1) return PART_NAMES.indexOf('leg' + sd);
  }
  return -1;
}

/** do two touching parts stay joined (one continuous skin) at this spot? only at the real joints */
function joined(a, b, p, wa = 0, wb = 0) {
  // within an arm the pieces are upper arm (0), weapon (1), forearm (2): the forearm meets the weapon only
  // at the wrist; upper arm and forearm meet nowhere (a flat cut at the elbow, like a machine's joint)
  // (the right hand spins non-stop, so the claw is cut free all round: it turns in its socket)
  if (a === b) return wa === wb || (wa + wb === 3 && PART_NAMES[a] === 'armL' && p.distanceTo(P('handL')) < 0.13);
  const A = PART_NAMES[a], B = PART_NAMES[b];
  const other = A === 'torso' ? B : B === 'torso' ? A : null;
  if (!other) return false;                                          // arm-leg, leg-leg, arm-head ...
  if (other === 'head') return true;
  if (other.startsWith('arm')) return false;                         // the arms are separate armoured pieces under the plates
  return p.distanceTo(P('thigh' + other.slice(3))) < 0.3;
}

/** split the mesh between parts that aren't jointed: each triangle goes to its majority part and its
 *  corners on another part are swapped for copies. Returns the extended per-vertex arrays (or null). */
function cutParts(g, vPart, vWpn, V) {
  if (!g.index) return null;
  const n = vPart.length, I = g.index.array, newI = new Uint32Array(I.length), dup = new Map(), extra = [];
  const p = new THREE.Vector3();
  for (let t = 0; t < I.length; t += 3) {
    const c = [I[t], I[t + 1], I[t + 2]], pr = c.map((i) => vPart[i]);
    // the triangle's own piece: majority of (part, weapon)
    const pc = c.map((i, k) => pr[k] * 4 + vWpn[i]);
    let tc = pc[0]; if (pc[1] === pc[2] && pc[1] !== pc[0]) tc = pc[1];
    const tp = tc >> 2, triWpn = tc & 3;
    for (let k = 0; k < 3; k++) {
      const i = c[k];
      p.set(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]);
      if (pc[k] !== tc && !joined(pr[k], tp, p, vWpn[i], triWpn)) {
        const key = (i * 8 + tp) * 4 + triWpn;
        let j = dup.get(key); if (j === undefined) { j = n + extra.length; dup.set(key, j); extra.push([i, tp, triWpn]); }
        newI[t + k] = j;
      } else newI[t + k] = i;
    }
  }
  if (!extra.length) return null;
  const total = n + extra.length;
  for (const name of Object.keys(g.attributes)) {
    const at = g.attributes[name], sz = at.itemSize, arr = new Float32Array(total * sz);
    const get = (i, k) => (k === 0 ? at.getX(i) : k === 1 ? at.getY(i) : k === 2 ? at.getZ(i) : at.getW(i));
    for (let i = 0; i < n; i++) for (let k = 0; k < sz; k++) arr[i * sz + k] = get(i, k);
    extra.forEach(([i], e) => { for (let k = 0; k < sz; k++) arr[(n + e) * sz + k] = get(i, k); });
    g.setAttribute(name, new THREE.BufferAttribute(arr, sz, at.normalized && false));
  }
  g.setIndex(new THREE.BufferAttribute(newI, 1));
    // (for the rig cache: which original vertex each one now is a copy of)
    { const src = new Uint32Array(total); for (let i = 0; i < total; i++) src[i] = i < n ? i : extra[i - n][0]; g.userData.src = src; }
  const P2 = new Int8Array(total), W2 = new Uint8Array(total), V2 = new Float32Array(total * 3);
  P2.set(vPart); W2.set(vWpn); V2.set(V);
  extra.forEach(([i, tp, w], e) => {
    P2[n + e] = tp; W2[n + e] = w;
    V2.set(V.subarray(i * 3, i * 3 + 3), (n + e) * 3);
  });
  if (typeof console !== 'undefined') console.log('zerot rig: cut', extra.length, 'vertices between parts');
  return { vPart: P2, vWpn: W2, V: V2 };
}

/** pixels: optional (texture) -> { w, h, d: RGBA bytes, flip } -- for running outside a browser */
export function rigZerot(root, { pixels: pixelsOverride, cache } = {}) {
  // shipped rig (tools/rigbake.mjs): build the skinned model straight from it, no rigging now
  if (cache) {
    const r = applyRig(root, cache);
    if (r) {
      root.updateMatrixWorld(true);
      const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
      const body = r.meshes.find((m) => m.name !== 'zerot_claw'), claw = r.meshes.find((m) => m.name === 'zerot_claw');
      let clawOut = null;
      if (claw && claw.geometry.index.count) {
        const g = claw.geometry, N = rootInv.clone().multiply(claw.matrixWorld), pa = g.attributes.position, V = new Float32Array(pa.count * 3), v = new THREE.Vector3();
        for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(N); V[i * 3] = v.x; V[i * 3 + 1] = v.y; V[i * 3 + 2] = v.z; }
        clawOut = freeClaw(g, g.index.array, V, N, claw.material, claw);
      }
      const rig = animateZerot(root);
      rig.skeleton = r.skeleton; rig.claw = clawOut; rig.fromCache = true;
      rig.parts = r.groups[0]?.parts ? [r.groups[0].parts] : []; rig.partNames = PART_NAMES;   // (body parts, for the viewer)
      void body;
      return rig;
    }
  }
  root.updateMatrixWorld(true);
  // ---- bones
  const bones = {}, list = [];
  for (const [name, parent, j] of BONES) {
    const b = new THREE.Bone(); b.name = name;
    const world = P(j), pj = parent ? P(BONES.find((x) => x[0] === parent)[2]) : new THREE.Vector3();
    b.position.copy(parent ? world.clone().sub(pj) : world);
    (parent ? bones[parent] : root).add(b);
    bones[name] = b; list.push(b);
  }
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(list);
  const segs = BONES.map(([name, , j, tail], i) => ({ name, i, a: P(j), b: P(tail) }));
  const segOf = Object.fromEntries(segs.map((s) => [s.name, s]));
  const partDist = (v, part) => Math.min(...PARTS[part].map((n) => segDist(v, segOf[n].a, segOf[n].b)));

  const texCache = new Map();
  const pixels = (map) => {
    if (pixelsOverride) return pixelsOverride(map);
    if (!map?.image || typeof document === 'undefined') return null;
    if (texCache.has(map)) return texCache.get(map);
    let out = null;
    try {
      const im = map.image, w = im.width, h = im.height, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0);
      out = { w, h, d: cx.getImageData(0, 0, w, h).data, flip: map.flipY };
    } catch { out = null; }
    texCache.set(map, out); return out;
  };

  const meshes = [];
  root.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) meshes.push(o); });
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const parts = [];
  let clawOut = null;
  const jointR = {};
  for (const o of meshes) {
    const g = o.geometry, pa = g.attributes.position, uv = g.attributes.uv;
    let n = pa.count;
    const N = rootInv.clone().multiply(o.matrixWorld);
    let V = new Float32Array(n * 3); const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(N); V[i * 3] = v.x; V[i * 3 + 1] = v.y; V[i * 3 + 2] = v.z; }
    const px = pixels(o.material?.map);
    const paint = new Array(n);
    for (let i = 0; i < n; i++) {
      if (!px || !uv) { paint[i] = null; continue; }
      let u = uv.getX(i), w = uv.getY(i); u -= Math.floor(u); w -= Math.floor(w);
      const X = Math.min(px.w - 1, (u * px.w) | 0), Y = Math.min(px.h - 1, ((px.flip ? 1 - w : w) * px.h) | 0), k = (Y * px.w + X) * 4;
      paint[i] = zerotPaint([px.d[k], px.d[k + 1], px.d[k + 2]]);
    }
    // ---- body part of every vertex: multi-source shortest path along the surface from each part's core
    const key = new Map(), grp = new Int32Array(n); let G = 0;
    for (let i = 0; i < n; i++) { const k = `${Math.round(V[i * 3] * 2e4)},${Math.round(V[i * 3 + 1] * 2e4)},${Math.round(V[i * 3 + 2] * 2e4)}`; let gi = key.get(k); if (gi === undefined) { gi = G++; key.set(k, gi); } grp[i] = gi; }
    const GP = new Float32Array(G * 3), gPaint = new Array(G);
    for (let i = 0; i < n; i++) { const gi = grp[i]; GP[gi * 3] = V[i * 3]; GP[gi * 3 + 1] = V[i * 3 + 1]; GP[gi * 3 + 2] = V[i * 3 + 2]; if (!gPaint[gi] || paint[i] === 'red' || paint[i] === 'tan') gPaint[gi] = paint[i]; }
    const adj = Array.from({ length: G }, () => []);
    if (g.index) {
      const I = g.index.array;
      for (let t = 0; t < g.index.count; t += 3) { const a = grp[I[t]], b = grp[I[t + 1]], c = grp[I[t + 2]]; adj[a].push(b, c); adj[b].push(a, c); adj[c].push(a, b); }
    }
    const dist = new Float64Array(G).fill(Infinity), lab = new Int8Array(G).fill(-1), heap = [];
    const push = (d, gi) => { heap.push([d, gi]); let k = heap.length - 1; while (k) { const pk = (k - 1) >> 1; if (heap[pk][0] <= heap[k][0]) break; [heap[pk], heap[k]] = [heap[k], heap[pk]]; k = pk; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    const nearest = new Array(G);
    const pv = new THREE.Vector3();
    for (let gi = 0; gi < G; gi++) {
      pv.set(GP[gi * 3], GP[gi * 3 + 1], GP[gi * 3 + 2]);
      const ds = PART_NAMES.map((pn) => partDist(pv, pn));
      let best = 0; for (let k = 1; k < ds.length; k++) if (ds[k] < ds[best]) best = k;
      nearest[gi] = best;
      const sp = seedPart(pv, gPaint[gi]);
      if (sp >= 0) { dist[gi] = 0; lab[gi] = sp; push(0, gi); }
    }
    while (heap.length) {
      const [d, gi] = pop(); if (d > dist[gi]) continue;
      const ax = GP[gi * 3], ay = GP[gi * 3 + 1], az = GP[gi * 3 + 2];
      for (const nb of adj[gi]) {
        const nd = d + Math.hypot(GP[nb * 3] - ax, GP[nb * 3 + 1] - ay, GP[nb * 3 + 2] - az);
        if (nd < dist[nb]) { dist[nb] = nd; lab[nb] = lab[gi]; push(nd, nb); }
      }
    }
    // ---- islands: a small patch cut off from the rest of its part (fused contact surfaces, slivers)
    // joins whichever part surrounds it, or it's left floating when the limbs move apart
    const islands = (labels, minSize) => {
      for (let pass = 0; pass < 3; pass++) {
        const comp = new Int32Array(G).fill(-1), comps = [];
        for (let s0 = 0; s0 < G; s0++) {
          if (comp[s0] >= 0) continue;
          const id = comps.length, L = labels[s0], members = [s0]; comp[s0] = id;
          for (let q = 0; q < members.length; q++) for (const nb of adj[members[q]]) if (comp[nb] < 0 && labels[nb] === L) { comp[nb] = id; members.push(nb); }
          comps.push(members);
        }
        let moved = 0;
        for (const members of comps) {
          if (members.length >= minSize) continue;
          const L = labels[members[0]], votes = new Map();
          for (const m of members) for (const nb of adj[m]) if (labels[nb] !== L) votes.set(labels[nb], (votes.get(labels[nb]) || 0) + 1);
          if (!votes.size) continue;
          const to = [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0];
          for (const m of members) labels[m] = to;
          moved += members.length;
        }
        if (!moved) break;
      }
    };
    for (let gi = 0; gi < G; gi++) if (lab[gi] < 0) lab[gi] = nearest[gi];
    islands(lab, 400);
    // ---- the arms, sliced off at discs: an arm is ONLY what lies inside it, by shape, not by paint or by
    //   which way the surface happens to run:
    //   upper arm = inside a vertical cylinder round the shoulder ball, below the shoulder disc (just under
    //               the plate) and above the elbow disc;
    //   forearm   = within the forearm's thickness, past the elbow disc;
    //   weapon    = the sword / claw and the fist.
    // Anything else that had been taken for arm (the shading down his sides, the chest plate's edge)
    // goes back to the torso (or a leg), so the torso stays whole.
    const iT = PART_NAMES.indexOf('torso');
    for (let gi = 0; gi < G; gi++) {
      const L = lab[gi]; if (L < 0) continue;
      const pn = PART_NAMES[L]; if (pn !== 'torso' && !pn.startsWith('arm')) continue;
      pv.set(GP[gi * 3], GP[gi * 3 + 1], GP[gi * 3 + 2]);
      const sd = pn.startsWith('arm') ? pn.slice(3) : pv.x > -0.03 ? 'L' : 'R', b = SHOULDER_BALL[sd];
      const E = P('elbow' + sd), past = pv.clone().sub(E).dot(ELBOW_N[sd]);
      // (and outside the band where the arm's inner side was fused into his flank: that stays on the torso)
      const outward = sd === 'L' ? pv.x - (b[0] - SHOULDER_INNER) : (b[0] + SHOULDER_INNER) - pv.x;
      const upper = pv.y < SHOULDER_DISC_Y && Math.hypot(pv.x - b[0], pv.z - b[1]) < SHOULDER_R && past < 0.02 && outward > 0;
      const fore = past > -0.04 && segDist(pv, E, P('hand' + sd)) < FOREARM_R;
      const weapon = gPaint[gi] === 'red' || gPaint[gi] === 'tan' || segDist(pv, P('hand' + sd), P('tip' + sd)) < 0.3 || (sd === 'L' && pv.distanceTo(FIST_L) < 0.2);
      if (pn.startsWith('arm')) {
        if (upper || fore || weapon) continue;
        lab[gi] = pv.y < -0.3 && Math.abs(pv.x - LEG_X[sd]) < 0.2 ? PART_NAMES.indexOf('leg' + sd) : iT;
      } else if (upper) lab[gi] = PART_NAMES.indexOf('arm' + sd);
    }
    islands(lab, 120);
    // ---- within each arm: weapon (and fist) or arm, again by which reaches it first along the surface
    // (blade edges and trim aren't all painted red / tan, but they're joined to the weapon, not the sleeve)
    const isArm = (gi) => lab[gi] >= 0 && PART_NAMES[lab[gi]].startsWith('arm');
    const wd = new Float64Array(G).fill(Infinity), wl = new Int8Array(G);          // 1 weapon, 2 arm
    for (let gi = 0; gi < G; gi++) {
      if (!isArm(gi)) continue;
      const pt = gPaint[gi];
      if (pt === 'red' || pt === 'tan') { wd[gi] = 0; wl[gi] = 1; push(0, gi); }
      else if (pt === 'violet' || pt === 'body') { wd[gi] = 0; wl[gi] = 2; push(0, gi); }
    }
    // paint can be ambiguous on tiny slivers: only big, solid patches seed (a seed needs same-paint neighbours)
    for (let gi = 0; gi < G; gi++) if (wl[gi] && adj[gi].some((nb) => isArm(nb) && wl[nb] && wl[nb] !== wl[gi]) && adj[gi].filter((nb) => wl[nb] === wl[gi]).length < 2) { wd[gi] = Infinity; wl[gi] = 0; }
    heap.length = 0; for (let gi = 0; gi < G; gi++) if (wl[gi]) push(0, gi);
    while (heap.length) {
      const [d, gi] = pop(); if (d > wd[gi]) continue;
      const ax = GP[gi * 3], ay = GP[gi * 3 + 1], az = GP[gi * 3 + 2];
      for (const nb of adj[gi]) {
        if (!isArm(nb)) continue;
        const nd = d + Math.hypot(GP[nb * 3] - ax, GP[nb * 3 + 1] - ay, GP[nb * 3 + 2] - az);
        if (nd < wd[nb]) { wd[nb] = nd; wl[nb] = wl[gi]; push(nd, nb); }
      }
    }
    { const wlab = new Int8Array(G); for (let gi = 0; gi < G; gi++) wlab[gi] = isArm(gi) ? (wl[gi] || 2) : -1 - lab[gi]; islands(wlab, 150); for (let gi = 0; gi < G; gi++) if (isArm(gi)) wl[gi] = wlab[gi] > 0 ? wlab[gi] : 2; }
    // ---- per vertex: body part, and whether it's weapon (rigid in the hand)
    let vPart = new Int8Array(n), vWpn = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const gi = grp[i], li = lab[gi] >= 0 ? lab[gi] : nearest[gi], pt = gPaint[gi];
      vPart[i] = li;
      vWpn[i] = PART_NAMES[li].startsWith('arm') && (wl[gi] === 1 || ((pt === 'red' || pt === 'tan') && !wl[gi])) ? 1 : 0;
      // the rest of an arm: upper arm or forearm, by which side of the elbow's cutting disc it's on
      if (!vWpn[i] && PART_NAMES[li].startsWith('arm')) {
        const sd = PART_NAMES[li].slice(3);
        v.set(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]);
        if (v.sub(P('elbow' + sd)).dot(ELBOW_N[sd]) > 0) vWpn[i] = 2;
      }
    }
    // ---- the cuts: where two parts that aren't jointed together touch (fist against knee, forearm against
    // the belly, leg against leg) the surfaces are fused into one; split them there so neither drags the other
    const cut = cutParts(g, vPart, vWpn, V);
    if (cut) { ({ vPart, vWpn } = cut); n = vPart.length; V = cut.V; }
    // ---- weights
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), part = vPart;
    for (let i = 0; i < n; i++) {
      const pn = PART_NAMES[vPart[i]], side = pn.slice(3);
      v.set(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]);
      let cand = [];
      if (vWpn[i] === 1) cand = [[segOf['hand' + side].i, 1]];                                             // the weapon: rigid in the hand
      else if (pn.startsWith('arm')) cand = [[segOf[(vWpn[i] === 2 ? 'elbow' : 'shoulder') + side].i, 1]];  // arms: rigid pieces, like a machine
      else {
        const allowed = [...PARTS[pn]];
        const rt = ROOT[pn];
        if (rt && v.distanceTo(P(rt[0])) < 0.2) allowed.push(rt[1]);                                      // blend into the parent near the joint
        for (const nm of allowed) cand.push([segOf[nm].i, 1 / Math.pow(segDist(v, segOf[nm].a, segOf[nm].b) + 0.04, 4)]);
      }
      cand.sort((a, b) => b[1] - a[1]);
      let tot = 0; for (let k = 0; k < 4 && k < cand.length; k++) tot += cand[k][1];
      for (let k = 0; k < 4; k++) { const c = cand[k]; si[i * 4 + k] = c ? c[0] : 0; sw[i * 4 + k] = c ? c[1] / tot : 0; }
    }
    // how thick each arm is where it's cut (for the joint hardware): the spread of the arm's surface
    // around the elbow joint on the elbow's disc, and around the shoulder ball on the shoulder's disc
    for (const sd of ['L', 'R']) {
      const iA = PART_NAMES.indexOf('arm' + sd), E = P('elbow' + sd), nE = ELBOW_N[sd], b = SHOULDER_BALL[sd];
      const rE = [], rS = [];
      for (let i = 0; i < n; i++) {
        if (vPart[i] !== iA || vWpn[i] === 1) continue;
        v.set(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]);
        const d = v.clone().sub(E), h = d.dot(nE);
        if (Math.abs(h) < 0.03) rE.push(d.addScaledVector(nE, -h).length());
        if (Math.abs(v.y - SHOULDER_DISC_Y) < 0.04 && vWpn[i] === 0) rS.push(Math.hypot(v.x - b[0], v.z - b[1]));
      }
      const q = (L, f) => { if (L.length < 8) return null; L.sort((x, y) => x - y); return L[Math.floor(L.length * f)]; };
      jointR[sd] = { elbow: q(rE, 0.5), shoulder: q(rS, 0.85) };
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    parts.push(part);
    // the claw (the right hand's weapon) is a mesh of its own: it detaches and flies as the claw drone
    const armR = PART_NAMES.indexOf('armR'), I0 = g.index.array, bodyI = [], clawI = [];
    for (let t = 0; t < I0.length; t += 3) {
      const isC = vWpn[I0[t]] === 1 && vWpn[I0[t + 1]] === 1 && vWpn[I0[t + 2]] === 1 && vPart[I0[t]] === armR && vPart[I0[t + 1]] === armR && vPart[I0[t + 2]] === armR;
      (isC ? clawI : bodyI).push(I0[t], I0[t + 1], I0[t + 2]);
    }
    const cg = new THREE.BufferGeometry();
    for (const [k, at] of Object.entries(g.attributes)) cg.setAttribute(k, at);
    cg.setIndex(clawI); g.setIndex(bodyI);
    const meshesOut = [[g, o.name], [cg, 'zerot_claw']].map(([geo, name]) => {
      const sm = new THREE.SkinnedMesh(geo, o.material);
      sm.name = name; sm.castShadow = o.castShadow; sm.receiveShadow = o.receiveShadow; sm.renderOrder = o.renderOrder;
      sm.position.copy(o.position); sm.quaternion.copy(o.quaternion); sm.scale.copy(o.scale); sm.matrixAutoUpdate = o.matrixAutoUpdate; if (!o.matrixAutoUpdate) sm.matrix.copy(o.matrix);
      sm.frustumCulled = false;
      o.parent.add(sm);
      sm.updateMatrixWorld(true);
      sm.bind(skeleton, sm.matrixWorld);
      return sm;
    });
    o.parent.remove(o);
    // a free-flying copy of the claw (rest pose, raw-model space, centred on its middle)
    if (clawI.length && !clawOut) clawOut = freeClaw(g, clawI, V, N, o.material, meshesOut[1]);
  }
  // the right hand spins (a drill): about the forearm's axis, through the middle of the claw
  const hubC = clawOut?.center || new THREE.Vector3(...CLAW_HUB);
  bones.handR.userData.spinPivot = hubC.clone().sub(P('handR')).toArray();
  bones.handR.userData.spinAxis = P('handR').sub(P('elbowR')).normalize().toArray();
  const rig = animateZerot(root);
  rig.skeleton = skeleton;
  rig.claw = clawOut;
  rig.jointR = jointR;
  rig.parts = parts; rig.partNames = PART_NAMES;
  return rig;
}

export const ZEROT_STATES = ['idle', 'walk', 'run', 'slash', 'claw', 'fire', 'roar', 'death'];

/** the animation controller for a rigged Zerot -- the original or any copy (finds its bones by name, so
 *  copies made with SkeletonUtils.clone each get their own) */
export function animateZerot(root) {
  const bones = {}, list = [];
  for (const [name] of BONES) { const b = root.getObjectByName(name); if (!b || !b.isBone) return null; bones[name] = b; list.push(b); }
  const rest = {}; for (const b of list) rest[b.name] = { p: b.position.clone(), q: b.quaternion.clone() };
  const ud = bones.handR.userData;
  const spin = ud.spinAxis ? { axis: new THREE.Vector3(...ud.spinAxis).normalize(), pivot: new THREE.Vector3(...ud.spinPivot) } : null;
  const cur = {}, vel = {};
  for (const b of list) { cur[b.name] = new THREE.Vector3(); vel[b.name] = new THREE.Vector3(); }
  const hipOff = new THREE.Vector3(), hipVel = new THREE.Vector3();
  const ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const rig = {
    root, bones, state: 'idle', speed: 1, t: 0, phase: 0, hitT: -9, stT: 0, last: 'idle',
    /** joint activity for the servo sound (rad/s), like the robots' r.servo */
    servo: { arms: 0, legs: 0 },
    /** onStep(side 'L'|'R', intensity 0..1): a foot just planted (walk / run) */
    onStep: null,
    hit() { this.hitT = this.t; },
    /** 0..1 through the current attack swing (slash / claw), for the game to time the damage */
    swing: 0,
    update(dt) {
      dt = Math.min(dt, 1 / 20);
      this.t += dt * this.speed; const t = this.t, st = this.state;
      if (st !== this.last) { this.stT = 0; this.last = st; }
      this.stT += dt * this.speed; const sT = this.stT;
      const tgt = {}; for (const b of list) tgt[b.name] = new THREE.Vector3();
      const hip = new THREE.Vector3();
      const noise = (k, f) => Math.sin(t * f + k) * 0.6 + Math.sin(t * f * 2.3 + k * 1.7) * 0.4;
      let stiff = 11;
      this.swing = 0;
      if (st === 'idle' || st === 'roar') {
        // heavy, slow breathing: shoulders rise and the chest swells
        const br = Math.sin(t * 1.3);
        tgt.chest.x = -0.04 * br; tgt.spine.x = 0.02 * br; tgt.neck.x = 0.03 * br;
        const shift = Math.sin(t * 0.3);
        hip.x = 0.03 * shift; tgt.hips.z = -0.04 * shift; tgt.spine.z = 0.04 * shift; tgt.chest.z = 0.015 * shift;
        tgt.thighL.z = 0.04 * shift; tgt.thighR.z = 0.04 * shift;
        tgt.kneeL.x = 0.08 + 0.06 * Math.max(0, shift); tgt.kneeR.x = 0.08 + 0.06 * Math.max(0, -shift);
        tgt.thighL.x = -0.06; tgt.thighR.x = -0.06; tgt.footL.x = -0.02; tgt.footR.x = -0.02; hip.y = -0.01;
        // head turns slowly, glowering
        tgt.head.y = 0.3 * noise(1, 0.2); tgt.head.x = 0.06 * noise(2, 0.27) + 0.04; tgt.neck.y = 0.1 * noise(1, 0.2);
        // sword bobs, claw flexes
        tgt.shoulderL.x = 0.05 * noise(3, 0.35) + 0.03 * br; tgt.shoulderR.x = 0.04 * noise(4, 0.33) + 0.03 * br;
        tgt.shoulderL.z = 0.03 * br; tgt.shoulderR.z = -0.03 * br;
        tgt.handL.z = 0.06 * noise(5, 0.4); tgt.handR.x = 0.08 * noise(6, 0.45); tgt.elbowR.x = 0.04 * noise(7, 0.3);
        if (st === 'roar') {
          const k = Math.min(1, sT / 0.6) * (0.85 + 0.15 * Math.sin(t * 1.4));
          tgt.chest.x = -0.3 * k; tgt.neck.x = -0.25 * k; tgt.head.x = -0.4 * k; tgt.head.y = 0.08 * noise(1, 0.23);
          // weapons thrown wide and up
          tgt.shoulderL.z = 0.12 * k; tgt.shoulderR.z = -0.12 * k; tgt.shoulderL.x = -1.0 * k; tgt.shoulderR.x = -0.95 * k;
          tgt.elbowL.x = -0.3 * k; tgt.elbowR.x = -0.2 * k; tgt.handL.x = -0.3 * k;
          tgt.kneeL.x = 0.3 * k; tgt.kneeR.x = 0.3 * k; tgt.thighL.x = -0.2 * k; tgt.thighR.x = -0.2 * k; hip.y = -0.06 * k;
          tgt.thighL.z = 0.12 * k; tgt.thighR.z = -0.12 * k;
          tgt.head.z = 0.05 * Math.sin(t * 24) * k; tgt.chest.z = 0.02 * Math.sin(t * 24 + 1) * k;
        }
      } else if (st === 'walk' || st === 'run') {
        // short legs, big body: a rolling, stomping gait with the whole trunk rocking over each foot
        const run = st === 'run', f = run ? 1.75 : 1.1;
        this.phase += dt * this.speed * f * Math.PI * 2;
        const ph = this.phase, s = Math.sin(ph), c = Math.cos(ph), A = run ? 1.35 : 1;
        const leg = (side, p) => {
          const sw = Math.sin(p), sw2 = Math.sin(p + 0.9);
          tgt['thigh' + side].x = -0.45 * A * sw - (run ? 0.15 : 0.05);
          tgt['knee' + side].x = Math.max(0, sw2) * 1.0 * A + 0.15;
          tgt['foot' + side].x = -0.22 * A * Math.cos(p) * (sw < 0 ? 1 : 0.4) - 0.12 * Math.max(0, -sw2);
        };
        leg('L', ph); leg('R', ph + Math.PI);
        // footfalls: each foot plants as its thigh swings back through the vertical
        const prev = ph - dt * this.speed * f * Math.PI * 2;
        for (const [sd, o] of [['L', 0], ['R', Math.PI]]) if (Math.cos(prev + o) > 0 && Math.cos(ph + o) <= 0) this.onStep?.(sd, run ? 1 : 0.7);
        // the stomp: hips drop hard at each footfall and sway well over the standing leg
        hip.y = -0.045 * A * Math.pow(Math.abs(c), 3) - (run ? 0.07 : 0.025); hip.x = 0.05 * s;
        tgt.hips.y = 0.12 * A * s; tgt.hips.z = 0.09 * c;
        tgt.spine.z = -0.07 * c; tgt.chest.z = -0.04 * c;
        tgt.spine.y = -0.08 * A * s; tgt.chest.y = -0.12 * A * s; tgt.spine.x = run ? 0.26 : 0.08;
        // arms: weapons carried, swinging a little against the stride
        tgt.shoulderL.x = 0.22 * A * s; tgt.shoulderR.x = -0.2 * A * s;
        tgt.shoulderL.z = 0.08 + 0.04 * c; tgt.shoulderR.z = -0.08 + 0.04 * c;
        tgt.elbowL.x = -0.1 * A * Math.max(0, -s); tgt.elbowR.x = 0.12 * A * Math.max(0, s);
        if (run) { tgt.shoulderL.x -= 0.25; tgt.shoulderR.x -= 0.2; tgt.elbowR.x -= 0.15; }
        tgt.neck.y = 0.1 * A * s; tgt.head.y = 0.08 * A * s; tgt.head.x = run ? -0.2 : -0.04; tgt.neck.z = 0.05 * c;
      } else if (st === 'slash') {
        // sword: wind up over the left shoulder, chop down and across to the right, recover (loops)
        stiff = 22;
        const T = 1.25, u = (sT % T) / T;
        const up = ease(u / 0.38), down = ease((u - 0.45) / 0.14), back = ease((u - 0.72) / 0.28);
        const k = up * (1 - down);                 // raised
        const c = down * (1 - back);               // chopped through
        this.swing = u >= 0.45 && u < 0.62 ? (u - 0.45) / 0.17 : 0;
        tgt.shoulderL.x = -2.1 * k + 0.35 * c; tgt.shoulderL.z = 0.35 * k - 0.45 * c; tgt.shoulderL.y = -0.3 * k + 0.4 * c;
        tgt.elbowL.x = -0.9 * k - 0.1 * c; tgt.handL.x = -0.4 * k + 0.5 * c; tgt.handL.z = 0.2 * k - 0.3 * c;
        // the whole body turns into it: coil left, uncoil right
        tgt.spine.y = 0.25 * k - 0.4 * c; tgt.chest.y = 0.3 * k - 0.45 * c; tgt.chest.x = -0.12 * k + 0.22 * c; tgt.spine.x = 0.15 * c;
        tgt.hips.y = 0.1 * k - 0.2 * c; hip.y = -0.05 * (k + c);
        tgt.thighL.x = -0.3 * (k + c); tgt.kneeL.x = 0.4 * (k + c) + 0.1; tgt.thighR.x = 0.15 * (k + c); tgt.kneeR.x = 0.25 * (k + c) + 0.1;
        tgt.footL.x = -0.1 * (k + c);
        tgt.shoulderR.x = 0.2 * k - 0.15 * c; tgt.shoulderR.z = -0.25 * k; tgt.elbowR.x = 0.15 * k;    // claw arm pulled back for balance
        tgt.head.y = -0.15 * k + 0.25 * c; tgt.head.x = 0.1 * c;
      } else if (st === 'claw') {
        // right hand: draw back, lunge and drive the claw forward, twist it, pull it out (loops)
        stiff = 20;
        const T = 1.1, u = (sT % T) / T;
        const draw = ease(u / 0.3) * (1 - ease((u - 0.34) / 0.1)), lunge = ease((u - 0.34) / 0.12) * (1 - ease((u - 0.7) / 0.3));
        const twist = Math.max(0, Math.min(1, (u - 0.46) / 0.2)) * (1 - ease((u - 0.7) / 0.2));
        this.swing = u >= 0.36 && u < 0.52 ? (u - 0.36) / 0.16 : 0;
        tgt.shoulderR.x = 0.45 * draw - 0.85 * lunge; tgt.shoulderR.z = -0.2 * draw + 0.1 * lunge;
        tgt.elbowR.x = -0.5 * draw + 0.45 * lunge; tgt.handR.x = 0.2 * draw - 0.2 * lunge; tgt.handR.z = 0.6 * twist;
        tgt.spine.y = -0.25 * draw + 0.35 * lunge; tgt.chest.y = -0.3 * draw + 0.4 * lunge; tgt.spine.x = 0.25 * lunge; tgt.chest.x = 0.1 * lunge;
        hip.z = 0.06 * lunge; hip.y = -0.07 * lunge;
        tgt.thighR.x = -0.55 * lunge; tgt.kneeR.x = 0.6 * lunge + 0.1; tgt.footR.x = -0.1 * lunge;
        tgt.thighL.x = 0.25 * lunge; tgt.kneeL.x = 0.3 * lunge + 0.1;
        tgt.shoulderL.x = 0.25 * lunge; tgt.shoulderL.z = 0.2 * lunge;                        // sword arm swings back
        tgt.head.y = 0.15 * draw - 0.2 * lunge; tgt.head.x = 0.12 * lunge;
      } else if (st === 'fire') {
        // both weapons levelled forward at the target, braced low
        stiff = 16;
        const k = Math.min(1, sT / 0.4), rec = Math.max(0, Math.sin(t * 30)) * 0.05 * (sT > 0.45 ? 1 : 0);
        tgt.thighL.z = 0.18 * k; tgt.thighR.z = -0.18 * k; tgt.thighL.x = -0.3 * k; tgt.thighR.x = -0.25 * k;
        tgt.kneeL.x = 0.5 * k; tgt.kneeR.x = 0.45 * k; tgt.footL.x = -0.2 * k; tgt.footR.x = -0.2 * k;
        hip.y = -0.07 * k; tgt.spine.x = 0.1 * k - rec; tgt.chest.x = 0.05 * k - rec * 0.6;
        // the sword tilts down to point forward; the claw comes up
        tgt.shoulderL.x = -0.75 * k + rec; tgt.elbowL.x = -0.2 * k; tgt.handL.x = 0.65 * k;
        tgt.shoulderR.x = -0.35 * k + rec; tgt.elbowR.x = 0.15 * k; tgt.handR.x = 0.1 * k;
        tgt.head.x = 0.12 * k + rec * 0.5; tgt.head.y = 0.04 * Math.sin(t * 3);
      } else if (st === 'death') {
        stiff = 9;
        const a = ease(sT / 0.7), b = ease((sT - 0.6) / 0.8);
        // he topples backwards: knees give, sword flung wide, falls flat on his back
        tgt.thighL.x = -0.9 * a; tgt.thighR.x = -0.8 * a; tgt.kneeL.x = 1.6 * a; tgt.kneeR.x = 1.5 * a;
        tgt.footL.x = -0.5 * a; tgt.footR.x = -0.5 * a;
        hip.y = -0.45 * a - 0.2 * b; hip.z = -0.15 * b;
        tgt.hips.x = -0.9 * b; tgt.spine.x = -0.2 * a - 0.15 * b; tgt.chest.x = -0.15 * b;
        tgt.head.x = -0.35 * a; tgt.neck.x = -0.2 * a;
        tgt.shoulderL.z = 0.25 * a; tgt.shoulderR.z = -0.25 * a; tgt.shoulderL.x = -0.7 * b; tgt.shoulderR.x = -0.6 * b;
        tgt.elbowL.x = -0.3 * a; tgt.handL.z = 0.5 * a;
      }
      // ---- hit reaction on top: a jolt back that springs out
      const h = this.t - this.hitT;
      if (h < 0.9) {
        const j = Math.exp(-h * 6) * Math.sin(h * 18) * 0.5 + Math.exp(-h * 4) * 0.25;
        tgt.spine.x -= j * 0.55; tgt.chest.x -= j * 0.45; tgt.head.x -= j * 0.8; tgt.neck.y += j * 0.35;
        tgt.shoulderL.z += j * 0.45; tgt.shoulderR.z -= j * 0.45; hip.z -= j * 0.08;
      }
      // ---- springs (critically damped)
      const w = stiff;
      for (const b of list) {
        const x = cur[b.name], v = vel[b.name], g = tgt[b.name];
        v.addScaledVector(g.clone().sub(x), w * w * dt).multiplyScalar(Math.exp(-2 * w * dt)); x.addScaledVector(v, dt);
        b.quaternion.copy(rest[b.name].q).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x.x, x.y, x.z, 'YXZ')));
      }
      // the right hand never stops spinning: rotate about the claw's middle, along the forearm
      if (spin) {
        this.spinA = ((this.spinA || 0) + HAND_SPIN * dt * (st === 'death' ? Math.max(0, 1 - this.stT / 1.5) : 1)) % (Math.PI * 2);
        const h = bones.handR, qa = h.quaternion.clone().premultiply(rest.handR.q.clone().invert());   // the animated turn (rest is identity)
        const qs = new THREE.Quaternion().setFromAxisAngle(spin.axis, this.spinA);
        h.quaternion.copy(rest.handR.q).multiply(qa).multiply(qs);
        // keep the claw's middle where it was: shift the bone by what the spin moved it
        const c = spin.pivot.clone(), moved = c.clone().applyQuaternion(qs);
        h.position.copy(rest.handR.p).add(c.sub(moved).applyQuaternion(rest.handR.q.clone().multiply(qa)));
      }
      let armV = 0, legV = 0;
      for (const b of list) { const sp = vel[b.name].length(); if (/^(shoulder|elbow|hand)/.test(b.name)) armV += sp; else if (/^(thigh|knee|foot)/.test(b.name)) legV += sp; }
      const k = 1 - Math.exp(-14 * dt);
      this.servo.arms += (armV - this.servo.arms) * k; this.servo.legs += (legV - this.servo.legs) * k;
      hipVel.addScaledVector(hip.clone().sub(hipOff), w * w * dt).multiplyScalar(Math.exp(-2 * w * dt)); hipOff.addScaledVector(hipVel, dt);
      bones.hips.position.copy(rest.hips.p).add(hipOff);
    },
  };
  return rig;
}
