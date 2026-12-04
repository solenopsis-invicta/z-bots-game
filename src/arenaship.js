// A spaceship parked in space beside the Super Melee arena ("Spaceship" by IQTO, Sketchfab,
// CC BY 4.0 -- untouched, assets/arena/spaceship.glb). Scenery: it hovers, bobbing and drifting a little, lights on.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

let TPL = null;
export function loadShip() {
  return (TPL ||= new GLTFLoader().loadAsync('assets/arena/spaceship.glb').then((g) => {
    const m = g.scene, b = new THREE.Box3().setFromObject(m), c = b.getCenter(new THREE.Vector3());
    // its glow, without needing bloom: every emissive part gets a soft additive shell in its own colour (a slightly
    // swollen copy, drawn back-faces only, so it reads as light spilling off the strip)
    const shells = [];
    m.traverse((o) => {
      if (!o.isMesh) return;
      const mat = [o.material].flat()[0], e = mat?.emissive;
      if (!e || e.r + e.g + e.b < 0.05) return;
      const col = e.clone().multiplyScalar(Math.min(1.6, 0.6 * (mat.emissiveIntensity || 1)));
      const glow = new THREE.Mesh(o.geometry, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide, toneMapped: false }));
      o.geometry.computeBoundingBox(); const gc = o.geometry.boundingBox.getCenter(new THREE.Vector3());
      glow.position.copy(gc).multiplyScalar(-0.06); glow.scale.setScalar(1.06);   // (swollen about the part's own middle)
      glow.renderOrder = 2; glow.name = 'glow-shell';
      shells.push([o, glow]);
    });
    for (const [o, glow] of shells) o.add(glow);
    m.position.sub(c);                                    // centred on its middle
    const holder = new THREE.Group(); holder.add(m);
    holder.userData.len = Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
    holder.userData.box = new THREE.Box3(b.min.clone().sub(c), b.max.clone().sub(c));   // its hull, in its own (unscaled) frame
    return holder;
  }));
}

/** park it in space beside the arena: off the arena's long side, a gap clear of all its geometry, a little above
 *  the platforms, side-on to the fight (bounds = the arena's drawn geometry, or its spawn points if that's missing) */
export function parkShip(scene, wz, tpl) {
  const sp = wz.spawns || []; if (!sp.length) return null;
  let box = wz.group ? new THREE.Box3().setFromObject(wz.group) : null;
  if (!box || box.isEmpty() || !Number.isFinite(box.min.x)) { box = new THREE.Box3(); sp.forEach((x) => box.expandByPoint(x.pos)); box.expandByScalar(12); }
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const ys = sp.map((x) => x.pos.y), y = (Math.min(...ys) + Math.max(...ys)) / 2 + 5;
  const len = 24, GAP = 12;
  const alongX = size.x < size.z;                          // the long side runs along z: park off +x (and vice versa)
  const pos = alongX ? new THREE.Vector3(box.max.x + GAP + len * 0.35, y, c.z) : new THREE.Vector3(c.x, y, box.max.z + GAP + len * 0.35);
  const ship = tpl.clone(true);
  ship.scale.setScalar(len / tpl.userData.len);
  ship.position.copy(pos);
  const yaw = alongX ? 0 : Math.PI / 2;                    // nose along the arena's edge: side-on to the fight
  ship.rotation.y = yaw + 0.25;                            // (turned a touch toward it)
  scene.add(ship);
  return { ship, base: pos.clone(), yaw: ship.rotation.y, t: Math.random() * 10, room: GAP, len, box: tpl.userData.box, inv: new THREE.Matrix4() };
}

// ---- solid: its hull is a box that turns and bobs with it
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
/** where a -> b first meets the hull (0..1) and the hull's normal there; null if it doesn't */
export function rayShip(S, a, b) {
  if (!S?.ship.visible) return null;
  _a.copy(a).applyMatrix4(S.inv); _b.copy(b).applyMatrix4(S.inv);
  const d = _b.clone().sub(_a), B = S.box;
  let t0 = 0, t1 = 1, ax = -1, sg = 1;
  for (const k of ['x', 'y', 'z']) {
    if (Math.abs(d[k]) < 1e-9) { if (_a[k] < B.min[k] || _a[k] > B.max[k]) return null; continue; }
    let ta = (B.min[k] - _a[k]) / d[k], tb = (B.max[k] - _a[k]) / d[k], s2 = -1;
    if (ta > tb) { [ta, tb] = [tb, ta]; s2 = 1; }
    if (ta > t0) { t0 = ta; ax = k; sg = s2; }
    t1 = Math.min(t1, tb); if (t0 > t1) return null;
  }
  if (ax < 0) return { fraction: 0, normal: [0, 1, 0], startsolid: true };   // (starting inside the hull)
  const n = new THREE.Vector3(); n[ax] = sg; n.transformDirection(S.ship.matrixWorld);
  return { fraction: t0, normal: [n.x, n.y, n.z], startsolid: false };
}
/** keep a fighter out of the hull: land on top of it (and ride it), or get pushed off the side */
export function pushShip(S, f) {
  if (!S?.ship.visible || !f?.pos || f.dead || f.walkState?.flight) return;
  const p = f.pos.clone().applyMatrix4(S.inv), B = S.box, m = 0.4 / S.ship.scale.x, h = 1.6 / S.ship.scale.x;
  if (p.x < B.min.x - m || p.x > B.max.x + m || p.z < B.min.z - m || p.z > B.max.z + m || p.y > B.max.y + 0.05 / S.ship.scale.x || p.y + h < B.min.y) return;
  const top = B.max.y - p.y;
  if (top < 0.6 / S.ship.scale.x) {                       // feet near the top: stand on the hull
    p.y = B.max.y;
    if (f.walkState) { f.walkState.vz = Math.max(0, f.walkState.vz || 0); f.walkState.fly = null; }
    f.onGround = true;
  } else {                                                 // the side: out the nearest way
    const dx0 = p.x - (B.min.x - m), dx1 = B.max.x + m - p.x, dz0 = p.z - (B.min.z - m), dz1 = B.max.z + m - p.z, dmin = Math.min(dx0, dx1, dz0, dz1);
    if (dmin === dx0) p.x = B.min.x - m; else if (dmin === dx1) p.x = B.max.x + m; else if (dmin === dz0) p.z = B.min.z - m; else p.z = B.max.z + m;
  }
  f.pos.copy(p.applyMatrix4(S.ship.matrixWorld));
}

export function updateShip(S, dt) {
  if (!S) return;
  S.t += dt;
  S.ship.position.set(S.base.x + Math.sin(S.t * 0.21) * 0.4, S.base.y + Math.sin(S.t * 0.7) * 0.35, S.base.z + Math.cos(S.t * 0.17) * 0.4);
  S.ship.rotation.set(Math.sin(S.t * 0.5) * 0.03, S.yaw + Math.sin(S.t * 0.11) * 0.06, Math.sin(S.t * 0.63) * 0.04);
  S.ship.updateMatrixWorld(true); S.inv.copy(S.ship.matrixWorld).invert();
}
