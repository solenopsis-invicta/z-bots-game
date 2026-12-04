// REDCOAT: the Earth Defense Force space marine as a Super Melee fighter (a Void-squad "pawn", like Krobarr and
// Zerot, but a human: the Rocketbox model from src/npcs.js with his armour, visor and rail rifle).
//   * he always moves at low ready, and snaps up to aim while he fires (src/riflepose.js does the arms)
//   * full-auto rifle: white laser bolts that fly (not hitscan), stop at walls, spark on impact
//   * human: lasers glance off his armour, one missile ends him; he collapses instead of shattering
import * as THREE from 'three';
import { setStance, updateRifle } from './riflepose.js';

const RATE = 9;                 // shots a second (while there's charge)
export const SHOTS = 9, RECHARGE = 1.5; // shots a charge (full auto: one second of fire); seconds to refill from empty (a part-used charge tops up too)
const BOLT_SPEED = 72, BOLT_LIFE = 1.1, BOLT_LEN = 1.3;
const MUZZLE = new THREE.Vector3(0, 0.044, 0.95);   // on the rifle (src/railgun.js axes)

// ---- shared bolt look (built once: no new materials or lights mid-fight)
let LOOK = null;
function look() {
  if (LOOK) return LOOK;
  const add = (color, op) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  LOOK = {
    core: new THREE.CapsuleGeometry(0.045, BOLT_LEN, 4, 10).rotateX(Math.PI / 2),
    glow: new THREE.CapsuleGeometry(0.14, BOLT_LEN * 1.05, 4, 12).rotateX(Math.PI / 2),
    coreM: add(0xffffff, 1), glowM: add(0xcfe0ff, 0.5),                 // white laser bolts
    flashG: new THREE.SphereGeometry(0.16, 10, 8), flashM: add(0xf0f6ff, 0.9),
    sparkM: new THREE.PointsMaterial({ color: 0xe8f0ff, size: 0.07, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  };
  return LOOK;
}

/** make the marine for the squad (NPC manager `mgr` has 'spacer_m' loaded) */
export function spawnMarine(squad, VT, pos) {
  const mgr = squad.humans; if (!mgr?.templates?.spacer_m) { console.warn('marine: not loaded'); return null; }
  const npc = mgr.spawn('spacer_m', pos.clone(), 0);
  mgr.npcs = mgr.npcs.filter((n) => n !== npc);                    // the squad drives him, not the NPC wander AI
  if (npc.root.parent !== squad.scene) squad.scene.add(npc.root);
  setStance(npc, 'ready');
  const v = {
    isEnemy: true, human: true, npc, type: VT, root: npc.root, model: npc.model, mats: [], pos: pos.clone(), vel: new THREE.Vector3(),
    facing: 0, char: { id: 'void-marine', height: 1.85 }, hp: VT.hp, dead: false,
    beam: 1, fireT: 1.2 + Math.random(), strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 2, t: Math.random() * 10,
    heatExt: 0, speed: 0, burstT: 0, shotT: 0, lastShot: -9,
    damage: (amt) => squad.damage(v, amt),
  };
  npc.root.position.copy(pos);
  squad.bolts ||= [];
  return v;
}

/** a burst (the CPU): fires for `secs` at whatever aim() returns */
export function marineBurst(v, aim, secs) { v.burstT = secs; v.aimFn = aim; }

/** every frame (player or CPU): stance, clips, the rifle, firing */
export function animateMarine(squad, v, dt) {
  const npc = v.npc, mgr = squad.humans;
  if (v.down !== undefined) return collapse(v, dt, squad);
  v.t += dt;
  v.speed = Math.hypot(v.vel.x, v.vel.z);
  // fire: held trigger (player) or a burst (CPU); the heat meter (Super Melee) can lock it out
  // the rifle's charge: 3 shots; empty locks it until it's full again
  v.shots = Math.min(SHOTS, (v.shots ?? SHOTS) + (SHOTS / RECHARGE) * dt * (v.fireHeld || v.burstT > 0 ? (v.shotLock ? 1 : 0) : 1));
  if (v.shotLock && v.shots >= SHOTS) { v.shotLock = false; if (v.ctl === 'player') try { squad.audio?.blip?.(880, 0.04); } catch { /* */ } }
  v.burstT = Math.max(0, v.burstT - dt);
  if (!v.ctl && v.burstT > 0 && v._seeTgt && v._see === false) v.burstT = 0;   // (a CPU doesn't hose a wall)
  const wants = (v.fireHeld || v.burstT > 0) && !v.wpnOffline && !v.shotLock;
  v.firePower = wants ? 1 : 0;
  const R = npc.rifle;
  setStance(npc, wants || v.fireHeld || v.t - v.lastShot < 0.7 ? 'aim' : 'ready');   // (trigger held through a recharge: stays up)
  v.shotT -= dt;
  if (wants && R && R.aim > 0.6) {
    while (v.shotT <= 0 && !v.shotLock) {
      v.shotT += 1 / RATE; fireBolt(squad, v);
      v.shots -= 1;
      if (v.shots < 1) { v.shots = 0; v.shotLock = true; v.burstT = 0; }   // empty: recharge
    }
  } else v.shotT = Math.max(v.shotT, 0);
  // legs: idle / walk / run by speed (the clips are played at the speed he's really moving)
  const move = v.speed > 3.4 ? 'run' : v.speed > 0.3 ? 'walk' : 'idle';
  if (npc._move !== move) { mgr.play(npc, move, 0.25); npc._move = move; }
  const act = npc.actions[move];
  if (act) act.timeScale = move === 'walk' ? Math.min(2, Math.max(0.7, v.speed / 1.45)) : move === 'run' ? Math.min(1.6, Math.max(0.8, v.speed / 3.8)) : 1;
  npc.mixer.update(dt);
  v.root.position.set(v.pos.x, v.pos.y, v.pos.z);
  v.root.rotation.set(0, v.facing, 0);
  // crouch (C): hips down, feet kept where the clip put them, a lean into the rifle; a smaller, slower target
  v.crouchK = (v.crouchK || 0) + ((v.crouch ? 1 : 0) - (v.crouchK || 0)) * (1 - Math.exp(-dt * 9));
  v.char.height = 1.85 - 0.6 * v.crouchK;
  crouchRestore(v);
  if (v.crouchK > 0.005) crouchPose(v, v.crouchK);
  updateRifle(npc, dt);
  v.hurt = Math.max(0, (v.hurt || 0) - dt);
  v.heatExt = Math.max(0, (v.heatExt || 0) - dt * 1.5);
}

function fireBolt(squad, v) {
  const L = look(), gun = v.npc.gun; gun.updateMatrixWorld(true);
  const from = MUZZLE.clone().applyMatrix4(gun.matrixWorld);
  const at = v.aimFn?.() || from.clone().add(new THREE.Vector3(Math.sin(v.facing), 0, Math.cos(v.facing)).multiplyScalar(30));
  const dir = at.clone().sub(from).normalize();
  // a little spread: it's full auto
  const sp = 1 - 0.6 * (v.crouchK || 0);              // (steadier crouched)
  dir.x += (Math.random() - 0.5) * 0.025 * sp; dir.y += (Math.random() - 0.5) * 0.02 * sp; dir.z += (Math.random() - 0.5) * 0.025 * sp; dir.normalize();
  squad._boltPool ||= [];
  let g = squad._boltPool.pop();
  if (!g) { g = new THREE.Group(); g.add(new THREE.Mesh(L.glow, L.glowM), new THREE.Mesh(L.core, L.coreM)); g.children.forEach((m) => { m.frustumCulled = false; }); squad.scene.add(g); }
  g.visible = true;
  g.position.copy(from).addScaledVector(dir, BOLT_LEN / 2); g.quaternion.setFromUnitVectors(Z_AXIS, dir);
  squad.bolts.push({ g, dir, owner: v, life: BOLT_LIFE, prev: g.position.clone() });
  // muzzle flash (a pooled glowing ball) and the rifle's core pulse; a kick in the shoulder
  squad._flashPool ||= [];
  let f = squad._flashPool.pop();
  if (!f) { f = new THREE.Mesh(L.flashG, L.flashM); squad.scene.add(f); }
  f.visible = true; f.position.copy(from); f.scale.setScalar(0.6);
  squad.flashes ||= []; squad.flashes.push({ m: f, t: 0 });
  gun.userData.pulse = performance.now();
  if (v.npc.rifle) v.npc.rifle.rec = Math.min(1, v.npc.rifle.rec + 0.22);
  v.lastShot = v.t;
  // sound: louder the closer you are
  try {
    const ear = squad.audio?.listener?.getWorldPosition?.(new THREE.Vector3());
    // a squadmate's shots: every other one, softer (yours stay in front; the audio thread stays calm)
    v._snd = !v._snd;
    if (!v.ally || v._snd) squad.audio?.blaster?.((ear ? Math.max(0.15, 1 - from.distanceTo(ear) / 45) : 1) * (v.ally ? 0.45 : 1));
  } catch { /* */ }
}

/** fly the bolts; hit fighters (robots and pawns) or walls */
export function updateBolts(squad, dt) {
  if (!squad.bolts?.length && !squad.flashes?.length && !(squad._sparkSys?.live > 0) && !(squad._boltLight > 0)) return;
  const col = squad.getCollider?.();
  const fighters = [...squad.robots.filter((r) => r.root.visible && !r.dead && r.onMoon !== false), ...squad.list.filter((o) => !o.dead && o.beam >= 1)];
  for (const b of squad.bolts) {
    b.life -= dt;
    const a = b.g.position.clone().addScaledVector(b.dir, BOLT_LEN / 2);           // the bolt's nose
    const step = BOLT_SPEED * dt, c = a.clone().addScaledVector(b.dir, step);
    let hitT = 1, hit = null;
    // walls first
    if (col?.lineTrace) { const tr = col.lineTrace(a, c); if (tr.fraction < 1) hitT = tr.fraction; }
    // fighters: the closest approach of the nose's path to each one's upright axis
    for (const f of fighters) {
      if (f === b.owner || (f.team && f.team === b.owner.team)) continue;   // (no friendly fire in a squad)
      const r = f.hitR ?? (f.human ? 0.38 : 0.62), h = f.char?.height ?? 2;
      const t = segAxis(a, c, f.pos, h, r);
      if (t !== null && t < hitT) { hitT = t; hit = f; }
    }
    if (hitT < 1 || b.life <= 0) {
      const p = a.clone().lerp(c, Math.min(hitT, 1));
      if (hitT < 1) sparks(squad, p, b.dir);
      if (hit) squad.onBoltHit?.(hit, b.owner);
      b.dead = true; b.g.visible = false; (squad._boltPool ||= []).push(b.g);
      continue;
    }
    b.g.position.addScaledVector(b.dir, step);
  }
  squad.bolts = squad.bolts.filter((b) => !b.dead);
  for (const f of squad.flashes || []) { f.t += dt; const k = 1 - f.t / 0.06; f.m.scale.setScalar(0.6 + f.t * 12); if (k <= 0) { f.m.visible = false; (squad._flashPool ||= []).push(f.m); f.dead = true; } }
  squad.flashes = (squad.flashes || []).filter((f) => !f.dead);
  const SP = squad._sparkSys;
  if (SP?.live > 0) {                                    // the shared sparks: fly, fall, and are parked when their time's up
    const pa = SP.pts.geometry.attributes.position; let live = 0;
    for (let i = 0; i < SP.N; i++) {
      if (SP.age[i] < 0) continue;
      SP.age[i] += dt;
      if (SP.age[i] > 0.35) { SP.age[i] = -1; pa.setXYZ(i, 0, -1e4, 0); continue; }
      live++; SP.vel[i * 3 + 1] -= 9 * dt;
      pa.setXYZ(i, pa.getX(i) + SP.vel[i * 3] * dt, pa.getY(i) + SP.vel[i * 3 + 1] * dt, pa.getZ(i) + SP.vel[i * 3 + 2] * dt);
    }
    SP.live = live; pa.needsUpdate = true;
  }
  // the shared impact light (no new lights mid-game)
  if (squad._boltLight > 0) { squad._boltLight = Math.max(0, squad._boltLight - dt * 30); squad.xlight.intensity = squad._boltLight; }
}

/** where along a->c (0..1) the path passes within r of the fighter's axis (feet p, height h); null if it doesn't */
function segAxis(a, c, p, h, r) {
  const d = c.clone().sub(a), len = d.length(); if (len < 1e-6) return null;
  const N = 6;
  for (let i = 0; i <= N; i++) {
    const t = i / N, q = a.clone().addScaledVector(d, t);
    if (q.y < p.y - 0.1 || q.y > p.y + h) continue;
    if (Math.hypot(q.x - p.x, q.z - p.z) < r) return t;
  }
  return null;
}

const Z_AXIS = new THREE.Vector3(0, 0, 1), _sv = new THREE.Vector3();
/** sparks from one shared particle system (made once; slots reused round a ring) -- no new geometry per hit */
function sparks(squad, p, dir) {
  const L = look();
  let SP = squad._sparkSys;
  if (!SP) {
    const N = 720, pos = new Float32Array(N * 3).fill(0); for (let i = 0; i < N; i++) pos[i * 3 + 1] = -1e4;
    const pts = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)), L.sparkM);
    pts.frustumCulled = false; squad.scene.add(pts);
    SP = squad._sparkSys = { N, pts, vel: new Float32Array(N * 3), age: new Float32Array(N).fill(-1), next: 0, live: 0 };
  }
  const pa = SP.pts.geometry.attributes.position;
  for (let k = 0; k < 18; k++) {
    const i = SP.next; SP.next = (SP.next + 1) % SP.N;
    _sv.set(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().addScaledVector(dir, -0.6).normalize().multiplyScalar(3 + Math.random() * 5);
    pa.setXYZ(i, p.x, p.y, p.z); SP.vel.set([_sv.x, _sv.y, _sv.z], i * 3); SP.age[i] = 0;
  }
  SP.live += 18; pa.needsUpdate = true;
  squad.xlight.color.setHex(0xe8f0ff); squad.xlight.position.copy(p); squad._boltLight = 7;
}

// ---- crouch: two-bone leg IK after the clip (no crouch clip exists for the male avatars)
const _a = new THREE.Quaternion(), _b = new THREE.Quaternion();
function setWorldQ(bone, q) { bone.parent.getWorldQuaternion(_b); bone.quaternion.copy(_b.invert().multiply(q)); bone.updateMatrixWorld(true); }
function turn(bone, q) { const r = q.clone(); bone.getWorldQuaternion(_a); setWorldQ(bone, r.multiply(_a)); }
const wp = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
function twoBone(up, lo, end, target, pole) {
  const S = wp(up), E = wp(lo), H = wp(end), a = S.distanceTo(E), b = E.distanceTo(H);
  const to = target.clone().sub(S), d = Math.min(Math.max(to.length(), Math.abs(a - b) + 1e-3), a + b - 1e-4), dir = to.normalize();
  const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x));
  const pl = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  const E2 = S.clone().addScaledVector(dir, x).addScaledVector(pl, h);
  turn(up, new THREE.Quaternion().setFromUnitVectors(E.sub(S).normalize(), E2.sub(S).normalize()));
  const E3 = wp(lo), H3 = wp(end), reach = S.clone().addScaledVector(dir, d);
  turn(lo, new THREE.Quaternion().setFromUnitVectors(H3.sub(E3).normalize(), reach.sub(E3).normalize()));
}
const legBones = (v) => { const m = v.npc.model; return v._legs ||= {
  root: m.getObjectByName('Bip01'), spine: m.getObjectByName('Bip01_Spine'),
  L: ['Thigh', 'Calf', 'Foot'].map((n) => m.getObjectByName(`Bip01_L_${n}`)), R: ['Thigh', 'Calf', 'Foot'].map((n) => m.getObjectByName(`Bip01_R_${n}`)),
}; };
/** undo last frame's crouch on whatever the clip didn't rewrite this frame (else it would pile up) */
function crouchRestore(v) {
  const C = v._crouchMem; if (!C) return;
  if (C.root.position.equals(C.rootOurs)) C.root.position.copy(C.rootPre);
  C.bones.forEach((b, i) => { if (b.quaternion.equals(C.ours[i])) b.quaternion.copy(C.pre[i]); });
  v._crouchMem = null;
}
function crouchPose(v, k) {
  const B = legBones(v);
  if (!B.root || !B.L[0] || !B.R[0]) return;
  const touched = [B.spine, ...B.L, ...B.R].filter(Boolean);
  const mem = { root: B.root, rootPre: B.root.position.clone(), bones: touched, pre: touched.map((b) => b.quaternion.clone()) };
  v.root.updateMatrixWorld(true);
  const fwd = new THREE.Vector3(Math.sin(v.facing), 0, Math.cos(v.facing)), right = fwd.clone().cross(new THREE.Vector3(0, 1, 0));
  // where the clip planted the feet (and how they're turned)
  const feet = ['L', 'R'].map((s) => ({ s, p: wp(B[s][2]), q: B[s][2].getWorldQuaternion(new THREE.Quaternion()) }));
  // the hips drop (and sit back a little)
  const hip = wp(B.root).add(new THREE.Vector3(0, -0.45 * k, 0)).addScaledVector(fwd, -0.06 * k);
  B.root.position.copy(B.root.parent.worldToLocal(hip)); B.root.updateMatrixWorld(true);
  // lean the body into the rifle
  if (B.spine) turn(B.spine, new THREE.Quaternion().setFromAxisAngle(right, -0.32 * k));
  // legs: feet back where they were, knees forward (and a touch out)
  for (const f of feet) {
    const [th, ca, ft] = B[f.s];
    const pole = fwd.clone().addScaledVector(right, f.s === 'R' ? 0.25 : -0.25);
    twoBone(th, ca, ft, f.p, pole);
    setWorldQ(ft, f.q);
  }
  mem.rootOurs = B.root.position.clone(); mem.ours = touched.map((b) => b.quaternion.clone());
  v._crouchMem = mem;
}

/** K.O.: he falls (no shattering: he's a person). Physics: the body topples as a rigid body hinged at the
 *  feet (gravity pulls it over faster and faster), hits the deck, bounces and settles; if he was in the air he
 *  drops first. The rifle leaves his hands and falls on its own, spinning, bouncing, coming to rest. */
export function marineDown(v, squad) {
  v.down = 0; v.firePower = 0; v.fireHeld = false; v.burstT = 0; v.crouch = false;
  // which way he goes: mostly backwards, some to a side
  const back = new THREE.Vector3(-Math.sin(v.facing), 0, -Math.cos(v.facing));
  const side = new THREE.Vector3(Math.cos(v.facing), 0, -Math.sin(v.facing)).multiplyScalar((Math.random() - 0.5) * 1.2);
  const dir = back.add(side).normalize();
  v.fall = { dir, axis: new THREE.Vector3(0, 1, 0).cross(dir).normalize(), ang: 0, angV: 0.9 + Math.random() * 0.8, vy: (v.walkState?.vz || 0) / 32, settled: false, bounces: 0 };
  // the rifle goes its own way
  const npc = v.npc, gun = npc.gun;
  if (gun && squad?.scene) {
    gun.updateMatrixWorld(true);
    const m = gun.matrixWorld.clone(); gun.removeFromParent(); squad.scene.add(gun);
    m.decompose(gun.position, gun.quaternion, gun.scale);
    v.gunFall = { vel: dir.clone().multiplyScalar(-1.2).add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 1.8, (Math.random() - 0.5) * 1.5)),
      spin: new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 8), rest: false };
    npc.rifle = null;                                   // (the hands let go: no more rifle handling)
  }
}

/** the floor under a point (the level's line trace, or the moon's ground); null over the void */
function floorUnder(squad, p) {
  const col = squad?.getCollider?.();
  if (col?.lineTrace) {
    const a = new THREE.Vector3(p.x, p.y + 1.2, p.z), b = new THREE.Vector3(p.x, p.y - 60, p.z), tr = col.lineTrace(a, b);
    return tr.fraction < 1 && !tr.startsolid ? a.lerp(b, tr.fraction).y : null;
  }
  return col?.groundAt ? col.groundAt(p.x, p.z) : 0;
}

function collapse(v, dt, squad) {
  const F = v.fall; if (!F) return;
  v.down = Math.min(1, v.down + dt / 0.9);
  // the clip winds down (limp), the knees go
  v.npc.mixer.update(dt * Math.max(0, 1 - v.down * 1.6));
  v.crouchK = Math.min(0.45, (v.crouchK || 0) + dt * 0.9);
  // drop: gravity until the floor (over the void: keep falling)
  const fy = floorUnder(squad, v.pos);
  if (fy === null || v.pos.y > fy + 0.01 || F.vy > 0) {
    F.vy -= 9.8 * dt; v.pos.y += F.vy * dt;
    if (fy !== null && v.pos.y < fy) { v.pos.y = fy; F.vy = Math.abs(F.vy) > 2 ? -F.vy * 0.2 : 0; }
  }
  // topple: a rod hinged at the feet (I = mL^2/3): angular acceleration = 3g/(2L) sin(angle)
  if (!F.settled) {
    const L = 1.7, LIE = 1.44;                          // (lying on his back: the pack and shoulders keep him a touch off flat)
    F.angV += (3 * 9.8 / (2 * L)) * Math.sin(Math.max(0.05, F.ang)) * dt;
    F.ang += F.angV * dt;
    if (F.ang >= LIE) {                                 // the deck: a hard landing, a small bounce or two
      F.ang = LIE; F.bounces++;
      F.angV = -F.angV * (F.bounces === 1 ? 0.28 : 0.15);
      if (Math.abs(F.angV) < 0.4 || F.bounces > 3) { F.settled = true; F.angV = 0; }
    }
  }
  v.root.position.set(v.pos.x, v.pos.y, v.pos.z);
  v.root.quaternion.setFromAxisAngle(F.axis, F.ang).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), v.facing));
  if (v.crouchK > 0.005) { crouchRestore(v); crouchPose(v, v.crouchK); }
  // the rifle: thrown clear, tumbling, bouncing on the floor, then still
  const G = v.gunFall, gun = v.npc.gun;
  if (G && gun && !G.rest) {
    G.vel.y -= 9.8 * dt;
    gun.position.addScaledVector(G.vel, dt);
    gun.rotation.x += G.spin.x * dt; gun.rotation.y += G.spin.y * dt; gun.rotation.z += G.spin.z * dt;
    const gy = floorUnder(squad, gun.position);
    if (gy !== null && gun.position.y < gy + 0.05) {
      gun.position.y = gy + 0.05;
      if (Math.abs(G.vel.y) > 1) { G.vel.y = -G.vel.y * 0.3; G.vel.x *= 0.55; G.vel.z *= 0.55; G.spin.multiplyScalar(0.45); }
      else { G.rest = true; gun.rotation.x = 0; gun.rotation.z = Math.PI / 2 * Math.sign(gun.rotation.z || 1); }   // lies on its side
    }
    if (gy === null && gun.position.y < v.pos.y - 40) G.rest = true;   // (gone over the edge)
  }
}

export function clearBolts(squad) {
  for (const b of squad.bolts || []) { b.g.visible = false; (squad._boltPool ||= []).push(b.g); }
  for (const f of squad.flashes || []) { f.m.visible = false; (squad._flashPool ||= []).push(f.m); }
  const SP = squad._sparkSys;
  if (SP) { SP.age.fill(-1); const pa = SP.pts.geometry.attributes.position; for (let i = 0; i < SP.N; i++) pa.setY(i, -1e4); pa.needsUpdate = true; SP.live = 0; }
  squad.bolts = []; squad.flashes = [];
}
