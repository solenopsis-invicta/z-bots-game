// The space marine's long-range rail rifle (an original design, modelled in code): split twin rails with a red
// core channel between them, coil collars, a long scope, a skeletal stock, an under-barrel capacitor pack and a
// forked muzzle. Black gunmetal with crimson accents. The core charges up slowly and flashes.
// Axes: +z = barrel (forward), +y = up, origin = the middle of the grip where the hand closes.
import * as THREE from 'three';

let MATS = null;
function mats() {
  if (MATS) return MATS;
  MATS = {
    body: new THREE.MeshStandardMaterial({ color: 0x1b1d22, metalness: 0.85, roughness: 0.38 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x0c0d10, metalness: 0.6, roughness: 0.6 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x8d939c, metalness: 1, roughness: 0.25 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x8c0b12, metalness: 0.7, roughness: 0.35 }),
    core: new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff1a1a, emissiveIntensity: 1.5, toneMapped: false }),
    light: new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2a1a, emissiveIntensity: 2, toneMapped: false }),
    lens: new THREE.MeshStandardMaterial({ color: 0x080000, emissive: 0x7a0000, emissiveIntensity: 1, metalness: 1, roughness: 0.05 }),
  };
  return MATS;
}

/** a side-profile (x = forward, y = up, metres) extruded w wide, bevelled, turned so profile x -> +z */
function slab(pts, w, holes = [], bevel = 0.004) {
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) sh.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ExtrudeGeometry(sh, { depth: w - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -(w - 2 * bevel) / 2);
  g.rotateY(-Math.PI / 2);                 // profile x -> +z
  g.computeVertexNormals();
  return g;
}
const box = (w, h, l) => new THREE.BoxGeometry(w, h, l);
/** a cylinder along z */
const tube = (r, l, seg = 20, r2 = r) => { const g = new THREE.CylinderGeometry(r2, r, l, seg); g.rotateX(Math.PI / 2); return g; };

export function makeRailgun() {
  const M = mats(), G = new THREE.Group(); G.name = 'railgun';
  const add = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; G.add(m); return m; };
  // grip (raked back) and trigger guard
  add(slab([[-0.035, 0.02], [0.022, 0.02], [0.004, -0.1], [-0.05, -0.1], [-0.055, -0.088]], 0.032), M.dark);
  add(slab([[0.012, 0.0], [0.07, 0.0], [0.07, -0.006], [0.05, -0.04], [0.012, -0.045]], 0.012, [[[0.02, -0.006], [0.058, -0.006], [0.044, -0.033], [0.02, -0.036]]], 0.002), M.body);
  add(box(0.006, 0.022, 0.008), M.trim, 0, -0.016, 0.034);                          // trigger
  // receiver
  add(slab([[-0.12, 0.01], [0.2, 0.01], [0.225, 0.03], [0.225, 0.07], [0.19, 0.088], [-0.08, 0.088], [-0.12, 0.062]], 0.062), M.body);
  add(box(0.064, 0.008, 0.26), M.trim, 0, 0.05, 0.05);                               // crimson waist stripe
  add(box(0.066, 0.016, 0.07), M.dark, 0, 0.03, 0.12);                               // side cell housing
  add(tube(0.012, 0.06, 14), M.steel, 0.034, 0.03, 0.12);                            // power cell cap
  // skeletal stock + butt pad
  // (length of pull ~0.35 m: butt pad at z -0.355, so both hands reach when it's shouldered)
  add(slab([[-0.115, 0.075], [-0.115, 0.0], [-0.24, -0.04], [-0.33, -0.052], [-0.345, -0.04], [-0.345, 0.075], [-0.31, 0.088], [-0.17, 0.088]], 0.04,
    [[[-0.315, 0.058], [-0.155, 0.058], [-0.155, 0.034], [-0.24, -0.005], [-0.315, -0.02]]]), M.body);
  add(box(0.046, 0.14, 0.016), M.trim, 0, 0.018, -0.352);
  // barrel: two rails over/under a glowing core, held by coil collars
  const B0 = 0.22, B1 = 0.86, BL = B1 - B0, BC = (B0 + B1) / 2, YC = 0.044;
  add(box(0.03, 0.014, BL), M.body, 0, YC + 0.022, BC);
  add(box(0.03, 0.014, BL), M.body, 0, YC - 0.022, BC);
  add(box(0.004, 0.006, BL), M.steel, 0, YC + 0.013, BC);                            // rail faces
  add(box(0.004, 0.006, BL), M.steel, 0, YC - 0.013, BC);
  const core = add(box(0.012, 0.012, BL - 0.02), M.core, 0, YC, BC);
  add(box(0.018, 0.03, BL - 0.04), M.dark, 0, YC, BC - 0.01);                        // the spine behind the core (keeps it slim from the side)
  for (const z of [0.3, 0.43, 0.56, 0.69, 0.8]) {
    add(new THREE.CylinderGeometry(0.036, 0.036, 0.024, 8).rotateX(Math.PI / 2).rotateZ(Math.PI / 8), M.body, 0, YC, z);
    add(new THREE.TorusGeometry(0.036, 0.0035, 6, 8).rotateZ(Math.PI / 8), M.trim, 0, YC, z + 0.013);
  }
  // forked muzzle: the rails run on past the core into chamfered prongs
  add(slab([[0, 0], [0.09, 0], [0.068, 0.014], [0, 0.014]], 0.03, [], 0.002), M.body, 0, YC + 0.015, B1);      // upper prong, chamfered on top
  add(slab([[0, 0], [0.068, 0], [0.09, 0.014], [0, 0.014]], 0.03, [], 0.002), M.body, 0, YC - 0.029, B1);      // lower prong, chamfered underneath
  for (const s of [1, -1]) add(box(0.032, 0.004, 0.02), M.trim, 0, YC + 0.031 * s, B1 + 0.03);
  // under-barrel capacitor pack with status lights
  add(slab([[0.23, -0.04], [0.5, -0.04], [0.53, -0.02], [0.53, 0.012], [0.23, 0.012]], 0.05), M.body);
  for (let i = 0; i < 4; i++) for (const s of [1, -1]) add(box(0.002, 0.008, 0.03), M.light, 0.026 * s, -0.02, 0.27 + i * 0.06);
  // long scope on two mounts
  const SY = 0.122;
  add(box(0.016, 0.03, 0.02), M.body, 0, 0.1, -0.02); add(box(0.016, 0.03, 0.02), M.body, 0, 0.1, 0.15);
  add(tube(0.019, 0.24, 20), M.body, 0, SY, 0.065);
  add(tube(0.026, 0.05, 20, 0.019), M.body, 0, SY, 0.205);                          // objective bell
  add(tube(0.023, 0.04, 20), M.dark, 0, SY, -0.07);                                  // eyepiece
  add(new THREE.CircleGeometry(0.023, 20), M.lens, 0, SY, 0.231);
  add(new THREE.TorusGeometry(0.026, 0.003, 6, 20), M.trim, 0, SY, 0.231);
  add(new THREE.CylinderGeometry(0.008, 0.008, 0.016, 12), M.dark, 0.022, SY, 0.06).rotation.z = Math.PI / 2;   // turret

  // the charge cycle: a slow build, a flash, a fade
  G.userData.fired = 0;                                   // (src/riflepose.js sets this on a shot)
  const t0 = performance.now();
  core.onBeforeRender = () => {
    const now = performance.now();
    if (now - (G.userData.pulse || 0) < 90) { M.core.emissiveIntensity = 7; M.light.emissiveIntensity = 3; return; }   // a full-auto shot
    if (now - G.userData.fired < 900) {                     // just fired: a blinding discharge, then dark, then recharging
      const f = (now - G.userData.fired) / 1000;
      M.core.emissiveIntensity = f < 0.08 ? 12 : 0.15 + 0.35 * (f / 0.9); M.light.emissiveIntensity = 0.3; return;
    }
    const t = ((now - Math.max(t0, G.userData.fired + 900)) / 1000) % 3.2;
    const k = t < 2.6 ? 0.5 + 1.6 * (t / 2.6) ** 2 : 2.1 + 5 * Math.exp(-(t - 2.6) * 9);
    M.core.emissiveIntensity = k;
    M.light.emissiveIntensity = 1.2 + 0.8 * (t / 3.2);
  };
  core.frustumCulled = false;
  return G;
}

/** put the rifle in the character's right hand, carried at the side, barrel forward. Oriented from the hand's
 *  REST frame (pose-independent; see src/visor.js) so it fits whatever pose he spawns in. */
export function attachRailgun(npc, { side = 'R', grip = 0.075, pitch = 0.5 } = {}) {
  npc.root.updateMatrixWorld(true);
  let hand = null, sm = null;
  npc.model.traverse((o) => { if (o.isBone && !hand && new RegExp(`${side}_?Hand$`, 'i').test(o.name)) hand = o; if (o.isSkinnedMesh && !sm) sm = o; });
  if (!hand || !sm) { console.warn('railgun: no hand bone'); return null; }
  const restRot = new THREE.Matrix4().extractRotation(sm.skeleton.boneInverses[sm.skeleton.bones.indexOf(hand)]);
  // down the fingers (the average of the finger bones), in the hand's frame; at rest the arm points that way
  const fingers = hand.children.filter((c) => c.isBone);
  const along = fingers.reduce((s, c) => s.add(c.position), new THREE.Vector3()).normalize();
  const fwd = new THREE.Vector3(0, 0, 1).applyMatrix4(restRot).normalize();         // the body's forward
  fwd.addScaledVector(along, -fwd.dot(along)).normalize();
  const up = along.clone().negate();                                                 // the gun's up: back toward the elbow
  const x = new THREE.Vector3().crossVectors(up, fwd);
  const gun = makeRailgun();
  gun.matrixAutoUpdate = true;
  gun.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up, fwd));
  gun.rotateX(pitch);                       // carried at low ready: muzzle a little down (the hand's rest angle tips it up)
  const unit = 1 / new THREE.Vector3().setFromMatrixScale(hand.matrixWorld).x;       // bone units per metre
  gun.scale.setScalar(unit * ((npc.type?.height ?? 1.85) / 1.85));
  gun.position.copy(along).multiplyScalar(grip * unit);
  hand.add(gun);
  npc.gun = gun;
  return gun;
}
