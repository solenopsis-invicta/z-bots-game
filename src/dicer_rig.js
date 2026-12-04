// Dicer's rig: a tracked saw-bot built as a machine. Every part is a rigid piece sliced from his (single,
// fused) mesh at flat cuts, each driven by one bone -- nothing stretches:
//   base (treads + skirt) -> waist (the torso turns on the base like a turret) -> head (dome),
//   shoulder pods (with their cones) -> forearm brackets -> saws (spinning on their own axles).
// Procedural animation: idle (turret scanning, saws ticking over), drive / charge (treads rumble, arms
// braced), saw (both blades driven down and forward), grind (alternating chops), whirl (turret spins
// round with the saws out), fire (recoil), roar, hit, death (saws wind down, turret slumps).
//   const rig = rigDicer(modelRoot);   rig.state = 'grind';   rig.update(dt);
import * as THREE from 'three';
import { applyRig } from './rigcache.js';

// joints / parts in Dicer's raw model space (x+ is his left, z+ forward, y up; height -0.74..0.74)
const J = {
  base: [0.09, -0.5, -0.2], waist: [0.09, -0.09, -0.18], head: [0.09, 0.46, -0.16],
  shoulderL: [0.57, 0.23, -0.22], elbowL: [0.68, 0.02, -0.03],
  shoulderR: [-0.44, 0.23, -0.22], elbowR: [-0.6, 0.03, -0.03],
  sawL: [0.686, -0.383, 0.32], sawR: [-0.60, -0.45, 0.16],
};
const P = (k) => new THREE.Vector3(...J[k]);
export const dicerJoint = (k) => P(k);
// saw blades: axle (unit normal), radius to the tooth tips, half thickness
const SAW = {
  L: { n: new THREE.Vector3(1, 0, 0), r: 0.37, half: 0.065 },
  R: { n: new THREE.Vector3(0.016, 0.499, 0.866).normalize(), r: 0.37, half: 0.11 },
};
// shoulder pods (the bent tube + its cone), as boxes outside the torso's connector tubes
const POD = { L: { min: [0.57, 0.0, -0.66], max: [0.97, 0.52, 0.08] }, R: { min: [-0.97, 0.0, -0.52], max: [-0.44, 0.68, 0.06] } };
// forearms: from the elbow (under the pod) to the saw's axle; the left one is a wide fork round its blade
const FORE = { L: { a: [0.68, 0.0, -0.03], b: [0.68, -0.4, 0.38], r: 0.26, inner: 0.45 }, R: { a: [-0.6, 0.02, -0.03], b: [-0.6, -0.36, 0.34], r: 0.15, inner: -0.45 } };
const WAIST_Y = -0.09, HEAD_Y = 0.47;
// the head's hinge (Attaxor flips it open): the back edge of the dome, from the head's pivot
const HEAD_HINGE = new THREE.Vector3(0, 0.06, -0.24);

const BONES = [
  ['base', null], ['waist', 'base'], ['head', 'waist'],
  ['shoulderL', 'waist'], ['elbowL', 'shoulderL'], ['sawL', 'elbowL'],
  ['shoulderR', 'waist'], ['elbowR', 'shoulderR'], ['sawR', 'elbowR'],
];
export const DICER_PARTS = BONES.map((b) => b[0]);

function segDist(p, a, b) {
  const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq()));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}
/** paint, per colourway of this build: 'black' = the treads, 'mauve' = the saw blades, 'body' = the rest.
 *  dicer: black treads, bright mauve blades.  attaxor: pale cyan treads, teal blades. */
function paintOf(rgb, variant = 'dicer') {
  if (!rgb) return null;
  const [r, g, b] = rgb;
  if (variant === 'attaxor') {
    if (r > 130 && g > 185 && b > 185) return 'black';
    if (r < 110 && g > 95 && b > 85 && Math.abs(g - b) < 45 && g > r + 35) return 'mauve';
    return 'body';
  }
  if (r < 70 && g < 70 && b < 70) return 'black';
  if (r > 120 && b > 90 && g < 115 && b < r + 40) return 'mauve';
  return 'body';
}
const inBox = (p, B) => p.x >= B.min[0] && p.x <= B.max[0] && p.y >= B.min[1] && p.y <= B.max[1] && p.z >= B.min[2] && p.z <= B.max[2];

/** which part (bone name) a point belongs to: pure shape, plus paint to tell blades from brackets and treads */
function partOf(p, paint) {
  for (const sd of ['L', 'R']) {
    const S = SAW[sd], c = P('saw' + sd), d = p.clone().sub(c), h = d.dot(S.n), rad = d.addScaledVector(S.n, -h).length();
    const side = sd === 'L' ? p.x > 0.5 : p.x < -0.25;
    if (side && Math.abs(h) < S.half && rad < S.r && (paint === 'mauve' || (paint === null && rad > 0.12))) return 'saw' + sd;
  }
  for (const sd of ['L', 'R']) {
    const F = FORE[sd], side = sd === 'L' ? p.x > F.inner : p.x < F.inner;
    if (side && p.y < 0.04 && segDist(p, new THREE.Vector3(...F.a), new THREE.Vector3(...F.b)) < F.r && paint !== 'black') return 'elbow' + sd;
  }
  for (const sd of ['L', 'R']) if (inBox(p, POD[sd])) return 'shoulder' + sd;
  // past the treads (left x > 0.6, right x < -0.47) and low down, it's arm whatever its colour: the axle
  // caps, the underside of the right pod, the darker hub of the right saw
  if (p.x > 0.6 && p.y < 0.05) return 'elbowL';
  if (p.x > 0.38 && p.y < -0.2 && p.y > -0.48 && p.z > 0.22) return 'elbowL';   // the inner cap of the left axle
  if (p.x < -0.47 && p.y < 0.05) return p.y > -0.2 && p.z < -0.08 ? 'shoulderR' : 'elbowR';
  if (p.y > HEAD_Y && Math.hypot(p.x - J.head[0], p.z - J.head[2]) < 0.32) return 'head';
  if (p.y > WAIST_Y) return 'waist';
  return 'base';
}

/** pixels: optional (texture) -> { w, h, d: RGBA bytes, flip } -- for running outside a browser */
export function rigDicer(root, { pixels: pixelsOverride, variant = 'dicer', cache } = {}) {
  // shipped rig (tools/rigbake.mjs): build the skinned model straight from it, no rigging now
  if (cache) {
    const r = applyRig(root, cache);
    if (r) { const rig = animateDicer(root); rig.skeleton = r.skeleton; rig.counts = cache.extra?.counts || {}; rig.fromCache = true; return rig; }
  }
  root.updateMatrixWorld(true);
  const bones = {}, list = [];
  for (const [name, parent] of BONES) {
    const b = new THREE.Bone(); b.name = name;
    const at = P(name), pj = parent ? P(parent) : new THREE.Vector3();
    b.position.copy(parent ? at.clone().sub(pj) : at);
    (parent ? bones[parent] : root).add(b);
    bones[name] = b; list.push(b);
  }
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(list);
  const idx = Object.fromEntries(list.map((b, i) => [b.name, i]));

  const pixels = (map) => {
    if (pixelsOverride) return pixelsOverride(map);
    if (!map?.image || typeof document === 'undefined') return null;
    try {
      const im = map.image, cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
      const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0);
      return { w: im.width, h: im.height, d: cx.getImageData(0, 0, im.width, im.height).data, flip: map.flipY };
    } catch { return null; }
  };
  const meshes = []; root.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) meshes.push(o); });
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const counts = {};
  for (const o of meshes) {
    const g = o.geometry, pa = g.attributes.position, uv = g.attributes.uv, n0 = pa.count;
    const N = rootInv.clone().multiply(o.matrixWorld), v = new THREE.Vector3();
    const px = pixels(o.material?.map);
    let part = new Int8Array(n0);
    for (let i = 0; i < n0; i++) {
      v.fromBufferAttribute(pa, i).applyMatrix4(N);
      let rgb = null;
      if (px && uv) {
        let u = uv.getX(i), w = uv.getY(i); u -= Math.floor(u); w -= Math.floor(w);
        const X = Math.min(px.w - 1, (u * px.w) | 0), Y = Math.min(px.h - 1, ((px.flip ? 1 - w : w) * px.h) | 0), k = (Y * px.w + X) * 4;
        rgb = [px.d[k], px.d[k + 1], px.d[k + 2]];
      }
      part[i] = idx[partOf(v, paintOf(rgb, variant))];
    }
    // ---- islands: a small patch cut off from the rest of its part (a sliver on the wrong side of a cut)
    // joins whatever surrounds it, so nothing is left floating when the pieces move apart
    {
      const key = new Map(), grp = new Int32Array(n0); let G = 0;
      for (let i = 0; i < n0; i++) { v.fromBufferAttribute(pa, i); const k = `${Math.round(v.x * 2e4)},${Math.round(v.y * 2e4)},${Math.round(v.z * 2e4)}`; let gi = key.get(k); if (gi === undefined) { gi = G++; key.set(k, gi); } grp[i] = gi; }
      const lab = new Int8Array(G); for (let i = 0; i < n0; i++) lab[grp[i]] = part[i];
      const adj = Array.from({ length: G }, () => []), I0 = g.index.array;
      for (let t = 0; t < I0.length; t += 3) { const a = grp[I0[t]], b = grp[I0[t + 1]], c = grp[I0[t + 2]]; adj[a].push(b, c); adj[b].push(a, c); adj[c].push(a, b); }
      for (let pass = 0; pass < 3; pass++) {
        const comp = new Int32Array(G).fill(-1); let moved = 0;
        for (let s0 = 0; s0 < G; s0++) {
          if (comp[s0] >= 0) continue;
          const L = lab[s0], mem = [s0]; comp[s0] = s0;
          for (let q = 0; q < mem.length; q++) for (const nb of adj[mem[q]]) if (comp[nb] < 0 && lab[nb] === L) { comp[nb] = s0; mem.push(nb); }
          if (mem.length >= 300) continue;
          const votes = new Map();
          for (const m of mem) for (const nb of adj[m]) if (lab[nb] !== L) votes.set(lab[nb], (votes.get(lab[nb]) || 0) + 1);
          if (!votes.size) continue;
          const to = [...votes.entries()].sort((x, y) => y[1] - x[1])[0][0];
          for (const m of mem) lab[m] = to; moved += mem.length;
        }
        if (!moved) break;
      }
      for (let i = 0; i < n0; i++) part[i] = lab[grp[i]];
    }
    // ---- slice: every triangle goes to its majority part; corners on another part become copies, so
    // the pieces separate cleanly at the cuts (a machine's seams) instead of stretching
    const I = g.index.array, newI = new Uint32Array(I.length), dup = new Map(), extra = [];
    for (let t = 0; t < I.length; t += 3) {
      const c = [I[t], I[t + 1], I[t + 2]], pr = c.map((i) => part[i]);
      const tp = pr[1] === pr[2] && pr[1] !== pr[0] ? pr[1] : pr[0];
      for (let k = 0; k < 3; k++) {
        const i = c[k];
        if (pr[k] === tp) { newI[t + k] = i; continue; }
        const key = i * 16 + tp;
        let j = dup.get(key); if (j === undefined) { j = n0 + extra.length; dup.set(key, j); extra.push([i, tp]); }
        newI[t + k] = j;
      }
    }
    const n = n0 + extra.length;
    if (extra.length) {
      for (const name of Object.keys(g.attributes)) {
        const at = g.attributes[name], sz = at.itemSize, arr = new Float32Array(n * sz);
        const get = (i, k) => (k === 0 ? at.getX(i) : k === 1 ? at.getY(i) : k === 2 ? at.getZ(i) : at.getW(i));
        for (let i = 0; i < n0; i++) for (let k = 0; k < sz; k++) arr[i * sz + k] = get(i, k);
        extra.forEach(([i], e) => { for (let k = 0; k < sz; k++) arr[(n0 + e) * sz + k] = get(i, k); });
        g.setAttribute(name, new THREE.BufferAttribute(arr, sz));
      }
      g.setIndex(new THREE.BufferAttribute(newI, 1));
    // (for the rig cache: which original vertex each one now is a copy of)
    { const src = new Uint32Array(n); for (let i = 0; i < n; i++) src[i] = i < n0 ? i : extra[i - n0][0]; g.userData.src = src; }
      const p2 = new Int8Array(n); p2.set(part); extra.forEach(([, tp], e) => { p2[n0 + e] = tp; }); part = p2;
    }
    // ---- rigid weights: one bone per piece
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = part[i]; sw[i * 4] = 1; counts[list[part[i]].name] = (counts[list[part[i]].name] || 0) + 1; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const sm = new THREE.SkinnedMesh(g, o.material);
    sm.name = o.name; sm.castShadow = o.castShadow; sm.receiveShadow = o.receiveShadow;
    sm.position.copy(o.position); sm.quaternion.copy(o.quaternion); sm.scale.copy(o.scale);
    sm.frustumCulled = false; sm.userData.parts = part;
    o.parent.add(sm); o.parent.remove(o);
    sm.updateMatrixWorld(true);
    sm.bind(skeleton, sm.matrixWorld);
    if (typeof console !== 'undefined') console.log('dicer rig: cut', extra.length, 'vertices between pieces');
  }
  for (const sd of ['L', 'R']) bones['saw' + sd].userData.axle = SAW[sd].n.toArray();
  const rig = animateDicer(root);
  rig.skeleton = skeleton; rig.counts = counts;
  return rig;
}

export const DICER_STATES = ['idle', 'drive', 'charge', 'saw', 'grind', 'whirl', 'fire', 'roar', 'death'];

/** the animation controller for a rigged Dicer -- the original or any copy (bones found by name) */
export function animateDicer(root) {
  const bones = {}, list = [];
  for (const [name] of BONES) { const b = root.getObjectByName(name); if (!b || !b.isBone) return null; bones[name] = b; list.push(b); }
  const rest = {}; for (const b of list) rest[b.name] = { p: b.position.clone(), q: b.quaternion.clone() };
  const axle = { L: new THREE.Vector3(...(bones.sawL.userData.axle || [1, 0, 0])), R: new THREE.Vector3(...(bones.sawR.userData.axle || [0, 0.5, 0.87])) };
  const cur = {}, vel = {};
  for (const b of list) { cur[b.name] = new THREE.Vector3(); vel[b.name] = new THREE.Vector3(); }
  const baseOff = new THREE.Vector3(), baseVel = new THREE.Vector3();
  const ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const rig = {
    root, bones, state: 'idle', speed: 1, t: 0, stT: 0, last: 'idle', hitT: -9,
    saw: { L: 0, R: 0 }, sawSpeed: { L: 6, R: 6 }, headOpen: 0,
    /** joint activity for the servo sound (rad/s), like the robots' r.servo */
    servo: { arms: 0, legs: 0 },
    hit() { this.hitT = this.t; },
    update(dt) {
      dt = Math.min(dt, 1 / 20);
      this.t += dt * this.speed; const t = this.t, st = this.state;
      if (st !== this.last) { this.stT = 0; this.last = st; }
      this.stT += dt * this.speed; const sT = this.stT;
      const tgt = {}; for (const b of list) tgt[b.name] = new THREE.Vector3();
      const base = new THREE.Vector3();
      let stiff = 14, sawWant = 6;
      const noise = (k, f) => Math.sin(t * f + k) * 0.6 + Math.sin(t * f * 2.3 + k * 1.7) * 0.4;
      // the motor: everything above the treads hums a little all the time
      const hum = Math.sin(t * 47) * 0.0015;
      if (st === 'idle') {
        tgt.waist.y = 0.45 * noise(1, 0.25);                       // turret scans
        tgt.head.y = 0.35 * noise(2, 0.4); tgt.head.x = 0.08 * noise(3, 0.33);
        tgt.shoulderL.x = 0.06 * noise(4, 0.5); tgt.shoulderR.x = 0.06 * noise(5, 0.47);
        tgt.elbowL.x = 0.05 * noise(6, 0.6); tgt.elbowR.x = 0.05 * noise(7, 0.55);
        base.y = hum; sawWant = 7;
      } else if (st === 'drive' || st === 'charge') {
        const ch = st === 'charge';
        // treads rumbling over the ground; the turret leans into the motion and the arms are braced
        base.y = Math.abs(Math.sin(t * (ch ? 31 : 19))) * (ch ? 0.012 : 0.007) + hum;
        base.x = Math.sin(t * 13) * 0.003;
        tgt.waist.x = ch ? 0.2 : 0.07; tgt.waist.y = 0.08 * noise(1, 0.7); tgt.waist.z = 0.02 * Math.sin(t * 3.1);
        tgt.shoulderL.x = ch ? -0.55 : -0.12; tgt.shoulderR.x = ch ? -0.55 : -0.12;
        tgt.elbowL.x = ch ? -0.35 : 0; tgt.elbowR.x = ch ? -0.35 : 0;
        tgt.head.x = ch ? -0.18 : -0.05; tgt.head.y = 0.15 * noise(2, 0.5);
        sawWant = ch ? 34 : 12;
      } else if (st === 'saw') {
        // both blades driven down and forward together, then hauled back (loops)
        stiff = 20;
        const T = 1.1, u = (sT % T) / T, up = ease(u / 0.35) * (1 - ease((u - 0.4) / 0.12)), down = ease((u - 0.4) / 0.12) * (1 - ease((u - 0.75) / 0.25));
        this.swing = u >= 0.4 && u < 0.6 ? 1 : 0;
        for (const sd of ['L', 'R']) { tgt['shoulder' + sd].x = 0.4 * up - 1.0 * down; tgt['elbow' + sd].x = -0.5 * up + 0.2 * down; }
        tgt.waist.x = -0.1 * up + 0.28 * down; tgt.head.x = 0.1 * down; base.z = 0.03 * down;
        sawWant = 40;
      } else if (st === 'grind') {
        // alternating chops, left, right, left... the turret twisting into each one
        stiff = 18;
        const T = 0.9, k = Math.floor(sT / T) % 2, u = (sT % T) / T;
        const chop = Math.sin(Math.min(1, u / 0.55) * Math.PI);
        const sd = k ? 'R' : 'L', other = k ? 'L' : 'R';
        tgt['shoulder' + sd].x = -1.1 * chop; tgt['elbow' + sd].x = 0.25 * chop - 0.2;
        tgt['shoulder' + other].x = 0.25 * chop; tgt['elbow' + other].x = -0.3;
        tgt.waist.y = (k ? -1 : 1) * 0.35 * chop; tgt.waist.x = 0.15 * chop;
        tgt.head.y = (k ? 1 : -1) * 0.15 * chop;
        this.swing = u > 0.2 && u < 0.5 ? 1 : 0;
        sawWant = 40;
      } else if (st === 'whirl') {
        // the turret spins right round with both saws thrown out wide
        stiff = 10;
        const k = ease(sT / 0.6);
        tgt.waist.y = sT * 9 * k;                                   // (springs follow the running angle)
        for (const sd of ['L', 'R']) { tgt['shoulder' + sd].z = (sd === 'L' ? 1 : -1) * 0.7 * k; tgt['shoulder' + sd].x = -0.5 * k; tgt['elbow' + sd].x = 0.2 * k; }
        tgt.head.x = -0.1 * k; base.y = Math.abs(Math.sin(t * 25)) * 0.006;
        this.swing = k > 0.9 ? 1 : 0;
        sawWant = 45;
      } else if (st === 'fire') {
        // braced, the turret kicking back with each shot
        stiff = 22;
        const rec = Math.max(0, Math.sin(sT * 6)) ** 6;
        tgt.waist.x = -0.12 * rec + 0.04; tgt.head.x = -0.1 * rec;
        tgt.shoulderL.x = -0.3 + 0.2 * rec; tgt.shoulderR.x = -0.3 + 0.2 * rec;
        base.z = -0.02 * rec; sawWant = 10;
      } else if (st === 'roar') {
        const k = ease(sT / 0.5);
        tgt.shoulderL.x = -1.6 * k; tgt.shoulderR.x = -1.6 * k; tgt.shoulderL.z = 0.35 * k; tgt.shoulderR.z = -0.35 * k;
        tgt.elbowL.x = -0.6 * k; tgt.elbowR.x = -0.6 * k;
        tgt.waist.x = -0.15 * k; tgt.head.x = -0.35 * k; tgt.head.z = 0.05 * Math.sin(t * 24) * k;
        base.y = Math.abs(Math.sin(t * 30)) * 0.01 * k;
        sawWant = 45;
      } else if (st === 'death') {
        stiff = 9;
        const a = ease(sT / 0.8), b = ease((sT - 0.5) / 1.2);
        tgt.waist.x = 0.55 * b; tgt.waist.y = 0.4 * a; tgt.waist.z = 0.15 * b;
        tgt.shoulderL.x = 0.5 * a; tgt.shoulderR.x = 0.4 * a; tgt.shoulderL.z = 0.25 * b; tgt.shoulderR.z = -0.3 * b;
        tgt.elbowL.x = 0.4 * a; tgt.elbowR.x = 0.5 * a; tgt.head.x = 0.6 * b; tgt.head.z = 0.2 * b;
        sawWant = 0;
      }
      if (st !== 'saw' && st !== 'grind' && st !== 'whirl') this.swing = 0;
      // hit: the turret jolts back and springs out
      const h = this.t - this.hitT;
      if (h < 0.9) {
        const j = Math.exp(-h * 6) * Math.sin(h * 18) * 0.5 + Math.exp(-h * 4) * 0.25;
        tgt.waist.x -= j * 0.45; tgt.head.x -= j * 0.6; tgt.shoulderL.x += j * 0.35; tgt.shoulderR.x += j * 0.35;
      }
      // coming out of a whirl: take the full turns off the turret so it doesn't unwind them backwards
      if (st !== 'whirl' && Math.abs(cur.waist.y) > Math.PI) cur.waist.y = Math.atan2(Math.sin(cur.waist.y), Math.cos(cur.waist.y));
      // springs (critically damped)
      const w = stiff;
      let armV = 0, legV = 0;
      for (const b of list) {
        if (b.name === 'sawL' || b.name === 'sawR') continue;
        const x = cur[b.name], v = vel[b.name], g = tgt[b.name];
        v.addScaledVector(g.clone().sub(x), w * w * dt).multiplyScalar(Math.exp(-2 * w * dt)); x.addScaledVector(v, dt);
        b.quaternion.copy(rest[b.name].q).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x.x, x.y, x.z, 'YXZ')));
        const sp = v.length(); if (b.name.startsWith('shoulder') || b.name.startsWith('elbow')) armV += sp; else legV += sp;
      }
      // Attaxor's head flips open on a hinge at the back of the dome (headOpen 0..1, set by the game)
      {
        const k = Math.max(0, Math.min(1, this.headOpen || 0)), h = bones.head;
        const qa = h.quaternion.clone(), qf = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.9 * k);
        h.quaternion.copy(qa).multiply(qf);
        const hinge = HEAD_HINGE.clone(), moved = hinge.clone().applyQuaternion(qf);
        h.position.copy(rest.head.p).add(hinge.sub(moved).applyQuaternion(qa));
      }
      // the saws: spin up and down like motors (never snap), each on its own axle
      for (const sd of ['L', 'R']) {
        const want = sawWant * (sd === 'L' ? 1 : -1);
        this.sawSpeed[sd] += (want - this.sawSpeed[sd]) * (1 - Math.exp(-dt * (Math.abs(want) > Math.abs(this.sawSpeed[sd]) ? 2.2 : 0.9)));
        this.saw[sd] = (this.saw[sd] + this.sawSpeed[sd] * dt * this.speed) % (Math.PI * 2);
        bones['saw' + sd].quaternion.copy(rest['saw' + sd].q).multiply(new THREE.Quaternion().setFromAxisAngle(axle[sd], this.saw[sd]));
      }
      const kk = 1 - Math.exp(-14 * dt);
      this.servo.arms += (armV - this.servo.arms) * kk; this.servo.legs += (legV - this.servo.legs) * kk;
      baseVel.addScaledVector(base.clone().sub(baseOff), 400 * dt).multiplyScalar(Math.exp(-40 * dt)); baseOff.addScaledVector(baseVel, dt);
      bones.base.position.copy(rest.base.p).add(baseOff);
    },
  };
  return rig;
}
