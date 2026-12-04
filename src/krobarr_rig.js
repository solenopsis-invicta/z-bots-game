// Krobarr's rig: a skeleton fitted inside his (single, unsliced) mesh and smooth skin weights, so his
// body deforms like skin when the joints move, plus procedural, human-like animation:
//   idle (breathing, weight shifts, looking around), walk / run (heel-to-toe stride, knee flexion,
//   pelvis drop + sway, shoulders counter-rotating against the hips, opposite arm swing, head held
//   steady), fire (wide crouched stance, both cannons up, recoil), hit (a jolt that springs back),
//   death (knees buckle, falls forward), roar (chest out, head back, arms flared).
// Every joint eases toward its target with a critically damped spring, so state changes blend.
//   const rig = rigKrobarr(modelRoot);   rig.state = 'walk';   rig.update(dt);
import * as THREE from 'three';
import { applyRig } from './rigcache.js';

// joints in Krobarr's raw model space (the white AntiLunar production unit; height ±0.95, x+ is his left,
// z+ forward). tip = the front of each hand cannon.
const J = {
  hips: [0.0, -0.08, -0.13], spine: [0.0, 0.06, -0.12], chest: [0.0, 0.28, -0.1], neck: [-0.02, 0.47, -0.12], head: [-0.02, 0.55, -0.08], headTop: [-0.02, 0.95, -0.08],
  shoulderL: [0.42, 0.38, -0.15], elbowL: [0.56, 0.03, -0.18], handL: [0.57, -0.11, 0.1], tipL: [0.6, -0.3, 0.37],
  shoulderR: [-0.45, 0.38, -0.12], elbowR: [-0.57, 0.02, -0.17], handR: [-0.6, -0.08, 0.13], tipR: [-0.62, -0.15, 0.42],
  thighL: [0.2, -0.12, -0.08], kneeL: [0.25, -0.5, -0.04], footL: [0.21, -0.8, -0.1], toeL: [0.27, -0.94, 0.18],
  thighR: [-0.22, -0.12, -0.1], kneeR: [-0.31, -0.5, -0.08], footR: [-0.32, -0.8, -0.16], toeR: [-0.34, -0.94, 0.14],
};
// the joints are in the GLB's own raw space
const S = 1;
const P = (k) => new THREE.Vector3(...J[k]).multiplyScalar(S);
/** a joint in the rigged model's own (raw) space */
export const krobarrJoint = (k) => P(k);

// bones: name, parent, joint (head of the bone), tail joint (for the skin weights)
const BONES = [
  ['hips', null, 'hips', 'spine'], ['spine', 'hips', 'spine', 'chest'], ['chest', 'spine', 'chest', 'neck'],
  ['neck', 'chest', 'neck', 'head'], ['head', 'neck', 'head', 'headTop'],
  ['shoulderL', 'chest', 'shoulderL', 'elbowL'], ['elbowL', 'shoulderL', 'elbowL', 'handL'], ['handL', 'elbowL', 'handL', 'tipL'],
  ['shoulderR', 'chest', 'shoulderR', 'elbowR'], ['elbowR', 'shoulderR', 'elbowR', 'handR'], ['handR', 'elbowR', 'handR', 'tipR'],
  ['thighL', 'hips', 'thighL', 'kneeL'], ['kneeL', 'thighL', 'kneeL', 'footL'], ['footL', 'kneeL', 'footL', 'toeL'],
  ['thighR', 'hips', 'thighR', 'kneeR'], ['kneeR', 'thighR', 'kneeR', 'footR'], ['footR', 'kneeR', 'footR', 'toeR'],
];

function segDist(p, a, b) {
  const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq()));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

/** paint under a vertex: 'yellow' = the orange hand cannons (and knee / shin plates), 'purple' = the
 *  grey-violet suit (trousers, forearm cuffs, belt, straps), 'dark' = the white armour and the rest */
function paint(rgb) {
  if (!rgb) return null;
  const [r, g, b] = rgb;
  if (r > 170 && g > 80 && g < 200 && b < 110 && r - b > 90) return 'yellow';
  if (r < 150 && g < 140 && b < 160 && b >= r - 12 && Math.abs(r - g) < 35 && r > 45) return 'purple';
  return 'dark';
}
const TROUSER_EDGE = { L: 0.43, R: 0.43 };

/** which bones a vertex may use (keeps the helmet on the head, the arms off the legs, etc.) */
function allowed(p, label, rgb) {
  const y = p.y / S, x = p.x / S;
  // the orange plates on the front of the thighs reach past the knee: they're thigh armour, rigid on the thigh
  if (paint(rgb) === 'yellow' && y < -0.12 && y > -0.56 && Math.abs(x) < 0.43) return ['thigh' + (x > 0 ? 'L' : 'R')];
  if (y > 0.58) return ['head', 'neck'];
  if (y > 0.5) return ['neck', 'head', 'chest', 'shoulderL', 'shoulderR'];
  // the hand cannons hang down beside the thighs: out there, a vertex belongs to whichever is really
  // closer -- the forearm/cannon or the leg -- so the knees never follow the arms (and vice versa)
  if (Math.abs(x) > 0.42 && y > -0.5 && y < -0.05) {
    const sd = x > 0 ? 'L' : 'R';
    const ARM = ['elbow' + sd, 'hand' + sd], LEG = ['thigh' + sd, 'knee' + sd, 'foot' + sd];
    // paint + position settle it: the cannon is yellow; the trousers are purple/pink (the purple sleeve is
    // only up by the elbow, well outside the trousers); dark metal is forearm only out past the trousers
    const k = paint(rgb);
    if (k === 'yellow') return ARM;
    if (k === 'purple' || k === 'pink') return Math.abs(x) > TROUSER_EDGE[sd] ? ARM : LEG;   // cuffs out past the trousers
    if (k === 'dark') return Math.abs(x) > TROUSER_EDGE[sd] - 0.02 ? ARM : LEG;
    if (label === 'leg') return LEG;
    if (label === 'arm') return ARM;
    const dArm = Math.min(segDist(p, P('elbow' + sd), P('hand' + sd)), segDist(p, P('hand' + sd), P('tip' + sd)));
    const dLeg = Math.min(segDist(p, P('thigh' + sd), P('knee' + sd)), segDist(p, P('knee' + sd), P('foot' + sd)));
    return dArm < dLeg * 0.85 ? ['elbow' + sd, 'hand' + sd] : ['thigh' + sd, 'knee' + sd, 'foot' + sd];
  }
  if (x > 0.42 && y >= -0.05) return ['shoulderL', 'elbowL', 'handL', 'chest'];
  if (x < -0.42 && y >= -0.05) return ['shoulderR', 'elbowR', 'handR', 'chest'];
  if (y < -0.42) return Math.abs(x + 0.05) < 0.08 ? ['hips', 'thighL', 'thighR'] : x > -0.05 ? ['thighL', 'kneeL', 'footL'] : ['thighR', 'kneeR', 'footR'];
  return null;
}

/** cut: assets/enemies/krobarr_cut.json (tools/krobarr/armcut.py): the minimum cut between each arm and
 *  leg, i.e. which side of the smallest touching area every vertex beside the hips is on */
export function rigKrobarr(root, { cut, cache } = {}) {
  // shipped rig (tools/rigbake.mjs): build the skinned model straight from it, no rigging now
  if (cache) {
    const r = applyRig(root, cache);
    if (r) { const rig = animateKrobarr(root); rig.skeleton = r.skeleton; rig.fromCache = true; return rig; }
  }
  const cutMap = new Map();
  if (cut?.v) for (let i = 0; i < cut.v.length; i += 4) cutMap.set(`${cut.v[i]},${cut.v[i + 1]},${cut.v[i + 2]}`, cut.v[i + 3]);
  const cutQ = cut?.q || 1000;
  const cutSide = (p) => {
    const x = p.x * cutQ, y = p.y * cutQ, z = p.z * cutQ;
    const k = cutMap.get(`${Math.round(x)},${Math.round(y)},${Math.round(z)}`);
    if (k !== undefined) return k;
    for (const dx of [Math.floor(x), Math.ceil(x)]) for (const dy of [Math.floor(y), Math.ceil(y)]) for (const dz of [Math.floor(z), Math.ceil(z)]) {
      const k2 = cutMap.get(`${dx},${dy},${dz}`); if (k2 !== undefined) return k2;
    }
    return undefined;
  };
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
  // ---- skin every mesh (geometry stays as it is; it only gains weights)
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) meshes.push(o); });
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  // where a hand cannon touches a thigh, "nearest bone" is ambiguous through the air. Along the
  // surface it isn't: from the cannon to the trousers you'd have to go up the arm, across the body and
  // down the leg. So label each vertex arm or leg by which it reaches first along the mesh, starting
  // from places that are certainly arm (upper arm) or certainly leg (shin, foot).
  function surfaceLabels(o, N) {
    const g = o.geometry, pa = g.attributes.position, idx = g.index; if (!idx) return null;
    const n = pa.count, V = new Float32Array(n * 3), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(N); V[i * 3] = v.x; V[i * 3 + 1] = v.y; V[i * 3 + 2] = v.z; }
    // weld UV-seam duplicates
    const key = new Map(), grp = new Int32Array(n); let G = 0;
    for (let i = 0; i < n; i++) { const k = `${Math.round(V[i * 3] * 2e4)},${Math.round(V[i * 3 + 1] * 2e4)},${Math.round(V[i * 3 + 2] * 2e4)}`; let gi = key.get(k); if (gi === undefined) { gi = G++; key.set(k, gi); } grp[i] = gi; }
    const GP = new Float32Array(G * 3); for (let i = 0; i < n; i++) { const gi = grp[i]; GP[gi * 3] = V[i * 3]; GP[gi * 3 + 1] = V[i * 3 + 1]; GP[gi * 3 + 2] = V[i * 3 + 2]; }
    const adj = Array.from({ length: G }, () => []);
    const I = idx.array;
    for (let t = 0; t < idx.count; t += 3) {
      const a = grp[I[t]], b = grp[I[t + 1]], c = grp[I[t + 2]];
      adj[a].push(b, c); adj[b].push(a, c); adj[c].push(a, b);
    }
    const dist = new Float64Array(G).fill(Infinity), lab = new Int8Array(G);   // 1 armL 2 legL 3 armR 4 legR
    const heap = [];
    const push = (d, gi) => { heap.push([d, gi]); let k = heap.length - 1; while (k) { const pk = (k - 1) >> 1; if (heap[pk][0] <= heap[k][0]) break; [heap[pk], heap[k]] = [heap[k], heap[pk]]; k = pk; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    const pv = new THREE.Vector3();
    for (let gi = 0; gi < G; gi++) {
      pv.set(GP[gi * 3], GP[gi * 3 + 1], GP[gi * 3 + 2]);
      const x = pv.x / S, y = pv.y / S;
      for (const sd of ['L', 'R']) {
        if ((sd === 'L') !== (x > 0)) continue;
        // seeds from the solid cores: upper arm + the outer cannon for the arm; the thigh/shin core well
        // clear of the cannon for the leg
        const dFore = Math.min(segDist(pv, P('elbow' + sd), P('hand' + sd)), segDist(pv, P('hand' + sd), P('tip' + sd)));
        const dLeg = Math.min(segDist(pv, P('thigh' + sd), P('knee' + sd)), segDist(pv, P('knee' + sd), P('foot' + sd)));
        if ((y > 0.05 && segDist(pv, P('shoulder' + sd), P('elbow' + sd)) < 0.16 * S) || (dFore < 0.12 * S && dLeg > 0.3 * S)) { dist[gi] = 0; lab[gi] = sd === 'L' ? 1 : 3; push(0, gi); }
        else if (y < -0.25 && dLeg < 0.12 * S && dFore > 0.3 * S) { dist[gi] = 0; lab[gi] = sd === 'L' ? 2 : 4; push(0, gi); }
      }
    }
    while (heap.length) {
      const [d, gi] = pop(); if (d > dist[gi]) continue;
      const ax = GP[gi * 3], ay = GP[gi * 3 + 1], az = GP[gi * 3 + 2];
      for (const nb of adj[gi]) {
        const nd = d + Math.hypot(GP[nb * 3] - ax, GP[nb * 3 + 1] - ay, GP[nb * 3 + 2] - az);
        if (nd < dist[nb]) { dist[nb] = nd; lab[nb] = lab[gi]; push(nd, nb); }
      }
    }
    const out = new Array(n);
    for (let i = 0; i < n; i++) { const l = lab[grp[i]]; out[i] = l === 1 || l === 3 ? 'arm' : l === 2 || l === 4 ? 'leg' : null; }
    return out;
  }
  // texture colours (paint tells cannon, sleeve and trousers apart where they touch)
  const texCache = new Map();
  const pixels = (map) => {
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
  // ---- the one cut: where an arm meets its trouser leg the surfaces are fused into one mesh; split it
  // there, so the arm and the leg are separate surfaces and neither can drag the other
  function cutArmFromLeg(o, N, sideOf) {
    const g = o.geometry, pa = g.attributes.position, idx = g.index; if (!idx) return null;
    const n = pa.count, I = idx.array, side = new Int8Array(n);       // 0 none, 1 arm, 2 leg
    for (let i = 0; i < n; i++) side[i] = sideOf(i);
    const dup = new Map(), extra = [];                                // `${i},${s}` -> new index
    const newI = new Uint32Array(I.length);
    for (let t = 0; t < I.length; t += 3) {
      let a = 0, l = 0;
      for (let k = 0; k < 3; k++) { const sv = side[I[t + k]]; if (sv === 1) a++; else if (sv === 2) l++; }
      const ts = a === 0 && l === 0 ? 0 : a >= l ? 1 : 2;
      for (let k = 0; k < 3; k++) {
        const i = I[t + k], sv = side[i];
        if (ts && sv && sv !== ts) {                                   // this corner belongs to the other side: use its copy
          const key = i * 4 + ts;
          let j = dup.get(key); if (j === undefined) { j = n + extra.length; dup.set(key, j); extra.push([i, ts]); }
          newI[t + k] = j;
        } else newI[t + k] = i;
      }
    }
    if (!extra.length) return { side, cut: 0 };
    // rebuild every attribute with the copies appended (plain float arrays)
    const total = n + extra.length;
    for (const name of Object.keys(g.attributes)) {
      const at = g.attributes[name], sz = at.itemSize, arr = new Float32Array(total * sz);
      const get = (i, k) => (k === 0 ? at.getX(i) : k === 1 ? at.getY(i) : k === 2 ? at.getZ(i) : at.getW(i));
      for (let i = 0; i < n; i++) for (let k = 0; k < sz; k++) arr[i * sz + k] = get(i, k);
      extra.forEach(([i], e) => { for (let k = 0; k < sz; k++) arr[(n + e) * sz + k] = get(i, k); });
      g.setAttribute(name, new THREE.BufferAttribute(arr, sz));
    }
    g.setIndex(new THREE.BufferAttribute(newI, 1));
    // (for the rig cache: which original vertex each one now is a copy of)
    { const src = new Uint32Array(total); for (let i = 0; i < total; i++) src[i] = i < n ? i : extra[i - n][0]; g.userData.src = src; }
    const side2 = new Int8Array(total); side2.set(side); extra.forEach(([, s], e) => { side2[n + e] = s; });
    return { side: side2, cut: extra.length };
  }
  const ARM = (sd) => ['elbow' + sd, 'hand' + sd], LEG = (sd) => ['thigh' + sd, 'knee' + sd, 'foot' + sd];

  for (const o of meshes) {
    let g = o.geometry, pa = g.attributes.position, n = pa.count;
    const labels = surfaceLabels(o, rootInv.clone().multiply(o.matrixWorld));
    const px = pixels(o.material?.map), uv = g.attributes.uv;
    const rgbAt = (i) => {
      if (!px || !uv) return null;
      let u = uv.getX(i), w = uv.getY(i); u -= Math.floor(u); w -= Math.floor(w);
      const X = Math.min(px.w - 1, (u * px.w) | 0), Y = Math.min(px.h - 1, ((px.flip ? 1 - w : w) * px.h) | 0), k = (Y * px.w + X) * 4;
      return [px.d[k], px.d[k + 1], px.d[k + 2]];
    };
    const N = rootInv.clone().multiply(o.matrixWorld);
    // arm/leg side for each vertex in the contact zones (paint first, then distance along the surface)
    const vt = new THREE.Vector3();
    const sideOf = (i) => {
      vt.fromBufferAttribute(pa, i).applyMatrix4(N);
      const x = vt.x / S, y = vt.y / S;
      if (cutMap.size) { const c = cutSide(vt); if (c !== undefined) return c; }   // the minimum cut decides
      if (!(Math.abs(x) > 0.42 && y > -0.5 && y < -0.05)) return 0;
      const ok = allowed(vt, labels ? labels[i] : null, rgbAt(i));
      return ok && ok.some((b) => b.startsWith('hand') || b.startsWith('elbow')) ? 1 : ok && ok.some((b) => b.startsWith('thigh') || b.startsWith('knee')) ? 2 : 0;
    };
    const cut = o.userData.isBody !== false ? cutArmFromLeg(o, N, sideOf) : null;
    if (cut?.cut) console.log('krobarr rig: cut', cut.cut, 'vertices between arms and legs');
    g = o.geometry; pa = g.attributes.position; n = pa.count;
    const forced = cut?.side;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pa, i).applyMatrix4(N);
      const sd = v.x > 0 ? 'L' : 'R';
      const ok = forced && forced[i] === 1 ? ARM(sd) : forced && forced[i] === 2 ? LEG(sd) : allowed(v, labels && i < labels.length ? labels[i] : null, rgbAt(i));
      const cand = [];
      for (const s of segs) {
        if (ok && !ok.includes(s.name)) continue;
        const d = segDist(v, s.a, s.b);
        cand.push([s.i, 1 / Math.pow(d + 0.035, 4)]);
      }
      cand.sort((a, b) => b[1] - a[1]);
      let tot = 0; for (let k = 0; k < 4 && k < cand.length; k++) tot += cand[k][1];
      for (let k = 0; k < 4; k++) { const c = cand[k]; si[i * 4 + k] = c ? c[0] : 0; sw[i * 4 + k] = c ? c[1] / tot : 0; }
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const sm = new THREE.SkinnedMesh(g, o.material);
    sm.name = o.name; sm.castShadow = o.castShadow; sm.receiveShadow = o.receiveShadow; sm.renderOrder = o.renderOrder;
    sm.position.copy(o.position); sm.quaternion.copy(o.quaternion); sm.scale.copy(o.scale); sm.matrixAutoUpdate = o.matrixAutoUpdate; if (!o.matrixAutoUpdate) sm.matrix.copy(o.matrix);
    sm.frustumCulled = false;
    o.parent.add(sm); o.parent.remove(o);
    sm.updateMatrixWorld(true);
    sm.bind(skeleton, sm.matrixWorld);
  }
  const rig = animateKrobarr(root);
  rig.skeleton = skeleton;
  return rig;
}

/** the animation controller for a rigged Krobarr -- the original or any copy of it (finds its bones by
 *  name, so copies made with SkeletonUtils.clone each get their own) */
export function animateKrobarr(root) {
  const bones = {}, list = [];
  for (const [name] of BONES) { const b = root.getObjectByName(name); if (!b || !b.isBone) return null; bones[name] = b; list.push(b); }
  // rest pose
  const rest = {}; for (const b of list) rest[b.name] = { p: b.position.clone(), q: b.quaternion.clone() };

  // ---- animation: target rotations (euler x, y, z) + hips offset, eased with springs
  const cur = {}, vel = {};
  for (const b of list) { cur[b.name] = new THREE.Vector3(); vel[b.name] = new THREE.Vector3(); }
  const hipOff = new THREE.Vector3(), hipVel = new THREE.Vector3();
  const rig = {
    root, bones, state: 'idle', speed: 1, t: 0, phase: 0, hitT: -9, fireT: 0, deathT: 0,
    hit() { this.hitT = this.t; },
    update(dt) {
      dt = Math.min(dt, 1 / 20);
      this.t += dt * this.speed; const t = this.t, st = this.state;
      const tgt = {}; for (const b of list) tgt[b.name] = new THREE.Vector3();
      const hip = new THREE.Vector3();
      const noise = (k, f) => Math.sin(t * f + k) * 0.6 + Math.sin(t * f * 2.3 + k * 1.7) * 0.4;
      // ---- base poses
      if (st === 'idle' || st === 'roar') {
        const br = Math.sin(t * 1.6);                               // breathing ~15/min
        tgt.chest.x = -0.03 * br; tgt.spine.x = 0.015 * br; tgt.neck.x = 0.02 * br;
        const shift = Math.sin(t * 0.35);                           // slow weight shift between the feet
        hip.x = 0.025 * shift; tgt.hips.z = -0.03 * shift; tgt.spine.z = 0.035 * shift; tgt.chest.z = 0.01 * shift;
        tgt.thighL.z = 0.03 * shift; tgt.thighR.z = 0.03 * shift; tgt.kneeL.x = 0.06 + 0.05 * Math.max(0, shift); tgt.kneeR.x = 0.06 + 0.05 * Math.max(0, -shift);
        tgt.thighL.x = -0.04; tgt.thighR.x = -0.04; tgt.footL.x = -0.02; tgt.footR.x = -0.02;
        tgt.head.y = 0.35 * noise(1, 0.23); tgt.head.x = 0.08 * noise(2, 0.31); tgt.neck.y = 0.12 * noise(1, 0.23);
        tgt.shoulderL.z = 0.06 + 0.02 * br; tgt.shoulderR.z = -0.06 - 0.02 * br; tgt.shoulderL.x = 0.04 * noise(3, 0.4); tgt.shoulderR.x = 0.04 * noise(4, 0.37);
        tgt.elbowL.x = -0.12; tgt.elbowR.x = -0.12; tgt.handL.x = 0.05 * noise(5, 0.5); tgt.handR.x = 0.05 * noise(6, 0.45);
        if (st === 'roar') {
          const k = Math.min(1, (Math.sin(t * 0.9) + 1) * 0.8);
          tgt.chest.x = -0.28 * k; tgt.neck.x = -0.25 * k; tgt.head.x = -0.45 * k;
          tgt.head.y = 0.1 * noise(1, 0.23);
          tgt.shoulderL.z = 0.75 * k; tgt.shoulderR.z = -0.75 * k; tgt.shoulderL.x = -0.3 * k; tgt.shoulderR.x = -0.3 * k; tgt.elbowL.x = -0.5 * k; tgt.elbowR.x = -0.5 * k;
          tgt.kneeL.x = 0.25 * k; tgt.kneeR.x = 0.25 * k; tgt.thighL.x = -0.15 * k; tgt.thighR.x = -0.15 * k; hip.y = -0.05 * k;
          tgt.head.z = 0.04 * Math.sin(t * 22) * k;               // shaking with the roar
        }
      } else if (st === 'walk' || st === 'run') {
        const run = st === 'run', f = run ? 1.55 : 0.95;           // strides per second (per leg cycle)
        this.phase += dt * this.speed * f * Math.PI * 2;
        const ph = this.phase, s = Math.sin(ph), c = Math.cos(ph), A = run ? 1.45 : 1;
        // legs: thigh swings; knee flexes in swing (and a little at heel strike); ankle rolls heel-to-toe
        const leg = (side, p) => {
          const sw = Math.sin(p), sw2 = Math.sin(p + 0.9);
          tgt['thigh' + side].x = -0.42 * A * sw;
          tgt['knee' + side].x = Math.max(0, sw2) * 0.95 * A + 0.12;
          tgt['foot' + side].x = -0.25 * A * Math.cos(p) * (sw < 0 ? 1 : 0.4) - 0.1 * Math.max(0, -sw2);
        };
        leg('L', ph); leg('R', ph + Math.PI);
        // pelvis: drops twice a cycle, sways over the stance foot, twists with the stride
        hip.y = -0.035 * A * Math.abs(c) - (run ? 0.06 : 0.015); hip.x = 0.035 * s;
        tgt.hips.y = 0.16 * A * s; tgt.hips.z = 0.06 * c;
        // trunk: shoulders counter-rotate; leans into the motion
        tgt.spine.y = -0.1 * A * s; tgt.chest.y = -0.14 * A * s; tgt.spine.x = run ? 0.22 : 0.06; tgt.chest.z = -0.04 * c;
        // arms: opposite to the legs, elbows bend more when they swing forward
        tgt.shoulderL.x = 0.38 * A * s; tgt.shoulderR.x = -0.38 * A * s;
        tgt.shoulderL.z = 0.12; tgt.shoulderR.z = -0.12;
        tgt.elbowL.x = -0.25 - 0.35 * A * Math.max(0, -s); tgt.elbowR.x = -0.25 - 0.35 * A * Math.max(0, s);
        // head stays level and forward (cancels the trunk)
        tgt.neck.y = 0.12 * A * s; tgt.head.y = 0.1 * A * s; tgt.head.x = run ? -0.15 : -0.03; tgt.neck.z = 0.04 * c;
      } else if (st === 'fire') {
        this.fireT += dt;
        const k = Math.min(1, this.fireT / 0.4), rec = Math.max(0, Math.sin(t * 34)) * 0.06 * (this.fireT > 0.45 ? 1 : 0);
        // wide, low, braced stance
        tgt.thighL.z = 0.2 * k; tgt.thighR.z = -0.2 * k; tgt.thighL.x = -0.38 * k; tgt.thighR.x = -0.3 * k;
        tgt.kneeL.x = 0.6 * k; tgt.kneeR.x = 0.55 * k; tgt.footL.x = -0.22 * k; tgt.footR.x = -0.22 * k; tgt.footL.z = -0.15 * k; tgt.footR.z = 0.15 * k;
        hip.y = -0.09 * k; tgt.spine.x = 0.12 * k - rec; tgt.chest.x = 0.05 * k - rec * 0.6;
        // both cannons up and forward, elbows locked against the recoil
        tgt.shoulderL.x = -1.25 * k + rec; tgt.shoulderR.x = -1.25 * k + rec; tgt.shoulderL.z = 0.05; tgt.shoulderR.z = -0.05;
        tgt.elbowL.x = -0.25 * k; tgt.elbowR.x = -0.25 * k; tgt.handL.x = 0.1 * k; tgt.handR.x = 0.1 * k;
        tgt.head.x = 0.1 * k + rec * 0.5; tgt.head.y = 0.05 * Math.sin(t * 3);
      } else if (st === 'death') {
        this.deathT += dt;
        const a = Math.min(1, this.deathT / 0.7), b = Math.min(1, Math.max(0, (this.deathT - 0.7) / 0.8));
        const ease = (x) => x * x * (3 - 2 * x);
        // knees buckle, then he pitches forward
        tgt.thighL.x = -1.2 * ease(a); tgt.thighR.x = -1.1 * ease(a); tgt.kneeL.x = 2.0 * ease(a); tgt.kneeR.x = 1.9 * ease(a);
        tgt.footL.x = -0.6 * ease(a); tgt.footR.x = -0.6 * ease(a);
        hip.y = -0.55 * ease(a) - 0.25 * ease(b);
        tgt.hips.x = 0.9 * ease(b); tgt.spine.x = 0.35 * ease(a) + 0.2 * ease(b); tgt.chest.x = 0.2 * ease(b);
        tgt.head.x = 0.4 * ease(a); tgt.neck.x = 0.2 * ease(a);
        tgt.shoulderL.x = -0.6 * ease(b); tgt.shoulderR.x = -0.4 * ease(b); tgt.shoulderL.z = 0.3 * ease(a); tgt.shoulderR.z = -0.35 * ease(a);
        tgt.elbowL.x = -0.4 * ease(a); tgt.elbowR.x = -0.6 * ease(a);
      }
      if (st !== 'fire') this.fireT = 0;
      if (st !== 'death') this.deathT = 0;
      // ---- hit reaction on top: a jolt back that springs out
      const h = this.t - this.hitT;
      if (h < 0.9) {
        const j = Math.exp(-h * 6) * Math.sin(h * 18) * 0.5 + Math.exp(-h * 4) * 0.25;
        tgt.spine.x -= j * 0.6; tgt.chest.x -= j * 0.5; tgt.head.x -= j * 0.9; tgt.neck.y += j * 0.4;
        tgt.shoulderL.z += j * 0.5; tgt.shoulderR.z -= j * 0.5; hip.z -= j * 0.08;
      }
      // ---- springs (critically damped): smooth, weighty, no snapping between states
      const w = st === 'death' ? 9 : st === 'fire' ? 16 : 11;
      for (const b of list) {
        const x = cur[b.name], v = vel[b.name], g = tgt[b.name];
        v.addScaledVector(g.clone().sub(x), w * w * dt).multiplyScalar(Math.exp(-2 * w * dt)); x.addScaledVector(v, dt);
        b.quaternion.copy(rest[b.name].q).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x.x, x.y, x.z, 'YXZ')));
      }
      hipVel.addScaledVector(hip.clone().sub(hipOff), w * w * dt).multiplyScalar(Math.exp(-2 * w * dt)); hipOff.addScaledVector(hipVel, dt);
      bones.hips.position.copy(rest.hips.p).addScaledVector(hipOff, 1);
    },
  };
  return rig;
}
