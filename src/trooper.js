// The EDF trooper's body: the Sketchfab "Sci-Fi Soldier / Futuristic Combat Trooper" (ART_LOLL, CC BY 4.0), shipped
// untouched as a static GLB, skinned at load onto the Rocketbox skeleton the human clips are made for, with the
// weights baked offline (tools/spacesoldier/rig_new.mjs -> skin.json). The Rocketbox body it replaces is dropped.
import * as THREE from 'three';

/** model: a loaded + normalised Rocketbox FBX (its skeleton); body: the trooper GLB's scene; S: skin.json.
 *  Replaces the model's own skinned body with the trooper's meshes, bound to the same skeleton. */
export function bindTrooper(model, body, S) {
  let old = null; model.traverse((o) => { if (o.isSkinnedMesh && !old) old = o; });
  if (!old) throw new Error('trooper: no skeleton to bind to');
  const byName = new Map(); old.skeleton.bones.forEach((b) => byName.set(b.name, b));
  const bones = S.bones.map((n) => byName.get(n));
  if (bones.some((b) => !b)) throw new Error('trooper: skeleton bones do not match the skin');
  // the bind pose (the skeleton with its arms lowered to the trooper's A-pose); the rest pose is put back after
  const rest = bones.map((b) => b.quaternion.clone());
  bones.forEach((b, i) => b.quaternion.fromArray(S.pose[i]));
  model.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const parent = old.parent, parentInv = parent.matrixWorld.clone().invert();
  // where the trooper sits: scaled to 1.85 m and moved onto the skeleton (world space of the normalised model)
  const place = new THREE.Matrix4().makeTranslation(...S.off).multiply(new THREE.Matrix4().makeScale(S.k, S.k, S.k));
  body.updateMatrixWorld(true);
  const made = [];
  body.traverse((o) => {
    if (!o.isMesh) return;
    const W = S.meshes[o.name];
    if (!W || W.verts !== o.geometry.attributes.position.count) { console.warn('trooper: no weights for', o.name); return; }
    const geo = o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);                               // bake the GLB's own node transforms
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(W.idx), 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Float32Array.from(W.w, (x) => x / 255), 4));
    const m = new THREE.SkinnedMesh(geo, o.material);
    m.name = 'trooper_' + o.name; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    m.matrixAutoUpdate = true;
    new THREE.Matrix4().multiplyMatrices(parentInv, place).decompose(m.position, m.quaternion, m.scale);
    parent.add(m); m.updateMatrixWorld(true);
    m.bind(skeleton, m.matrixWorld);
    made.push(m);
  });
  // the old body goes; the skeleton returns to its own rest (the clips drive it from there)
  old.removeFromParent();
  bones.forEach((b, i) => b.quaternion.copy(rest[i]));
  model.updateMatrixWorld(true);
  return made;
}
