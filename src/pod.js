// The Z-bot pod for the opening cutscene: a capsule with a frosted sliding door, a flashing
// beacon, an inner light ring, a hatch in its floor and a lift platform that rises from beneath
// the floor, plus a dry-ice fog effect that pours out when the door opens.
//
// Local frame: origin on the floor at the pod's centre, +z is the front (door side).
import * as THREE from 'three';

const R = 0.95, H = 2.55, BASE = 0.22;

function fogTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(235,245,255,0.55)'); gr.addColorStop(0.5, 'rgba(220,235,250,0.22)'); gr.addColorStop(1, 'rgba(220,235,250,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Pod {
  constructor(scene, position, facing, { lift = true } = {}) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'Pod';
    this.root.position.copy(position);
    this.root.rotation.y = facing;           // local +z = front
    scene.add(this.root);

    const metal = new THREE.MeshStandardMaterial({ color: 0x3b434c, metalness: 0.85, roughness: 0.38, envMapIntensity: 1.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1f24, metalness: 0.8, roughness: 0.5 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x8d97a3, metalness: 0.9, roughness: 0.25 });
    this.ringMat = new THREE.MeshStandardMaterial({ color: 0x0a2a33, emissive: 0x4fe6ff, emissiveIntensity: 2.2 });
    this.beaconMat = new THREE.MeshStandardMaterial({ color: 0x400808, emissive: 0xff2a1a, emissiveIntensity: 0.4 });

    // base: stepped plinth with an opening in the middle for the lift
    const base = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.18, R + 0.26, BASE, 48, 1, true), metal);
    base.position.y = BASE / 2;
    const baseTop = new THREE.Mesh(new THREE.RingGeometry(0.86, R + 0.18, 48), trim);
    baseTop.rotation.x = -Math.PI / 2; baseTop.position.y = BASE;
    // the hatch shaft below the floor (dark), so the lift rises out of a hole
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 2.6, 40, 1, true), new THREE.MeshStandardMaterial({ color: 0x07090b, roughness: 0.9, side: THREE.BackSide }));
    shaft.position.y = BASE - 1.3;

    // back shell (open at the front), top cap with vents
    // back shell: everything except the front opening the door fills (theta 0 = +z)
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 48, 1, true, 1.15, Math.PI * 2 - 2.3),
      new THREE.MeshStandardMaterial({ color: 0x3b434c, metalness: 0.85, roughness: 0.38, envMapIntensity: 1.2, side: THREE.DoubleSide }));
    shell.position.y = BASE + H / 2;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.82, R + 0.08, 0.34, 48), metal);
    cap.position.y = BASE + H + 0.17;
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.5, R * 0.82, 0.12, 48), dark);
    capTop.position.y = BASE + H + 0.4;
    // ribs on the shell
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * (0.62 + i * 0.152);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.07, H, 0.09), trim);
      rib.position.set(Math.sin(a) * (R + 0.02), BASE + H / 2, Math.cos(a) * (R + 0.02));
      rib.rotation.y = a;
      this.root.add(rib);
    }
    // inner light ring near the top + floor ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R - 0.06, 0.025, 8, 64), this.ringMat);
    ring.rotation.x = Math.PI / 2; ring.position.y = BASE + H - 0.12;
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.02, 8, 64), this.ringMat);
    ring2.rotation.x = Math.PI / 2; ring2.position.y = BASE + 0.01;
    this.innerLight = new THREE.PointLight(0x7fe9ff, 0.0, 6, 2);
    this.innerLight.position.set(0, BASE + H - 0.4, 0.2);

    // beacon on the cap
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), this.beaconMat);
    beacon.position.y = BASE + H + 0.52;
    const beaconCage = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.16, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.6, roughness: 0.5, wireframe: true }));
    beaconCage.position.y = BASE + H + 0.52;
    this.beaconLight = new THREE.PointLight(0xff3020, 0, 9, 2);
    this.beaconLight.position.y = BASE + H + 0.55;

    // front door: frosted glass segment with a frame; opens by sliding round behind the shell
    this.door = new THREE.Group();
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.03, R + 0.03, H - 0.06, 48, 1, true, -1.15, 2.3),
      new THREE.MeshPhysicalMaterial({ color: 0xa8dcef, metalness: 0.1, roughness: 0.18, transmission: 0.0, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false }));
    glass.position.y = BASE + H / 2;
    const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.08, H, 0.1), trim), frameR = frameL.clone();
    frameL.position.set(Math.sin(-1.15) * (R + 0.04), BASE + H / 2, Math.cos(-1.15) * (R + 0.04)); frameL.rotation.y = -1.15;
    frameR.position.set(Math.sin(1.15) * (R + 0.04), BASE + H / 2, Math.cos(1.15) * (R + 0.04)); frameR.rotation.y = 1.15;
    this.door.add(glass, frameL, frameR);
    // the Z logo on the door (curved decal, rides with the door when it slides open)
    const logoTex = new THREE.TextureLoader().load('./assets/ui/z_logo_cutout.png');
    logoTex.colorSpace = THREE.SRGBColorSpace; logoTex.anisotropy = 8;
    const arc = 1.7, logoH = (arc * (R + 0.05)) / (1581 / 1029);
    const logo = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.05, R + 0.05, logoH, 32, 1, true, -arc / 2, arc),
      // unlit, so the soft black glow around the logo stays black (lighting/reflections washed it out)
      new THREE.MeshBasicMaterial({ map: logoTex, transparent: true, depthWrite: false, side: THREE.FrontSide }));
    logo.position.y = BASE + 1.5;
    logo.renderOrder = 2;
    this.logo = logo;
    this.door.add(logo);
    this.doorOpen = 0;

    // lift platform (starts below the floor)
    this.platform = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.84, 0.12, 40), metal);
    const discRing = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.018, 6, 48), this.ringMat);
    discRing.rotation.x = Math.PI / 2; discRing.position.y = 0.065;
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 2.4, 20), dark);
    column.position.y = -1.26;
    this.platform.add(disc, discRing, column);
    this.platformTopLow = -2.35;          // top of the disc, relative to the floor
    this.platformTopHigh = BASE + 0.01;
    this.setPlatform(lift ? 0 : 1);
    if (!lift) shaft.visible = false;

    this.root.add(base, baseTop, shaft, shell, cap, capTop, ring, ring2, this.innerLight, beacon, beaconCage, this.beaconLight, this.door, this.platform);
    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

    // dry ice
    this.fog = [];
    this.fogTex = fogTexture();
    this.fogOn = false;
    this.flashing = false;
    this.t = 0;
  }

  // 0 = below the floor, 1 = flush with the pod base
  setPlatform(k) {
    this.platformK = k;
    const y = this.platformTopLow + (this.platformTopHigh - this.platformTopLow) * k;
    this.platform.position.y = y - 0.06;
    return y;
  }
  platformTopWorld() {
    return this.root.position.y + this.platformTopLow + (this.platformTopHigh - this.platformTopLow) * this.platformK;
  }

  // world-space helpers for staging the scene
  local(x, y, z) { return this.root.localToWorld(new THREE.Vector3(x, y, z)); }
  get forwardAngle() { return this.root.rotation.y; }

  /** push a point (feet position, Vector3) out of the pod; radius = the walker's radius */
  pushOut(pos, radius = 0.4) {
    const l = this.root.worldToLocal(pos.clone());
    const d = Math.hypot(l.x, l.z), outer = R + 0.26 + radius, inner = R - 0.1 - radius;
    if (d >= outer || d < 1e-4) return false;
    const ang = Math.atan2(l.x, l.z);                     // 0 = front
    const inDoorway = Math.abs(ang) < 1.0 && this.doorOpen > 0.85;
    if (inDoorway) return false;
    if (d < inner + 0.05 && this.doorOpen > 0.85) {        // inside an open pod: keep inside the walls
      if (d <= inner) return false;
      l.multiplyScalar(inner / d);
    } else {
      if (d < inner && this.doorOpen > 0.85) return false;
      l.multiplyScalar(outer / d);
    }
    pos.copy(this.root.localToWorld(l)).setY(pos.y);
    return true;
  }

  startFog() {
    this.fogOn = true;
    this.fogT = 0;
  }

  update(dt, t) {
    this.t += dt;
    // door slides round behind the shell
    const target = this.doorTarget ?? 0;
    this.doorOpen += (target - this.doorOpen) * (1 - Math.exp(-2.2 * dt));
    this.door.rotation.y = this.doorOpen * Math.PI * 1.02;
    // beacon flash (two quick pulses per second)
    if (this.flashing) {
      const ph = (this.t * 1.6) % 1;
      const on = ph < 0.12 || (ph > 0.22 && ph < 0.34) ? 1 : 0;
      this.beaconMat.emissiveIntensity = 0.4 + on * 6;
      this.beaconLight.intensity = on * 7;
    } else { this.beaconMat.emissiveIntensity = 0.4; this.beaconLight.intensity = 0; }
    this.ringMat.emissiveIntensity = 1.6 + Math.sin(this.t * 3) * 0.5;

    // dry ice: low sprites spawned at the door, rolling outwards and spreading along the floor
    if (this.fogOn && this.fogT < 9) {
      this.fogT += dt;
      const rate = this.fogT < 3 ? 26 : 9;
      this.fogAcc = (this.fogAcc || 0) + rate * dt;
      while (this.fogAcc > 1) {
        this.fogAcc -= 1;
        const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fogTex, transparent: true, depthWrite: false, opacity: 0 }));
        const a = (Math.random() - 0.5) * 1.6;
        const p = this.local(Math.sin(a) * 0.7, BASE + 0.25 + Math.random() * 0.5, Math.cos(a) * 0.7);
        m.position.copy(p);
        const s = 0.6 + Math.random() * 0.5; m.scale.set(s, s * 0.6, 1);
        const dir = this.local(Math.sin(a) * 1, 0, Math.cos(a) * 1).sub(this.root.position).normalize();
        this.scene.add(m);
        this.fog.push({ m, life: 0, max: 5 + Math.random() * 3, v: dir.multiplyScalar(0.45 + Math.random() * 0.5), grow: 0.5 + Math.random() * 0.6 });
      }
    }
    for (let i = this.fog.length - 1; i >= 0; i--) {
      const f = this.fog[i];
      f.life += dt;
      const k = f.life / f.max;
      f.m.position.addScaledVector(f.v, dt);
      f.v.multiplyScalar(1 - 0.35 * dt);
      f.m.position.y = Math.max(this.root.position.y + 0.18, f.m.position.y - 0.12 * dt);   // dry ice sinks
      const s = f.m.scale.x + f.grow * dt;
      f.m.scale.set(s, s * 0.55, 1);
      f.m.material.opacity = Math.min(1, f.life * 2) * (1 - k) * 0.85;
      if (k >= 1) { this.scene.remove(f.m); f.m.material.dispose(); this.fog.splice(i, 1); }
    }
  }
}
