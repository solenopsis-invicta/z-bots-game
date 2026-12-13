import * as THREE from 'three';
import { asset } from './tier.js';
import { withKTX2 } from './ktx.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
// model geometry decodes on background threads (not the main thread): the loading screen and menu stay smooth
if (typeof Worker !== 'undefined') MeshoptDecoder.useWorkers?.(Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)));

const MODEL_HEIGHT = 2.65;
const DECK_LIMIT = 4.9;

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
const easeOut = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

/** phosphor glow: every strongly red part of the paint gives off its own red light. Normally it breathes slowly; while
 *  the robot overheats it flashes like an aircraft beacon. Done in the shader from the paint colour (no extra texture),
 *  so it follows the paint exactly on every asset tier. U = the robot's own { uGlowT, uBeacon } uniforms. */
function phosphor(m, U) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlowT, uBeacon;\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 c = diffuseColor.rgb;                                  // (linear paint colour)
        // how red this spot is: saturated reds only (not the blues, whites, or pinkish silver), times its zone's strength
        float d = c.r - max(c.g, c.b);
        float red = smoothstep(0.06, 0.20, d) * smoothstep(0.55, 0.8, d / max(c.r, 1e-3)) * vGlow;
        // calm: a slow breath (4.5 s) up to the same peak, lingering low
        float br = pow(0.5 - 0.5 * cos(uGlowT * 6.2832 / 4.5), 1.6);
        float calm = 0.9 + 5.3 * br;
        // overheating: a steady glow plus a beacon flash every 1.2 s (sharp rise, quick fade)
        float ph = fract(uGlowT / 1.2);
        float hot = 1.2 + 5.0 * smoothstep(0.0, 0.025, ph) * exp(-ph * 9.0);
        totalEmissiveRadiance += c * vec3(1.0, 0.55, 0.6) * red * mix(calm, hot, uBeacon);   // glows its own red (a touch hot)
      }`)
      // zones stronger than 1 (the face) shine less: the silver round it stops flaring brighter than the glow
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { float dull = mix(1.0, 0.3, clamp(vGlow - 1.0, 0.0, 1.0));
        reflectedLight.directSpecular *= dull; reflectedLight.indirectSpecular *= dull; }`);
  };
  m.customProgramCacheKey = () => 'phosphor-red';
  m.needsUpdate = true;
}

const MODEL_CACHE = new Map();                 // model url -> the loaded glTF (kept untouched; robots clone it)

export class Xeno {
  constructor(scene, { onPower, char } = {}) {
    this.scene = scene;
    this.onPower = onPower;
    // per-character tuning (src/chars.js); defaults are Xeno's
    this.char = { name: 'XENO', height: MODEL_HEIGHT, legLength: 1.07, elbowRest: 0.12, neck: true, start: [0, 0, 0], ...(char || {}) };
    this.auto = false;      // true: wander and play animations on its own (not player-controlled)
    this.lavaDepth = 0;     // how deep it is standing in lava (m)
    this.ai = { t: 2 + Math.random() * 2, target: null, mode: 'idle' };

    this.root = new THREE.Group();
    this.root.name = 'XenoRoot';
    scene.add(this.root);

    this.model = null;
    this.head = null;
    this.baseY = 0;
    this.ready = false;

    this.pos = new THREE.Vector3().fromArray(this.char.start);
    this.home = this.pos.clone();      // reset point and centre of the autonomous wander
    this.homeFacing = 0;
    this.wanderRadius = 3.8;
    this.collider = null;              // level collision (BSPCollider), set by the level
    this.vel = new THREE.Vector3();
    this.maxSpeed = 4.6;      // twice the old pace (walk and run both scale off this)
    this.facing = 0;
    this.facingTarget = 0;

    this.headYaw = 0;
    this.headPitch = 0;
    this.headYawTarget = 0;
    this.headPitchTarget = 0;

    this.stepPhase = 0;
    this.time = 0;
    this.glance = 0;
    this.glanceTimer = 6 + Math.random() * 4;

    this.state = 'idle';
    this.stateT = 0;
    this.powerOffset = 0;
    this.powerFired = false;
    this.neckRingMat = null;
    this.flash = 0;

    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
  }

  async load(url, onProgress) {
    url = asset(url);                                  // (the low-spec copy on weak GPUs)
    // one download + parse per model file: every robot (the copies for Super Melee teams too) gets a clone of the
    // untouched original, sharing its geometry and textures (a copy costs almost nothing, and no GPU memory twice)
    let P = MODEL_CACHE.get(url);
    if (!P) {
      const loader = withKTX2(new GLTFLoader());
      loader.setMeshoptDecoder(MeshoptDecoder);
      P = loader.loadAsync(url, (e) => { if (onProgress && e.total) onProgress(Math.min(1, e.loaded / e.total)); });
      MODEL_CACHE.set(url, P);
    }
    const gltf = await P;
    const model = gltf.scene.clone(true);
    model.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(model);
    const s = this.char.height / (box.max.y - box.min.y);
    model.scale.setScalar(s);
    model.updateMatrixWorld(true);
    box.setFromObject(model);
    this.baseY = -box.min.y;
    model.position.set(-(box.min.x + box.max.x) / 2, this.baseY, -(box.min.z + box.max.z) / 2);

    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      // where it glows: redGlow = { part: true (all its red) | { x, y, z: [min, max], strength } (a box, in the model
      // file's own coordinates; strength > 1 glows harder and shines less) }; each vertex gets that weight (computed
      // once per geometry, shared by every copy)
      let zone = null;
      if (this.char.redGlow) for (let p = o; p && zone === null; p = p.parent) if (p.name in this.char.redGlow) zone = this.char.redGlow[p.name];
      if (zone && !o.geometry.attributes.aGlow) {
        const M = new THREE.Matrix4().copy(model.matrixWorld).invert().multiply(o.matrixWorld);
        const pos = o.geometry.attributes.position, w = new Float32Array(pos.count), v = new THREE.Vector3();
        const inR = (r, x) => !r || (x >= r[0] && x <= r[1]);
        for (let i = 0; i < pos.count; i++) {
          if (zone === true) { w[i] = 1; continue; }
          v.fromBufferAttribute(pos, i).applyMatrix4(M);
          w[i] = inR(zone.x, v.x) && inR(zone.y, v.y) && inR(zone.z, v.z) ? (zone.strength ?? 1) : 0;
        }
        o.geometry.setAttribute('aGlow', new THREE.BufferAttribute(w, 1));
      }
      if (zone) {                                    // (its own copies: each robot glows on its own clock and heat)
        this.glowU ||= { uGlowT: { value: 0 }, uBeacon: { value: 0 } };
        for (let k = 0; k < mats.length; k++) { mats[k] = mats[k].clone(); phosphor(mats[k], this.glowU); }
        o.material = Array.isArray(o.material) ? mats : mats[0];
      }
      for (const m of mats) {
        m.envMapIntensity = 0.9;
        if (m.normalScale) m.normalScale.set(1, 1);
      }
    });

    this.root.add(model);
    this.model = model;
    this.head = model.getObjectByName('Head');
    // Each moving part rotates on a pivot group placed at its true joint (stored in the
    // node extras by tools/split.mjs) — the mesh node's own origin is moved by meshopt
    // quantization, so rotating the mesh directly would pivot around the wrong point.
    model.updateMatrixWorld(true);
    const pivotFor = (mesh) => {
      if (!mesh) return null;
      const g = new THREE.Group();
      g.name = mesh.name + 'Pivot';
      if (mesh.userData.pivot) g.position.fromArray(mesh.userData.pivot);
      else g.position.copy(mesh.position);
      // child joints (forearm, shin) hang under their parent joint's pivot
      const parentPivot = mesh.userData.parent && model.getObjectByName(mesh.userData.parent + 'Pivot');
      (parentPivot || mesh.parent).add(g);
      if (parentPivot) { parentPivot.updateMatrixWorld(true); g.position.copy(parentPivot.worldToLocal(mesh.parent.localToWorld(g.position.clone()))); }
      g.updateMatrixWorld(true);
      g.attach(mesh);
      return g;
    };
    this.headPivot = pivotFor(this.head);
    // limbs: shoulder + hip drums rotate about local x; elbows twist (y) and bend (x); knees bend (x)
    this.joints = {};
    for (const n of ['ArmR', 'ArmL', 'LegR', 'LegL', 'ForearmR', 'ForearmL', 'ShinR', 'ShinL']) {
      const m = model.getObjectByName(n);
      if (m) this.joints[n] = { mesh: m, pivot: pivotFor(m) };
    }
    this.armR = this.joints.ArmR?.mesh; this.armL = this.joints.ArmL?.mesh;
    this.armRPivot = this.joints.ArmR?.pivot; this.armLPivot = this.joints.ArmL?.pivot;
    this.armRAng = 0; this.armLAng = 0;
    this.armPose = this.armPose || null; // { r, l } radians, forward-positive, overrides animation
    // smoothed joint angles (radians). arm/hip: forward-positive swing; elbow: forward bend;
    // twist: forearm roll about the rubber ring axis; knee: backward bend
    this.ja = { elbowR: 0, elbowL: 0, twistR: 0, twistL: 0, hipR: 0, hipL: 0, kneeR: 0, kneeL: 0 };
    this.pose = this.pose || null;   // partial override of { armR, armL, elbowR, ... } in radians

    if (this.head && this.char.neck) { this.buildNeck(); this.buildNeckBase(); }
    this.ready = true;
    return this;
  }

  buildNeck() {
    const g = new THREE.Group();
    g.name = 'NeckJoint';

    const metal = new THREE.MeshStandardMaterial({
      color: 0x3a4550, metalness: 0.82, roughness: 0.48, envMapIntensity: 1.3,
    });
    const dark = new THREE.MeshStandardMaterial({
      color: 0x20272f, metalness: 0.9, roughness: 0.42, envMapIntensity: 1.1,
    });

    const core = new THREE.Mesh(new THREE.SphereGeometry(0.232, 32, 24), metal);
    core.position.set(0, 0.145, -0.005);
    core.castShadow = true;
    core.receiveShadow = true;
    g.add(core);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.262, 0.278, 0.07, 40), dark);
    cap.position.set(0, -0.012, -0.01);
    cap.castShadow = true;
    g.add(cap);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.232, 0.3, 36), metal);
    collar.position.set(0, -0.16, -0.01);
    collar.castShadow = true;
    collar.receiveShadow = true;
    g.add(collar);

    const throat = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.24, 20), dark);
    throat.position.set(0, -0.06, -0.195);
    throat.castShadow = true;
    g.add(throat);

    // (the glowing red neck rings were removed: they showed through the helmet)

    if (!this.isTwin) {                            // (copies made for Super Melee don't add lights: a new light recompiles every shader)
      const fill = new THREE.PointLight(0x9fdcff, 1.1, 1.1, 2);
      fill.position.set(0, -0.08, -0.08);
      g.add(fill);
    }

    this.head.add(g);
  }

  buildNeckBase() {
    const g = new THREE.Group();
    g.name = 'NeckBase';
    g.position.set(0, 0.52, -0.03);

    const metal = new THREE.MeshStandardMaterial({
      color: 0x333d48, metalness: 0.85, roughness: 0.5, envMapIntensity: 1.2,
    });
    const dark = new THREE.MeshStandardMaterial({
      color: 0x1d242c, metalness: 0.9, roughness: 0.45,
    });

    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.19, 0.34, 32), metal);
    column.position.set(0, 0.0, 0);
    column.castShadow = true;
    g.add(column);

    const throat = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.17, 0.1), dark);
    throat.position.set(0, -0.01, -0.155);
    throat.rotation.x = -0.12;
    throat.castShadow = true;
    g.add(throat);

    this.model.add(g);
    this.neckBase = g;
  }

  play(name) {
    this.state = name;
    this.stateT = 0;
    this.powerFired = false;
    if (name !== 'power') this.flash = 0;
  }

  reset() {
    this.pos.copy(this.home);
    this.vel.set(0, 0, 0);
    if (this.walkState) this.walkState.vz = 0;
    this.facing = this.homeFacing || 0;
    this.facingTarget = this.facing;
    this.headYaw = 0;
    this.headPitch = 0;
    this.play('idle');
  }

  update(dt, t, camera, move) {
    if (!this.ready) return;
    this.time = t;
    if (this.glowU) {
      // the beacon while overheating (thermal emergency, or the hull hot enough to steam); ?? lets a page force it
      const v = this.vitals, hot = this.forceBeacon ?? !!(v && (v.emerg || v.s?.hull > 120));
      this.glowU.uGlowT.value = t;
      this.glowU.uBeacon.value = damp(this.glowU.uBeacon.value, hot ? 1 : 0, 4, dt);
    }
    this.stateT += dt;

    // ---- locomotion ------------------------------------------------------
    const camF = this._v.set(0, 0, 0);
    camera.getWorldDirection(camF);
    camF.y = 0;
    if (camF.lengthSq() < 1e-4) camF.set(0, 0, -1);
    camF.normalize();
    const camR = this._v2.set(-camF.z, 0, camF.x);

    const desired = camF.clone().multiplyScalar(move.y).addScaledVector(camR, move.x);
    if (this.auto) this.think(dt, desired);
    if (this.state === 'walk' && this.stateT < 9.5) {
      // demo: stroll a circle round the deck (tangent + a pull towards radius 2.6)
      const hx = this.pos.x - this.home.x, hz = this.pos.z - this.home.z;
      const r0 = Math.hypot(hx, hz) || 0.001;
      const tx = -hz / r0, tz = hx / r0;
      const pull = (2.6 - r0) * 0.9;
      desired.set(tx + (hx / r0) * pull, 0, tz + (hz / r0) * pull);
      if (r0 < 0.4) desired.set(1, 0, 0.3);
      desired.multiplyScalar(this.stateT < 0.6 ? this.stateT / 0.6 : 1);
    }
    const hasInput = desired.lengthSq() > 0.001;
    // walk by default, Shift runs; the demo walk and the autonomous robot stroll
    if (hasInput) desired.normalize().multiplyScalar(this.maxSpeed * (this.state === 'walk' ? 0.7 : this.auto ? (this.aiRun ? 1 : 0.62) : move.run ? 1 : 0.62));
    if (this.lavaDepth > 0.25) desired.multiplyScalar(0.55);   // sloshing through molten rock is slow going

    const accel = hasInput ? 11 : 7;
    this.vel.x = damp(this.vel.x, desired.x, accel, dt);
    this.vel.z = damp(this.vel.z, desired.z, accel, dt);
    if (this.vel.lengthSq() < 1e-4) this.vel.set(0, 0, 0);

    if (this.collider) {
      // level geometry: slide along walls, step up curbs/stairs, follow the ground
      this.walkState = this.walkState || { vz: 0 };
      const before = this.pos.clone();
      // wading in lava: a higher step lets him climb back out over the pool's edge
      const res = this.collider.walk(this.pos, this.vel.clone().multiplyScalar(dt), this.walkState, dt, this.lavaDepth > 0.05 ? { stepUp: 64 } : undefined);
      this.pos.copy(res.pos);
      // lava pools are waist deep for robots: stand on a virtual floor at waist height below the surface
      const top = this.collider.lavaTopAt ? this.collider.lavaTopAt(this.pos) : null;
      if (top !== null) {
        const floor = top - this.char.height * 0.5;
        if (this.pos.y < floor) { this.pos.y = floor; this.walkState.vz = 0; }
        this.lavaTop = top;
        // the pools are shallow, so the body also sinks visually: about chest deep while wading
        this.sinkTarget = Math.max(0, this.pos.y - (top - this.char.height * 0.62));
      } else this.sinkTarget = 0;
      this.sink = (this.sink || 0) + ((this.sinkTarget || 0) - (this.sink || 0)) * (1 - Math.exp(-2.5 * dt));
      this.lavaDepth = top !== null ? Math.max(0, top - (this.pos.y - this.sink)) : 0;
      // embedded in the floor or a wall (box can't move at all)? pop out to the nearest free spot
      if (this.collider.boxStuck && this.collider.boxStuck(this.pos)) {
        const f = this.collider.freeSpot(this.pos);
        if (f) { this.pos.set(f.x, f.y, f.z); this.walkState.vz = 0; this.vel.set(0, 0, 0); }
      }
      this.unstick();   // no part of the body may end up inside a wall
      // what actually happened becomes the velocity (walking into a wall stops the legs)
      if (dt > 0) { this.vel.x = (this.pos.x - before.x) / dt; this.vel.z = (this.pos.z - before.z) / dt; }
      if (this.auto && this.ai.mode === 'walk' && this.vel.lengthSq() < 0.05 && hasInput) this.ai.t = Math.min(this.ai.t, 0.3);  // blocked: pick another spot
    } else this.pos.addScaledVector(this.vel, dt);
    const r = this.collider || this.inLevel ? 0 : Math.hypot(this.pos.x, this.pos.z);   // the deck limit only applies in the lab
    if (r > DECK_LIMIT) {
      const n = this.pos.clone().setY(0).divideScalar(r);
      this.pos.x = n.x * DECK_LIMIT;
      this.pos.z = n.z * DECK_LIMIT;
      this.vel.multiplyScalar(0.2);
    }

    const speed = this.vel.length();
    if (speed > 0.18) this.facingTarget = Math.atan2(this.vel.x, this.vel.z);
    if (this.aimYaw !== undefined && this.aimYaw !== null) this.facingTarget = this.aimYaw;   // face where we're shooting
    this.facing += wrapAngle(this.facingTarget - this.facing) * (1 - Math.exp(-9 * dt));
    this.root.rotation.y = this.facing;
    this.root.position.set(this.pos.x, this.pos.y - (this.sink || 0) - (this.meltSink || 0), this.pos.z);

    // ---- body motion -----------------------------------------------------
    // gait: hip swing amplitude HIP_A, leg length LEG_L (world units). Phase advances so the
    // planted foot moves back exactly as fast as the body moves forward (no skating).
    const HIP_A = 0.36, LEG_L = this.char.legLength;
    const hasLegs = !!(this.joints?.LegR && this.joints?.LegL);
    this.stepPhase += speed * dt * (hasLegs ? 1 / (LEG_L * HIP_A) : 3.3);
    const stride = Math.sin(this.stepPhase);
    const moveK = THREE.MathUtils.clamp(speed / (this.maxSpeed * 0.6), 0, 1);
    let bob = speed > 0.15
      ? Math.abs(stride) * 0.055 * moveK
      : Math.sin(t * 1.15) * 0.008;
    if (hasLegs && speed > 0.05) {
      // the planted leg is straight, so the hips drop by L(1 - cos(theta)) as it swings
      bob = -LEG_L * (1 - Math.cos(HIP_A * moveK * stride)) + Math.sin(t * 1.15) * 0.004 * (1 - moveK);
    }
    const roll = speed > 0.15 ? stride * 0.035 * moveK : Math.sin(t * 0.62) * 0.005;
    const lean = moveK * 0.055;

    let powerY = 0;
    let headExtraPitch = 0;

    switch (this.state) {
      case 'power': {
        const k = this.stateT;
        if (k < 0.42) powerY = -0.1 * easeOut(k / 0.42);
        else if (k < 1.15) powerY = -0.1 + 0.19 * easeOut((k - 0.42) / 0.73);
        else powerY = 0.09 * Math.max(0, 1 - (k - 1.15) / 0.65);
        headExtraPitch = -0.16;
        if (!this.powerFired && k > 0.5) {
          this.powerFired = true;
          this.flash = 1;
          this.onPower?.();
        }
        if (k > 2.2) this.play('idle');
        break;
      }
      case 'nod':
        headExtraPitch = 0;
        if (this.stateT > 1.7) this.play('idle');
        break;
      case 'shake':
        if (this.stateT > 1.5) this.play('idle');
        break;
      case 'scan':
        if (this.stateT > 4.6) this.play('idle');
        break;
      case 'look':
        if (this.stateT > 3.4) this.play('idle');
        break;
      case 'arms':
        if (this.stateT > 7.2) this.play('idle');
        break;
      case 'walk':
        if (this.stateT > 10.5) this.play('idle');
        break;
      default:
        break;
    }

    // ---- arms (forward-positive radians about the shoulder drum axis) ------
    let armR = Math.sin(t * 0.7) * 0.03, armL = Math.sin(t * 0.7 + 1.3) * 0.03, armRate = 5;
    if (speed > 0.15) { armR = -stride * 0.55 * moveK; armL = stride * 0.55 * moveK; armRate = 10; }
    if (this.state === 'arms') {
      const k = this.stateT;
      if (k < 3.2) {                       // alternating swing, building up
        const amp = 1.05 * Math.min(1, k / 0.8);
        armR = Math.sin(k * 3.4) * amp; armL = -Math.sin(k * 3.4) * amp; armRate = 14;
      } else if (k < 5.2) {                // both arms raised forward, aiming
        armR = armL = 1.45 * easeOut((k - 3.2) / 0.6) + Math.sin(k * 9) * 0.02; armRate = 9;
      } else if (k < 6.2) {                // sweep back
        armR = armL = -0.75; armRate = 7;
      } else { armR = armL = 0; armRate = 6; }
    }
    if (this.state === 'power') { const k = this.stateT; armR = armL = k < 0.42 ? -0.35 : k < 1.4 ? 0.5 : 0; armRate = 8; }
    // elbows / forearm twist / hips / knees
    const rest = this.char.elbowRest;
    const tgt = { elbowR: rest, elbowL: rest, twistR: 0, twistL: 0, hipR: 0, hipL: 0, kneeR: 0, kneeL: 0 };
    let limbRate = 8;
    if (speed > 0.15) {
      // walking: arms counter-swing, elbows bend more on the forward swing
      tgt.elbowR = rest + 0.13 + Math.max(0, armR) * 0.6;
      tgt.elbowL = rest + 0.13 + Math.max(0, armL) * 0.6;
      if (hasLegs) {
        const ph = this.stepPhase;
        this._legCos = this._legCos || { R: 0, L: 0 };
        for (const [side, p] of [['R', ph], ['L', ph + Math.PI]]) {
          tgt['hip' + side] = HIP_A * moveK * Math.sin(p);
          // foot plant: the swing (cos > 0) just ended with the leg fully forward
          const c = Math.cos(p);
          if (this._legCos[side] > 0 && c <= 0 && speed > 0.3) this.onStep?.(side, moveK);
          this._legCos[side] = c;
          // knee folds during the swing (cos > 0: foot travelling forward in the air)
          tgt['knee' + side] = 0.85 * moveK * Math.pow(Math.max(0, Math.cos(p)), 1.3);
        }
        limbRate = 30;
      }
    }
    if (this.state === 'arms') {
      const k = this.stateT;
      if (k < 3.2) { tgt.elbowR = 0.35 + Math.max(0, armR) * 0.8; tgt.elbowL = 0.35 + Math.max(0, armL) * 0.8; tgt.twistR = Math.sin(k * 3.4) * 0.5; tgt.twistL = -Math.sin(k * 3.4) * 0.5; }
      else if (k < 5.2) { tgt.elbowR = tgt.elbowL = 0.1; tgt.twistR = Math.sin((k - 3.2) * 4) * 1.3; tgt.twistL = -Math.sin((k - 3.2) * 4) * 1.3; }
      else if (k < 6.2) { tgt.elbowR = tgt.elbowL = 0.9; tgt.twistR = tgt.twistL = 0; }
      limbRate = 10;
    }
    if (this.state === 'power') { const k = this.stateT; tgt.elbowR = tgt.elbowL = k < 1.4 ? 1.1 : 0.1; tgt.kneeR = tgt.kneeL = k < 0.42 ? 0.35 : 0; tgt.hipR = tgt.hipL = k < 0.42 ? 0.2 : 0; }
    if (this.armPose) { armR = this.armPose.r; armL = this.armPose.l; armRate = 12; }
    // weapons: raise the gun arm(s) to aim (set by src/weapons.js)
    if (this.weaponPose) {
      const w = this.weaponPose;
      if (w.armR !== undefined) { armR = w.armR; armRate = 11; tgt.elbowR = w.elbowR ?? tgt.elbowR; limbRate = Math.max(limbRate, 11); }
      if (w.armL !== undefined) { armL = w.armL; armRate = 11; tgt.elbowL = w.elbowL ?? tgt.elbowL; limbRate = Math.max(limbRate, 11); }
    }
    if (this.pose) {
      if (this.pose.armR !== undefined) { armR = this.pose.armR; armRate = 12; }
      if (this.pose.armL !== undefined) { armL = this.pose.armL; armRate = 12; }
      for (const k of Object.keys(tgt)) if (this.pose[k] !== undefined) { tgt[k] = this.pose[k]; limbRate = 12; }
    }
    this.armRAng = damp(this.armRAng, armR, armRate, dt);
    this.armLAng = damp(this.armLAng, armL, armRate, dt);
    for (const k of Object.keys(tgt)) this.ja[k] = damp(this.ja[k], tgt[k], limbRate, dt);
    // servo activity (rad/s) per limb group, read by the servo sound (src/sfx.js)
    {
      const ja = this.ja, p = this._prevJa || (this._prevJa = { ...ja, armR: this.armRAng, armL: this.armLAng });
      const d = (k, v) => Math.abs(v - p[k]);
      const armV = (d('armR', this.armRAng) + d('armL', this.armLAng) + d('elbowR', ja.elbowR) + d('elbowL', ja.elbowL)
        + 0.5 * (d('twistR', ja.twistR) + d('twistL', ja.twistL))) / Math.max(dt, 1e-3);
      const legV = (d('hipR', ja.hipR) + d('hipL', ja.hipL) + 0.7 * (d('kneeR', ja.kneeR) + d('kneeL', ja.kneeL))) / Math.max(dt, 1e-3);
      Object.assign(p, ja, { armR: this.armRAng, armL: this.armLAng });
      this.servo = this.servo || { arms: 0, legs: 0 };
      const deliberate = this.state === 'arms' || this.state === 'power' || !!this.pose || !!this.armPose;
      this.servo.arms = damp(this.servo.arms, speed > 0.15 && !deliberate ? armV * 0.25 : armV, 14, dt);
      this.servo.legs = damp(this.servo.legs, legV, 14, dt);
    }
    // +x rotation swings a hanging limb backwards (front is +z), so forward = negative x
    const J = this.joints || {};
    if (this.armRPivot) this.armRPivot.rotation.x = -this.armRAng;
    if (this.armLPivot) this.armLPivot.rotation.x = -this.armLAng;
    // forearm twist runs along the forearm: y for hanging forearms (Xeno), z for forward ones (Samur)
    for (const [n, e, tw] of [['ForearmR', this.ja.elbowR, this.ja.twistR], ['ForearmL', this.ja.elbowL, -this.ja.twistL]]) {
      if (!J[n]) continue;
      if (J[n].mesh.userData.twist === 'z') J[n].pivot.rotation.set(-e, 0, tw);
      else J[n].pivot.rotation.set(-e, tw, 0);
    }
    if (J.LegR) J.LegR.pivot.rotation.x = -this.ja.hipR;
    if (J.LegL) J.LegL.pivot.rotation.x = -this.ja.hipL;
    if (J.ShinR) J.ShinR.pivot.rotation.x = this.ja.kneeR;
    if (J.ShinL) J.ShinL.pivot.rotation.x = this.ja.kneeL;

    this.model.position.y = this.baseY + bob + powerY;
    this.model.rotation.x = damp(this.model.rotation.x, lean, 6, dt);
    this.model.rotation.z = roll;
    this.model.rotation.y = 0;

    // ---- head target -----------------------------------------------------
    let yTarget = 0;
    let pTarget = 0;
    let rate = 7;

    const camLook = this.cameraLook(camera);

    switch (this.state) {
      case 'scan': {
        const k = Math.min(1, this.stateT / 0.5);
        yTarget = Math.sin(this.stateT * 1.55) * 0.62 * k;
        pTarget = 0.02;
        rate = 6;
        break;
      }
      case 'nod': {
        yTarget = 0;
        pTarget = Math.sin(this.stateT * 8.5) * 0.23 * Math.exp(-this.stateT * 0.25);
        rate = 14;
        break;
      }
      case 'shake': {
        yTarget = Math.sin(this.stateT * 24) * 0.38 * Math.exp(-this.stateT * 2.6);
        pTarget = 0;
        rate = 26;
        break;
      }
      case 'power': {
        yTarget = 0;
        pTarget = -0.2;
        rate = 5;
        break;
      }
      case 'look': {
        yTarget = camLook.yaw;
        pTarget = camLook.pitch;
        rate = 6;
        break;
      }
      default: {
        if (speed > 0.2) {
          const lead = THREE.MathUtils.clamp(
            wrapAngle(this.facingTarget - this.facing), -0.45, 0.45
          );
          yTarget = lead;
          pTarget = 0.03;
          rate = 7;
        } else {
          this.glanceTimer -= dt;
          if (this.glanceTimer <= 0) {
            this.glance = 1.9;
            this.glanceTimer = 8 + Math.random() * 7;
          }
          if (this.glance > 0) {
            this.glance -= dt;
            yTarget = camLook.yaw;
            pTarget = camLook.pitch;
            rate = this.glance > 1.7 ? 4.5 : 6;
          } else {
            yTarget = Math.sin(t * 0.33) * 0.5 + Math.sin(t * 0.91 + 1.7) * 0.11;
            pTarget = Math.sin(t * 0.26 + 0.4) * 0.055;
            rate = 3.2;
          }
        }
      }
    }

    // story/cutscene: look at a point in the world (a speaker)
    if (this.lookAtPoint) {
      const hx = this.lookAtPoint.x - this.pos.x, hz = this.lookAtPoint.z - this.pos.z;
      const hy = this.lookAtPoint.y - (this.pos.y + this.char.height * 0.85);
      yTarget = wrapAngle(Math.atan2(hx, hz) - this.facing);
      pTarget = THREE.MathUtils.clamp(-Math.atan2(hy, Math.hypot(hx, hz)), -0.3, 0.3);
      rate = 4.5;
    }
    if (this.debugHead) { yTarget = this.debugHead.yaw; pTarget = this.debugHead.pitch; rate = 2000; }
    const maxYaw = this.maxYaw || 0.68;
    yTarget = THREE.MathUtils.clamp(yTarget, -maxYaw, maxYaw);
    pTarget = THREE.MathUtils.clamp(pTarget + headExtraPitch, -0.32, 0.3);

    // servo micro-jitter
    const jitter = Math.sin(t * 41) * 0.0025 + Math.sin(t * 17.3) * 0.0015;
    this.headYaw = damp(this.headYaw, yTarget + jitter, rate, dt);
    this.headPitch = damp(this.headPitch, pTarget, rate * 0.9, dt);

    if (this.headPivot) {
      this.headPivot.rotation.y = this.headYaw;
      this.headPivot.rotation.x = this.headPitch;
      this.headPivot.rotation.z = this.headYaw * 0.05;
    }

    // neck ring breathing + surge
    this.flash = Math.max(0, this.flash - dt * 1.4);
    if (this.neckRingMat) {
      this.neckRingMat.emissiveIntensity = 1.7 + Math.sin(t * 2.2) * 0.35 + this.flash * 5;
    }
  }

  // autonomous behaviour for the robot the player isn't driving: stroll to random spots on
  // the deck, pause, and sometimes run one of the animation tests
  /** measure the body: for height bands above step height, how far it reaches in 16 directions (robot-local) */
  measureBody() {
    const bands = [0.42, 0.6, 0.78, 0.94].map((k) => k * this.char.height);
    const sectors = 16, reach = bands.map(() => new Array(sectors).fill(0));
    this.root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().makeRotationY(-this.root.rotation.y), v = new THREE.Vector3();
    const base = this.root.position;
    this.root.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position || o.userData.noCollide) return;
      const pa = o.geometry.attributes.position, stepN = Math.max(1, Math.floor(pa.count / 6000));
      for (let i = 0; i < pa.count; i += stepN) {
        v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld).sub(base).applyMatrix4(inv);
        const b = bands.findIndex((h) => Math.abs(v.y - h) < this.char.height * 0.09);
        if (b < 0) continue;
        const r = Math.hypot(v.x, v.z), sct = Math.floor(((Math.atan2(v.x, v.z) / (Math.PI * 2)) + 1) * sectors) % sectors;
        if (r > reach[b][sct]) reach[b][sct] = r;
      }
    });
    // clamp: never smaller than the collision box, never silly-large
    this._body = bands.map((h, b) => ({ h, r: reach[b].map((r) => Math.min(1.0, Math.max(0.3, r * 0.92))) }));
  }

  /** if any part of the body is inside solid map geometry, shove the robot back out */
  unstick() {
    const col = this.collider;
    if (!col?.solidAt || !this.root) return;
    if (!this._body) this.measureBody();
    // only the wall pieces around the robot (usually none or a handful)
    const near = col.brushesNear ? col.brushesNear(new THREE.Vector3(this.pos.x, this.pos.y - (this.sink || 0), this.pos.z), 1.4, this.char.height + 0.2) : null;
    if (near && !near.length) return;
    const inSolid = near ? (q) => col.solidAtIn(near, q) : (q) => col.solidAt(q);
    const p = new THREE.Vector3(), push = new THREE.Vector3();
    for (let iter = 0; iter < 14; iter++) {
      push.set(0, 0, 0);
      let hits = 0;
      for (const band of this._body) {
        const n = band.r.length;
        for (let i = 0; i < n; i++) {
          const a = this.facing + ((i + 0.5) / n) * Math.PI * 2, r = band.r[i];
          const dx = Math.sin(a), dz = Math.cos(a);
          p.set(this.pos.x + dx * r, this.pos.y - (this.sink || 0) + band.h, this.pos.z + dz * r);
          if (inSolid(p)) { push.x -= dx; push.z -= dz; hits++; }
        }
      }
      if (!hits) return;
      if (push.lengthSq() < 1e-6) {               // wedged evenly on all sides: back out the way we came
        push.set(-this.vel.x, 0, -this.vel.z);
        if (push.lengthSq() < 1e-6) return;
      }
      push.normalize();
      this.pos.addScaledVector(push, 0.05);
      // kill velocity into the wall
      const into = this.vel.x * -push.x + this.vel.z * -push.z;
      if (into > 0) { this.vel.x += push.x * into; this.vel.z += push.z * into; }
    }
  }

  think(dt, desired) {
    const ai = this.ai;
    ai.t -= dt;
    if (this.state !== 'idle' && this.state !== 'walk') { desired.set(0, 0, 0); return; }
    if (ai.mode === 'walk' && ai.target) {
      const dx = ai.target.x - this.pos.x, dz = ai.target.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.35 || ai.t <= 0) { ai.mode = 'idle'; ai.t = 2 + Math.random() * 3; desired.set(0, 0, 0); return; }
      desired.set(dx / d, 0, dz / d).multiplyScalar(Math.min(1, d) * 0.55);
      return;
    }
    desired.set(0, 0, 0);
    if (ai.t > 0) return;
    const roll = Math.random();
    if (roll < 0.6) {
      const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * (this.wanderRadius - 1);
      ai.target = new THREE.Vector3(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r);
      ai.mode = 'walk'; ai.t = 7;
    } else {
      this.play(['scan', 'nod', 'arms', 'power', 'shake'][Math.floor(Math.random() * 5)]);
      ai.t = 4 + Math.random() * 3;
    }
  }

  cameraLook(camera) {
    const headPos = this._v3 || (this._v3 = new THREE.Vector3());
    if (this.head) this.head.getWorldPosition(headPos);
    else headPos.copy(this.pos).y += 2.1;
    const dx = camera.position.x - headPos.x;
    const dy = camera.position.y - headPos.y;
    const dz = camera.position.z - headPos.z;
    const yaw = wrapAngle(Math.atan2(dx, dz) - this.root.rotation.y);
    const pitch = -Math.atan2(dy, Math.hypot(dx, dz));
    return {
      yaw: THREE.MathUtils.clamp(yaw, -0.7, 0.7),
      pitch: THREE.MathUtils.clamp(pitch, -0.3, 0.3),
    };
  }

  get speed() { return this.vel.length(); }
}
