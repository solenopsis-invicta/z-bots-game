// Z-PRIME's world: a dark, rocky, storm-lashed landscape at night. Data towers rise out of the ground
// all around as you fly forward, and de-render (wireframe, flicker, gone) once they're behind you.
// Lightning splits the purple-black clouds. Its own scene + camera: the story swaps
// the renderer over to it for the Z-PRIME link cutscene.
import * as THREE from 'three';

// ---------------------------------------------------------------- noise
function hash(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, oct = 5) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; } return s; }
export function terrainHeight(x, z) {
  const broad = fbm(x * 0.006, z * 0.006, 4) * 34;
  const ridge = 1 - Math.abs(fbm(x * 0.025 + 7, z * 0.025 - 3, 4) * 2 - 1);      // jagged rock ridges
  return broad + ridge * ridge * 9 - 18;
}
const SPEED = 17;
const ease = (k) => k * k * (3 - 2 * k);
// centripetal-ish Catmull-Rom through 4 points (uniform; waypoints are spaced fairly evenly)
function catmull(p0, p1, p2, p3, u, out) {
  const u2 = u * u, u3 = u2 * u;
  for (const c of ['x', 'y', 'z']) {
    out[c] = 0.5 * ((2 * p1[c]) + (-p0[c] + p2[c]) * u + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * u2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * u3);
  }
  return out;
}

// ---------------------------------------------------------------- textures
function ledCanvas(seed) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
  const cells = [];
  let s = seed;
  const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) {
    const on = r() < 0.55, hue = r();
    const col = hue < 0.7 ? [190, 90, 255] : hue < 0.85 ? [255, 80, 210] : hue < 0.95 ? [90, 220, 255] : [120, 255, 140];
    cells.push({ x: x * 16 + 3, y: y * 8 + 2, col, on });
  }
  // a few horizontal light bands
  return { c, g, cells, bands: [Math.floor(r() * 16), Math.floor(r() * 16)] };
}
function drawLeds(L) {
  const g = L.g;
  g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
  for (const b of L.bands) { g.fillStyle = 'rgba(150,70,255,0.55)'; g.fillRect(0, b * 8 + 3, 128, 2); }
  for (const cl of L.cells) if (cl.on) { g.fillStyle = `rgb(${cl.col[0]},${cl.col[1]},${cl.col[2]})`; g.fillRect(cl.x, cl.y, 10, 3); }
}

// ---------------------------------------------------------------- the world
export class ZPrimeWorld {
  constructor(audio) {
    this.audio = audio;
    const s = this.scene = new THREE.Scene();
    s.fog = new THREE.FogExp2(0x0a0512, 0.016);           // thick purple-black murk
    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 2000);
    addEventListener('resize', () => this.resize());
    this.hemi = new THREE.HemisphereLight(0x6a4aa8, 0x0a0608, 0.55); s.add(this.hemi);
    this.moon = new THREE.DirectionalLight(0x8f7cff, 0.35); this.moon.position.set(-0.4, 1, 0.3); s.add(this.moon);
    this.flash = new THREE.PointLight(0xe2d2ff, 0, 400, 1.2); s.add(this.flash);

    // storm sky: animated purple-black clouds, lit from inside by lightning
    this.skyU = { t: { value: 0 }, flash: { value: 0 }, flashDir: { value: new THREE.Vector3(0, 1, 0) } };
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), new THREE.ShaderMaterial({
      uniforms: this.skyU, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float t; uniform float flash; uniform vec3 flashDir; varying vec3 vDir;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),u.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),u.x), u.y); }
        float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<6;i++){ s+=a*n(p); p*=2.07; a*=0.5; } return s; }
        void main(){
          vec3 d = normalize(vDir);
          float up = max(d.y, 0.0);
          vec2 p = d.xz / (up + 0.18) * 1.6 + vec2(t * 0.03, t * 0.06);
          float c = fbm(p + fbm(p * 0.7 + t * 0.02));                 // billowing
          vec3 col = mix(vec3(0.006, 0.002, 0.012), vec3(0.12, 0.05, 0.19), smoothstep(0.45, 0.95, c));
          col *= 0.55 + 0.45 * smoothstep(0.3, 0.75, fbm(p * 0.45 - vec2(t * 0.015, t * 0.01)));   // a second, darker cloud layer
          col += vec3(0.20, 0.06, 0.30) * pow(1.0 - up, 6.0) * 0.6;   // purple glow on the horizon
          float lit = flash * smoothstep(0.2, 1.0, dot(d, flashDir) * 0.5 + 0.5);
          col += vec3(0.75, 0.62, 1.0) * lit * (0.25 + c);           // clouds light up from inside
          gl_FragColor = vec4(col, 1.0);
        }`,
    }));
    s.add(sky); this.sky = sky;

    // endless rocky ground: a terrain patch rebuilt around the camera from world-space noise
    const SIZE = 700, SEG = 150;
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x1b1622, roughness: 0.95, metalness: 0.1, flatShading: true }));
    s.add(this.ground);
    this.groundAt = new THREE.Vector2(1e9, 1e9);

    // tower LED faces: 4 shared canvases, flickered a few cells at a time
    this.ledTex = [11, 23, 37, 51].map((seed) => {
      const L = ledCanvas(seed); drawLeds(L);
      const tex = new THREE.CanvasTexture(L.c); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.magFilter = THREE.NearestFilter;
      return { L, tex };
    });
    this.boxGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.edgeGeo = new THREE.EdgesGeometry(this.boxGeo);
    this.towers = [];

    // low, dark cloud banks drifting between the towers (recycled around the camera)
    const cloudTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d');
      for (let i = 0; i < 14; i++) {
        const x = 30 + Math.random() * 68, y = 34 + Math.random() * 60, r = 18 + Math.random() * 30;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    this.cloudMats = [0x1a1024, 0x140b1d, 0x22142e].map((c) => new THREE.SpriteMaterial({ map: cloudTex, color: c, transparent: true, depthWrite: false, opacity: 0.85, fog: true }));
    this.cloudBase = this.cloudMats.map((m) => m.color.clone());
    this.clouds = [];
    for (let i = 0; i < 70; i++) {
      const sp = new THREE.Sprite(this.cloudMats[i % 3]);
      sp.material.rotation = 0;
      s.add(sp); this.clouds.push({ sp, v: new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3) });
    }

    this.dust = [];
    this.bolts = [];
    this.reset();
  }

  resize() { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); }

  reset() {
    for (const tw of this.towers) this.scene.remove(tw.g);
    this.towers = [];
    this.t = 0;
    // the flight path: waypoints planned ahead in "features" (slalom, gap, spiral, hurdle, canyon);
    // the towers of each feature are placed right on the path so the camera weaves among them
    this.head = { x: 0, z: 0, psi: Math.PI, s: 0 };   // psi: heading (atan2(dx, dz)); PI = towards -z
    this.W = [];
    this.lastFeature = '';
    this.addWp(0, 0, 14); this.addWp(0, -25, 13);
    this.head.z = -25; this.head.s = 25;
    this.seg = 1; this.u = 0; this.camS = 25; this.roll = 0;
    while (this.W.length < 40) this.feature();
    this.camera.position.set(0, 14, 0);
    this.rebuildGround(true);
    for (let i = 0; i < 70; i++) this.spawnBackground(true);
    this.lastRumble = 0;
    for (const c of this.clouds || []) this.placeCloud(c, true);
  }

  placeCloud(c, anywhere) {
    const cam = this.camera.position, d = this.camera.getWorldDirection(new THREE.Vector3()); d.y = 0; d.normalize();
    const ahead = anywhere ? -40 + Math.random() * 220 : 120 + Math.random() * 90;
    const side = (Math.random() - 0.5) * 220;
    c.sp.position.set(cam.x + d.x * ahead - d.z * side, 8 + Math.pow(Math.random(), 1.6) * 75, cam.z + d.z * ahead + d.x * side);
    const sz = 30 + Math.random() * 45; c.sp.scale.set(sz * 1.6, sz, 1);
  }

  rebuildGround(force) {
    const c = this.camera.position;
    if (!force && Math.hypot(c.x - this.groundAt.x, c.z - this.groundAt.y) < 60) return;
    const cx = Math.round(c.x / 20) * 20, cz = Math.round(c.z / 20) * 20;
    this.groundAt.set(cx, cz);
    this.ground.position.set(cx, 0, cz);
    const pa = this.ground.geometry.attributes.position;
    for (let i = 0; i < pa.count; i++) pa.setY(i, terrainHeight(pa.getX(i) + cx, pa.getZ(i) + cz));
    pa.needsUpdate = true;
    this.ground.geometry.computeVertexNormals();
  }

  // ---- path planning
  addWp(x, z, alt, s) {
    const g = Math.max(terrainHeight(x, z), terrainHeight(x + 3, z + 3), terrainHeight(x - 3, z - 3));
    this.W.push({ x, z, y: g + alt, s: s ?? this.head.s });
  }
  step(dist, turn = 0) {                         // move the planning head forward
    this.head.psi += turn;
    this.head.x += Math.sin(this.head.psi) * dist; this.head.z += Math.cos(this.head.psi) * dist;
    this.head.s += dist;
  }
  perp() { return { x: Math.cos(this.head.psi), z: -Math.sin(this.head.psi) }; }   // to the right
  fwd() { return { x: Math.sin(this.head.psi), z: Math.cos(this.head.psi) }; }

  feature() {
    const all = ['slalom', 'slalom', 'gap', 'spiral', 'hurdle', 'canyon'];
    let f; do f = all[Math.floor(Math.random() * all.length)]; while (f === this.lastFeature);
    this.lastFeature = f;
    const H = this.head, R = () => Math.random();
    if (f === 'slalom') {                         // towers ON the line; cut round each one, alternating sides
      const n = 4 + Math.floor(R() * 3);
      let side = R() < 0.5 ? -1 : 1;
      for (let i = 0; i < n; i++) {
        this.step(24 + R() * 6, (R() - 0.5) * 0.35);
        const w = 6 + R() * 4, p = this.perp();
        this.placeTower(H.x, H.z, w, 6 + R() * 4, 30 + R() * 55, H.s + 4);
        const off = side * (w / 2 + 3.2);
        this.addWp(H.x + p.x * off, H.z + p.z * off, 5 + R() * 6);
        side = -side;
      }
    } else if (f === 'gap') {                     // thread the needle between two towers
      this.step(30, (R() - 0.5) * 0.3);
      const p = this.perp(), w = 7 + R() * 4, half = 3.6 + w / 2;
      this.placeTower(H.x + p.x * half, H.z + p.z * half, w, 7, 50 + R() * 40, H.s + 4);
      this.placeTower(H.x - p.x * half, H.z - p.z * half, w, 7, 50 + R() * 40, H.s + 4);
      const f0 = this.fwd();
      this.addWp(H.x - f0.x * 10, H.z - f0.z * 10, 4.5);
      this.addWp(H.x, H.z, 4.2);
      this.step(20); this.addWp(H.x, H.z, 7);
    } else if (f === 'spiral') {                  // orbit a giant while climbing, then dive out
      this.step(34);
      const w = 16, r = w / 2 + 6.5, C = { x: H.x, z: H.z };
      const N = 12, turns = 1.25;
      this.placeTower(C.x, C.z, w, w, 125, H.s + N * 8 + 25);   // stays until we've left the orbit
      const dir = R() < 0.5 ? 1 : -1, a0 = H.psi + Math.PI;  // enter from the side we're coming from
      for (let i = 1; i <= N; i++) {
        const a = a0 + dir * (i / N) * turns * Math.PI * 2;
        this.addWp(C.x + Math.sin(a) * r, C.z + Math.cos(a) * r, 7 + ease(i / N) * 78, H.s + i * 8);
      }
      const aEnd = a0 + dir * turns * Math.PI * 2;
      H.x = C.x + Math.sin(aEnd) * r; H.z = C.z + Math.cos(aEnd) * r; H.s += N * 8;
      H.psi = aEnd + dir * Math.PI / 2;           // leave along the tangent
      this.step(30); this.addWp(H.x, H.z, 55);
      this.step(30); this.addWp(H.x, H.z, 10);
    } else if (f === 'hurdle') {                  // a wall of towers across the path: up and over, dive behind
      this.step(26); this.addWp(H.x, H.z, 7);
      this.step(30);
      const p = this.perp(), h = 40 + R() * 25;
      for (let k = -2; k <= 2; k++) this.placeTower(H.x + p.x * k * 9, H.z + p.z * k * 9, 8.5, 6, h + (R() - 0.5) * 6, H.s + 4);
      const f0 = this.fwd();
      this.addWp(H.x - f0.x * 9, H.z - f0.z * 9, h + 6);
      this.addWp(H.x, H.z, h + 9);
      this.addWp(H.x + f0.x * 10, H.z + f0.z * 10, h + 4);
      this.step(28); this.addWp(H.x, H.z, 6);
    } else {                                      // canyon: low and fast between tight rows
      const n = 5;
      for (let i = 0; i < n; i++) {
        this.step(22, (R() - 0.5) * 0.3);
        const p = this.perp(), wig = (i % 2 ? 1 : -1) * 2.2;
        for (const side of [-1, 1]) { const w = 5 + R() * 3; this.placeTower(H.x + p.x * side * (7 + w / 2), H.z + p.z * side * (7 + w / 2), w, 5 + R() * 3, 25 + R() * 45, H.s + 3); }
        this.addWp(H.x + p.x * wig, H.z + p.z * wig, 3.4);
      }
    }
  }

  /** is (x,z) clear of the flight path (for a tower of half-width hw)? */
  clearOfPath(x, z, hw) {
    for (const w of this.W) if (Math.hypot(w.x - x, w.z - z) < hw + 11) return false;
    return true;
  }

  placeTower(x, z, w, d, h, passS, riseDur = 1.2 + Math.random() * 1.4) {
    const base = terrainHeight(x, z) - 1;
    const pick = this.ledTex[Math.floor(Math.random() * 4)];
    const map = pick.tex.clone(); map.repeat.set(Math.max(1, w / 6), Math.max(1, h / 8)); map.needsUpdate = true;
    const body = new THREE.Mesh(this.boxGeo, new THREE.MeshStandardMaterial({ color: 0x0b0612, metalness: 0.85, roughness: 0.3,
      emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 1.6, transparent: true }));
    const edges = new THREE.LineSegments(this.edgeGeo, new THREE.LineBasicMaterial({ color: new THREE.Color(1.3, 0.45, 2.6), transparent: true, toneMapped: false }));
    const g = new THREE.Group(); g.add(body, edges);
    g.position.set(x, base, z); g.scale.set(w, 0.01, d);
    this.scene.add(g);
    this.towers.push({ g, body, edges, map, h, rise: 0, riseDur, derez: 0, x, z, top: base + h, passS, risen: false });
  }

  /** filler towers all around, rising as you approach, never on the path */
  spawnBackground(initial = false) {
    const j = Math.min(this.W.length - 1, this.seg + (initial ? 1 + Math.floor(Math.random() * 25) : 10 + Math.floor(Math.random() * 14)));
    const wp = this.W[j], prev = this.W[Math.max(0, j - 1)];
    const hd = Math.atan2(wp.x - prev.x, wp.z - prev.z), px = Math.cos(hd), pz = -Math.sin(hd);
    const w = 5 + Math.random() * 10, side = Math.random() < 0.5 ? -1 : 1, off = side * (16 + w / 2 + Math.pow(Math.random(), 0.7) * 90);
    const x = wp.x + px * off + (Math.random() - 0.5) * 20, z = wp.z + pz * off + (Math.random() - 0.5) * 20;
    if (!this.clearOfPath(x, z, w * 0.7)) return;
    this.placeTower(x, z, w, 5 + Math.random() * 10, 22 + Math.pow(Math.random(), 1.4) * 75, wp.s + Math.abs(off) * 0.3);
    if (!initial && this.t - this.lastRumble > 1.4) { this.lastRumble = this.t; try { this.audio?.rumble?.(1.6, 0.3); } catch { /* ignore */ } }
  }

  /** point on the path: segment i (between W[i] and W[i+1]), local u */
  at(i, u, out = new THREE.Vector3()) {
    const W = this.W, n = W.length;
    return catmull(W[Math.max(0, i - 1)], W[i], W[Math.min(n - 1, i + 1)], W[Math.min(n - 1, i + 2)], u, out);
  }
  /** move (i,u) along the path by `dist` metres */
  advance(i, u, dist) {
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    let left = dist;
    for (let guard = 0; guard < 50 && left > 1e-4; guard++) {
      this.at(i, u, a); this.at(i, Math.min(1, u + 0.02), b);
      const v = Math.max(0.05, a.distanceTo(b) / 0.02);
      const du = left / v;
      if (u + du < 1) { u += du; left = 0; } else { left -= (1 - u) * v; u = 0; i++; }
    }
    return [i, u];
  }

  update(dt) {
    this.t += dt;
    const cam = this.camera;
    // keep the plan well ahead of us
    while (this.W.length - this.seg < 30) this.feature();
    [this.seg, this.u] = this.advance(this.seg, this.u, SPEED * dt);
    const W = this.W;
    this.camS = W[this.seg].s + this.u * ((W[this.seg + 1]?.s ?? W[this.seg].s) - W[this.seg].s);
    const p = this.at(this.seg, this.u);
    p.y = Math.max(p.y, terrainHeight(p.x, p.z) + 2.8);
    const [li, lu] = this.advance(this.seg, this.u, 7), look = this.at(li, lu);
    const [fi, fu] = this.advance(this.seg, this.u, 16), far = this.at(fi, fu);
    // bank into the turns (from how fast the heading is changing)
    const h1 = Math.atan2(look.x - p.x, look.z - p.z), h2 = Math.atan2(far.x - look.x, far.z - look.z);
    let turn = h2 - h1; while (turn > Math.PI) turn -= 2 * Math.PI; while (turn < -Math.PI) turn += 2 * Math.PI;
    this.roll += (Math.max(-1.25, Math.min(1.25, turn * 2.6)) - this.roll) * (1 - Math.exp(-dt * 4));
    cam.position.copy(p);
    cam.lookAt(look);
    cam.rotateZ(this.roll);
    this.rebuildGround(false);
    this.sky.position.copy(cam.position);

    // towers rise ahead; the ones we've flown past de-render
    if (this.towers.length < 170 && Math.random() < dt * 10) this.spawnBackground();
    for (let i = this.towers.length - 1; i >= 0; i--) {
      const tw = this.towers[i];
      const ahead = tw.passS - this.camS;
      if (!tw.risen && ahead < 150) { tw.rise = Math.min(1, tw.rise + dt / tw.riseDur); if (tw.rise >= 1) tw.risen = true;
        tw.g.scale.y = Math.max(0.01, tw.h * (1 - Math.pow(1 - tw.rise, 3)));
        if (Math.random() < dt * 14) this.puff(tw);
        if (tw.rise > 0 && tw.rise < dt / tw.riseDur * 1.5 && this.t - this.lastRumble > 1.2) { this.lastRumble = this.t; try { this.audio?.rumble?.(1.6, 0.3); } catch { /* ignore */ } }
      }
      if (!tw.derez && ahead < -10) { tw.derez = 0.0001; tw.body.material.wireframe = true; }
      if (tw.derez) {
        tw.derez += dt / 1.1;
        const flick = Math.random() < 0.35 ? 0.2 : 1;
        tw.body.material.opacity = Math.max(0, (1 - tw.derez) * 0.8) * flick;
        tw.edges.material.opacity = Math.max(0, 1 - tw.derez) * flick;
        tw.g.scale.y = tw.h * (1 - tw.derez * 0.25);
        if (tw.derez >= 1) { this.scene.remove(tw.g); tw.body.material.dispose(); tw.edges.material.dispose(); tw.map.dispose(); this.towers.splice(i, 1); }
      } else if (tw.risen) {
        tw.body.material.emissiveIntensity = 1.3 + Math.sin(this.t * 3 + tw.x) * 0.25 + (Math.random() < 0.02 ? 1.2 : 0);
      }
    }
    // drop waypoints far behind (keep indices consistent)
    if (this.seg > 40) { this.W.splice(0, 30); this.seg -= 30; }

    // LED flicker on the shared faces
    for (const { L, tex } of this.ledTex) {
      for (let k = 0; k < 6; k++) { const cl = L.cells[Math.floor(Math.random() * L.cells.length)]; cl.on = !cl.on; }
      drawLeds(L); tex.needsUpdate = true;
    }

    // dust from rising towers
    for (let i = this.dust.length - 1; i >= 0; i--) {
      const p = this.dust[i]; p.life += dt;
      p.s.position.addScaledVector(p.v, dt); p.s.scale.setScalar(p.s.scale.x + dt * 3);
      p.s.material.opacity = 0.5 * (1 - p.life / 2);
      if (p.life > 2) { this.scene.remove(p.s); p.s.material.dispose(); this.dust.splice(i, 1); }
    }

    // drifting cloud banks; lightning lights them up
    const camP = cam.position;
    for (const c of this.clouds) {
      c.sp.position.addScaledVector(c.v, dt);
      const dx = c.sp.position.x - camP.x, dz = c.sp.position.z - camP.z, fwd = cam.getWorldDirection(new THREE.Vector3());
      if (dx * fwd.x + dz * fwd.z < -60 || Math.hypot(dx, dz) > 260) this.placeCloud(c, false);
    }
    const lit = Math.min(1.5, this.skyU.flash.value * 0.9 + (this.arcGlow || 0) * 0.6);
    this.cloudMats.forEach((m, i) => m.color.copy(this.cloudBase[i]).lerp(new THREE.Color(0.75, 0.5, 1.0), Math.min(0.85, lit)));
    this.arcGlow = Math.max(0, (this.arcGlow || 0) - dt * 6);

    // lightning: strikes from the clouds, arcs crackling between towers, bolts shooting up from the ground
    if (Math.random() < dt * 1.6) this.bolt();
    if (Math.random() < dt * 5.0) this.arc('between');
    if (Math.random() < dt * 3.5) this.arc('up');
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]; b.life += dt;
      const k = b.life / b.max;
      // crackle: re-jitter the arc's shape several times a second
      if (b.ends && (b.reT = (b.reT || 0) + dt) > 0.045) {
        b.reT = 0;
        const pts = this.jag(b.ends[0], b.ends[1], b.amp, b.depth);
        for (const l of b.lines) { const off = l.userData.off; l.geometry.setFromPoints(off ? pts.map((p) => p.clone().add(off)) : pts); }
      }
      for (const l of b.lines) l.material.opacity = (Math.random() < 0.35 ? 0.25 : 1) * (1 - k);
      if (k >= 1) { for (const l of b.lines) { this.scene.remove(l); l.geometry.dispose(); l.material.dispose(); } this.bolts.splice(i, 1); }
    }
    this.flash.intensity = Math.max(0, this.flash.intensity - dt * 900);
    this.skyU.flash.value = Math.max(0, this.skyU.flash.value - dt * 3.5);
    this.skyU.t.value = this.t;
    this.hemi.intensity = 0.55 + this.skyU.flash.value * 1.4;
  }

  puff(tw) {
    if (this.dust.length > 160) return;
    if (!this.dustTex) {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(70,60,80,0.8)'); gr.addColorStop(1, 'rgba(70,60,80,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      this.dustTex = new THREE.CanvasTexture(c);
    }
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dustTex, transparent: true, depthWrite: false }));
    const a = Math.random() * Math.PI * 2;
    s.position.set(tw.x + Math.cos(a) * 5, tw.g.position.y + 1, tw.z + Math.sin(a) * 5);
    s.scale.setScalar(3);
    this.scene.add(s);
    this.dust.push({ s, v: new THREE.Vector3(Math.cos(a) * 3, 1.5, Math.sin(a) * 3), life: 0 });
  }

  /** midpoint-displaced jagged path between two points */
  jag(from, to, amp0, depth) {
    let pts = [from, to], amp = amp0;
    for (let it = 0; it < depth; it++) {
      const next = [];
      for (let i = 0; i < pts.length - 1; i++) next.push(pts[i], pts[i].clone().lerp(pts[i + 1], 0.5).add(new THREE.Vector3((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp)));
      next.push(pts[pts.length - 1]); pts = next; amp *= 0.55;
    }
    return pts;
  }

  /** crackling purple arcs: 'between' two neighbouring towers, or 'up' from the ground between them */
  arc(kind) {
    if (this.bolts.length > 70) return;
    const cam = this.camera.position;
    const near = this.towers.filter((t) => !t.derez && t.risen && Math.hypot(t.x - cam.x, t.z - cam.z) < 140 && t.passS > this.camS - 10);
    if (near.length < 2) return;
    const A = near[Math.floor(Math.random() * near.length)];
    let B = null, bd = Infinity;
    for (const t of near) { if (t === A) continue; const d = Math.hypot(t.x - A.x, t.z - A.z); if (d > 6 && d < 45 && d < bd && Math.random() < 0.7) { bd = d; B = t; } }
    if (!B) return;
    const base = (t) => t.g.position.y;
    let a, b;
    if (kind === 'between') {
      const ya = base(A) + 6 + Math.random() * (A.h - 8), yb = base(B) + 6 + Math.random() * (B.h - 8);
      a = new THREE.Vector3(A.x, ya, A.z); b = new THREE.Vector3(B.x, yb, B.z);
      const dir = b.clone().sub(a).normalize();
      a.addScaledVector(dir, A.g.scale.x * 0.5); b.addScaledVector(dir, -B.g.scale.x * 0.5);     // from the faces, not the middle
    } else {
      const mx = (A.x + B.x) / 2 + (Math.random() - 0.5) * 6, mz = (A.z + B.z) / 2 + (Math.random() - 0.5) * 6;
      a = new THREE.Vector3(mx, terrainHeight(mx, mz), mz);
      b = Math.random() < 0.55 ? new THREE.Vector3(A.x, base(A) + A.h, A.z) : new THREE.Vector3(mx + (Math.random() - 0.5) * 30, a.y + 70 + Math.random() * 70, mz + (Math.random() - 0.5) * 30);
    }
    const amp = a.distanceTo(b) * 0.22, depth = 6;
    const pts = this.jag(a, b, amp, depth), lines = [];
    const add = (col, off) => {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(off ? pts.map((p) => p.clone().add(off)) : pts),
        new THREE.LineBasicMaterial({ color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
      l.userData.off = off; this.scene.add(l); lines.push(l);
    };
    add(new THREE.Color(2.6, 1.6, 3.6));
    add(new THREE.Color(1.5, 0.4, 3.0), new THREE.Vector3(0.25, 0.1, 0.2));
    add(new THREE.Color(1.0, 0.25, 2.4), new THREE.Vector3(-0.3, 0.15, -0.15));
    this.bolts.push({ lines, life: 0, max: 0.18 + Math.random() * 0.35, ends: [a, b], amp, depth });
    this.arcGlow = Math.min(1, (this.arcGlow || 0) + 0.35);
    if (Math.random() < 0.25) try { this.audio?.zap?.(); } catch { /* ignore */ }
  }

  bolt() {
    const cam = this.camera.position;
    // from the clouds down to a tower top (or the rocks), somewhere ahead
    const cands = this.towers.filter((t) => !t.derez && t.risen && t.passS - this.camS > 15 && t.passS - this.camS < 220);
    const target = cands.length && Math.random() < 0.7 ? cands[Math.floor(Math.random() * cands.length)] : null;
    const b = target ? new THREE.Vector3(target.x, target.top, target.z)
      : (() => { const d = this.camera.getWorldDirection(new THREE.Vector3()), r = 40 + Math.random() * 160; const x = cam.x + d.x * r + (Math.random() - 0.5) * 120, z = cam.z + d.z * r + (Math.random() - 0.5) * 120; return new THREE.Vector3(x, terrainHeight(x, z), z); })();
    const a = b.clone().add(new THREE.Vector3((Math.random() - 0.5) * 60, 130 + Math.random() * 60, (Math.random() - 0.5) * 40));
    const build = (from, to, amp0, depth) => {
      let pts = [from, to], amp = amp0;
      for (let it = 0; it < depth; it++) {
        const next = [];
        for (let i = 0; i < pts.length - 1; i++) next.push(pts[i], pts[i].clone().lerp(pts[i + 1], 0.5).add(new THREE.Vector3((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp * 0.5, (Math.random() - 0.5) * amp)));
        next.push(pts[pts.length - 1]); pts = next; amp *= 0.55;
      }
      return pts;
    };
    const main = build(a, b, a.distanceTo(b) * 0.25, 7);
    const lines = [];
    const add = (pts, col) => {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
      this.scene.add(l); lines.push(l);
    };
    add(main, new THREE.Color(3.2, 2.8, 3.6));
    add(main.map((p) => p.clone().add(new THREE.Vector3(0.4, 0, 0.3))), new THREE.Color(1.6, 0.6, 3.0));
    for (let k = 0; k < 3; k++) {                  // forks
      const from = main[Math.floor(main.length * (0.2 + Math.random() * 0.5))];
      const to = from.clone().add(new THREE.Vector3((Math.random() - 0.5) * 50, -20 - Math.random() * 40, (Math.random() - 0.5) * 40));
      add(build(from, to, 12, 5), new THREE.Color(1.4, 0.5, 2.6));
    }
    this.bolts.push({ lines, life: 0, max: 0.22 + Math.random() * 0.25 });
    this.flash.position.copy(b).add(new THREE.Vector3(0, 30, 0));
    this.flash.intensity = 900;
    this.skyU.flash.value = 1.2;
    this.skyU.flashDir.value.copy(a.clone().sub(cam).normalize());
    try { this.audio?.zap?.(); } catch { /* ignore */ }
  }
}
