// The Voids: Z-bots corrupted by the 2084 virus. Rigid models from the collection (simplified by
// tools/prep_enemy.mjs), tinted with a pulsing purple corruption, that beam in, stride around,
// keep their distance and fire rockets. They can be lasered or rocketed to bits.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { rigKrobarr, animateKrobarr, krobarrJoint } from './krobarr_rig.js';
import { rigZerot, animateZerot, ZEROT_EYES } from './zerot_rig.js';
import { rigDicer, animateDicer } from './dicer_rig.js';
import { loadRig } from './rigcache.js';
import { asset } from './tier.js';
import { withKTX2 } from './ktx.js';
import { spawnMarine, animateMarine, updateBolts, marineBurst, marineDown, clearBolts } from './marine.js';

// size = largest dimension in metres; yaw = model's facing correction; edit freely
export const VOID_TYPES = [
  // Krobarr: dual crossing white lasers from his two hand cannons (muzzles as fractions of his bounding box)
  { id: 'krobarr', file: './assets/enemies/krobarr.glb', beamTint: 'white', size: 2.4, hp: 150, speed: 2.1, range: [12, 20], fire: [3.6, 5.6], yaw: 0,
    weapon: 'xlaser', muzzles: [[0.897, 0.396, 0.991], [0.116, 0.402, 0.768]] },
  // Zerot: twin red lasers from his eyes; his claw detaches and flies as a steerable spinning bomb (Super Melee only)
  { id: 'zerot', file: './assets/enemies/zerot.glb', size: 2.3, hp: 150, speed: 2.1, range: [9, 16], fire: [2.8, 4.6], yaw: 0,
    weapon: 'eyes', meleeOnly: true },
  // Attaxor: Dicer's build, infected by the VOID (Super Melee only): saws, a mortar under his head, a self-destruct
  { id: 'attaxor', file: './assets/enemies/attaxor.glb', size: 2.6, hp: 120, speed: 2.7, range: [10, 17], fire: [3.2, 5.0], yaw: 0, meleeOnly: true },
  // Paragon: Krobarr infected by the VOID -- his own model and rig, repainted purple / yellow, violet beams
  { id: 'voidkrobarr', base: 'krobarr', tex: './assets/infected/krobarr_void.jpg', beamTint: 'violet', size: 2.4, hp: 150, speed: 2.1, range: [12, 20], fire: [3.6, 5.6], yaw: 0,
    weapon: 'xlaser', muzzles: [[0.897, 0.396, 0.991], [0.116, 0.402, 0.768]], meleeOnly: true },
  // Khann: a Zerot that came back from Venus (bleached and scorched): Zerot's model and rig, his paint, sulphur-yellow eyes
  { id: 'khann', base: 'zerot', tex: './assets/infected/khann_base.jpg', beamTint: 'sulfur', size: 2.3, hp: 150, speed: 2.1, range: [9, 16], fire: [2.8, 4.6], yaw: 0,
    weapon: 'eyes', meleeOnly: true },
  // REDCOAT: the Earth Defense Force space marine (Super Melee only): a human (src/marine.js), full-auto rifle
  { id: 'marine', human: true, size: 1.85, hp: 100, speed: 2.6, range: [9, 17], fire: [1.1, 2.4], yaw: 0, meleeOnly: true },
  { id: 'dicer', file: './assets/enemies/dicer.glb', size: 2.6, hp: 120, speed: 2.7, range: [10, 17], fire: [3.2, 5.0], yaw: 0 },
  { id: 'screamor', file: './assets/enemies/screamor.glb', size: 2.8, hp: 90, speed: 3.6, range: [8, 14], fire: [3.6, 5.4], yaw: 0 },
];

let TEMPLATES = null;
/** start loading and rigging every Void model now (the boot calls this first thing, alongside everything else) */
export function preloadVoids() { return (TEMPLATES ||= VoidSquad.buildTemplates()); }

const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class VoidSquad {
  constructor({ scene, weapons, robots, audio, getCollider, bounds }) {
    Object.assign(this, { scene, weapons, robots, audio, getCollider, bounds });
    this.templates = {};
    this.list = [];
    this.loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    // one shared light for laser impacts (lights added mid-game cause a shader-recompile hitch)
    this.xlight = new THREE.PointLight(0xb050ff, 0, 9, 2); scene.add(this.xlight);
    // laser hits: by default Void beams hurt the robots like Void rockets do (Super Melee overrides this)
    this.onBeamHit = (target, dmg) => { if (!target.isEnemy) this.weapons.onPlayerHit?.(target, dmg); };
    // Zerot's claw drone: k = 1 for a direct hit, less for the blast nearby (Super Melee overrides this)
    this.onClawHit = (target, k) => { if (!target.isEnemy) this.weapons.onPlayerHit?.(target, 45 * k); };
    // Zerot's sword (Super Melee overrides this)
    this.onSwordHit = (target) => { if (!target.isEnemy) this.weapons.onPlayerHit?.(target, 22); };
    this.onMortarHit = (target, k) => { if (!target.isEnemy) this.weapons.onPlayerHit?.(target, 30 * k); };
    this.onBomb = (target, k) => { if (!target.isEnemy) this.weapons.onPlayerHit?.(target, 90 * k); };
    this.onSelfDestruct = (v) => { v.hp = 0; this.damage(v, 1e9); };
    this.onSawHit = (target, kind) => { if (!target.isEnemy) this.weapons.onPlayerHit?.(target, kind === 'whirl' ? 4 : 7); };
    this.drones = [];
    // the marine's rifle bolts (Super Melee overrides this)
    this.onBoltHit = (target) => { if (!target.isEnemy) this.weapons.onPlayerHit?.(target, 4); else this.damage(target, 5); };
    this.humans = null;                                  // an NPCManager with the marine loaded (main.js sets it)
  }

  /** the templates (models + rigs) are built once per page load and shared (preloadVoids() can start it early) */
  async load() { this.templates = await preloadVoids(); }

  static async buildTemplates() {
    const loader = withKTX2(new GLTFLoader()).setMeshoptDecoder(MeshoptDecoder), out = {};
    await Promise.all(VOID_TYPES.filter((T) => !T.base && !T.human).map(async (T) => {   // (variants share their base's template; the human marine isn't a GLB)
      const g = await loader.loadAsync(asset(T.file));                // (the low-spec copy on weak GPUs)
      const m = g.scene;
      const box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3());
      const s = T.size / Math.max(size.x, size.y, size.z);
      m.scale.setScalar(s);
      box.setFromObject(m);
      const c = box.getCenter(new THREE.Vector3());
      m.position.set(-c.x, -box.min.y, -c.z);
      m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      const sz = box.getSize(new THREE.Vector3());
      const muzzles = (T.muzzles || []).map(([fx, fy, fz]) => new THREE.Vector3(box.min.x + fx * sz.x, box.min.y + fy * sz.y, box.min.z + fz * sz.z));
      const tpl = { T, model: m, height: box.max.y - box.min.y, muzzles };
      // Krobarr: a skeleton inside his mesh (deforms like skin; one cut where each arm touches a leg),
      // animated procedurally. Built once here; every Krobarr is a copy with its own skeleton.
      if (T.id === 'krobarr') {
        try {
          // the shipped rig (tools/rigbake.mjs) -- rigging live only if it's missing or out of date
          const cache = await loadRig(T.file.replace(/(\.lo)?\.glb$/, '.rig'));
          let cut = null; if (!cache) try { cut = await (await fetch('./assets/enemies/krobarr_cut.json')).json(); } catch { /* none */ }
          const holder = new THREE.Group(); holder.add(m); holder.updateMatrixWorld(true);
          const rig = rigKrobarr(m, { cut, cache });
          if (!rig.fromCache) console.warn('krobarr: no shipped rig, rigged live');
          // the laser muzzles sit right on the ends of his hands: the centre of the outermost cap of the
          // skin that the hand bone drives, along the hand's pointing direction (hand -> fingertip joint)
          m.updateMatrixWorld(true);
          const tipOf = (side) => {
            const bone = rig.bones['hand' + side], bi = rig.skeleton.bones.indexOf(bone);
            const h = m.localToWorld(krobarrJoint('hand' + side)), t = m.localToWorld(krobarrJoint('tip' + side));
            const axis = new THREE.Vector3(0, 0, 1);   // his cannons point forward (+z in the model)
            const pts = [], v = new THREE.Vector3();
            m.traverse((o) => {
              if (!o.isSkinnedMesh) return;
              const pos = o.geometry.attributes.position, si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
              for (let i = 0; i < pos.count; i++) {
                let w = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bi) w += sw.getComponent(i, k);
                if (w < 0.6) continue;
                v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
                pts.push([v.clone(), v.clone().sub(h).dot(axis)]);
              }
            });
            if (pts.length < 8) return t;
            const far = Math.max(...pts.map((p) => p[1]));
            const cap = pts.filter((p) => p[1] > far - 0.012 * (box.max.y - box.min.y));
            const c = new THREE.Vector3(); for (const [p] of cap) c.add(p); c.divideScalar(cap.length);
            return c.addScaledVector(axis, 0.01 * (box.max.y - box.min.y));   // a hair past the surface
          };
          tpl.muzzleBones = muzzles.map((mz) => {
            const side = mz.x > 0 ? 'L' : 'R', bone = rig.bones['hand' + side];
            return { bone: bone.name, local: bone.worldToLocal(tipOf(side)) };
          });
          holder.remove(m);
          tpl.rigged = 'krobarr';
        } catch (e) { console.warn('krobarr rig failed, static model:', e); }
      }
      if (T.id === 'dicer' || T.id === 'attaxor') {
        try {
          const holder = new THREE.Group(); holder.add(m); holder.updateMatrixWorld(true);
          const dr = rigDicer(m, { variant: T.id, cache: await loadRig(T.file.replace(/(\.lo)?\.glb$/, '.rig')) });
          if (!dr.fromCache) console.warn(T.id + ': no shipped rig, rigged live');
          holder.remove(m);
          tpl.rigged = 'dicer';
        } catch (e) { console.warn('dicer rig failed, static model:', e); }
      }
      if (T.id === 'zerot') {
        try {
          const holder = new THREE.Group(); holder.add(m); holder.updateMatrixWorld(true);
          const rig = rigZerot(m, { cache: await loadRig(T.file.replace(/(\.lo)?\.glb$/, '.rig')) });
          if (!rig.fromCache) console.warn('zerot: no shipped rig, rigged live');
          m.updateMatrixWorld(true);
          // eyes on the head bone, so they follow every turn of his head
          tpl.eyeBones = ['L', 'R'].map((sd) => ({ bone: 'head', local: rig.bones.head.worldToLocal(m.localToWorld(new THREE.Vector3(...ZEROT_EYES[sd]))) }));
          // the claw: where it sits on the right hand, and a free copy (scaled like the model) for the drone
          if (rig.claw) {
            tpl.claw = { geometry: rig.claw.geometry, material: rig.claw.material, scale: m.scale.x,
              local: rig.bones.handR.worldToLocal(m.localToWorld(rig.claw.center.clone())) };
          }
          holder.remove(m);
          tpl.rigged = 'zerot';
        } catch (e) { console.warn('zerot rig failed, static model:', e); }
      }
      out[T.id] = tpl;
    }));
    return out;
  }

  get alive() { return this.list.filter((v) => !v.dead); }

  /** beam one in (purple glitch materialise) */
  spawn(id, pos) {
    const VT = VOID_TYPES.find((t) => t.id === id);
    if (VT?.human) { const h = spawnMarine(this, VT, pos); if (h) this.list.push(h); return h; }
    const base = this.templates[VT?.base || id]; if (!base) return null;
    const tpl = VT?.base ? { ...base, T: VT } : base;            // a variant: the base's model and rig, its own type
    const root = new THREE.Group();
    const model = tpl.rigged ? cloneSkinned(tpl.model) : tpl.model.clone(true);
    // corrupted: every material gets a pulsing purple glow
    const mats = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.material = (Array.isArray(o.material) ? o.material : [o.material]).map((mm) => {
        const n = mm.clone(); n.emissive = new THREE.Color(0x7a1cff); n.emissiveIntensity = 0.25; n.transparent = true; n.opacity = 0; mats.push(n); return n;
      });
      if (o.material.length === 1) o.material = o.material[0];
    });
    const spin = new THREE.Group(); spin.rotation.y = tpl.T.yaw; spin.add(model);
    root.add(spin);
    root.position.copy(pos);
    this.scene.add(root);
    const v = {
      isEnemy: true, type: tpl.T, root, model: spin, mats, pos: pos.clone(), vel: new THREE.Vector3(),
      facing: 0, char: { id: 'void-' + id, height: tpl.height }, hp: tpl.T.hp, dead: false,
      beam: 0, fireT: 1.5 + Math.random() * 2, strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 2, t: Math.random() * 10,
      heatExt: 0, speed: 0,
      damage: (amt) => this.damage(v, amt),
    };
    // beam-in column
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, tpl.height * 2.2, 18, 1, true),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.4, 2.8), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    col.position.y = tpl.height * 1.1; root.add(col); v.column = col;
    if (tpl.T.weapon === 'xlaser') this.buildBeams(v, tpl, tpl.T.beamTint);
    if (tpl.T.tex) this.repaint(model, tpl.T.tex);
    if (tpl.rigged === 'krobarr') {
      v.anim = animateKrobarr(model);
      v.muzzleBones = tpl.muzzleBones.map((m) => ({ bone: model.getObjectByName(m.bone), local: m.local }));
    }
    if (tpl.rigged === 'dicer') {
      v.anim = animateDicer(model);
      v.sawBot = true;
      if (id === 'attaxor') this.buildMortar(v, model);
      v.servo = v.anim.servo;
      try { this.audio?.attach?.(v); } catch { /* */ }
    }
    if (tpl.T.weapon === 'eyes') {
      this.buildBeams(v, { muzzles: [new THREE.Vector3(), new THREE.Vector3()] }, tpl.T.beamTint || 'red');
      if (tpl.rigged === 'zerot') {
        v.anim = animateZerot(model);
        v.muzzleBones = tpl.eyeBones.map((m) => ({ bone: model.getObjectByName(m.bone), local: m.local }));
        v.clawMesh = model.getObjectByName('zerot_claw');
        v.clawTpl = tpl.claw; v.handR = model.getObjectByName('handR');
        // he sounds like Xeno: the same arm servos, footsteps and laser
        if (this.audio?.attach) {
          try {
            this.audio.attach(v);
            const xeno = this.robots.find((r) => r.char.id === 'xeno');
            v.anim.onStep = (side, k) => { try { this.audio.step(v, side, k, xeno?.char.stepPitch || 1); } catch { /* */ } };
            v.servo = v.anim.servo;
          } catch (e) { console.warn('zerot sound:', e); }
        }
      }
    }
    try { this.audio?.zap?.(); } catch { /* ignore */ }
    this.list.push(v);
    return v;
  }

  /** paint a model with another texture of the same layout (a recolour: the infected versions) */
  repaint(model, url) {
    this._tex ||= {};
    const p = this._tex[url] ||= new THREE.TextureLoader().loadAsync(url).then((t) => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; return t; });
    return p.then((t) => { model.traverse((o) => { if (o.isMesh) for (const m of [o.material].flat()) if (m?.map) { t.channel = m.map.channel; m.map = t; m.needsUpdate = true; } }); return model; });
  }
  /** a posed copy of a variant for the menu portraits (its base model, repainted) */
  async variantModel(id) {
    const VT = VOID_TYPES.find((t) => t.id === id), base = this.templates[VT?.base];
    if (!base) return null;
    const m = base.rigged ? cloneSkinned(base.model) : base.model.clone(true);
    m.traverse((o) => { if (o.isMesh) o.material = [o.material].flat().map((x) => x.clone()).at(0); });
    return this.repaint(m, VT.tex);
  }

  damage(v, amt) {
    if (v.dead || v.beam < 1) return;
    if (v.onDamage) { v.hurt = 0.15; v.onDamage(amt); return; }   // Super Melee keeps its own score
    v.hp -= amt;
    v.hurt = 0.15;
    if (v.hp <= 0) {
      v.dead = true;
      this.weapons.shatter(v);                      // blows apart like everyone else
      this.onKill?.(v);
      setTimeout(() => { this.scene.remove(v.root); try { this.audio?.detach?.(v); } catch { /* */ } }, 50);
    }
  }

  /** can v put a shot on tgt? (eye to chest, through the level; re-checked ~8 times a second) */
  canSee(v, tgt, dt = 0) {
    v._seeT = (v._seeT || 0) - dt;
    if (v._seeT > 0 && v._seeTgt === tgt) return v._see;
    v._seeT = 0.12; v._seeTgt = tgt;
    const col = this.getCollider?.();
    if (!col?.lineTrace || !tgt) return (v._see = true);
    const eye = v.pos.clone().add(new THREE.Vector3(0, (v.char?.height || 2) * 0.82, 0));
    const chest = tgt.pos.clone().add(new THREE.Vector3(0, (tgt.char?.height || 2) * 0.55, 0));
    const head = tgt.pos.clone().add(new THREE.Vector3(0, (tgt.char?.height || 2) * 0.9, 0));
    return (v._see = col.lineTrace(eye, chest).fraction > 0.97 || col.lineTrace(eye, head).fraction > 0.97);
  }

  nearestTarget(v) {
    if (v.enemies) {                                     // Super Melee with squads: the nearest one standing
      let best = null, bd = Infinity;
      for (const e of v.enemies) { if (!e || e.dead || e.root?.visible === false) continue; const d = e.pos.distanceTo(v.pos); if (d < bd) { bd = d; best = e; } }
      return best;
    }
    if (v.enemy) return v.enemy.dead ? null : v.enemy;   // Super Melee: a set opponent
    let best = null, bd = Infinity;
    for (const r of this.robots) {
      if (!r.root.visible || r.dead || !r.onMoon) continue;
      const d = r.pos.distanceTo(v.pos);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }

  update(dt) {
    const col = this.getCollider();
    this.updateDrones(dt);
    this.updateMortars(dt);
    this.updateBombs(dt);
    updateBolts(this, dt);
    // Dicer's saw motors: one whine, from the loudest (nearest, fastest) set of blades
    if (this.audio?.sawWhine) {
      let best = 0, spd = 0;
      const ear = this.audio.listener?.getWorldPosition?.(new THREE.Vector3());
      for (const v of this.list) if (v.anim?.sawSpeed && !v.dead && v.root.visible) {
        const s = (Math.abs(v.anim.sawSpeed.L) + Math.abs(v.anim.sawSpeed.R)) / 2, k = ear ? Math.max(0, 1 - v.pos.distanceTo(ear) / 35) : 1;
        if (s * k > best) { best = s * k; spd = s; this._sawLevel = k; }
      }
      try { this.audio.sawWhine(spd, best > 0 ? this._sawLevel : 0); } catch { /* */ }
    }
    for (const v of this.list) {
      if (v.prop) continue;                              // (the supercomputer: shootable furniture)
      if (v.dead) {                                       // fallen: his lasers go out with him (they'd hang frozen in the air)
        if (v.las || v.beams?.some((b) => b.g.visible || b.glow.visible || b.flare.visible)) this.stopLaser(v);
        if (v.human && v.down !== undefined) animateMarine(this, v, dt);
        continue;
      }
      v.t += dt;
      // materialise
      if (v.beam < 1) {
        v.beam = Math.min(1, v.beam + dt / 1.4);
        const k = v.beam;
        for (const m of v.mats) { m.opacity = Math.min(1, k * 1.4) * (Math.random() < 0.3 ? 0.5 : 1); m.emissiveIntensity = 2.5 * (1 - k) + 0.25; }
        v.model.scale.set(1, Math.min(1, 0.2 + k), 1);
        v.column.material.opacity = 0.6 * (1 - k);
        if (k >= 1) { for (const m of v.mats) { m.opacity = 1; m.transparent = false; m.needsUpdate = true; } v.root.remove(v.column); }
        continue;
      }
      this.updateLaser(v, dt);
      if (v.ctl) { this.animate(v, dt); continue; }      // driven from outside (Super Melee: a player, or a dummy)
      const tgt = this.nearestTarget(v);
      const desired = new THREE.Vector3();
      if (tgt) {
        const to = tgt.pos.clone().sub(v.pos); to.y = 0;
        const d = to.length(); to.normalize();
        const [near, far] = v.type.range;
        const see = this.canSee(v, tgt, dt);                    // walls stop shots: no firing into them
        if (d > far) desired.copy(to);
        else if (d < near) desired.copy(to).multiplyScalar(-0.8);
        // strafe sideways, switching now and then
        v.strafeT -= dt; if (v.strafeT <= 0) { v.strafe = -v.strafe; v.strafeT = v.freak ? 0.35 + Math.random() * 0.7 : 1.5 + Math.random() * 2.5; }
        desired.add(new THREE.Vector3(to.z, 0, -to.x).multiplyScalar((v.freak ? 1.1 : 0.7) * v.strafe));
        if (!see) desired.add(to.clone().multiplyScalar(0.8));    // no line of fire: work round toward them (the strafe finds the angle)
        if (v.freak) {
          // under fire: break sideways hard, and hop now and then
          const shot = (tgt.firePower || 0) > 0 || tgt.las || tgt.aiAim || (tgt.fireHeld && tgt.isEnemy);
          v._dodge = shot ? (v._dodge || 0) + dt : 0;
          if (shot) desired.add(new THREE.Vector3(to.z, 0, -to.x).multiplyScalar(1.4 * v.strafe));
          if (shot && !v.sawBot && v.walkState && Math.abs(v.walkState.vz || 0) < 1 && Math.random() < dt * 0.9) {   // a hop (treads can't)
            v.walkState.vz = v.human ? 300 : 270;
            if (v.type.weapon === 'eyes') try { this.audio?.hydraulic?.('up', 0.4); } catch { /* */ }
          }
          v._hurry = d > far + 3 || shot;
        }
        // face the target
        const want = Math.atan2(to.x, to.z);
        v.facing += wrap(want - v.facing) * (1 - Math.exp(-dt * (v.freak ? 12 : 5)));
        // fire
        v.fireT -= dt;
        if (v.las && !v.las.eyes) desired.multiplyScalar(0.15);          // plants his feet while his lasers are out
        if (v.throwT > 0 || v.slashT > 0) desired.multiplyScalar(0.2);    // Zerot winding up a throw or a swing
        if (v.sawKit && d < 3 && !(v.sawT > 0) && Math.random() < dt * 1.2) this.fire(v, tgt);   // Dicer: saws whenever he's close
        if (v.type.weapon === 'eyes' && d < (v.freak ? 3.5 : 3.2) && !(v.slashT > 0) && Math.random() < dt * (v.freak ? 12 : 0.9)) this.swordSlash(v);
        // a freak Zerot with no shot: the claw goes round the wall
        if (v.freak && !see && !v.drone && !(v.clawCd > 0) && !(v.throwT > 0) && d > 4 && d < 35) this.launchClaw(v, this.aiSteer(v));
        if (v.fireT <= 0 && d < 40 && !v.las && !(v.burstT > 0) && (see || d < 3.2)) {
          v.fireT = v.type.fire[0] + Math.random() * (v.type.fire[1] - v.type.fire[0]);
          this.fire(v, tgt);
        }
      }
      // a squadmate holds his slot beside his leader (left, right, behind: turned with the leader), and fights from there
      if (v.leader && !v.leader.dead) {
        const L = v.leader, c = Math.cos(L.facing), sn = Math.sin(L.facing);
        const slot = new THREE.Vector3(L.pos.x + v.slotOff.x * c + v.slotOff.z * sn, v.pos.y, L.pos.z - v.slotOff.x * sn + v.slotOff.z * c);
        const to = slot.sub(v.pos); to.y = 0; const dist = to.length();
        desired.copy(dist > 0.6 ? to.normalize().multiplyScalar(Math.min(1, dist / 2.5)) : new THREE.Vector3());
        v._hurry = dist > 5;
      }
      // keep apart from each other
      for (const o of this.list) if (o !== v && !o.dead && !o.prop) {
        const dx = v.pos.x - o.pos.x, dz = v.pos.z - o.pos.z, dd = Math.hypot(dx, dz);
        if (dd > 0.01 && dd < 3.5) desired.add(new THREE.Vector3(dx / dd, 0, dz / dd).multiplyScalar((3.5 - dd) * 0.6));
      }
      if (desired.lengthSq() > 1) desired.normalize();
      v.vel.lerp(desired.multiplyScalar(v.type.speed * (v._hurry ? 1.6 : 1)), 1 - Math.exp(-dt * (v.freak ? 7 : 3)));
      if (col?.walk && !col.isMoon) {                    // a real map: walls, steps, ledges
        v.walkState ||= { vz: 0 };
        if (col.boxStuck?.(v.pos)) { const f = col.freeSpot(v.pos); if (f) v.pos.set(f.x, f.y, f.z); }   // embedded: get out first
        v.pos.copy(col.walk(v.pos, v.vel.clone().multiplyScalar(dt), v.walkState, dt).pos);
      } else {
        v.pos.addScaledVector(v.vel, dt);
        // stay in the arena, on the ground
        if (this.bounds) this.bounds(v.pos);
        if (col?.groundAt) v.pos.y = col.groundAt(v.pos.x, v.pos.z);
      }
      this.animate(v, dt);
    }
    this.list = this.list.filter((v) => !v.dead || v.root.parent);
  }

  /** stride, recoil, flinch and corruption glow (every Void, however it's driven) */
  animate(v, dt) {
    if (v.human) return animateMarine(this, v, dt);
    if (v.anim) {                                         // Krobarr: the rig plays the body; we keep the glow
      v.speed = Math.hypot(v.vel.x, v.vel.z);
      const a = v.anim;
      v.rocketPose = Math.max(0, (v.rocketPose || 0) - dt);
      const move = v.speed > 2.6 ? 'run' : v.speed > 0.35 ? 'walk' : 'idle';
      if (v.sawBot) {
        // Dicer: treads (drive / charge), the saw attacks, the shoulder rockets (story mode)
        v.sawT = Math.max(0, (v.sawT || 0) - dt); v.whirlCd = Math.max(0, (v.whirlCd || 0) - dt);
        if (v.grindHeld && v.sawKind === 'grind') v.sawT = Math.max(v.sawT, 0.1);
        a.state = v.sawT > 0 ? v.sawKind : (v.recoil || 0) > 0.3 ? 'fire' : v.speed > 3 ? 'charge' : v.speed > 0.3 ? 'drive' : 'idle';
        this.sawHits(v, a, dt);
      } else if (v.type.weapon === 'eyes') {
        // Zerot: his eyes fire whatever his body is doing; the claw throw is a whole-body move
        v.throwT = Math.max(0, (v.throwT || 0) - dt);
        v.slashT = Math.max(0, (v.slashT || 0) - dt);
        a.state = v.slashT > 0 ? 'slash' : v.throwT > 0 ? 'claw' : move;
        // the claw grows back on his hand
        if (v.clawCd > 0) { v.clawCd -= dt; if (v.clawCd <= 0 && v.clawMesh && !v.drone) { v.clawMesh.visible = true; v.hurt = 0.1; try { this.audio?.zap?.(); } catch { /* */ } } }
      } else a.state = v.las || v.rocketPose > 0 ? 'fire' : move;
      a.speed = a.state === 'walk' ? Math.min(1.5, Math.max(0.7, v.speed / 1.7)) : a.state === 'run' ? Math.min(1.4, v.speed / 3.6) : 1;
      if ((v.hurt || 0) > 0.14 && !v._hitShown) { a.hit(); v._hitShown = true; } else if (!(v.hurt > 0)) v._hitShown = false;
      a.update(dt);
      v.root.position.set(v.pos.x, v.pos.y, v.pos.z);
      v.root.rotation.set(0, v.facing, 0);
      v.hurt = Math.max(0, (v.hurt || 0) - dt);
      const glow = (v.hurt > 0 ? 0.9 : 0) + (v.heatExt || 0) * 0.8;
      for (const m of v.mats) { if (!m._plain) { m.emissive.setHex(0xff4a14); m._plain = true; } m.emissiveIntensity = glow; }
      v.heatExt = Math.max(0, (v.heatExt || 0) - dt * 1.5);
      return;
    }
    {
      v.speed = Math.hypot(v.vel.x, v.vel.z);
      // stride: bob + lean, recoil after firing, flinch when hit
      const bob = Math.abs(Math.sin(v.t * 6 * (0.5 + v.speed * 0.3))) * 0.08 * Math.min(1, v.speed);
      v.root.position.set(v.pos.x, v.pos.y + bob, v.pos.z);
      v.root.rotation.set(0, v.facing, 0);
      v.model.rotation.x = Math.min(0.18, v.speed * 0.05) - (v.recoil || 0) * 0.25;
      v.recoil = Math.max(0, (v.recoil || 0) - dt * 3);
      v.hurt = Math.max(0, (v.hurt || 0) - dt);
      const kro = v.type.id === 'krobarr';
      const glow = (kro ? 0 : 0.22 + Math.sin(v.t * 3) * 0.12) + (v.hurt > 0 ? (kro ? 0.9 : 1.5) : 0) + (v.heatExt || 0) * (kro ? 0.8 : 1.2);
      for (const m of v.mats) { if (kro && !m._plain) { m.emissive.setHex(0xff4a14); m._plain = true; } m.emissiveIntensity = glow; }
      v.heatExt = Math.max(0, (v.heatExt || 0) - dt * 1.5);
    }
  }

  /** aim like a person: trails the real point and is a bit off (re-judged every ~0.5-1.4 s) */
  sloppyAim(fn) {
    const S = { p: null, err: new THREE.Vector3(), errT: 0, t: performance.now() };
    return () => {
      const want = fn(); if (!want) return null;
      const now = performance.now(), dt = Math.min(0.1, (now - S.t) / 1000); S.t = now;
      S.errT -= dt;
      if (S.errT <= 0) { S.errT = 0.5 + Math.random() * 0.9; S.err.set((Math.random() - 0.5) * 1.8, (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 1.8); }
      want.add(S.err);
      if (!S.p) S.p = want.clone(); else S.p.lerp(want, 1 - Math.exp(-2.0 * dt));
      return S.p.clone();
    };
  }

  fire(v, tgt) {
    if (v.human) {                                       // the marine: a burst of full auto at your chest
      const exact = () => (tgt.dead || !tgt.root.visible ? null : tgt.pos.clone().add(new THREE.Vector3(0, tgt.char.height * 0.55, 0)));
      marineBurst(v, v.sloppy && !v.freak ? this.sloppyAim(exact) : exact, v.freak ? 1.4 + Math.random() * 1.2 : 0.7 + Math.random() * 1.5);
      return;
    }
    if (v.sawKit) {                                      // Super Melee Dicer / Attaxor: the saws (and Attaxor's extras)
      const d = tgt.pos.distanceTo(v.pos);
      if (v.mortarTube) {
        // nearly scrapped and close: take them with him (now and then)
        if ((v.mhp ?? 100) < 22 && d < 6 && !v.sdT && Math.random() < 0.35) { for (let i = 0; i < 3; i++) this.selfDestruct(v); return; }
        if (d > 6) {                                     // too far for the saws: open the head and lob shells
          this.mortarOpen(v, true);
          const lead = (tgt.vel || new THREE.Vector3()).clone().multiplyScalar(v.freak ? 1.0 : 0.6 + Math.random() * 0.5);
          const miss = new THREE.Vector3((Math.random() - 0.5) * 3.5, 0, (Math.random() - 0.5) * 3.5).multiplyScalar(v.freak ? 0.15 : 1);
          setTimeout(() => { if (!v.dead && !tgt.dead) this.fireMortar(v, tgt.pos.clone().add(lead).add(miss)); }, 500);
          return;
        }
        this.mortarOpen(v, false);
      }
      if (d < 3) { if (!(v.whirlCd > 0) && Math.random() < 0.3) this.sawAttack(v, 'whirl'); else this.sawAttack(v, 'grind', 1.2 + Math.random() * 1.8); }
      return;
    }
    if (v.type.weapon === 'eyes') {
      const exact = () => (tgt.dead || !tgt.root.visible ? null : tgt.pos.clone().add(new THREE.Vector3(0, tgt.char.height * 0.55, 0)));
      const d = tgt.pos.distanceTo(v.pos);
      // Zerot: up close he swings the sword; now and then the claw goes out (steered like a person would:
      // late and a bit wide), else the eyes
      if (d < 3.2) { this.swordSlash(v); return; }
      if (!v.drone && !(v.clawCd > 0) && d > 5 && Math.random() < (v.freak ? 0.3 : 0.4)) this.launchClaw(v, this.aiSteer(v));
      else this.startLaser(v, v.sloppy && !v.freak ? this.sloppyAim(exact) : exact, 'burst');
      return;
    }
    if (v.type.weapon === 'xlaser') {
      const exact = () => (tgt.dead || !tgt.root.visible ? null : tgt.pos.clone().add(new THREE.Vector3(0, tgt.char.height * 0.55, 0)));
      const chest = v.sloppy ? this.sloppyAim(exact) : exact;
      // Krobarr: mostly the crossing lasers, sometimes a rocket pair from the cannons
      const led = () => { const c = chest(); if (c && v.freak && tgt.vel) c.addScaledVector(tgt.vel, Math.min(1.2, tgt.pos.distanceTo(v.pos) / 22)); return c; };
      if (Math.random() < 0.4) { const c = led(); if (c) { this.rocket(v, c); setTimeout(() => { const c2 = led(); if (c2 && !v.dead) this.rocket(v, c2); }, 380); } }
      else this.startLaser(v, chest, 'burst');
      return;
    }
    // from the shoulder, aimed at the target's chest with a little lead and scatter
    const right = new THREE.Vector3(Math.cos(v.facing), 0, -Math.sin(v.facing));
    const from = v.pos.clone().addScaledVector(right, 0.45 * (Math.random() < 0.5 ? 1 : -1)).add(new THREE.Vector3(0, v.char.height * 0.72, 0))
      .add(new THREE.Vector3(Math.sin(v.facing), 0, Math.cos(v.facing)).multiplyScalar(0.6));
    const aim = tgt.pos.clone().add(new THREE.Vector3(0, tgt.char.height * 0.55, 0)).addScaledVector(tgt.vel || new THREE.Vector3(), 0.45)
      .add(new THREE.Vector3((Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 1.6));
    v.recoil = 1;
    this.weapons.launch(from, aim.sub(from).normalize(), v);
  }

  /** world position of a cannon muzzle (on the hand bone when he's rigged) */
  muzzleAt(v, i) {
    if (v.muzzleBones?.[i]?.bone) return v.muzzleBones[i].bone.localToWorld(v.muzzleBones[i].local.clone());
    return v.model.localToWorld(v.muzzles[i].clone());
  }

  /** a rocket from one of Krobarr's hand cannons (they alternate) at a world point */
  rocket(v, at) {
    if (!v.muzzles || v.dead || v.beam < 1 || !at) return;
    const aim = typeof at === 'function' ? at : () => at;
    if (v.anim && !v._rocketRaised) {               // rigged: bring the cannons up, then launch
      v.rocketPose = 0.7;
      setTimeout(() => { v._rocketRaised = true; try { this.rocket(v, aim()); } finally { v._rocketRaised = false; } }, 260);
      return;
    }
    const tgt = aim(); if (!tgt) return;
    v.root.updateMatrixWorld(true);
    // always the right cannon: the same muzzle the right laser fires from
    const right = Math.max(0, v.muzzleBones ? v.muzzleBones.findIndex((m) => m.bone?.name === 'handR') : v.muzzles.findIndex((m) => m.x < 0));
    const from = this.muzzleAt(v, right);
    at = tgt;
    const d = at.clone().sub(from); v.facing = Math.atan2(d.x, d.z);
    v.recoil = 1;
    this.weapons.launch(from, d.normalize(), v);
  }

  // ------------------------------------------------------------------ Attaxor: the mortar under his head
  /** a mortar tube that rises out of his neck when the head flips open (on the turret bone) */
  buildMortar(v, model) {
    const waist = model.getObjectByName('waist'), head = model.getObjectByName('head'); if (!waist || !head) return;
    const g = new THREE.Group(); g.name = 'mortar';
    const steel = new THREE.MeshStandardMaterial({ color: 0x23262e, metalness: 0.85, roughness: 0.35 });
    const red = new THREE.MeshStandardMaterial({ color: 0x8a0d14, metalness: 0.5, roughness: 0.4, emissive: new THREE.Color(0xff1a1a), emissiveIntensity: 0.6 });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.42, 20, 1, true).translate(0, 0.21, 0), steel);
    const bore = new THREE.Mesh(new THREE.CircleGeometry(0.08, 20).rotateX(-Math.PI / 2).translate(0, 0.415, 0), new THREE.MeshBasicMaterial({ color: 0x050505 }));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.016, 8, 24).rotateX(Math.PI / 2).translate(0, 0.4, 0), red);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.08, 20), steel);
    g.add(tube, bore, ring, base);
    g.position.copy(head.position);                  // the head's pivot, in the turret's frame
    g.scale.setScalar(0.001); g.visible = false;
    waist.add(g);
    v.mortarTube = g; v.mortarK = 0;
  }
  /** flip the head open (and the tube up) or shut it */
  mortarOpen(v, on) { if (v.mortarTube && !v.dead) v.mortar = !!on; }
  /** lob a shell at a world point: up out of the tube, down on the target */
  fireMortar(v, at) {
    if (!v.mortarTube || !v.mortar || v.dead || (v.mortarCd || 0) > 0 || (v.mortarK || 0) < 0.9 || !at) return false;
    v.mortarCd = 1.5;
    v.root.updateMatrixWorld(true);
    const from = v.mortarTube.localToWorld(new THREE.Vector3(0, 0.45, 0));
    const d = at.clone().sub(from), flat = Math.hypot(d.x, d.z), T = 0.9 + flat * 0.045, G = 16;
    const vel = new THREE.Vector3(d.x / T, (d.y + 0.5 * G * T * T) / T, d.z / T);
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, emissive: new THREE.Color(0xff2a10), emissiveIntensity: 1.4 }));
    shell.position.copy(from); this.scene.add(shell);
    (this.shells ||= []).push({ mesh: shell, pos: from.clone(), vel, G, owner: v, life: 0 });
    v.recoil = 1; v.facing = Math.atan2(d.x, d.z);
    for (let i = 0; i < 10; i++) this.weapons.spawn(this.weapons.tex.smoke, from.clone(), new THREE.Vector3((Math.random() - 0.5), 1 + Math.random(), (Math.random() - 0.5)), 0.2, 1.2, { grow: 1 });
    try { this.audio?.boom?.(); } catch { /* */ }
    return true;
  }
  updateMortars(dt) {
    for (const v of this.list) {
      if (!v.mortarTube) continue;
      v.mortarCd = Math.max(0, (v.mortarCd || 0) - dt);
      const want = v.mortar && !v.dead ? 1 : 0;
      v.mortarK += (want - v.mortarK) * (1 - Math.exp(-dt * 6));
      const k = v.mortarK, t = v.mortarTube;
      t.visible = k > 0.02; t.scale.set(1, Math.max(0.001, k), 1);
      if (v.anim) v.anim.headOpen = k;                  // the rig flips the dome back on its hinge
    }
    for (const sh of [...(this.shells || [])]) {
      sh.life += dt;
      const next = sh.pos.clone().addScaledVector(sh.vel, dt); sh.vel.y -= sh.G * dt;
      const hit = this.weapons.fire(sh.pos, next, sh.owner);
      if (hit.robot || hit.wall || sh.life > 6) {
        const p = hit.robot || hit.wall ? hit.point : sh.pos;
        this.weapons.explode(p, hit.normal || new THREE.Vector3(0, 1, 0), !hit.robot);
        this.blast(sh.owner, p, 3.2, (t, k) => this.onMortarHit(t, t === hit.robot ? 1 : k * 0.7, sh.owner));
        this.scene.remove(sh.mesh); this.shells = this.shells.filter((o) => o !== sh);
        continue;
      }
      sh.pos.copy(next); sh.mesh.position.copy(next);
      if (Math.random() < dt * 30) this.weapons.spawn(this.weapons.tex.smoke, sh.pos.clone(), new THREE.Vector3(0, 0.3, 0), 0.08, 0.7, { grow: 0.8 });
    }
  }
  /** everyone (but the owner) within radius r of p: fn(target, falloff 0..1) */
  blast(owner, p, r, fn) {
    for (const t of owner.enemy ? [owner.enemy] : this.robots) {
      if (!t || t.dead || !t.root.visible || t === owner) continue;
      const d = t.pos.clone().add(new THREE.Vector3(0, t.char.height * 0.5, 0)).distanceTo(p);
      if (d < r) { t.heatExt = 1; fn(t, 1 - d / r); }
    }
  }

  // ------------------------------------------------------------------ Attaxor: the self-destruct
  /** press it three times (within 1.5 s) to arm: a 2.4 s countdown, then he goes up and takes everything
   *  near him with him */
  selfDestruct(v) {
    if (!v.mortarTube || v.dead || v.sdT) return 0;
    const now = performance.now();
    v.sdPress = (v.sdPress || []).filter((t) => now - t < 1500); v.sdPress.push(now);
    try { this.audio?.blip?.(500 + v.sdPress.length * 260, 0.1); } catch { /* */ }
    if (v.sdPress.length < 3) return v.sdPress.length;
    v.sdT = 2.4; v.sdPress = [];
    return 3;
  }
  updateBombs(dt) {
    for (const v of this.list) {
      if (!v.sdT || v.dead) continue;
      const before = v.sdT; v.sdT = Math.max(0, v.sdT - dt);
      const beepEvery = v.sdT > 1.2 ? 0.4 : v.sdT > 0.5 ? 0.2 : 0.08;
      if (Math.floor(before / beepEvery) !== Math.floor(v.sdT / beepEvery)) { v.hurt = 0.12; try { this.audio?.blip?.(1400, 0.08); } catch { /* */ } }
      if (v.sdT > 0) continue;
      v.sdT = 0;
      const c = v.pos.clone().add(new THREE.Vector3(0, v.char.height * 0.5, 0));
      for (let i = 0; i < 5; i++) {
        const p = c.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.5, Math.random() * 1.5, (Math.random() - 0.5) * 2.5));
        setTimeout(() => this.weapons.explode(p, new THREE.Vector3(0, 1, 0), i === 0), i * 90);
      }
      this.weapons.boomLight.intensity = 120;
      this.blast(v, c, 9, (t, k) => this.onBomb(t, k, v));
      this.onSelfDestruct(v);
    }
  }

  // ------------------------------------------------------------------ Dicer's saws
  /** 'grind' (alternating chops; held with v.grindHeld, or for `secs`) or 'whirl' (the turret spins round
   *  with both saws out, ~2.2 s, then a cool-down) */
  sawAttack(v, kind, secs = 0) {
    if (v.dead || v.beam < 1 || !v.anim || !v.sawBot) return false;
    if (kind === 'whirl') { if (v.whirlCd > 0 || (v.sawT > 0 && v.sawKind === 'whirl')) return false; v.sawKind = 'whirl'; v.sawT = 2.2; v.whirlCd = 5; }
    else { if (v.sawT > 0 && v.sawKind === 'whirl') return false; v.sawKind = 'grind'; v.sawT = Math.max(v.sawT || 0, secs || 0.9); }
    return true;
  }
  /** blades meet whoever is in reach while a chop comes down (grind) or the turret sweeps round (whirl) */
  sawHits(v, a, dt) {
    const on = (a.swing || 0) > 0 && (a.state === 'grind' || a.state === 'whirl' || a.state === 'saw');
    const rising = on && !v._swing; v._swing = on;
    v._sawTick = Math.max(0, (v._sawTick || 0) - dt);
    if (!on) return;
    const whirl = a.state === 'whirl';
    if (!whirl && !rising) return;                       // one hit per chop
    if (whirl && v._sawTick > 0) return;                 // the whirl bites every 0.3 s
    v._sawTick = 0.3;
    const fwd = new THREE.Vector3(Math.sin(v.facing), 0, Math.cos(v.facing));
    for (const t of v.enemy ? [v.enemy] : this.robots) {
      if (!t || t.dead || !t.root.visible || t === v) continue;
      const to = t.pos.clone().sub(v.pos); to.y = 0;
      const d = to.length(); if (d > (whirl ? 2.7 : 2.5) || Math.abs(t.pos.y - v.pos.y) > 1.6) continue;
      if (!whirl && d > 0.4 && to.normalize().dot(fwd) < 0.4) continue;
      const at = t.pos.clone().add(new THREE.Vector3(0, t.char.height * 0.45, 0));
      for (let i = 0; i < 18; i++) this.weapons.spawn(this.weapons.tex.glow, at.clone(), new THREE.Vector3((Math.random() - 0.5) * 8, Math.random() * 4, (Math.random() - 0.5) * 8), 0.04, 0.35 + Math.random() * 0.3, { additive: true, gravity: 9, color: 0xffc060 });
      try { this.audio?.hydraulic?.('land', 0.45); } catch { /* */ }
      t.heatExt = Math.max(t.heatExt || 0, 0.5);
      this.onSawHit(t, whirl ? 'whirl' : 'grind', v);
    }
  }

  // ------------------------------------------------------------------ Zerot's sword
  /** one swing: wind up over the left shoulder, chop down and across. Whoever is in front of him, within
   *  reach, when the blade comes through, takes it. */
  swordSlash(v) {
    if (v.dead || v.beam < 1 || (v.slashT || 0) > 0 || v.type.weapon !== 'eyes') return false;
    v.slashT = 1.2;
    try { this.audio?.hydraulic?.('up', 0.35); } catch { /* */ }
    setTimeout(() => {                                   // the blade comes through (the rig's chop, ~0.6 s in)
      if (v.dead || !this.list.includes(v)) return;
      try { this.audio?.whoosh?.(); } catch { /* */ }
      const fwd = new THREE.Vector3(Math.sin(v.facing), 0, Math.cos(v.facing));
      const near = v.enemy ? [v.enemy] : this.robots;
      for (const t of near) {
        if (!t || t.dead || !t.root.visible || t === v) continue;
        const to = t.pos.clone().sub(v.pos); to.y = 0;
        const d = to.length(); if (d > 3.1 || Math.abs(t.pos.y - v.pos.y) > 1.6) continue;
        if (d > 0.4 && to.normalize().dot(fwd) < 0.35) continue;          // in front of him (a ~140 degree arc)
        const at = t.pos.clone().add(new THREE.Vector3(0, t.char.height * 0.6, 0)).addScaledVector(fwd, -0.3);
        for (let i = 0; i < 26; i++) this.weapons.spawn(this.weapons.tex.glow, at.clone(), new THREE.Vector3((Math.random() - 0.5) * 7, Math.random() * 4, (Math.random() - 0.5) * 7).addScaledVector(fwd, 3), 0.05, 0.4 + Math.random() * 0.3, { additive: true, gravity: 9, color: 0xffb060 });
        try { this.audio?.hydraulic?.('land', 0.8); } catch { /* */ }
        t.heatExt = Math.max(t.heatExt || 0, 0.7);
        // knocked back a step
        const push = fwd.clone().multiplyScalar(0.6);
        if (t.isEnemy) { t.pos.add(push); t.hurt = 0.15; } else { t.pos.add(push); t.vel?.addScaledVector(fwd, 3); }
        this.onSwordHit(t, v);
      }
    }, 600);
    return true;
  }

  // ------------------------------------------------------------------ Zerot's claw drone
  /** throw the claw: it leaves his right hand and flies, spinning, as a bomb you steer into the target.
   *  steer(drone) -> world direction to turn toward (null: fly straight) */
  launchClaw(v, steer) {
    if (!v.clawTpl || v.drone || (v.clawCd || 0) > 0 || v.dead || v.beam < 1 || v._throwing) return false;
    v.throwT = 0.75; v._throwing = true;
    setTimeout(() => { v._throwing = false; if (!v.dead && v.root.parent && this.list.includes(v)) this.releaseClaw(v, steer); }, 420);
    return true;
  }
  releaseClaw(v, steer) {
    v.root.updateMatrixWorld(true);
    const T = v.clawTpl, from = v.handR.localToWorld(T.local.clone());
    const mesh = new THREE.Mesh(T.geometry, v.clawMesh?.material || T.material); mesh.scale.setScalar(T.scale); mesh.castShadow = true;
    mesh.rotation.z = Math.PI / 2;                       // the claw's cross laid flat: a horizontal saw
    const spin = new THREE.Group(); spin.add(mesh);
    const body = new THREE.Group(); body.add(spin);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.weapons.tex.glow, color: 0xff3a18, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.75 }));
    glow.scale.setScalar(0.8); body.add(glow);
    body.position.copy(from); this.scene.add(body);
    if (v.clawMesh) v.clawMesh.visible = false;
    v.drone = { body, spin, glow, pos: from.clone(), dir: new THREE.Vector3(Math.sin(v.facing), 0, Math.cos(v.facing)), speed: 5, life: 0, steer, owner: v };
    this.drones.push(v.drone);
    try { this.audio?.whoosh?.(); } catch { /* */ }
  }
  /** blow it up now (its owner pressed the button again) */
  detonate(v) { if (v.drone) v.drone.detonate = true; }

  /** an AI's steering: heads for the target's chest through a misjudged point that's re-judged now and then */
  aiSteer(v) {
    const S = { err: new THREE.Vector3(), t: 0, last: performance.now(), aim: null };
    return (d) => {
      const tgt = this.nearestTarget(v); if (!tgt) return null;
      const now = performance.now(), dt = Math.min(0.1, (now - S.last) / 1000); S.last = now;
      S.t -= dt;
      if (v.freak) {                                     // freakish: straight at where they're going to be
        const lead = (tgt.vel || new THREE.Vector3()).clone().multiplyScalar(Math.min(0.8, tgt.pos.distanceTo(d.pos) / 18));
        return tgt.pos.clone().add(new THREE.Vector3(0, (tgt.char?.height || 2) * 0.5, 0)).add(lead).sub(d.pos);
      }
      if (S.t <= 0) { S.t = 0.5 + Math.random() * 0.8; S.err.set((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 4); }
      const want = tgt.pos.clone().add(S.err.clone().multiplyScalar(Math.min(1, tgt.pos.distanceTo(d.pos) / 10)));
      if (!S.aim) S.aim = want; else S.aim.lerp(want, 1 - Math.exp(-2.5 * dt));
      return S.aim.clone().sub(d.pos);
    };
  }

  updateDrones(dt) {
    const col = this.getCollider();
    for (const d of [...this.drones]) {
      const v = d.owner;
      d.life += dt;
      d.speed = Math.min(14, d.speed + 26 * dt);
      // steering: turns at most ~3 rad/s, so it swings round in arcs
      const want = d.steer?.(d);
      if (want) {
        want.y = 0;
        if (want.lengthSq() > 1e-4) {
          const a0 = Math.atan2(d.dir.x, d.dir.z), a1 = Math.atan2(want.x, want.z);
          const turn = Math.max(-3.2 * dt, Math.min(3.2 * dt, wrap(a1 - a0)));
          d.dir.set(Math.sin(a0 + turn), 0, Math.cos(a0 + turn));
        }
      }
      // height: skims ~1.3 m over whatever is under it, and drops to chest height when it closes on someone
      let wantY = d.pos.y;
      if (col?.lineTrace) {
        const a = d.pos.clone().add(new THREE.Vector3(0, 0.6, 0)), b = d.pos.clone().add(new THREE.Vector3(0, -40, 0));
        const tr = col.lineTrace(a, b);
        if (tr.fraction < 1) wantY = a.y + (b.y - a.y) * tr.fraction + 1.3;
      }
      const tgt = this.nearestTarget(v);
      if (tgt && Math.hypot(tgt.pos.x - d.pos.x, tgt.pos.z - d.pos.z) < 7) wantY = tgt.pos.y + tgt.char.height * 0.5;
      const next = d.pos.clone().addScaledVector(d.dir, d.speed * dt);
      next.y += (wantY - d.pos.y) * (1 - Math.exp(-dt * 5));
      const hit = this.weapons.fire(d.pos, next, v);
      if (hit.robot && hit.robot !== v) this.clawBoom(d, hit.point, hit.robot);
      else if (hit.wall) this.clawBoom(d, hit.point.clone().addScaledVector(hit.normal, 0.2));
      else if (d.life > 7 || d.detonate || v.dead || !this.list.includes(v)) this.clawBoom(d, d.pos);
      else {
        d.pos.copy(next);
        d.body.position.copy(d.pos);
        d.spin.rotation.y += dt * 22;
        d.body.rotation.z = Math.sin(d.life * 7) * 0.12;             // a little wobble in flight
        d.glow.material.opacity = 0.55 + Math.random() * 0.35;
        if (Math.random() < dt * 40) this.weapons.spawn(this.weapons.tex.glow, d.pos.clone(), new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 1.5, (Math.random() - 0.5) * 3), 0.05, 0.35, { additive: true, gravity: 6, color: 0xff6030 });
      }
    }
  }
  /** the claw goes off: a direct hit hurts badly, the blast catches anyone close */
  clawBoom(d, p, direct = null) {
    const v = d.owner;
    this.weapons.explode(p, new THREE.Vector3(0, 1, 0), !direct);
    const near = v.enemy ? [v.enemy] : this.robots;
    for (const t of near) {
      if (!t || t.dead || !t.root.visible || t === v) continue;
      const dist = t.pos.clone().add(new THREE.Vector3(0, t.char.height * 0.5, 0)).distanceTo(p);
      const k = t === direct ? 1 : dist < 3.5 ? 0.6 * (1 - dist / 3.5) : 0;
      if (k > 0) { t.heatExt = 1; this.onClawHit(t, k, v); }
    }
    this.scene.remove(d.body);
    this.drones = this.drones.filter((o) => o !== d);
    if (v.drone === d) { v.drone = null; v.clawCd = 6; }
  }

  // ------------------------------------------------------------------ Krobarr's dual crossing lasers
  buildBeams(v, tpl, tint = 'violet') {
    const red = tint === 'red' || tint === 'sulfur', sul = tint === 'sulfur';
    const geo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const mat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    v.muzzles = tpl.muzzles;
    v.beams = tpl.muzzles.map(() => {
      const g = new THREE.Group(); g.visible = false;
      const C = tint === 'white' ? [[3.2, 3.2, 3.4], [1.3, 1.45, 1.8], [2.8, 2.8, 3.0], [2.6, 2.6, 2.9]] : sul ? [[3.2, 3.0, 1.6], [2.4, 1.9, 0.05], [3, 2.6, 0.8], [2.8, 2.4, 0.6]] : red ? [[3.2, 1.3, 1.1], [2.6, 0.08, 0.1], [3, 0.7, 0.4], [2.8, 0.5, 0.3]] : [[2.2, 1.4, 3.2], [0.9, 0.2, 2.4], [1.6, 0.6, 3], [1.4, 0.5, 2.8]];
      const core = new THREE.Mesh(geo, mat(new THREE.Color(...C[0]), 1)), halo = new THREE.Mesh(geo, mat(new THREE.Color(...C[1]), red ? 0.55 : 0.45));
      g.add(core, halo); this.scene.add(g);
      const glow = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), mat(new THREE.Color(...C[2]), 0.9)); glow.visible = false; this.scene.add(glow);
      const flare = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), mat(new THREE.Color(...C[3]), 0.9)); flare.visible = false; this.scene.add(flare);
      return { g, core, halo, glow, flare };
    });
  }

  /** aim: () => world point to cross the beams on (null = lost the target). mode 'burst' (one scissor
   *  sweep) or 'hold' (sweeps back and forth while v.fireHeld, up to 3 s, then must cool) */
  /** lasers off, now: beams, glows, flares, the impact light (a fighter that's fallen, or been removed) */
  stopLaser(v) {
    v.las = null; v.firePower = 0; v.fireHeld = false;
    for (const b of v.beams || []) { b.g.visible = false; b.glow.visible = false; b.flare.visible = false; }
    if (!this.list.some((o) => o !== v && o.las && !o.dead)) this.xlight.intensity = 0;
  }

  startLaser(v, aim, mode = 'burst') {
    if (!v.beams || v.las || (v.lasCool || 0) > 0 || v.dead || v.wpnOffline) return false;
    const eyes = v.type.weapon === 'eyes';
    v.las = { t: 0, charge: eyes ? (v.freak ? 0.3 : 0.7) : mode === 'hold' ? 0.45 : 0.8, dur: eyes ? (v.freak ? 2.6 : 1.6 + Math.random() * 1.4) : 2.4, mode, aim, eyes };
    try { this.audio?.laserCharge?.(eyes ? v.las.charge : undefined); } catch { /* ignore */ }
    // the beam hum while Zerot's eyes fire (the robots' laser sound; mixed in by the weapons code)
    if (eyes && !this.weapons.extraBeam) this.weapons.extraBeam = () => (this.list.some((o) => o.las?.eyes && o.firePower > 0 && !o.dead) ? 0.85 : 0);
    return true;
  }

  updateLaser(v, dt) {
    if (!v.beams) return;
    v.lasCool = Math.max(0, (v.lasCool || 0) - dt);
    const L = v.las;
    const hideAll = () => { for (const b of v.beams) { b.g.visible = false; b.glow.visible = false; b.flare.visible = false; } };
    if (!L || v.dead || v.beam < 1) { hideAll(); if (L && v.dead) v.las = null; return; }
    L.t += dt;
    const target = L.aim();
    const firing = L.t >= L.charge;
    const ft = L.t - L.charge;
    const blocked = !v.ctl && v._seeTgt && v._see === false;          // a CPU doesn't keep lasering a wall
    const over = v.wpnOffline || blocked || (L.mode === 'burst' ? ft > L.dur : (!v.fireHeld || (!L.eyes && ft > 3.0)));
    if (!target || over) { v.las = null; v.firePower = 0; v.lasCool = L.mode === 'burst' ? 0.6 : 1.1; hideAll(); this.xlight.intensity = 0; return; }
    // face the target while firing
    const to = target.clone().sub(v.pos); v.facing += wrap(Math.atan2(to.x, to.z) - v.facing) * (1 - Math.exp(-dt * 6));
    v.root.rotation.y = v.facing; v.root.updateMatrixWorld(true);
    // scissor: the two beams start wide on either side of the target and sweep across, crossing on it
    const s = L.mode === 'burst' ? Math.min(1, ft / L.dur) : 0.5 + 0.5 * Math.sin(ft * 2.4);
    const side = new THREE.Vector3(to.z, 0, -to.x).normalize();
    // Zerot's eyes: no sweep, both beams lock straight onto the target (they home, like the robots' lasers)
    const W = L.eyes ? 0 : 2.6 * (1 - 2 * s);
    if (L.eyes) this.xlight.color.setHex(v.type.beamTint === 'sulfur' ? 0xffd040 : 0xff3020); else this.xlight.color.setHex(v.type.beamTint === 'white' ? 0xe8f0ff : v.type.beamTint === 'red' ? 0xff3040 : 0xb050ff);
    let lit = 0;
    v.beams.forEach((b, i) => {
      const mz = this.muzzleAt(v, i);
      b.flare.visible = true; b.flare.position.copy(mz);
      b.flare.scale.setScalar(firing ? 0.12 + Math.random() * 0.04 : 0.03 + 0.12 * (L.t / L.charge));
      if (!firing) { b.g.visible = false; b.glow.visible = false; return; }
      const aimP = L.eyes ? target.clone().addScaledVector(side, (i ? 1 : -1) * 0.07)
        : target.clone().addScaledVector(side, (i ? 1 : -1) * W).add(new THREE.Vector3(0, Math.sin(ft * 9 + i * 2) * 0.12, 0));
      const dir = aimP.sub(mz).normalize();
      const hit = this.weapons.fire(mz, mz.clone().addScaledVector(dir, 70), v);
      const len = mz.distanceTo(hit.point);
      const w = (L.eyes ? 0.03 : 0.035) * Math.min(1, ft / 0.25) * (0.85 + Math.random() * 0.3);
      b.g.visible = true; b.g.position.copy(mz); b.g.lookAt(hit.point);
      b.core.scale.set(w * 0.45, w * 0.45, len); b.halo.scale.set(w * 1.9, w * 1.9, len);
      b.glow.visible = true; b.glow.position.copy(hit.point).addScaledVector(hit.normal, 0.05); b.glow.scale.setScalar(0.18 + Math.random() * 0.1);
      if (hit.robot && hit.robot !== v) {
        hit.robot.heatExt = 1;
        this.onBeamHit(hit.robot, 12 * dt, v);
        this.weapons.flames(hit.point, hit.normal, dt, 0.4);
      } else if (hit.wall) {
        this.weapons.flames(hit.point, hit.normal, dt, 0.6);
        if (Math.random() < dt * 14) this.weapons.scorch(hit.point, hit.normal, 0.35 + Math.random() * 0.25);
      }
      if (!lit) { this.xlight.position.copy(hit.point).addScaledVector(hit.normal, 0.4); this.xlight.intensity = 3 + Math.random() * 2; lit = 1; }
    });
    if (!firing && !(this._boltLight > 0)) this.xlight.intensity = 0;
    v.recoil = firing ? 0.25 : 0;
    v.firePower = firing ? 1 : 0;
  }

  /** remove one (Super Melee rematches) */
  /** a K.O.'d human: he collapses (the others shatter) */
  humanDown(v) { marineDown(v, this); }

  remove(v) {
    try { this.audio?.detach?.(v); } catch { /* */ }
    if (v.human) { clearBolts(this); if (v.gunFall && v.npc?.gun) this.scene.remove(v.npc.gun); }   // (bolts in the air; a dropped rifle)
    if (v.anim?.sawSpeed) { v.anim.sawSpeed.L = v.anim.sawSpeed.R = 0; }
    if (v.drone) { this.scene.remove(v.drone.body); this.drones = this.drones.filter((o) => o !== v.drone); v.drone = null; }
    this.scene.remove(v.root);
    for (const b of v.beams || []) { this.scene.remove(b.g, b.glow, b.flare); }
    this.list = this.list.filter((o) => o !== v);
  }

  clear() {
    clearBolts(this);
    for (const sh of this.shells || []) this.scene.remove(sh.mesh);
    this.shells = [];
    for (const d of this.drones) this.scene.remove(d.body);
    this.drones = [];
    for (const v of this.list) for (const b of v.beams || []) this.scene.remove(b.g, b.glow, b.flare);
    this.xlight.intensity = 0;
    for (const v of this.list) { try { this.audio?.detach?.(v); } catch { /* */ } this.scene.remove(v.root); }
    this.list = [];
  }
}
