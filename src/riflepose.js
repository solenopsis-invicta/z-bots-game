// Rifle handling for a human NPC carrying the rail rifle (src/railgun.js), built in code -- the Rocketbox
// library has no weapon clips. Layered on top of whatever clip is playing (legs and body keep walking/idling):
//   stance 'carry' -- the rifle rides the right hand at the side (railgun.js's attachRailgun)
//   stance 'ready' -- low ready: stock in the right shoulder, muzzle down and across the body, both hands on it
//   stance 'aim'   -- stock in the shoulder, barrel level, torso bladed, head down to the scope
//   fire(npc)      -- (in aim) recoil kick, a red rail beam, a muzzle flash, the core discharges
// Each frame (after the mixer): the rifle is placed from the right shoulder, then both arms are solved onto it
// with two-bone IK (right hand on the grip, left under the receiver), the hands turned to grip and the fingers
// closed. Everything blends, so stance changes are smooth.
import * as THREE from 'three';

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const _q = Q(), _q2 = Q(), _v = V();

/** turn a bone so its world rotation becomes qWorld */
function setWorldQ(bone, qWorld) {
  bone.parent.getWorldQuaternion(_q2);
  bone.quaternion.copy(_q2.invert().multiply(qWorld));
  bone.updateMatrixWorld(true);
}
/** rotate a bone by a world-space rotation q (about its own pivot) */
const _wq = new THREE.Quaternion();
function rotateWorld(bone, q) {
  const r = q.clone();                       // (callers pass the shared scratch _q: copy before touching it)
  bone.getWorldQuaternion(_wq);
  setWorldQ(bone, r.multiply(_wq));
}
const wpos = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
const basisQ = (x, y, z) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));

export function initRifle(npc) {
  if (!npc.gun) return null;
  let sm = null; const B = {};
  npc.model.traverse((o) => { if (o.isSkinnedMesh && !sm) sm = o; if (o.isBone) B[o.name.replace(/^Bip01_/, '')] = o; });
  const restRotOf = (b) => new THREE.Matrix4().extractRotation(sm.skeleton.boneInverses[sm.skeleton.bones.indexOf(b)]);
  const arm = (s) => {
    const hand = B[`${s}_Hand`];
    const kids = hand.children.filter((c) => c.isBone);
    const thumb = kids.find((c) => /Finger0$/.test(c.name)), fingers = kids.filter((c) => c !== thumb);
    // the hand's own frame: down the fingers, and the palm's normal (from the thumb's side)
    const along = fingers.reduce((a, c) => a.add(c.position), V()).normalize();
    const th = thumb.position.clone().normalize(); th.addScaledVector(along, -th.dot(along)).normalize();
    const palm = (s === 'R' ? th.clone().cross(along) : along.clone().cross(th)).normalize();
    const chains = []; const walk = (b, d) => { chains.push({ b, d, thumb: b === thumb || b.parent === thumb || b.parent?.parent === thumb }); b.children.filter((c) => c.isBone).forEach((c) => walk(c, d + 1)); };
    kids.forEach((k) => walk(k, 0));
    return { up: B[`${s}_UpperArm`], fore: B[`${s}_Forearm`], hand, along, palm, restL: basisQ(along, palm, along.clone().cross(palm)), fingers: chains };
  };
  const R = {
    stance: npc.type?.stance || 'carry', w: npc.type?.stance && npc.type.stance !== 'carry' ? 1 : 0, aim: npc.type?.stance === 'aim' ? 1 : 0, rec: 0, B, R: arm('R'), L: arm('L'),
    carry: { parent: npc.gun.parent, pos: npc.gun.position.clone(), q: npc.gun.quaternion.clone(), s: npc.gun.scale.clone() },
    fx: [], cool: 0,
  };
  npc.rifle = R;
  return R;
}

export function setStance(npc, s) { if (npc.rifle) npc.rifle.stance = s; }

/** fire a rail shot (brings the rifle up to aim first if needed) */
export function fire(npc) {
  const R = npc.rifle; if (!R || R.cool > 0) return false;
  if (R.stance !== 'aim') { R.stance = 'aim'; R.fireWhenUp = true; return true; }
  if (R.aim < 0.85) { R.fireWhenUp = true; return true; }
  R.cool = 0.9; R.rec = 1; R.fireWhenUp = false;
  const gun = npc.gun; gun.updateMatrixWorld(true);
  const muzzle = new THREE.Vector3(0, 0.044, 0.95).applyMatrix4(gun.matrixWorld);
  const dir = new THREE.Vector3(0, 0, 1).transformDirection(gun.matrixWorld);
  const scene = npc.root.parent;
  // the beam: a hot core inside a red sheath, 80 m, fading and thinning
  const L = 80, grp = new THREE.Group();
  const mk = (r, color, op) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, L / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); grp.add(m); return m; };
  mk(0.035, 0xff1a10, 0.55); mk(0.012, 0xffd0c8, 0.95);
  // a slow spiral of sparks along it
  const sp = []; for (let i = 0; i < 160; i++) { const z = (i / 160) * 30, a = i * 0.9; sp.push(Math.cos(a) * 0.05, Math.sin(a) * 0.05, z); }
  const spark = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)), new THREE.PointsMaterial({ color: 0xff4030, size: 0.035, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  grp.add(spark);
  grp.position.copy(muzzle); grp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  // the muzzle flash light: one the page made up front (npc.rifle.flashLight), never a new one per shot
  const flash = R.flashLight || null; if (flash) { flash.position.copy(muzzle); flash.intensity = 8; }
  scene.add(grp);
  R.fx.push({ grp, flash, t: 0 });
  gun.userData.fired = performance.now();
  return true;
}

/** call every frame after the mixer has posed the skeleton */
export function updateRifle(npc, dt) {
  const R = npc.rifle; if (!R) return;
  const armed = R.stance !== 'carry';
  R.w += ((armed ? 1 : 0) - R.w) * (1 - Math.exp(-dt * 7));
  R.aim += ((R.stance === 'aim' ? 1 : 0) - R.aim) * (1 - Math.exp(-dt * 8));
  R.rec *= Math.exp(-dt * 14); R.cool = Math.max(0, R.cool - dt);
  if (R.fireWhenUp && R.aim > 0.85) fire(npc);
  // effects
  for (const f of R.fx) {
    f.t += dt; const k = Math.max(0, 1 - f.t / 0.6);
    f.grp.children.forEach((m, i) => { m.material.opacity = (i === 0 ? 0.55 : i === 1 ? 0.95 : 1) * k; if (i < 2) m.scale.set(0.4 + 0.6 * k, 0.4 + 0.6 * k, 1); });
    if (f.flash) f.flash.intensity = 8 * Math.exp(-f.t * 18);
  }
  for (const f of R.fx.filter((f) => f.t > 0.6)) { f.grp.removeFromParent(); if (f.flash) f.flash.intensity = 0; f.grp.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); }
  R.fx = R.fx.filter((f) => f.t <= 0.6);

  const gun = npc.gun;
  if (R.w < 0.002) {                                   // fully carried: back in the hand
    if (R.last) { R.touched.forEach((b, i) => { if (b.quaternion.equals(R.last.ours[i])) b.quaternion.copy(R.last.pre[i]); }); R.last = null; }
    if (gun.parent !== R.carry.parent) { R.carry.parent.add(gun); gun.position.copy(R.carry.pos); gun.quaternion.copy(R.carry.q); gun.scale.copy(R.carry.s); }
    return;
  }
  npc.root.updateMatrixWorld(true);
  const B = R.B, W = R.w, A = R.aim * W;
  // the body's frame (from the character root): forward, up, and his right
  const rq = npc.root.getWorldQuaternion(Q());
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(rq), up = new THREE.Vector3(0, 1, 0).applyQuaternion(rq), right = fwd.clone().cross(up);
  // remember the clip's pose of everything we touch, to blend back toward it
  const touched = R.touched ||= [B.Spine1, B.Spine2, B.Neck, B.Head, R.R.up, R.R.fore, R.R.hand, R.L.up, R.L.fore, R.L.hand, ...R.R.fingers.map((f) => f.b), ...R.L.fingers.map((f) => f.b)];
  // bones the clip doesn't animate (the fingers, often) keep whatever we wrote last frame: put them back to the
  // pose from before our edit, or every frame's curl/twist would pile on top of the last one
  if (R.last) touched.forEach((b, i) => { if (b.quaternion.equals(R.last.ours[i])) b.quaternion.copy(R.last.pre[i]); });
  const clipQ = touched.map((b) => b.quaternion.clone());

  // aim: blade the torso (turn right, bringing the left shoulder forward), keep the head on target, cheek down to the stock
  if (A > 0.001) {
    rotateWorld(B.Spine1, _q.setFromAxisAngle(up, -0.22 * A));
    rotateWorld(B.Spine2, _q.setFromAxisAngle(up, -0.2 * A));
    rotateWorld(B.Head, _q.setFromAxisAngle(up, 0.42 * A));
    rotateWorld(B.Neck, _q.setFromAxisAngle(right, -0.22 * A));
    rotateWorld(B.Neck, _q.setFromAxisAngle(fwd, 0.22 * A));
    rotateWorld(B.Head, _q.setFromAxisAngle(right, -0.2 * A));
    rotateWorld(B.Head, _q.setFromAxisAngle(fwd, 0.18 * A));
  }
  // where the rifle goes: butt in the right shoulder pocket; low ready points the muzzle down and across
  // (aiming, the stock rides higher and further in -- the eye has to get down behind the scope)
  const pocket = wpos(R.R.up).addScaledVector(right, -0.055 - 0.05 * A).addScaledVector(fwd, 0.08).addScaledVector(up, -0.035 + 0.1 * A);
  const readyDir = fwd.clone().applyAxisAngle(right, -0.7).applyAxisAngle(up, 0.38);
  const gf = readyDir.clone().lerp(fwd, R.aim).normalize();
  gf.applyAxisAngle(right, 0.09 * R.rec);                                             // recoil: muzzle climbs
  const gu = up.clone().addScaledVector(gf, -up.dot(gf)).normalize();
  const gx = gu.clone().cross(gf);                                                    // the gun's +x (his left)
  const origin = pocket.clone().addScaledVector(gf, 0.355).addScaledVector(gu, -0.018).addScaledVector(gf, -0.05 * R.rec);
  const armedM = new THREE.Matrix4().makeBasis(gx, gu, gf).setPosition(origin);
  const hs = (npc.type?.height ?? 1.85) / 1.85; armedM.scale(new THREE.Vector3(hs, hs, hs));
  // blend the rifle itself from the carry (in the hand) to the shoulder
  let M = armedM;
  if (W < 0.999) {
    const carryM = new THREE.Matrix4().compose(R.carry.pos, R.carry.q, R.carry.s).premultiply(R.carry.parent.matrixWorld);
    const p0 = V(), q0 = Q(), s0 = V(), p1 = V(), q1 = Q(), s1 = V();
    carryM.decompose(p0, q0, s0); armedM.decompose(p1, q1, s1);
    M = new THREE.Matrix4().compose(p0.lerp(p1, W), q0.slerp(q1, W), s0.lerp(s1, W));
  }
  if (gun.parent !== npc.root) { npc.root.add(gun); }
  const local = M.clone().premultiply(npc.root.matrixWorld.clone().invert());
  local.decompose(gun.position, gun.quaternion, gun.scale);
  gun.updateMatrixWorld(true);

  // the hands' targets on the rifle (from the ARMED placement, so the hands travel with it)
  const at = (x, y, z) => new THREE.Vector3(x, y, z).multiplyScalar(hs).applyMatrix4(armedM.clone().scale(new THREE.Vector3(1 / hs, 1 / hs, 1 / hs)));
  const grip = { pt: at(0, -0.035, -0.015), along: gu.clone().multiplyScalar(-0.85).addScaledVector(gf, 0.45).normalize(), palm: gx.clone(), pole: up.clone().negate().addScaledVector(right, 0.5 + 0.5 * A) };
  const fore = { pt: at(0, -0.012, 0.17), along: gf.clone().multiplyScalar(0.5).addScaledVector(gx, -0.85).normalize(), palm: gu.clone(), pole: up.clone().negate().addScaledVector(right, -0.25) };
  solveArm(R.R, grip, hs);
  solveArm(R.L, fore, hs);

  // blend everything toward the clip by (1 - W)
  if (W < 0.999) touched.forEach((b, i) => { b.quaternion.copy(clipQ[i].clone().slerp(b.quaternion, W)); });
  R.last = { pre: clipQ, ours: touched.map((b) => b.quaternion.clone()) };
  npc.root.updateMatrixWorld(true);
}

/** two-bone IK: the wrist onto the target's grip, the hand turned to it, the fingers closed round it */
function solveArm(S, T, hs) {
  // the hand's orientation first (it decides where the wrist must be)
  const palmW = T.palm.clone().addScaledVector(T.along, -T.palm.dot(T.along)).normalize();
  const handQ = basisQ(T.along, palmW, T.along.clone().cross(palmW)).multiply(S.restL.clone().invert());
  const wrist = T.pt.clone().addScaledVector(T.along, -0.07 * hs).addScaledVector(palmW, -0.03 * hs);
  // the elbow
  const Sp = wpos(S.up), Ep = wpos(S.fore), Hp = wpos(S.hand);
  const a = Sp.distanceTo(Ep), b = Ep.distanceTo(Hp);
  const toT = wrist.clone().sub(Sp), d = Math.min(Math.max(toT.length(), Math.abs(a - b) + 1e-3), a + b - 1e-4);
  const dir = toT.normalize();
  const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x));
  const pole = T.pole.clone().addScaledVector(dir, -T.pole.dot(dir)).normalize();
  const E2 = Sp.clone().addScaledVector(dir, x).addScaledVector(pole, h);
  rotateWorld(S.up, _q.setFromUnitVectors(Ep.sub(Sp).normalize(), E2.clone().sub(Sp).normalize()));
  const E3 = wpos(S.fore), H3 = wpos(S.hand);
  const reach = Sp.clone().addScaledVector(dir, d);
  rotateWorld(S.fore, _q.setFromUnitVectors(H3.sub(E3).normalize(), reach.sub(E3).normalize()));
  setWorldQ(S.hand, handQ);
  // fingers: curl each joint toward the palm about the hand's side axis
  const side = T.along.clone().cross(palmW).normalize();
  for (const f of S.fingers) rotateWorld(f.b, _q.setFromAxisAngle(side, f.thumb ? 0.3 : 0.85));
}
