// The Moon: a teleporter in the hangar beams Xeno and Samur to a cratered lunar arena 4 km away
// (same scene, far beyond the camera's range, so the base never renders while you're there).
// Voids beam in in waves and fire rockets; your partner robot fights alongside you; fallen robots
// re-materialise at the moon teleporter. A matching pad beams you home.
import * as THREE from 'three';
import { VoidSquad, VOID_TYPES } from './voids.js';

const O = new THREE.Vector3(4000, 0, 0);          // the moon arena's centre (world)
const ARENA = 72;                                 // invisible boundary radius (m)

// ---------------------------------------------------------------- terrain
function hash(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < 5; i++) { s += a * vnoise(x * f, z * f); f *= 2.1; a *= 0.5; } return s; }
const CRATERS = (() => {
  const out = []; let seed = 7;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 46; i++) {
    const rad = 3 + Math.pow(r(), 2.2) * 26, a = r() * Math.PI * 2, d = 10 + r() * 140;
    out.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, r: rad, depth: rad * (0.16 + r() * 0.1) });
  }
  return out;
})();
/** local (arena-relative) height */
function moonHeight(x, z) {
  let h = (fbm(x * 0.02, z * 0.02) - 0.5) * 5 + (fbm(x * 0.15 + 3, z * 0.15) - 0.5) * 0.5;
  const fromC = Math.hypot(x, z);
  h *= Math.min(1, 0.35 + fromC / 40);            // flatter where you arrive
  for (const c of CRATERS) {
    const d = Math.hypot(x - c.x, z - c.z) / c.r;
    if (d < 1) h -= c.depth * (1 - d * d);                          // bowl
    else if (d < 1.6) h += c.depth * 0.35 * Math.pow(1 - (d - 1) / 0.6, 2) * Math.min(1, (d - 1) * 6);   // rim
  }
  return h;
}

/** walking + traces on the heightfield (same interface the robots and weapons use for the hangar BSP) */
class MoonCollider {
  constructor() { this.isMoon = true; }
  groundAt(x, z) { return moonHeight(x - O.x, z - O.z); }
  clampArena(p) {
    const dx = p.x - O.x, dz = p.z - O.z, d = Math.hypot(dx, dz);
    if (d > ARENA) { p.x = O.x + dx / d * ARENA; p.z = O.z + dz / d * ARENA; }
  }
  walk(feet, delta, state, dt) {
    const p = feet.clone().add(delta);
    this.clampArena(p);
    const g = this.groundAt(p.x, p.z);
    state.vz = (state.vz || 0) - 1.62 * 2.2 * dt;  // (lunar gravity, a little exaggerated so it doesn't feel floaty)
    p.y += state.vz * dt;
    if (p.y <= g || p.y - g < 0.35) { p.y = g; state.vz = 0; }       // stick to the ground on downslopes
    return { pos: p };
  }
  solidAt(v) { return v.y < this.groundAt(v.x, v.z); }
  lineTrace(a, b) {
    const len = a.distanceTo(b), n = Math.max(2, Math.ceil(len / 0.35));
    let prev = 0;
    for (let i = 1; i <= n; i++) {
      const k = i / n, x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k, z = a.z + (b.z - a.z) * k;
      if (y < this.groundAt(x, z)) {
        let lo = prev, hi = k;
        for (let j = 0; j < 8; j++) { const m = (lo + hi) / 2; const mx = a.x + (b.x - a.x) * m, my = a.y + (b.y - a.y) * m, mz = a.z + (b.z - a.z) * m; if (my < this.groundAt(mx, mz)) hi = m; else lo = m; }
        const hx = a.x + (b.x - a.x) * lo, hz = a.z + (b.z - a.z) * lo, e = 0.3;
        const nx = this.groundAt(hx - e, hz) - this.groundAt(hx + e, hz), nz = this.groundAt(hx, hz - e) - this.groundAt(hx, hz + e);
        const nl = Math.hypot(nx, 2 * e, nz);
        return { fraction: lo, normal: [nx / nl, 2 * e / nl, nz / nl], startsolid: false };
      }
      prev = k;
    }
    return { fraction: 1, normal: [0, 0, 0], startsolid: false };
  }
  boxStuck() { return false; }
  freeSpot(f) { return f; }
  lavaTopAt() { return null; }
}

// ---------------------------------------------------------------- sky: stars + Earth on an equirect background
function skyTexture() {
  const W = 4096, H = 2048, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * W, y = Math.random() * H, b = Math.pow(Math.random(), 3);
    g.fillStyle = `rgba(${200 + b * 55},${200 + b * 55},255,${0.25 + b * 0.75})`;
    g.fillRect(x, y, b > 0.8 ? 2 : 1, b > 0.8 ? 2 : 1);
  }
  // a faint milky band
  for (let i = 0; i < 2500; i++) { const x = Math.random() * W, y = H * 0.42 + Math.sin(x / W * Math.PI * 2) * H * 0.12 + (Math.random() - 0.5) * 140; g.fillStyle = 'rgba(180,180,220,0.18)'; g.fillRect(x, y, 1, 1); }
  // Earth, high in the sky
  const ex = W * 0.62, ey = H * 0.28, er = 72;
  const sea = g.createRadialGradient(ex - er * 0.3, ey - er * 0.3, er * 0.1, ex, ey, er);
  sea.addColorStop(0, '#5aa2ff'); sea.addColorStop(1, '#0b2f7a');
  g.fillStyle = sea; g.beginPath(); g.arc(ex, ey, er, 0, Math.PI * 2); g.fill();
  g.save(); g.beginPath(); g.arc(ex, ey, er, 0, Math.PI * 2); g.clip();
  for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(70,140,70,0.8)'; g.beginPath(); g.ellipse(ex + (Math.random() - 0.5) * er * 1.6, ey + (Math.random() - 0.5) * er * 1.6, 6 + Math.random() * 18, 4 + Math.random() * 12, Math.random() * 3, 0, Math.PI * 2); g.fill(); }
  for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.ellipse(ex + (Math.random() - 0.5) * er * 1.8, ey + (Math.random() - 0.5) * er * 1.8, 8 + Math.random() * 24, 2 + Math.random() * 5, Math.random() * 3, 0, Math.PI * 2); g.fill(); }
  const night = g.createLinearGradient(ex - er, ey, ex + er, ey);
  night.addColorStop(0, 'rgba(0,0,0,0)'); night.addColorStop(0.55, 'rgba(0,0,0,0.1)'); night.addColorStop(1, 'rgba(0,0,0,0.88)');
  g.fillStyle = night; g.fillRect(ex - er, ey - er, er * 2, er * 2);
  g.restore();
  g.strokeStyle = 'rgba(120,180,255,0.5)'; g.lineWidth = 3; g.beginPath(); g.arc(ex, ey, er + 2, 0, Math.PI * 2); g.stroke();
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function regolithTexture() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), im = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const n = vnoise(x / 9, y / 9) * 0.5 + vnoise(x / 2.5, y / 2.5) * 0.3 + Math.random() * 0.2;
    const v = 95 + n * 90, i = (y * S + x) * 4;
    im.data[i] = v; im.data[i + 1] = v * 0.98; im.data[i + 2] = v * 0.95; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(48, 48); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ---------------------------------------------------------------- teleporter
class Teleporter {
  constructor(parent, pos, label, hue = 0x8a5cff) {
    const g = this.g = new THREE.Group(); g.position.copy(pos); parent.add(g);
    const metal = new THREE.MeshStandardMaterial({ color: 0x20242b, metalness: 0.8, roughness: 0.35 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.35, 0.14, 40), metal); base.position.y = 0.07;
    const glow = new THREE.Mesh(new THREE.CircleGeometry(1.05, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(hue).multiplyScalar(1.6), toneMapped: false }));
    glow.rotation.x = -Math.PI / 2; glow.position.y = 0.145;
    const beamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(hue).multiplyScalar(1.2), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.05, 5, 32, 1, true), beamMat); this.beam.position.y = 2.6;
    this.rings = [0, 1].map((k) => { const r = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.035, 8, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(hue).multiplyScalar(2.2), toneMapped: false })); r.rotation.x = Math.PI / 2; g.add(r); r.userData.k = k; return r; });
    this.light = new THREE.PointLight(hue, 2.2, 7, 2); this.light.position.y = 1.2;
    // floating label
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const x = c.getContext('2d'); x.font = 'bold 30px monospace'; x.textAlign = 'center'; x.fillStyle = '#e9d8ff'; x.shadowColor = '#a070ff'; x.shadowBlur = 12; x.fillText(label, 128, 42);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })); this.label.scale.set(2.2, 0.55, 1); this.label.position.y = 3.1;
    g.add(base, glow, this.beam, this.light, this.label);
    this.t = Math.random() * 5;
  }
  get pos() { return this.g.getWorldPosition(new THREE.Vector3()); }
  contains(r) { const p = this.pos; return Math.hypot(r.pos.x - p.x, r.pos.z - p.z) < 1.05 && Math.abs(r.pos.y - p.y) < 1.2; }
  update(dt, charge = 0) {
    this.t += dt;
    this.beam.material.opacity = 0.16 + Math.sin(this.t * 4) * 0.05 + charge * 0.6;
    this.beam.scale.set(1 - charge * 0.3, 1, 1 - charge * 0.3);
    for (const r of this.rings) { r.position.y = 0.3 + ((this.t * 0.9 + r.userData.k * 0.5) % 1) * 4.2; r.scale.setScalar(1 - charge * 0.25); }
    this.light.intensity = 2 + Math.sin(this.t * 5) * 0.4 + charge * 8;
    this.label.position.y = 3.1 + Math.sin(this.t * 1.5) * 0.08;
  }
}

// ---------------------------------------------------------------- the Moon
export class Moon {
  constructor({ scene, world, robots, weapons, story, cinema, audio, getActive, rig, avoid = [] }) {
    Object.assign(this, { scene, world, robots, weapons, story, cinema, audio, getActive, rig, avoid });
    this.collider = new MoonCollider();
    this.active = false; this.busy = false;
    this.group = new THREE.Group(); this.group.position.copy(O); this.group.visible = false;
    scene.add(this.group);
    this.buildTerrain();
    this.skyTex = skyTexture();
    this.sunFill = new THREE.HemisphereLight(0x9aa6c4, 0x141416, 0.0); scene.add(this.sunFill);
    // teleporters: one in the hangar beside the pods, one at the arena centre
    // home teleporters: on every yellow pad in the base (or one far-off spot if the map has none)
    const spots = this.world.state.moonPads?.length ? this.world.state.moonPads : [this.hangarSpot()];
    this.homes = spots.map((p) => new Teleporter(scene, p.clone().setY(p.y + 0.01), 'MOON', 0x8a5cff));
    this.home = this.homes[0];                 // the one you left from (you come back to it)
    this.away = new Teleporter(this.group, new THREE.Vector3(0, moonHeight(0, 0), 0), 'BASE', 0x5ff3ff);
    this.squad = new VoidSquad({ scene, weapons, robots, audio, getCollider: () => this.collider, bounds: (p) => this.collider.clampArena(p) });
    this.squad.onKill = () => { this.kills = (this.kills || 0) + 1; this.story?.toast(`VOID DESTROYED · ${this.squad.alive.length} LEFT`, 1.6); };
    this.wave = 0; this.waveT = -1; this.onPad = 0;
    weapons.enemies = () => this.active ? this.squad.alive : [];
    weapons.onPlayerHit = (r, dmg) => this.playerHit(r, dmg);
  }

  load() { return this.squad.load(); }

  /** the hangar teleporter: the farthest reachable open floor in the base (spawn spots are all reachable) */
  hangarSpot() {
    const pod = this.story?.pod, col = this.world.state.collider;
    const from = pod ? pod.root.position : this.robots[0].home;
    const cands = (this.world.state.npcSpots || []).slice().sort((a, b) => b.distanceTo(from) - a.distanceTo(from));
    if (pod) cands.push(pod.local(-4, 0, 2), pod.local(4, 0, 2));      // fallbacks
    for (const p of cands) {
      if (this.avoid.some((q) => q.distanceTo(p) < 3.5)) continue;
      const floor = col.solidAt(new THREE.Vector3(p.x, p.y - 0.15, p.z));
      let clear = floor;
      for (let a = 0; clear && a < 8; a++) for (const h of [0.5, 1.6, 2.6]) if (col.solidAt(new THREE.Vector3(p.x + Math.cos(a * Math.PI / 4) * 1.4, p.y + h, p.z + Math.sin(a * Math.PI / 4) * 1.4))) clear = false;
      if (clear && (this.story?.pods || []).every((pd) => pd.root.position.distanceTo(p) > 3)) return p;
    }
    return cands[0];
  }

  buildTerrain() {
    const SIZE = 320, SEG = 220;
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG).rotateX(-Math.PI / 2);
    const pa = geo.attributes.position;
    for (let i = 0; i < pa.count; i++) pa.setY(i, moonHeight(pa.getX(i), pa.getZ(i)));
    geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: regolithTexture(), color: 0xb9b6b0, roughness: 0.97, metalness: 0.0 }));
    ground.receiveShadow = true;
    this.group.add(ground);
    // boulders (scenery)
    const rock = new THREE.IcosahedronGeometry(1, 1);
    const rp = rock.attributes.position;
    for (let i = 0; i < rp.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(rp, i); v.multiplyScalar(0.75 + vnoise(v.x * 3 + 5, v.z * 3 + v.y * 2) * 0.5); rp.setXYZ(i, v.x, v.y * 0.7, v.z); }
    rock.computeVertexNormals();
    const N = 160, rocks = new THREE.InstancedMesh(rock, new THREE.MeshStandardMaterial({ color: 0x8e8b86, roughness: 0.95, flatShading: true }), N);
    const m = new THREE.Matrix4();
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2, d = 8 + Math.random() * 150, x = Math.cos(a) * d, z = Math.sin(a) * d, s = 0.2 + Math.pow(Math.random(), 3) * 2.2;
      m.compose(new THREE.Vector3(x, moonHeight(x, z) + s * 0.2, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random(), Math.random() * 6, Math.random())), new THREE.Vector3(s, s, s));
      rocks.setMatrixAt(i, m);
    }
    rocks.castShadow = rocks.receiveShadow = true;
    this.group.add(rocks);
  }

  // ---- arriving / leaving
  async go(toMoon) {
    if (this.busy) return;
    this.busy = true;
    const cin = this.cinema;
    try { this.audio?.whoosh?.(); this.audio?.zap?.(); } catch { /* ignore */ }
    await cin.flash?.(0.35, true);
    const story = this.story;
    if (toMoon && story && !story.samurFree && story.samur) {      // he comes too, pod or not
      story.samurPod.doorTarget = 1; story.samurPod.doorOpen = 1; story.releaseSamur();
    }
    const dest = toMoon ? this.away.pos : this.home.pos;
    const me = this.getActive();
    const fwd = toMoon ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 0, 1);
    this.robots.forEach((r, i) => {
      const off = r === me ? new THREE.Vector3(0, 0, 0) : new THREE.Vector3(i ? 2.6 : -2.6, 0, 1.5);
      r.pos.copy(dest).add(off).addScaledVector(fwd, r === me ? 0 : 0);
      if (toMoon) r.pos.y = this.collider.groundAt(r.pos.x, r.pos.z);
      r.collider = toMoon ? this.collider : this.world.state.collider;
      r.walkState = { vz: 0 }; r.vel.set(0, 0, 0); r.sink = 0; r.meltSink = 0; r.onMoon = toMoon;
      r.home.copy(r.pos); r.wanderRadius = toMoon ? 6 : 7;
      r.facing = r.facingTarget = toMoon ? Math.PI : 0;
      r.aiAim = null;
      if (!r.dead) r.root.visible = true;
      r.root.position.copy(r.pos);
    });
    this.weapons.collider = toMoon ? this.collider : this.world.state.collider;
    this.setEnv(toMoon);
    this.active = toMoon;
    if (!toMoon) { this.squad.clear(); this.wave = 0; this.waveT = -1; this.pending = 0; }
    this.story?.cameraBehind(me);
    this.onPad = 0; this.grace = 2.5;
    await cin.flash?.(0.6, false);
    this.busy = false;
    if (toMoon) {
      cin.banner('LUNAR SURFACE · SECTOR 7', 3);
      this.waveT = 4;
    }
  }

  // ---- Super Melee: the lunar surface as an arena (no Voids, teleporters off)
  async arena(on, robots = this.robots) {
    this.busy = true;
    try { this.audio?.whoosh?.(); } catch { /* ignore */ }
    await this.cinema.flash?.(0.3, true);
    const story = this.story;
    if (on && story && !story.samurFree && story.samur) { story.samurPod.doorTarget = 1; story.samurPod.doorOpen = 1; story.releaseSamur(); }
    this.squad.clear(); this.wave = 0; this.waveT = -1; this.pending = 0;
    for (const r of robots) {
      r.collider = on ? this.collider : this.world.state.collider;
      r.walkState = { vz: 0 }; r.vel.set(0, 0, 0); r.onMoon = on; r.inLevel = true;
    }
    this.weapons.collider = on ? this.collider : this.world.state.collider;
    if (on !== this.active) this.setEnv(on);
    this.active = on; this.melee = on;
    this.away.g.visible = !on;                // no way out mid-fight
    await this.cinema.flash?.(0.5, false);
    this.busy = false;
  }
  /** put a robot on the arena floor at (x, z) relative to the arena centre, facing `facing` */
  place(r, x, z, facing) {
    r.pos.set(this.away.pos.x + x, 0, this.away.pos.z + z + 6);
    r.pos.y = this.collider.groundAt(r.pos.x, r.pos.z);
    r.vel.set(0, 0, 0); r.walkState = { vz: 0 };
    r.home.copy(r.pos); r.wanderRadius = 10;
    r.facing = r.facingTarget = facing;
    r.root.position.copy(r.pos); r.root.visible = true;
  }

  setEnv(moon) {
    const sc = this.scene;
    this.group.visible = moon;
    if (moon) {
      this.saved = { bg: sc.background, fog: sc.fog, envI: sc.environmentIntensity, sunC: this.world.keyLight.color.clone(), sunI: this.world.keyLight.intensity, hemis: [] };
      sc.traverse((o) => { if (o.isHemisphereLight && o !== this.sunFill) { this.saved.hemis.push([o, o.intensity]); o.intensity = 0; } });
      sc.background = this.skyTex; sc.fog = null; sc.environmentIntensity = 0.18;
      this.world.keyLight.color.set(0xffffff); this.world.keyLight.intensity = 3.4;
      this.sunFill.intensity = 0.32;
    } else if (this.saved) {
      sc.background = this.saved.bg; sc.fog = this.saved.fog; sc.environmentIntensity = this.saved.envI;
      this.world.keyLight.color.copy(this.saved.sunC); this.world.keyLight.intensity = this.saved.sunI;
      for (const [o, i] of this.saved.hemis) o.intensity = i;
      this.sunFill.intensity = 0;
    }
  }

  // ---- combat
  playerHit(r, dmg) {
    if (r.dead || !this.active) return;
    r.heatExt = Math.max(r.heatExt || 0, 0.7);
    if (r.char.tech === 'samur') { r.vitals.s.armor = Math.max(0, r.vitals.s.armor - dmg * 1.1); if (r.vitals.s.armor <= 0) this.killPlayer(r); }
    else { r.hp = Math.max(0, (r.hp ?? 100) - dmg); if (r.hp <= 0) this.killPlayer(r); }
    if (r === this.getActive()) this.story?.toast(r.hp <= 0 || (r.vitals?.s.armor ?? 1) <= 0 ? '☠ UNIT DESTROYED' : '⚠ HULL BREACH — ROCKET HIT', 1.4);
  }

  async killPlayer(r) {
    if (r.dead) return;
    r.dead = true; r.aiAim = null;
    this.weapons.shatter(r);
    await new Promise((res) => setTimeout(res, 5000));
    if (!this.active) { r.dead = false; r.root.visible = true; return; }
    // re-materialise at the moon teleporter
    const p = this.away.pos.add(new THREE.Vector3((Math.random() - 0.5) * 2, 0, 2.2));
    p.y = this.collider.groundAt(p.x, p.z);
    r.pos.copy(p); r.vel.set(0, 0, 0); r.walkState = { vz: 0 };
    r.hp = 100; r.vitals?.reset(); r.vitals && (r.vitals.melted = false);
    r.root.visible = true; r.dead = false; r.meltSink = 0;
    try { this.audio?.zap?.(); } catch { /* ignore */ }
    this.weapons.explode(p.clone().add(new THREE.Vector3(0, 1, 0)), new THREE.Vector3(0, 1, 0), false);
    if (r === this.getActive()) { this.story?.cameraBehind(r); this.story?.toast('UNIT RE-MATERIALISED', 1.8); }
  }

  // the robot you're not driving fights on its own: laser bursts, and Samur fires rockets
  partnerAI(dt) {
    const me = this.getActive();
    for (const r of this.robots) {
      if (r === me || r.dead || !r.onMoon) { r.aiAim = null; continue; }
      r.home.copy(me.pos); r.wanderRadius = 7;
      const foes = this.squad.alive.filter((v) => v.beam >= 1 && v.pos.distanceTo(r.pos) < 26);
      foes.sort((a, b) => a.pos.distanceTo(r.pos) - b.pos.distanceTo(r.pos));
      const f = foes[0];
      r.aiT = (r.aiT || 0) + dt;
      if (f && (r.aiT % 4.5) < 2.6) {
        const chest = f.pos.clone().add(new THREE.Vector3(0, f.char.height * 0.55, 0));
        const eye = r.pos.clone().add(new THREE.Vector3(0, r.char.height * 0.8, 0));
        const tr = this.collider.lineTrace(eye, chest);
        r.aiAim = tr.fraction > 0.97 ? chest : null;
      } else r.aiAim = null;
      if (f && r.char.id === 'samur') {
        r.aiRocket = (r.aiRocket ?? 3) - dt;
        if (r.aiRocket <= 0) { r.aiRocket = 3.5 + Math.random() * 2; this.weapons.aiRocket?.(r, f.pos.clone().add(new THREE.Vector3(0, f.char.height * 0.5, 0))); }
      }
    }
  }

  update(dt) {
    if (this.melee) return;              // Super Melee runs the arena itself
    const me = this.getActive();
    // teleporters: stand on one for a moment
    if (!this.active) { const h = this.homes.find((t) => t.contains(me)); if (h && h !== this.home && this.onPad < 0.05) this.home = h; }
    const pad = this.active ? this.away : this.home;
    this.grace = Math.max(0, (this.grace || 0) - dt);
    const on = !this.busy && !this.grace && !me.dead && pad.contains(me) && !this.story?.active && !this.story?.talking;
    this.onPad = on ? this.onPad + dt : Math.max(0, this.onPad - dt * 2);
    for (const h of this.homes) h.update(dt, !this.active && h === this.home ? Math.min(1, this.onPad / 1.2) : 0);
    this.away.update(dt, this.active ? Math.min(1, this.onPad / 1.2) : 0);
    if (on && this.onPad < dt * 1.5) this.story?.toast(this.active ? 'HOLD — RETURNING TO BASE' : 'HOLD — TELEPORTING TO THE MOON', 1.2);
    if (this.onPad >= 1.2) { this.onPad = 0; this.go(!this.active); }
    if (!this.active) return;
    // waves
    this.squad.update(dt);
    this.partnerAI(dt);
    if (this.waveT > 0) {
      this.waveT -= dt;
      if (this.waveT <= 0) this.startWave();
    } else if (this.wave > 0 && !this.pending && this.squad.alive.length === 0 && this.waveT < 0) {
      this.cinema.banner(`WAVE ${this.wave} CLEARED`, 2.6);
      this.waveT = 6;
    }
  }

  startWave() {
    this.wave++;
    this.waveT = -1;
    const n = 2 + this.wave, me = this.getActive();
    this.cinema.banner(`WAVE ${this.wave} · VOIDS INBOUND`, 2.6);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = 24 + Math.random() * 14;
      const p = new THREE.Vector3(me.pos.x + Math.cos(a) * d, 0, me.pos.z + Math.sin(a) * d);
      this.collider.clampArena(p); p.y = this.collider.groundAt(p.x, p.z);
      const pool = VOID_TYPES.filter((t) => !t.meleeOnly), T = pool[Math.floor(Math.random() * pool.length)];
      this.pending = (this.pending || 0) + 1;
      setTimeout(() => { this.pending--; if (this.active) this.squad.spawn(T.id, p); }, i * 650);
    }
  }
}
