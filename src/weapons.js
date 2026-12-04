// Weapon systems.
//   F (hold)  arm laser: raise the right arm, ~1 s charge (barrel glows), then a continuous beam that
//             starts thin and swells to barrel width. Burns flame + black scorch into walls, heats
//             robots it hits (Samur melts; Xeno's emergency cooling copes). Drains the battery.
//   R         Samur only: rocket from the left arm. Explodes, scorches. Useless against Xeno.
// Safety interlock: nothing fires if the line of fire passes near a human.
import * as THREE from 'three';

const XENO_LASER_DPS = 6;   // campaign: Xeno's hull under a sustained laser (~17 s to kill)
const CHARGE_TIME = 1.0, GROW_TIME = 0.35, RANGE = 80, LASER_W = 2100;
const ROCKET_SPEED = 24, ROCKET_COOLDOWN = 1.4;
const COLORS = { xeno: 0x30f0ff, samur: 0xff8a2a };

function radial(stops, size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [k, col] of stops) gr.addColorStop(k, col);
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function scorchTexture() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {               // blotchy soot
    const r = 14 + Math.random() * 30, a = Math.random() * Math.PI * 2, d = Math.random() * 22;
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(8,6,5,0.55)'); gr.addColorStop(1, 'rgba(8,6,5,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// point to segment distance (for humans in the line of fire / robots hit)
function segPointDist(a, b, p) {
  const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / Math.max(1e-6, ab.lengthSq())));
  return { d: a.clone().addScaledVector(ab, t).distanceTo(p), t };
}
// does segment a-b pass within r of the vertical capsule (feet, height)?
function segHitsCapsule(a, b, feet, height, r) {
  let best = null;
  for (let k = 0.15; k <= 0.95; k += 0.2) {
    const p = feet.clone(); p.y += height * k;
    const h = segPointDist(a, b, p);
    if (h.d < r && (!best || h.t < best.t)) best = h;
  }
  return best;
}

export class Weapons {
  constructor({ scene, camera, robots, getActive, collider, audio, npcs, story, cinema }) {
    Object.assign(this, { scene, camera, robots, getActive, collider, audio, npcs, story, cinema });
    this.trigger = false;
    this.parts = [];
    this.rockets = [];
    this.debris = [];
    this.tex = {
      glow: radial([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]),
      flame: radial([[0, 'rgba(255,250,220,1)'], [0.3, 'rgba(255,170,40,0.85)'], [0.7, 'rgba(200,40,0,0.35)'], [1, 'rgba(120,0,0,0)']]),
      smoke: radial([[0, 'rgba(40,36,34,0.55)'], [1, 'rgba(40,36,34,0)']]),
    };
    // scorch marks: one instanced mesh (one draw call) recycling slots
    this.maxDecals = 1200;
    const dm = new THREE.MeshBasicMaterial({ map: scorchTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.decals = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), dm, this.maxDecals);
    this.decals.count = 0; this.decals.frustumCulled = false; this.decals.renderOrder = 1;
    this.decalNext = 0;
    scene.add(this.decals);
    // per-robot rigs (gun arm, beam, lights) -- lights are created once (adding lights at runtime recompiles shaders)
    this.rigs = new Map();
    this.boomLight = new THREE.PointLight(0xffa040, 0, 16, 2); scene.add(this.boomLight);
    this.fireLight = new THREE.PointLight(0xff7a30, 0, 10, 2); scene.add(this.fireLight);
    this.rocketLight = new THREE.PointLight(0xffa050, 0, 6, 2); scene.add(this.rocketLight);   // created up front: new lights mid-game cause a shader-recompile hitch
    this.fightT = -99;
    this.crosshair = document.createElement('div');
    this.crosshair.id = 'crosshair';
    this.crosshair.innerHTML = '<i></i><b></b>';
    const st = document.createElement('style');
    st.textContent = `#crosshair { position: fixed; left: 50%; top: 50%; width: 34px; height: 34px; margin: -17px 0 0 -17px; z-index: 4;
      pointer-events: none; opacity: 0; transition: opacity .15s; }
      #crosshair.on { opacity: 1; }
      #crosshair i { position: absolute; inset: 0; border: 1.5px solid var(--c); border-radius: 50%; opacity: .7; }
      #crosshair b { position: absolute; left: 50%; top: 50%; width: 4px; height: 4px; margin: -2px; background: var(--c); border-radius: 50%; }
      #crosshair.lock i { border-color: #ff3b52; } #crosshair.lock b { background: #ff3b52; }
      #crosshair.locked i { border-radius: 3px; border-style: dashed; border-width: 2px; animation: xspin 2.4s linear infinite; }
      #crosshair.locked::after { content: 'LOCK'; position: absolute; left: 50%; top: 40px; transform: translateX(-50%); font: 9px/1 ui-monospace, monospace; letter-spacing: .3em; color: var(--c); }
      @keyframes xspin { to { transform: rotate(360deg); } }
      #sight { position: fixed; left: 50%; top: 50%; width: 22px; height: 22px; margin: -11px 0 0 -11px; z-index: 4; pointer-events: none;
        opacity: .85; transition: opacity .2s; }
      #sight.off { opacity: 0; }
      #sight i { position: absolute; background: var(--c); opacity: .9; box-shadow: 0 0 3px rgba(0,0,0,.8); }
      #sight i:nth-child(1) { left: 0; top: 10px; width: 7px; height: 2px; } #sight i:nth-child(2) { right: 0; top: 10px; width: 7px; height: 2px; }
      #sight i:nth-child(3) { top: 0; left: 10px; width: 2px; height: 7px; } #sight i:nth-child(4) { bottom: 0; left: 10px; width: 2px; height: 7px; }
      #sight b { position: absolute; left: 10px; top: 10px; width: 2px; height: 2px; background: var(--c); }`;
    document.head.appendChild(st);
    document.body.appendChild(this.crosshair);
    // permanent aiming sight: floats a little above the driven robot's head; shots and locks go through it
    this.sight = document.createElement('div'); this.sight.id = 'sight';
    this.sight.innerHTML = '<i></i><i></i><i></i><i></i><b></b>';
    document.body.appendChild(this.sight);
    this.aimNDC = new THREE.Vector2(0, 0.25);
    this._ray = new THREE.Raycaster();
  }

  // ------------------------------------------------------------------ gun arms
  rigFor(r) {
    if (this.rigs.has(r)) return this.rigs.get(r);
    if (!r.ready || !r.joints) return { right: null };   // not loaded yet: try again next frame
    const J = r.joints || {};
    const color = r.laserColor ?? COLORS[r.char.id] ?? 0x30f0ff;   // (infected robots fire a VOID-coloured beam)
    const arm = (side) => {
      const A = J['Arm' + side], F = J['Forearm' + side];
      if (!A || !F) return null;
      // barrel = the far end of the forearm (mean of its most distant vertices from the elbow pivot)
      const pts = [], v = new THREE.Vector3();
      r.root.updateMatrixWorld(true);
      F.mesh.traverse((o) => {                     // the forearm may be one mesh or several
        const pa = o.isMesh && o.geometry?.attributes?.position;
        if (!pa) return;
        for (let i = 0; i < pa.count; i += Math.max(1, Math.floor(pa.count / 4000))) pts.push(F.pivot.worldToLocal(v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld).clone()));
      });
      if (!pts.length) return null;
      pts.sort((a, b) => b.length() - a.length());
      const top = pts.slice(0, Math.max(4, Math.floor(pts.length * 0.02)));
      const tip = top.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(top.length);
      // resting angle of shoulder->tip relative to straight ahead, with the arm joints zeroed
      const saved = [A.pivot.rotation.clone(), F.pivot.rotation.clone()];
      A.pivot.rotation.set(0, 0, 0); F.pivot.rotation.set(0, 0, 0);
      r.root.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(r.root.matrixWorld).invert();
      const sh = A.pivot.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
      const tw = F.pivot.localToWorld(tip.clone()).applyMatrix4(inv);
      A.pivot.rotation.copy(saved[0]); F.pivot.rotation.copy(saved[1]);
      const d = tw.clone().sub(sh), rest = Math.atan2(d.y, d.z);
      // barrel glow, attached to the forearm so it follows the arm
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.glow, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
      glow.position.copy(tip); glow.scale.setScalar(0.01);
      F.pivot.add(glow);
      return { A, F, tip, rest, glow, len: d.length() };
    };
    const rig = { r, color, right: arm('R'), left: arm('L'), charge: 0, firing: 0, raise: 0, rocketCd: 0, lock: false };
    // beam: white-hot core + coloured glow (cylinders along +z, scaled to length)
    const geo = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const mk = (col, op) => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    rig.beam = new THREE.Group();
    rig.core = mk(0xffffff, 0.95); rig.halo = mk(color, 0.55);
    rig.beam.add(rig.core, rig.halo); rig.beam.visible = false;
    this.scene.add(rig.beam);
    rig.muzzleLight = new THREE.PointLight(color, 0, 6, 2); this.scene.add(rig.muzzleLight);
    rig.hitLight = new THREE.PointLight(0xff9a40, 0, 7, 2); this.scene.add(rig.hitLight);
    rig.hitGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.glow, color: 0xffe0b0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    this.scene.add(rig.hitGlow);
    this.rigs.set(r, rig);
    return rig;
  }

  barrel(rig, side = 'right') {
    const a = rig[side];
    return a.F.pivot.localToWorld(a.tip.clone());
  }

  /** everything a shot can hit: the robots, plus Voids when there are any */
  targets() { return this.enemies ? [...this.robots, ...this.enemies()] : this.robots; }

  // ------------------------------------------------------------------ aiming
  // ---- lock-on: pressing fire locks onto what's under (or near) the crosshair; while you hold it the
  //      camera orbits freely and the robot keeps shooting the lock (the reticle follows it on screen)
  acquire(shooter) {
    if (this.fp) { this.lock = null; return; }
    const cam = this.camera, best = { d: 0.14, r: null };
    // aim assist: a target whose chest is close to the screen centre
    for (const r of this.targets()) {
      if (r.prop) continue;                      // (furniture: shootable, never locked on to)
      if (r === shooter || !r.root.visible || r.dead || (r.isEnemy && r.beam < 1)) continue;
      const chest = r.pos.clone().add(new THREE.Vector3(0, r.char.height * 0.55, 0)), ndc = chest.clone().project(cam);
      if (ndc.z > 1) continue;
      const d = Math.hypot(ndc.x - this.aimNDC.x, ndc.y - this.aimNDC.y);
      if (d < best.d && this.collider.lineTrace(cam.position, chest).fraction > 0.97) { best.d = d; best.r = r; }
    }
    this.lock = best.r ? { robot: best.r } : { point: this.aimPoint(shooter) };
    this.lockT = 0;
  }
  lockPoint() {
    const L = this.lock;
    if (L?.robot) {
      if (!L.robot.root.visible || L.robot.dead) { L.point = L.last || L.robot.pos.clone(); L.robot = null; return L.point; }
      L.last = L.robot.pos.clone().add(new THREE.Vector3(0, L.robot.char.height * 0.55, 0));
      return L.last;
    }
    return L?.point;
  }
  /** where the player is shooting: the lock (third person) or straight down the crosshair (first person) */
  playerAim(r) { return !this.fp && this.lock ? this.lockPoint() : this.aimPoint(r); }

  aimPoint(shooter) {
    // what the sight is on: walls or a robot (not the shooter); the ray runs from the camera through the sight
    this._ray.setFromCamera(this.fp ? new THREE.Vector2(0, 0) : this.aimNDC, this.camera);
    const o = this._ray.ray.origin.clone(), dir = this._ray.ray.direction.clone();
    const far = o.clone().addScaledVector(dir, RANGE);
    const tr = this.collider.lineTrace(o, far);
    let end = o.clone().lerp(far, tr.fraction);
    for (const r of this.targets()) {
      if (r === shooter || !r.root.visible || r.dead) continue;
      const h = segHitsCapsule(o, end, r.pos, r.char.height, r.isEnemy ? 0.8 : 0.5);
      if (h) end = o.clone().lerp(end, h.t);
    }
    // never aim at the camera side of the robot
    return end;
  }

  humanInLine(a, b) {
    for (const n of this.npcs?.npcs || []) {
      if (segHitsCapsule(a, b, n.pos, n.type?.height ?? 1.75, 0.65)) return n;
    }
    return null;
  }

  /** one shot from a to b: what it hits first: { point, normal, robot } */
  fire(a, b, shooter) {
    const tr = this.collider.lineTrace(a, b);
    let point = a.clone().lerp(b, tr.fraction), normal = new THREE.Vector3(...tr.normal), robot = null;
    for (const r of this.targets()) {
      if (r === shooter || !r.root.visible || r.dead) continue;
      if (shooter?.team && r.team === shooter.team) continue;   // (team battles: no friendly fire)
      const h = segHitsCapsule(a, point, r.pos, r.char.height, r.hitR ?? (r.isEnemy ? 0.75 : 0.45));
      if (h) { point = a.clone().lerp(point, h.t); normal = a.clone().sub(point).normalize(); robot = r; }
    }
    return { point, normal, robot, wall: !robot && tr.fraction < 1 };
  }

  // ------------------------------------------------------------------ per frame: before robots move (pose + facing)
  pre(dt, locked) {
    const me = this.getActive();
    this.updateSight(dt, me, locked);
    for (const r of this.robots) {
      const rig = this.rigFor(r);
      if (!rig.right) continue;
      const player = r === me && this.trigger;
      const wants = (player || !!r.aiAim) && !locked && r.root.visible && !r.dead;
      rig.raise = wants ? Math.min(1, rig.raise + dt * 5) : Math.max(0, rig.raise - dt * 3);
      if (rig.raise > 0 || rig.rocketPose > 0) {
        const aim = r === me && (this.trigger || this.lock) ? this.playerAim(r) : (r.aiAim || r.aiRocketAim || this.aimPoint(r));
        const sh = rig.right.A.pivot.getWorldPosition(new THREE.Vector3());
        const d = aim.clone().sub(sh), pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
        r.aimYaw = Math.atan2(d.x, d.z);
        const armUp = -rig.right.rest + pitch;
        r.weaponPose = rig.raise > 0 ? { armR: armUp * Math.min(1, rig.raise * 1.4), elbowR: 0 } : {};
        if (rig.rocketPose > 0 && rig.left) {
          const shL = rig.left.A.pivot.getWorldPosition(new THREE.Vector3()), dl = aim.clone().sub(shL);
          r.weaponPose.armL = -rig.left.rest + Math.atan2(dl.y, Math.hypot(dl.x, dl.z)); r.weaponPose.elbowL = 0;
        }
      } else { r.weaponPose = null; r.aimYaw = null; }
      rig.rocketPose = Math.max(0, (rig.rocketPose || 0) - dt);
    }
    this.aiming = !!me && this.rigs.get(me)?.raise > 0.2;
    this.crosshair.classList.toggle('on', this.fp || this.aiming || (this.rigs.get(me)?.rocketPose || 0) > 0 || !!this.lock);
    // the lock stays while you hold fire (and briefly after a rocket)
    this.lockHold = Math.max(0, (this.lockHold || 0) - dt);
    if (!this.trigger && this.lockHold <= 0) this.lock = null;
    // reticle: centre of the screen, or on the locked target
    const lp = !this.fp && this.lock ? this.lockPoint() : null;
    this.crosshair.classList.toggle('locked', !!lp);
    if (lp) {
      const n = lp.clone().project(this.camera), behind = n.z > 1;
      let x = behind ? -n.x : n.x, y = behind ? -n.y : n.y;
      x = Math.max(-0.95, Math.min(0.95, x)); y = Math.max(-0.92, Math.min(0.92, y));
      this.crosshair.style.left = ((x + 1) / 2 * innerWidth) + 'px';
      this.crosshair.style.top = ((1 - y) / 2 * innerHeight) + 'px';
    } else { this.crosshair.style.left = this.sightX + 'px'; this.crosshair.style.top = this.sightY + 'px'; }
  }

  /** place the permanent sight a little above the driven robot's head (screen centre in first person) */
  updateSight(dt, me, locked) {
    me = this.sightFor?.() || me;                // Super Melee: the sight follows Krobarr when you pilot him
    if (this.fp || !me) this.aimNDC.set(0, 0);
    else {
      const n = me.pos.clone().add(new THREE.Vector3(0, (me.char?.height || 1.8) + 0.45, 0)).project(this.camera);
      if (n.z < 1) {
        const k = 1 - Math.exp(-dt * 14);
        this.aimNDC.x += (Math.max(-0.5, Math.min(0.5, n.x)) - this.aimNDC.x) * k;
        this.aimNDC.y += (Math.max(0.02, Math.min(0.7, n.y)) - this.aimNDC.y) * k;
      }
    }
    this.sightX = (this.aimNDC.x + 1) / 2 * innerWidth;
    this.sightY = (1 - this.aimNDC.y) / 2 * innerHeight;
    this.sight.style.left = this.sightX + 'px'; this.sight.style.top = this.sightY + 'px';
    this.sight.classList.toggle('off', !!locked || !me || me.dead || (!!this.lock && !this.fp));
  }

  // ------------------------------------------------------------------ per frame: after robots move (shoot + effects)
  update(dt, locked) {
    const me = this.getActive();
    let beamSound = 0, burning = 0, charging = 0;
    for (const r of this.robots) {
      const rig = this.rigFor(r);
      if (!rig.right) continue;
      if (rig.raise > 0 || rig.rocketPose > 0 || rig.right.glow.material.opacity > 0) r.root.updateMatrixWorld(true);   // only while the gun is in use
      r.firePower = 0;
      r.heatExt = Math.max(0, (r.heatExt || 0) - dt * 1.5);
      const player = r === me && this.trigger;
      const holding = (player || !!r.aiAim) && !locked && r.root.visible && !r.dead && rig.raise > 0.6;
      const offline = !!r.wpnOffline, flat = (r.vitals?.s.charge ?? 100) <= 0.5 || offline;   // (Super Melee: laser power ran dry, recharging)
      // charge up for a second, then fire
      rig.charge = holding ? Math.min(CHARGE_TIME, rig.charge + dt) : 0;
      const tip = this.barrel(rig);
      let fire = holding && rig.charge >= CHARGE_TIME && !flat;
      let target = null;
      if (holding) {
        target = player ? this.playerAim(r).clone() : r.aiAim.clone();
        const dir = target.clone().sub(tip).normalize();
        target = tip.clone().addScaledVector(dir, RANGE);
        rig.lock = !!this.humanInLine(tip, this.fire(tip, target, r).point);
        if (rig.lock) fire = false;
        if (r === me) this.crosshair.classList.toggle('lock', rig.lock);
      }
      if (r === me) {
        if (holding && rig.lock) this.story?.toast('⚠ INTERLOCK — CIVILIAN IN LINE OF FIRE', 0.3);
        else if (holding && offline) this.story?.toast('⚠ LASER RECHARGING', 0.3);
        else if (holding && flat) this.story?.toast('⚠ BATTERY DEPLETED — FIND A CHARGING PAD', 0.3);
      }
      // barrel glow: builds while charging, steady + flicker while firing
      const k = holding ? rig.charge / CHARGE_TIME : 0;
      const gl = rig.right.glow;
      gl.material.opacity = holding ? 0.35 + 0.65 * k : Math.max(0, gl.material.opacity - dt * 4);
      gl.scale.setScalar(0.06 + 0.16 * k + (fire ? Math.random() * 0.05 : 0));
      rig.muzzleLight.position.copy(tip);
      rig.muzzleLight.intensity = holding ? 0.6 + k * 2.2 + (fire ? Math.random() * 1.2 : 0) : 0;
      if (holding && r === me) charging = Math.max(charging, k < 1 ? k : 0);
      // the beam
      rig.firing = fire ? rig.firing + dt : 0;
      if (fire) {
        const hit = this.fire(tip, target, r);
        const len = tip.distanceTo(hit.point);
        const w = 0.006 + 0.045 * Math.min(1, rig.firing / GROW_TIME);
        rig.beam.visible = true;
        rig.beam.position.copy(tip);
        rig.beam.lookAt(hit.point);
        const fl = 1 + (Math.random() - 0.5) * 0.25;
        rig.core.scale.set(w * 0.45 * fl, w * 0.45 * fl, len);
        rig.halo.scale.set(w * 1.6 * fl, w * 1.6 * fl, len);
        rig.hitGlow.position.copy(hit.point).addScaledVector(hit.normal, 0.05);
        rig.hitGlow.material.opacity = 0.9; rig.hitGlow.scale.setScalar(0.35 + Math.random() * 0.2);
        rig.hitLight.position.copy(hit.point).addScaledVector(hit.normal, 0.3);
        rig.hitLight.intensity = 3 + Math.random() * 2;
        r.firePower = LASER_W;
        beamSound = Math.max(beamSound, r === me ? 1 : 0.5);
        if (hit.robot) {
          this.onLaserHit?.(r, hit.robot, dt);
          if (!hit.robot.isEnemy && !r.isEnemy && !this.onRobotLaser?.(r, hit.robot, dt) && hit.robot.char.id === 'xeno' && !hit.robot.dead) {
            // campaign: tungsten takes a long time to cut through, but it does give in
            hit.robot.hp = Math.max(0, (hit.robot.hp ?? 100) - XENO_LASER_DPS * dt);
            if (hit.robot.hp <= 0) this.onRobotKilled?.(hit.robot, r);
          }
          hit.robot.heatExt = 1;                   // cooks whatever it hits
          if (hit.robot.isEnemy && !this.onRobotLaser?.(r, hit.robot, dt)) hit.robot.damage(42 * dt);   // (Super Melee scores it by its own table)
          this.flames(hit.point, hit.normal, dt, 0.5);
          this.fight(r, hit.robot);
        } else if (hit.wall) {
          burning = 1;
          this.flames(hit.point, hit.normal, dt, 1);
          // scorch trail as the beam sweeps
          if (!rig.lastScorch || rig.lastScorch.distanceTo(hit.point) > 0.12) {
            this.scorch(hit.point, hit.normal, 0.28 + Math.random() * 0.14);
            rig.lastScorch = hit.point.clone();
          }
        }
      } else {
        rig.beam.visible = false;
        rig.hitGlow.material.opacity = 0; rig.hitLight.intensity = 0;
        rig.lastScorch = null;
      }
      rig.rocketCd = Math.max(0, rig.rocketCd - dt);
    }
    // sound
    if (this.audio) {
      try {
        if (charging > 0 && !this._charging) this.audio.laserCharge?.(CHARGE_TIME);
        this._charging = charging > 0;
        this.audio.loopLevel('beam', Math.max(beamSound, this.extraBeam?.() || 0));   // + Zerot's eyes (src/voids.js)
        this._burn = Math.max(burning, this.burning, (this._burn || 0) - dt * 2);
      } catch (e) { /* sound must never stop the game */ }
    }
    this.updateRockets(dt);
    this.updateDebris(dt);
    this.updateParticles(dt);
    if (this.boomLight.intensity > 0) this.boomLight.intensity = Math.max(0, this.boomLight.intensity - dt * 90);
  }
  get burnLevel() { return this._burn || 0; }

  // ------------------------------------------------------------------ rockets (Samur)
  rocket() {
    const r = this.getActive();
    const rig = this.rigFor(r);
    if (r.char.id !== 'samur' || !rig.left || rig.rocketCd > 0 || !r.root.visible) return;
    rig.rocketCd = ROCKET_COOLDOWN;
    rig.rocketPose = 0.9;                          // lift the left arm briefly
    if (!this.trigger || !this.lock) this.acquire(r);
    this.lockHold = 1.4;                           // keep the reticle on it for a moment
    setTimeout(() => {
      r.root.updateMatrixWorld(true);
      const tip = this.barrel(rig, 'left'), aim = this.playerAim(r).clone();
      if (this.humanInLine(tip, this.fire(tip, aim, r).point)) { this.story?.toast('⚠ INTERLOCK — CIVILIAN IN LINE OF FIRE', 1.5); return; }
      this.launch(tip, aim.clone().sub(tip).normalize(), r);
    }, 220);
  }

  /** fire a rocket from `from` along `dir` (players and Voids alike) */
  launch(from, dir, shooter) {
    const { body, fire, glow } = this.buildRocket();
    body.position.copy(from); body.lookAt(from.clone().add(dir));
    this.scene.add(body);
    this.rockets.push({ body, fire, glow, pos: from.clone(), dir: dir.clone(), life: 0, speed: 7, roll: 0, shooter });
    try { this.audio?.whoosh?.(); } catch { /* ignore */ }
  }

  /** partner AI (Samur): lift the left arm and fire at a point */
  aiRocket(r, at) {
    const rig = this.rigFor(r);
    if (!rig.left || r.dead || !r.root.visible) return;
    rig.rocketPose = 0.9; r.aiRocketAim = at;
    setTimeout(() => {
      if (r.dead) return;
      r.root.updateMatrixWorld(true);
      const tip = this.barrel(rig, 'left');
      this.launch(tip, at.clone().sub(tip).normalize(), r);
      setTimeout(() => { r.aiRocketAim = null; }, 500);
    }, 240);
  }

  /** a little rocket (~0.55 m) pointing along +z: body tube, nose, fins, nozzle, exhaust */
  buildRocket() {
    const body = new THREE.Group(), spin = new THREE.Group();
    body.add(spin);
    const metal = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.75, roughness: 0.3 });
    const orange = new THREE.MeshStandardMaterial({ color: 0xff6a1a, metalness: 0.35, roughness: 0.45 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x23272c, metalness: 0.7, roughness: 0.5 });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.36, 14).rotateX(Math.PI / 2), metal);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.05, 14).rotateX(Math.PI / 2).translate(0, 0, 0.08), orange);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 14).rotateX(Math.PI / 2).translate(0, 0, 0.26), orange);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.06, 12, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.21), dark);
    spin.add(tube, stripe, nose, nozzle);
    for (let i = 0; i < 4; i++) {            // tail fins
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.075, 0.11), orange);
      const g = new THREE.Group(); g.rotation.z = (i * Math.PI) / 2;
      fin.position.set(0, 0.075, -0.13); g.add(fin); spin.add(g);
    }
    const fire = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.flame, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    fire.position.z = -0.3; fire.scale.setScalar(0.22);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.glow, color: 0xffb060, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 }));
    glow.position.z = -0.24; glow.scale.setScalar(0.18);
    body.add(fire, glow);
    body.userData.spin = spin;
    body.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return { body, fire, glow };
  }

  updateRockets(dt) {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const k = this.rockets[i];
      k.life += dt;
      k.speed = Math.min(ROCKET_SPEED + 8, k.speed + 55 * dt);      // ignites and accelerates off the launcher
      const wob = new THREE.Vector3(Math.sin(k.life * 23), Math.cos(k.life * 19), 0).multiplyScalar(0.012).applyQuaternion(k.body.quaternion);
      const next = k.pos.clone().addScaledVector(k.dir, k.speed * dt).add(wob);
      k.fire.scale.set(0.16 + Math.random() * 0.12, 0.16 + Math.random() * 0.12, 1);
      k.fire.position.z = -0.3 - Math.random() * 0.05;
      k.roll += dt * 14; k.body.userData.spin.rotation.z = k.roll;
      this.rocketLight.position.copy(k.pos); this.rocketLight.intensity = 2.2 + Math.random();
      // exhaust trail (from the tail)
      const tail = k.pos.clone().addScaledVector(k.dir, -0.3);
      this.spawn(this.tex.smoke, tail.clone(), new THREE.Vector3((Math.random() - 0.5) * 0.2, 0.25, (Math.random() - 0.5) * 0.2), 0.12, 1.2, { grow: 0.6 });
      this.spawn(this.tex.flame, tail, k.dir.clone().multiplyScalar(-1), 0.1, 0.15, { additive: true, grow: -0.2 });
      let done = false;
      if (this.humanInLine(k.pos, next)) {        // never near a person: fizzle out harmlessly
        for (let j = 0; j < 8; j++) this.spawn(this.tex.smoke, k.pos.clone(), new THREE.Vector3((Math.random() - 0.5), Math.random(), (Math.random() - 0.5)), 0.2, 1.4, { grow: 0.8 });
        done = true;
      } else {
        const hit = this.fire(k.pos, next, k.shooter);
        if (hit.robot || hit.wall || k.life > 4) {
          this.explode(hit.point, hit.normal, !hit.robot);
          if (hit.robot && this.onAnyRocket?.(k.shooter, hit.robot)) { /* Super Melee scored it */ }
          else if (hit.robot) {
            if (hit.robot.isEnemy) { if (!k.shooter.isEnemy) hit.robot.damage(65); }
            else if (k.shooter.isEnemy) this.onPlayerHit?.(hit.robot, 34);       // Void rockets can blow you up
            else if (this.onRobotRocket?.(k.shooter, hit.robot)) { /* Super Melee handled it */ }
            else {
              this.fight(k.shooter, hit.robot);
              if (hit.robot.char.id === 'xeno' && k.shooter.char.id === 'samur' && !hit.robot.onMoon) this.story?.quip?.('Samur', 'Impressive.');   // in the hangar: story says it bounces off
              else if (hit.robot.onMoon) this.onPlayerHit?.(hit.robot, 26);        // out in the field it can blow him up
              else hit.robot.heatExt = Math.max(hit.robot.heatExt || 0, 0.6);
            }
          }
          done = true;
        } else k.pos.copy(next);
      }
      if (done) { this.scene.remove(k.body); this.rockets.splice(i, 1); if (!this.rockets.length) this.rocketLight.intensity = 0; continue; }
      k.body.position.copy(k.pos);
      k.body.lookAt(k.pos.clone().add(k.dir));
    }
  }

  explode(p, n, scorch) {
    this.audio?.boom?.();
    this.boomLight.position.copy(p).addScaledVector(n, 0.6); this.boomLight.intensity = 45;
    for (let i = 0; i < 26; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).multiplyScalar(5).addScaledVector(n, 2.5);
      this.spawn(this.tex.flame, p.clone(), v, 0.35 + Math.random() * 0.4, 0.35 + Math.random() * 0.35, { additive: true, grow: 1.6, drag: 4 });
    }
    for (let i = 0; i < 18; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(2).addScaledVector(n, 1.2);
      this.spawn(this.tex.smoke, p.clone(), v, 0.5 + Math.random() * 0.4, 1.8 + Math.random() * 1.2, { grow: 1.3, drag: 1.5 });
    }
    for (let i = 0; i < 16; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random(), Math.random() - 0.5).multiplyScalar(9).addScaledVector(n, 3);
      this.spawn(this.tex.glow, p.clone(), v, 0.05, 0.5 + Math.random() * 0.4, { additive: true, gravity: 9, color: 0xffc070 });
    }
    if (scorch) this.scorch(p, n, 1.6 + Math.random() * 0.4);
  }

  // ------------------------------------------------------------------ a robot blown to bits
  /** violent death: explosion, the body shatters into charred chunks, a black stain and a fire that burns out in ~10 s */
  /** the pieces a mesh breaks into (cut once per geometry, in its own frame, then reused for every death) */
  chunksOf(o) {
    const g = o.geometry; this._chunkCache ||= new Map();
    const mat = Array.isArray(o.material) ? o.material[0] : o.material, key = g.uuid;
    let C = this._chunkCache.get(key);
    if (C) return C;
    const pa = g.attributes.position, idx = g.index, tris = idx ? idx.count / 3 : pa.count / 3;
    g.computeBoundingBox(); const size = g.boundingBox.getSize(new THREE.Vector3());
    const CELL = Math.max(size.x, size.y, size.z) / 4.2;       // ~70 pieces at most, whatever the model's scale
    const step = Math.max(1, Math.floor(tris / 6000)), buckets = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let t = 0; t < tris; t += step) {
      const i0 = idx ? idx.getX(t * 3) : t * 3, i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(pa, i0); b.fromBufferAttribute(pa, i1); c.fromBufferAttribute(pa, i2);
      const k = Math.floor((a.x + b.x + c.x) / 3 / CELL) + ',' + Math.floor((a.y + b.y + c.y) / 3 / CELL) + ',' + Math.floor((a.z + b.z + c.z) / 3 / CELL);
      let bk = buckets.get(k); if (!bk) buckets.set(k, (bk = []));
      bk.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    }
    C = [];
    for (const pos of buckets.values()) {
      if (pos.length < 9 * 3) continue;                      // skip slivers
      const arr = new Float32Array(pos), m = new THREE.Vector3();
      for (let i = 0; i < arr.length; i += 3) { m.x += arr[i]; m.y += arr[i + 1]; m.z += arr[i + 2]; }
      m.divideScalar(arr.length / 3);
      for (let i = 0; i < arr.length; i += 3) { arr[i] -= m.x; arr[i + 1] -= m.y; arr[i + 2] -= m.z; }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3)); geo.computeVertexNormals();
      C.push({ geo, centre: m, color: mat?.color ? mat.color.getHex() : 0x885533 });
    }
    this._chunkCache.set(key, C);
    return C;
  }
  /** one glowing, charred material per colour, made once (and compiled behind the loading screen) */
  charredFor(color) {
    this._charred ||= new Map();
    let m = this._charred.get(color);
    if (!m) { m = new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.6, emissive: new THREE.Color(1.0, 0.35, 0.08), emissiveIntensity: 2.2, side: THREE.DoubleSide }); this._charred.set(color, m); }
    return m;
  }
  /** cut a model's pieces ahead of time (the boot warm-up calls this, so a death costs nothing to work out) */
  prepareShatter(root) { root?.traverse?.((o) => { if (o.isMesh && o.geometry?.attributes?.position) { for (const C of this.chunksOf(o)) this.charredFor(C.color); } }); }

  shatter(r) {
    r.root.updateMatrixWorld(true);
    const centre = r.pos.clone().setY(r.pos.y + r.char.height * 0.5), floorY = r.pos.y;
    const q = new THREE.Quaternion(), sc = new THREE.Vector3(), tp = new THREE.Vector3();
    const charred = new Map();
    r.root.traverse((o) => {
      if (!o.isMesh || !o.visible || !o.geometry?.attributes?.position) return;
      o.matrixWorld.decompose(tp, q, sc);
      for (const C of this.chunksOf(o)) {
        const mat = this.charredFor(C.color); charred.set(C.color, mat);
        const mesh = new THREE.Mesh(C.geo, mat);
        const m = C.centre.clone().applyMatrix4(o.matrixWorld);
        mesh.position.copy(m); mesh.quaternion.copy(q); mesh.scale.copy(sc);
        this.scene.add(mesh);
        const out = m.clone().sub(centre); out.y = Math.abs(out.y) + 0.3; out.normalize();
        const v = out.multiplyScalar(4 + Math.random() * 7).add(new THREE.Vector3(0, 2 + Math.random() * 4, 0));
        const spin = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(14);
        this.debris.push({ mesh, v, spin, floorY, life: 0, rest: false, shared: true });
      }
    });
    this.charMats = [...charred.values()];
    for (const [hex, m] of charred) { m.color.setHex(hex); m.emissiveIntensity = 2.2; }   // (shared: red-hot again for this one)
    r.root.visible = false;
    // the blast
    this.explode(centre, new THREE.Vector3(0, 1, 0), false);
    this.explode(centre.clone().add(new THREE.Vector3(0.4, -0.3, 0.2)), new THREE.Vector3(0, 1, 0), false);
    setTimeout(() => this.audio?.boom?.(), 140);
    this.boomLight.intensity = 80;
    for (let i = 0; i < 30; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).multiplyScalar(9);
      this.spawn(this.tex.flame, centre.clone(), v, 0.6 + Math.random() * 0.7, 0.6 + Math.random() * 0.5, { additive: true, grow: 2.4, drag: 3.5 });
    }
    // black stain + a big fire that burns down over ~10 s
    const floorPt = new THREE.Vector3(r.pos.x, floorY, r.pos.z);
    this.scorch(floorPt, new THREE.Vector3(0, 1, 0), 3.2);
    this.scorch(floorPt, new THREE.Vector3(0, 1, 0), 2.2);
    this.blaze = { pos: floorPt, t: 0, dur: 10 };   // (not 'fire': that's the shot-tracing method)
  }

  updateDebris(dt) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life += dt;
      if (!d.rest) {
        d.v.y -= 9.8 * dt;
        d.mesh.position.addScaledVector(d.v, dt);
        d.mesh.rotation.x += d.spin.x * dt; d.mesh.rotation.y += d.spin.y * dt; d.mesh.rotation.z += d.spin.z * dt;
        if (this.collider.solidAt(d.mesh.position) && d.v.y < 0 && d.mesh.position.y < d.floorY + 1.5) {   // hit the floor: bounce, then settle
          d.mesh.position.y = Math.max(d.mesh.position.y, d.floorY + 0.04);
          d.v.y = -d.v.y * 0.3; d.v.x *= 0.55; d.v.z *= 0.55; d.spin.multiplyScalar(0.5);
          if (Math.abs(d.v.y) < 0.6) { d.rest = true; }
        } else if (this.collider.solidAt(d.mesh.position)) {         // hit a wall: stop dead
          d.v.multiplyScalar(-0.2);
        }
      }
      if (d.life > 10) d.mesh.position.y -= dt * 0.08;               // sink away as the fire dies
      if (d.life > 12) { this.scene.remove(d.mesh); if (!d.shared) d.mesh.geometry.dispose(); this.debris.splice(i, 1); }   // (shared pieces are reused)
    }
    // chunks cool from red-hot to black
    if (this.charMats) for (const m of this.charMats) {
      m.emissiveIntensity = Math.max(0, m.emissiveIntensity - dt * 0.45);
      m.color.lerp(new THREE.Color(0x0c0a09), Math.min(1, dt * 0.5));
    }
    // the fire
    const f = this.blaze;
    if (f) {
      f.t += dt;
      const k = Math.max(0, 1 - f.t / f.dur);
      this._fireAcc = (this._fireAcc || 0) + dt * 60 * k;
      while (this._fireAcc > 1) {
        this._fireAcc--;
        const a = Math.random() * Math.PI * 2, rad = Math.random() * 1.1 * (0.4 + k * 0.6);
        const o = f.pos.clone().add(new THREE.Vector3(Math.cos(a) * rad, 0.05, Math.sin(a) * rad));
        this.spawn(this.tex.flame, o, new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.4 + Math.random() * 1.4 * k, (Math.random() - 0.5) * 0.4),
          0.25 + Math.random() * 0.35 * (0.3 + k), 0.5 + Math.random() * 0.5, { additive: true, grow: 0.5 });
        if (Math.random() < 0.35) this.spawn(this.tex.smoke, o.clone().setY(o.y + 0.6), new THREE.Vector3((Math.random() - 0.5) * 0.3, 1.1, (Math.random() - 0.5) * 0.3), 0.4, 2.5, { grow: 0.9 });
      }
      this.fireLight.position.copy(f.pos).setY(f.pos.y + 0.8);
      this.fireLight.intensity = k * (5 + Math.random() * 3);
      if (f.t > f.dur) { this.blaze = null; this.fireLight.intensity = 0; }
    }
  }
  get burning() { return this.blaze ? Math.max(0, 1 - this.blaze.t / this.blaze.dur) : 0; }

  // when robots shoot each other, the humans comment (not too often)
  fight(a, b) {
    if (!this.story || a === b || a.isEnemy || b.isEnemy || a.onMoon || this.story.time - this.fightT < 40) return;
    this.fightT = this.story.time;
    this.story.fightQuip?.();
  }

  // ------------------------------------------------------------------ effects
  scorch(p, n, size) {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n.clone().normalize());
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.random() * Math.PI * 2));
    const m = new THREE.Matrix4().compose(p.clone().addScaledVector(n, 0.012), q, new THREE.Vector3(size, size, 1));
    this.decals.setMatrixAt(this.decalNext, m);
    this.decalNext = (this.decalNext + 1) % this.maxDecals;
    this.decals.count = Math.min(this.maxDecals, this.decals.count + 1);
    this.decals.instanceMatrix.needsUpdate = true;
  }

  flames(p, n, dt, rate) {
    this._fAcc = (this._fAcc || 0) + dt * 38 * rate;
    while (this._fAcc > 1) {
      this._fAcc--;
      const o = p.clone().addScaledVector(n, 0.05).add(new THREE.Vector3((Math.random() - 0.5) * 0.12, 0, (Math.random() - 0.5) * 0.12));
      const v = n.clone().multiplyScalar(0.4 + Math.random() * 0.6).add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.1 + Math.random() * 0.9, (Math.random() - 0.5) * 0.4));
      this.spawn(this.tex.flame, o, v, 0.09 + Math.random() * 0.1, 0.35 + Math.random() * 0.3, { additive: true, grow: 0.35 });
      if (Math.random() < 0.3) this.spawn(this.tex.smoke, o, v.clone().multiplyScalar(0.7), 0.15, 1.3 + Math.random(), { grow: 0.7 });
    }
  }

  spawn(tex, pos, vel, size, life, { additive = false, gravity = 0, grow = 0.4, drag = 0, color } = {}) {
    if (this.parts.length > 600) return;
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, color: color ?? 0xffffff,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
    m.position.copy(pos); m.scale.setScalar(size);
    this.scene.add(m);
    this.parts.push({ m, v: vel, life: 0, max: life, size, grow, gravity, drag, additive });
  }

  updateParticles(dt) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life += dt;
      const k = p.life / p.max;
      if (k >= 1) { this.scene.remove(p.m); p.m.material.dispose(); this.parts.splice(i, 1); continue; }
      p.v.y -= p.gravity * dt;
      if (p.drag) p.v.multiplyScalar(Math.exp(-p.drag * dt));
      p.m.position.addScaledVector(p.v, dt);
      p.size = Math.max(0.01, p.size + p.grow * dt);
      p.m.scale.setScalar(p.size);
      p.m.material.opacity = p.additive ? (1 - k) : Math.min(1, p.life * 4) * (1 - k);
    }
  }
}
