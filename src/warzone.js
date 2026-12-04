// The Super Melee warzone: Tokay's Towers (Quetoo remake of q2dm2 by Panjoo + TRaK, retextured with
// CC0 war materials by tools/tokays/build.py -> assets/maps/tokays). Loaded into the same scene as the
// base but hidden until a fight; entering swaps the sky, fog and light to a smoky, burning dusk and hides
// the base. Offers the same "field" interface as the moon arena: collider (with walk/lineTrace/solidAt
// plus groundAt + clampArena), place(robot, x, z, facing), spawn points, enter()/leave().
import * as THREE from 'three';
import { buildBSPMeshes, q2t, t2q, QSCALE } from './bsp.js';
import { parseQ2BSP, Q2Collider, Q2Vis, SURF } from './q2bsp.js';
import { loadMapBake } from './mapbake.js';

// the warzone sits far off to the side of the world (like the moon), so nothing of the base shows
export const WAR_OFFSET = new THREE.Vector3(9000, 0, 0);
/** the Super Melee arenas (tools/arenas/build.py); each sits at its own spot far off the main world */
export const ARENAS = [
  { id: 'longyard', name: 'LONGEST YARD', offset: [9000, 0, 0], fallOut: true, space: true },   // floating platforms in deep space: fall off = ring-out     // floating platforms: fall off = ring-out
];

/** the BSP collider works in the map's own frame. Shift *positions* in and out -- never directions or
 *  step deltas (walk's second argument is a step, not a place) */
function shifted(col, off, extra = {}) {
  const P = (v) => new THREE.Vector3(v.x - off.x, v.y - off.y, v.z - off.z);
  const back = (v) => (v ? (v.isVector3 ? v.add(off) : Object.assign(v, { x: v.x + off.x, y: v.y + off.y, z: v.z + off.z })) : v);
  return {
    isShifted: true, inner: col,
    walk: (feet, delta, state, dt, opts) => { const r = col.walk(P(feet), delta, state, dt, opts); r.pos.add(off); return r; },
    lineTrace: (a, b) => col.lineTrace(P(a), P(b)),
    solidAt: (v) => col.solidAt(P(v)),
    boxStuck: (feet) => col.boxStuck(P(feet)),
    freeSpot: (feet) => back(col.freeSpot(P(feet))),
    brushesNear: (feet, r, h) => col.brushesNear(P(feet), r, h),
    solidAtIn: (list, v) => col.solidAtIn(list, P(v)),
    lavaTopAt: (v) => (col.lavaTopAt ? col.lavaTopAt(P(v)) : null),
    ...extra,
  };
}

/** |z| of a face's normal in Quake space (z is up) */
function faceNz(vs, verts) {
  const p = (i) => [verts[vs[i] * 3], verts[vs[i] * 3 + 1], verts[vs[i] * 3 + 2]];
  const a = p(0), b = p(1), c = p(2);
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  return n[2] / (Math.hypot(...n) || 1);
}

// Quetoo's movement: gravity 800 u/s^2 and a light air friction on the whole velocity while airborne
const Q_GRAVITY = 800, Q_FRICT_AIR = 0.125;
/** fly a jump pad's launch through the map (the player's box, Quetoo's gravity and air friction): where does it
 *  come down? -> { land: [x,y,z] } on a floor, { wall: true } into a wall, { lost: true } off into the void */
export function simulatePad(collider, start, v0, lowZ) {
  const pos = start.slice(), v = v0.slice(), dt = 1 / 60; let walls = 0;
  for (let i = 0; i < 360; i++) {
    const k = 1 - Q_FRICT_AIR * dt; v[0] *= k; v[1] *= k; v[2] *= k; v[2] -= Q_GRAVITY * dt;
    const next = [pos[0] + v[0] * dt, pos[1] + v[1] * dt, pos[2] + v[2] * dt];
    const tr = collider.trace(pos, next);
    if (!tr.startsolid && tr.fraction < 1) {
      if (tr.normal[2] > 0.7 && v[2] < 0) return { land: tr.end, t: i * dt, walls };
      // a wall or an edge: slide along it, as the movement code does (and count it)
      const n = tr.normal, dot = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
      v[0] -= n[0] * dot * 1.001; v[1] -= n[1] * dot * 1.001; v[2] -= n[2] * dot * 1.001;
      pos[0] = tr.end[0] + n[0] * 0.1; pos[1] = tr.end[1] + n[1] * 0.1; pos[2] = tr.end[2] + n[2] * 0.1;
      if (++walls > 12) return { wall: true, at: tr.end };
      continue;
    }
    pos[0] = next[0]; pos[1] = next[1]; pos[2] = next[2];
    if (pos[2] < lowZ - 256) return { lost: true };
  }
  return { lost: true };
}
/** make every jump pad land on a platform: launch as the map says; if that comes down in the void, into a wall
 *  or back on the pad's own platform, find the nearest launch strength (same direction) that lands on another
 *  platform ahead. A landing only counts at platform level (spots = the spawn points, Quake coords: nothing more
 *  than ~2 m below the lowest of them -- deeper is the void). A pad with no such landing is re-aimed at the
 *  platform spot that best matches its direction. Every pad ends up with a landing (a guided arc in col.walk):
 *  no pad ever flings you off the map. Returns a report per pad. */
export function calibratePads(pads, collider, lowZ, spots = []) {
  const out = [];
  const floorZ = spots.length ? Math.min(...spots.map((p) => p[2] - 24)) - 64 : -Infinity;   // platform level (feet)
  const onPlatform = (z) => z >= floorZ;
  for (const P of pads) {
    const start = [(P.mins[0] + P.maxs[0]) / 2, (P.mins[1] + P.maxs[1]) / 2, P.mins[2] + 2];
    // a straight-up pad lifts you to the ledge above: you steer onto it in the air (the map's design): as built
    const sp = Math.hypot(...P.v);
    if (P.v[2] / sp > 0.99) {
      // a straight-up pad lifts you to a ledge: the nearest floor near the top of the rise, higher than the pad
      const apex = start[2] + (P.v[2] * P.v[2]) / (2 * Q_GRAVITY);
      let ledge = null;
      for (let r = 48; r <= 384 && !ledge; r += 16) for (let a = 0; a < 32 && !ledge; a++) {
        const x = start[0] + Math.cos(a / 32 * Math.PI * 2) * r, y = start[1] + Math.sin(a / 32 * Math.PI * 2) * r;
        const tr = collider.trace([x, y, apex - 8], [x, y, start[2] + 40]);
        if (!tr.startsolid && tr.fraction < 1 && tr.normal[2] > 0.7 && tr.end[2] > start[2] + 64) ledge = tr.end;
      }
      if (ledge) {
        const vz = P.v[2], dz = ledge[2] - start[2];
        P.landing = ledge; P.flightT = (vz + Math.sqrt(Math.max(0, vz * vz - 2 * Q_GRAVITY * dz))) / Q_GRAVITY;
      }
      out.push({ k: 1, vertical: true, land: ledge ? ledge.map(Math.round) : null, from: start.map(Math.round) }); continue;
    }
    const off = (r) => r.land && onPlatform(r.land[2]) && (Math.hypot(r.land[0] - start[0], r.land[1] - start[1]) > 96 || Math.abs(r.land[2] - start[2]) > 96);
    const clean = (r) => off(r) && r.walls === 0 && r.land[2] > start[2] - 64;
    const fly = (k) => simulatePad(collider, start, P.v.map((c) => c * k), lowZ);
    const r1 = fly(1);
    let best = clean(r1) || (off(r1) && r1.walls === 0) ? { k: 1, r: r1 } : null;          // the map's launch lands cleanly
    // it clips an edge (or misses): the nearest launch, within 15 %, that lands cleanly on a platform ahead
    for (let n = 1; n <= 10 && !best; n++) for (const k of [1 + n * 0.015, 1 - n * 0.015]) { const r = fly(k); if (clean(r)) { best = { k, r }; break; } }
    if (!best && off(r1)) best = { k: 1, r: r1 };                                            // a real landing (a drop-down)
    for (let n = 11; n <= 40 && !best; n++) for (const k of [1 + n * 0.015, 1 - n * 0.015]) { if (k < 0.45) continue; const r = fly(k); if (off(r)) { best = { k, r }; break; } }
    if (best && best.k !== 1) P.v = P.v.map((c) => c * best.k);
    P.landing = best?.r.land || null; P.flightT = best?.r.t ?? null;
    out.push({ k: best ? +best.k.toFixed(3) : null, land: best ? best.r.land.map(Math.round) : null, from: start.map(Math.round) });
  }
  // the rest: re-aim at a real platform spot (spawns, other pads' landings) in the pad's direction
  const targets = [...spots.map((p) => [p[0], p[1], p[2] - 24]), ...pads.filter((P) => P.landing).map((P) => P.landing)];
  pads.forEach((P, i) => {
    if (P.landing) return;
    const start = [(P.mins[0] + P.maxs[0]) / 2, (P.mins[1] + P.maxs[1]) / 2, P.mins[2] + 2];
    const hd = [P.v[0], P.v[1]], hl = Math.hypot(...hd) || 1;
    let best = null, bs = -Infinity;
    for (const t of targets) {
      const dx = t[0] - start[0], dy = t[1] - start[1], d = Math.hypot(dx, dy);
      if (d < 160 || !onPlatform(t[2])) continue;                                 // another platform, not this one
      const cos = hl > 1 ? (dx * hd[0] + dy * hd[1]) / (d * hl) : 0.5;           // straight up: any direction
      const score = cos * 2 - d / 4000 - Math.max(0, t[2] - start[2]) / 2000;
      if (score > bs) { bs = score; best = t; }
    }
    if (!best) return;
    const d = Math.hypot(best[0] - start[0], best[1] - start[1]);
    P.landing = best.slice(); P.flightT = Math.min(3.2, Math.max(0.9, d / Math.max(hl, 450)));
    out[i] = { ...out[i], k: out[i].k ?? 'aim', land: P.landing.map(Math.round), retarget: true };
  });
  return out;
}

/** how an arena's map turns into geometry (shared by the game and the offline bake, so they can't drift apart) */
export function arenaGeoOptions(space) {
  return {
    submodels: true,                                     // lifts and other brush models too
    // the floors: worn concrete (Poly Haven, CC0), 2.5 m tiles; pads, lights, liquids and the like keep their own look
    floorTexture: { name: 'edf/concrete', size: 80, keep: (n) => /jump|pad|push|tele|light|lamp|glow|water|lava|slime|trigger|arrow|sign|logo|metal_grate|grate/i.test(n) },
    // tool textures (caulk, clip, sky...) are never drawn -- the source map's own face flags can say otherwise.
    // Sky-textured WALLS are solid but would render as see-through holes: they're drawn as wall instead (sky
    // ceilings stay open sky; in deep space every sky face stays open: nothing but stars all round)
    skipFace: (ti, mt, vs, verts) => {
      if (!space && mt.name === 'common/sky' && Math.abs(faceNz(vs, verts)) < 0.7) return false;
      return (ti.flags & (SURF.SKY | SURF.NODRAW)) !== 0 || mt.name.startsWith('common/');
    },
    unlitFace: (ti) => (ti.flags & (SURF.WARP | SURF.LIGHT)) !== 0,
  };
}
export { mapPrint } from './mapbake.js';

/** a guided pad flight is a parabola that ignores the level: check each pad's arc (from the pad's middle, with
 *  the walking box) and raise it (a longer, higher flight) until nothing is in the way. Returns how many changed. */
export function clearArcs(pads, collider) {
  let changed = 0;
  for (const P of pads) {
    if (!P.landing || !(P.flightT > 0.2)) continue;
    const from = [(P.mins[0] + P.maxs[0]) / 2, (P.mins[1] + P.maxs[1]) / 2, P.mins[2] + 2], to = P.landing;
    const blocked = (T) => {
      const vz = (to[2] - from[2] + 0.5 * Q_GRAVITY * T * T) / T, N = 28;
      let prev = from.slice();
      for (let i = 1; i <= N; i++) {
        const t = (T * i) / N, p = [from[0] + (to[0] - from[0]) * (t / T), from[1] + (to[1] - from[1]) * (t / T), from[2] + vz * t - 0.5 * Q_GRAVITY * t * t + (i === N ? 8 : 0)];
        // the body's middle (a thin trace a hand above the feet): grazing a ledge lip is fine, a wall isn't
        const m = collider.mins, M = collider.maxs; collider.mins = [0, 0, 0]; collider.maxs = [0, 0, 0];
        const tr = collider.trace([prev[0], prev[1], prev[2] + 20], [p[0], p[1], p[2] + 20]);
        collider.mins = m; collider.maxs = M;
        if (i > 1 && i < N && (tr.startsolid || tr.fraction < 1)) return true;
        prev = p;
      }
      return false;
    };
    let T = P.flightT;
    while (blocked(T) && T < P.flightT + 2.5) T += 0.15;
    if (T !== P.flightT && !blocked(T)) { P.flightT = T; changed++; }
  }
  return changed;
}

/** a pad must never set you down inside a pad's trigger (you'd be thrown again, and again): move such a landing
 *  on along the flight, onto floor that's clear of every trigger. Returns how many moved. */
export function landClear(pads, collider) {
  const inTrig = (L) => pads.some((Q) => L[0] + 16 >= Q.mins[0] && L[0] - 16 <= Q.maxs[0] && L[1] + 16 >= Q.mins[1] && L[1] - 16 <= Q.maxs[1] && L[2] + 56 >= Q.mins[2] && L[2] <= Q.maxs[2]);
  let moved = 0;
  for (const P of pads) {
    if (!P.landing || !inTrig(P.landing)) continue;
    const from = [(P.mins[0] + P.maxs[0]) / 2, (P.mins[1] + P.maxs[1]) / 2], L = P.landing;
    const dx = L[0] - from[0], dy = L[1] - from[1], d = Math.hypot(dx, dy) || 1;
    for (let s = 16; s <= 256; s += 16) {
      for (const side of [0, 1, -1]) {                   // straight on, then a little to either side
        const x = L[0] + (dx / d) * s - (dy / d) * side * s * 0.5, y = L[1] + (dy / d) * s + (dx / d) * side * s * 0.5;
        const tr = collider.trace([x, y, L[2] + 64], [x, y, L[2] - 96]);
        if (tr.startsolid || tr.fraction >= 1 || tr.normal[2] < 0.7) continue;
        const cand = tr.end.slice(); cand[2] += 1;
        if (inTrig(cand)) continue;
        P.flightT *= Math.hypot(cand[0] - from[0], cand[1] - from[1]) / d;    // (a little further: a little longer)
        P.landing = cand; moved++; s = 1e9; break;
      }
    }
  }
  return moved;
}

/** the deep-space sky as a dome round the camera: the star map, with every star twinkling on its own slow
 *  rhythm. A star is whatever stands out from its surroundings (the sky sampled sharp, against the same sky
 *  blurred through the mip chain); only that part flickers, so the Milky Way's glow and dust hold still.
 *  (Real space doesn't twinkle -- this is kept gentle: a slow shimmer, a few faster scintillators.) */
function makeStarDome(cube) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uSky: { value: cube }, uTime: { value: 0 } },
    // a true skybox: only the camera's rotation is used (mat3(viewMatrix)), never its position, so the sky sits
    // at infinity and can't lag or shake however the camera moves (moving a box to the camera each frame did)
    vertexShader: `varying vec3 vDir;
      void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform samplerCube uSky; uniform float uTime; varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main() {
        vec3 d = normalize(vDir); d.x = -d.x;                      // (three's cube-map convention for backgrounds)
        vec3 sharp = textureLod(uSky, d, 0.0).rgb;
        vec3 soft = textureLod(uSky, d, 3.5).rgb;                   // the surroundings: glow, dust, background
        vec3 star = max(sharp - soft * 1.05, 0.0);
        // each star (a cell of the sky about a star wide) gets its own rate and phase
        vec3 cell = floor(d * 700.0);
        float h = hash(cell), h2 = hash(cell + 17.3);
        float rate = mix(0.35, 1.6, h) * (h2 > 0.93 ? 3.5 : 1.0);   // most slow, a few scintillate faster
        float tw = 0.5 + 0.5 * sin(uTime * rate * 6.2831 + h2 * 40.0);
        tw = mix(tw, tw * tw, 0.5);
        float k = mix(0.55, 1.35, tw);
        gl_FragColor = vec4(soft * 0.0 + (sharp - star) + star * k, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: false, toneMapped: false,
  });
  const dome = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), mat);
  dome.renderOrder = -1000; dome.frustumCulled = false; dome.name = 'star-dome';
  return dome;
}

/** Super Melee start points: the two deathmatch spawns on opposite sides of the map -- as far apart across the
 *  arena as they get (horizontally), preferring a pair whose middle is the middle of the map */
export function pickOpposite(s) {
  if (s.length < 2) return [s[0], s[0]];
  const c = s.reduce((a, x) => a.add(x.pos), new THREE.Vector3()).divideScalar(s.length);
  let best = [s[0], s[1]], bs = -Infinity;
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
    const a = s[i].pos, b = s[j].pos;
    const across = Math.hypot(a.x - b.x, a.z - b.z);
    const off = Math.hypot((a.x + b.x) / 2 - c.x, (a.z + b.z) / 2 - c.z);
    const score = across - 0.5 * off;
    if (score > bs) { bs = score; best = Math.random() < 0.5 ? [s[i], s[j]] : [s[j], s[i]]; }   // (who gets which end varies)
  }
  return best;
}

export class Warzone {
  constructor({ scene, world, id = 'tokays', name = id.toUpperCase(), offset = [9000, 0, 0], fallOut = false, space = false }) {
    Object.assign(this, { scene, world, id, name, fallOut, space });
    this.base = `./assets/maps/${id}`;
    this.off = new THREE.Vector3(...offset);
    this.group = new THREE.Group(); this.group.visible = false; this.group.name = 'arena-' + id;
    scene.add(this.group);
    this.ready = false; this.active = false;
  }

  async load() {
    // the bake (tools/arenas/bake.mjs): geometry + lighting image + a lean map without its lighting (24 of Longest
    // Yard's 33 MB) -- used while they match; else the full map, built here
    const [lean, tj] = await Promise.all([
      fetch(`${this.base}/${this.id}.lean.bsp`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
      fetch(`${this.base}/textures.json`).then((r) => (r.ok ? r.json() : {})),
    ]);
    const bake = lean ? await loadMapBake(`${this.base}/${this.id}.arena`, lean, `${this.base}/${this.id}.lightmap.png`) : null;
    const buf = bake ? lean : await fetch(`${this.base}/${this.id}.bsp`).then((r) => { if (!r.ok) throw new Error('warzone map not built'); return r.arrayBuffer(); });
    const bsp = parseQ2BSP(buf, tj.dims || {});
    const texLoader = new THREE.TextureLoader();
    const useBake = !!bake;
    if (!useBake) console.log(`${this.id}: no current bake -- building the map's meshes now (node tools/arenas/bake.mjs ${this.id})`);
    const built = buildBSPMeshes(bsp, {
      ...arenaGeoOptions(this.space),
      ...(useBake ? { baked: bake } : {}),
      textureUrl: (n) => (n === 'edf/concrete' ? 'assets/stage/concrete_diff.jpg' : `${this.base}/textures/${n}${tj.ext?.[n] || '.jpg'}`),
      lightIntensity: 2.0, linearLight: true,
      special: (name) => {
        if (name.endsWith('/water')) {   // murky, oily water
          const t = texLoader.load(`${this.base}/textures/${name}${tj.ext?.[name] || '.jpg'}`); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
          return new THREE.MeshBasicMaterial({ map: t, color: 0x8a9a88, transparent: true, opacity: 0.82, depthWrite: false });
        }
        if (name === 'common/sky') {      // a sky "wall": draw a ruined concrete wall where it stands
          const t = texLoader.load(`${this.base}/textures/war/concrete_block_wall${tj.ext?.['war/concrete_block_wall'] || '.jpg'}`); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
          return new THREE.MeshBasicMaterial({ map: t, color: 0x5a524a, side: THREE.DoubleSide });
        }
        if (name.endsWith('/lamp')) return new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.9, 1.3) });   // sodium panels
        return null;
      },
    });
    // two-sided walls: never see through the back of a face (camera tucked against a wall, odd windings)
    built.group.traverse((o) => { if (o.isMesh) for (const m of [o.material].flat()) { m.side = THREE.DoubleSide; } });
    this.group.add(built.group);
    this.group.position.copy(this.off);
    await built.ready;
    this.vis = new Q2Vis(bsp, built.group);
    const inner = new Q2Collider(bsp);
    // no invisible walls: player-clip brushes block where nothing is drawn -- gone (the map's real walls stay)
    // (in deep space the sky box round the map isn't there either: nothing to land on below the platforms)
    inner.solid = inner.solid.filter((b) => (b.contents & 1) !== 0 && !(this.space && b.sky));
    inner.buildGrid();
    const col = shifted(inner, this.off);
    this.buildLifts(bsp, built.group, inner);
    this.buildPads(bsp);
    // every jump pad must land you on a platform (the map's own speeds, checked in flight and corrected if not)
    if (useBake && bake.pads?.length === this.pads.length) {          // (the bake already calibrated them)
      this.pads.forEach((P, i) => { const B = bake.pads[i]; P.v = B.v; P.landing = B.landing; P.flightT = B.flightT; });
      this.padReport = bake.pads.map((B) => ({ k: B.k }));
    } else {
      const spotsQ = bsp.entities.filter((e) => e.origin && /^info_player_(deathmatch|start)$/.test(e.classname)).map((e) => e.origin.split(/\s+/).map(Number));
      this.padReport = calibratePads(this.pads, inner, bsp.models[0]?.mins?.[2] ?? -4096, spotsQ);
      const relanded = landClear(this.pads, inner);
      if (relanded) console.log(`${this.id}: moved ${relanded} pad landings off other pads' triggers`);
      const raised = clearArcs(this.pads, inner);
      if (raised) console.log(`${this.id}: raised ${raised} pad arcs to clear the walls`);
    }
    console.log(`${this.id}: jump pads`, this.padReport.map((r) => r.k).join(' '));
    // field helpers on top of the BSP collider (world coordinates)
    this.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(built.group);
    this.bounds = box;
    col.groundAt = (x, z, fromY = box.max.y) => {
      const tr = col.lineTrace(new THREE.Vector3(x, fromY, z), new THREE.Vector3(x, box.min.y - 1, z));
      return fromY + (box.min.y - 1 - fromY) * tr.fraction;
    };
    // a floor under the whole map: nothing falls forever, and there's ground below every gap -- except in deep
    // space, where there's nothing below the platforms at all (a fall is a ring-out, see updateFalls)
    const floorY = this.space ? -Infinity : box.min.y - 0.02;
    this.floorY = floorY;
    const walk0 = col.walk;
    col.walk = (feet, delta, state, dt, opts) => {
      if (state.flight) {                                  // riding a jump pad's arc: nothing steers it
        const F = state.flight; F.t += dt;
        if (F.t >= F.T) {                                 // down: never left inside anything
          state.flight = null; state.vz = 0;
          const end = F.to.clone();
          if (col.boxStuck?.(end)) { const f = col.freeSpot(end); if (f) end.set(f.x, f.y, f.z); }
          return { pos: end, onGround: true };
        }
        const t = F.t;
        return { pos: new THREE.Vector3(F.from.x + F.vx * t, F.from.y + F.vy * t - 0.5 * F.g * t * t, F.from.z + F.vz * t), onGround: false };
      }
      // a jump pad's fling carries on until you land
      if (state.fly) {
        const k = 1 - Q_FRICT_AIR * dt; state.fly.x *= k; state.fly.z *= k; state.vz *= k;   // Quetoo's light air friction
        delta = delta.clone().add(new THREE.Vector3(state.fly.x * dt, 0, state.fly.z * dt));
      }
      const r = walk0(feet, delta, state, dt, opts);
      if (state.fly && r.onGround && performance.now() - state.fly.t > 200) state.fly = null;
      if (r.pos.y < floorY) { r.pos.y = floorY; state.vz = 0; state.fly = null; }
      return r;
    };
    const solid0 = col.solidAt;
    col.solidAt = (v) => v.y < floorY || solid0(v);
    const trace0 = col.lineTrace;
    col.lineTrace = (a, b) => {
      const tr = trace0(a, b);
      if (b.y < floorY && a.y >= floorY) {
        const f = (a.y - floorY) / (a.y - b.y);
        if (f < tr.fraction) return { ...tr, fraction: f, normal: [0, 1, 0], startsolid: false, floor: true };
      }
      return tr;
    };
    if (!this.space) {
    const groundTex = texLoader.load(`${this.base}/textures/war/burned_ground_01${tj.ext?.['war/burned_ground_01'] || '.jpg'}`);
    groundTex.colorSpace = THREE.SRGBColorSpace; groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping; groundTex.repeat.set(160, 160);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: groundTex, color: 0x6a5a4c }));
    ground.position.set((box.min.x + box.max.x) / 2 - this.off.x, floorY - this.off.y - 0.01, (box.min.z + box.max.z) / 2 - this.off.z);
    ground.name = 'warzone-floor';
    this.group.add(ground);
    }
    col.clampArena = (p) => { p.x = Math.max(box.min.x + 0.5, Math.min(box.max.x - 0.5, p.x)); p.z = Math.max(box.min.z + 0.5, Math.min(box.max.z - 0.5, p.z)); return p; };
    this.collider = col;
    // deathmatch spawns (three.js coords, feet a touch above the floor)
    this.spawns = [];
    for (const e of bsp.entities) {
      if (!e.origin || !/^info_player_(deathmatch|start)$/.test(e.classname)) continue;
      const [x, y, z] = e.origin.split(/\s+/).map(Number);
      const p = q2t(x, y, z).add(this.off); p.y = p.y - 24 / 32 + 0.12;
      this.spawns.push({ pos: p, angle: Number(e.angle || 0) });
    }
    // deep space: a fall off the platforms is a ring-out once you've dropped well below the lowest one
    if (this.space) {
      let low = Infinity;
      for (let x = box.min.x; x <= box.max.x; x += 2) for (let z = box.min.z; z <= box.max.z; z += 2) {
        const tr = col.lineTrace(new THREE.Vector3(x, box.max.y, z), new THREE.Vector3(x, box.min.y - 1, z));
        if (tr.fraction < 1) low = Math.min(low, box.max.y + (box.min.y - 1 - box.max.y) * tr.fraction);
      }
      for (const sp of this.spawns) low = Math.min(low, sp.pos.y);
      this.fallY = (Number.isFinite(low) ? low : box.min.y) - 14;
    }
    // the sky (in deep space: the real night sky all round, NASA SVS Deep Star Maps)
    this.sky = new THREE.CubeTextureLoader().setPath(`${this.base}/env/`).load(['rt.jpg', 'lf.jpg', 'up.jpg', 'dn.jpg', 'ft.jpg', 'bk.jpg']);
    this.sky.colorSpace = THREE.SRGBColorSpace;
    if (this.space) { this.starDome = makeStarDome(this.sky); this.group.add(this.starDome); }   // the sky drawn by a shader, so the stars can twinkle (in the arena's group: shown with it, warmed up with it)
    this.ready = true;
    console.log('warzone:', built.group.children.length, 'chunks,', this.spawns.length, 'spawns');
  }

  /** two spawns far apart for a 1v1 (or the two most distant ones) */
  pickSpawns() { return pickOpposite(this.spawns); }

  /** move a robot (or Krobarr) onto a spawn, facing the other one */
  placeAt(r, sp, toward) {
    r.pos.copy(sp.pos);
    if (r.vel) r.vel.set(0, 0, 0);
    r.walkState = { vz: 0 };
    if (r.home) { r.home.copy(r.pos); r.wanderRadius = 8; }
    const d = toward.clone().sub(sp.pos);
    r.facing = Math.atan2(d.x, d.z); if ('facingTarget' in r) r.facingTarget = r.facing;
    if (r.root) { r.root.position.copy(r.pos); r.root.visible = true; }
  }

  enter() {
    if (this.active) return;
    const sc = this.scene, w = this.world;
    this.saved = { bg: sc.background, fog: sc.fog, envI: sc.environmentIntensity, sunC: w.keyLight.color.clone(), sunI: w.keyLight.intensity };
    this.group.visible = true; this.active = true;
    sc.background = this.starDome ? null : this.sky;

    if (this.space) {                                 // deep space: no air, no haze; cold, hard starlight
      sc.fog = null; sc.environmentIntensity = 0.28;
      w.keyLight.color.set(0xdfe8ff); w.keyLight.intensity = 1.5;
    } else {
      sc.fog = new THREE.FogExp2(0x2a221c, 0.009);     // smoke (thin: long sightlines across the open arenas)
      sc.environmentIntensity = 0.32;
      w.keyLight.color.set(0xffb27a); w.keyLight.intensity = 1.6;   // low, burnt-orange sun through the haze
    }
  }

  leave() {
    if (!this.saved || !this.active) return;
    const sc = this.scene, w = this.world;
    sc.background = this.saved.bg; sc.fog = this.saved.fog; sc.environmentIntensity = this.saved.envI;
    w.keyLight.color.copy(this.saved.sunC); w.keyLight.intensity = this.saved.sunI;
    this.group.visible = false; this.active = false;
  }

  /** func_plat lifts: they rest at the bottom, rise when someone steps on, wait at the top, come back down
   *  (Quake 2 rules). Their brushes move in the collider; whoever stands on one rides it. */
  buildLifts(bsp, group, inner) {
    this.lifts = [];
    for (const e of bsp.entities) {
      if (e.classname !== 'func_plat' || !e.model) continue;
      const mi = Number(e.model.slice(1)), md = bsp.models[mi];
      if (!md?.mins) continue;
      const meshes = group.children.filter((m) => m.userData.model === mi);
      const inside = (b) => b.box[0] >= md.mins[0] - 1 && b.box[3] <= md.maxs[0] + 1 && b.box[1] >= md.mins[1] - 1 && b.box[4] <= md.maxs[1] + 1 && b.box[2] >= md.mins[2] - 1 && b.box[5] <= md.maxs[2] + 1;
      const brushes = inner.solid.filter(inside);
      // own copies of their planes (bsp planes are shared with the rest of the map)
      for (const b of brushes) { b.sides = b.sides.map((p) => ({ n: p.n, d: p.d })); b.d0 = b.sides.map((p) => p.d); b.z0 = [b.box[2], b.box[5]]; }
      const lip = Number(e.lip || 8), height = e.height ? Number(e.height) : (md.maxs[2] - md.mins[2]) - lip;
      const L = { mins: md.mins, maxs: md.maxs, meshes, brushes, height, speed: Number(e.speed || 200), dz: -height, state: 'bottom', wait: 0 };
      this.lifts.push(L);
      this.setLift(L, -height);
    }
    console.log('warzone lifts:', this.lifts.length);
  }
  setLift(L, dz) {
    L.dz = dz;
    for (const b of L.brushes) {
      b.sides.forEach((p, i) => { p.d = b.d0[i] + p.n[2] * dz; });
      b.box[2] = b.z0[0] + dz; b.box[5] = b.z0[1] + dz;
    }
    for (const m of L.meshes) { m.position.y = dz * QSCALE; m.updateMatrix(); }
  }
  /** fighters standing on a lift (feet on its top, inside its footprint) */
  ridersOf(L, fighters) {
    const top = L.maxs[2] + L.dz, out = [];
    for (const f of fighters) {
      if (!f?.pos || f.dead || f.root?.visible === false) continue;
      const q = t2q({ x: f.pos.x - this.off.x, y: f.pos.y - this.off.y, z: f.pos.z - this.off.z });
      if (q[0] > L.mins[0] - 6 && q[0] < L.maxs[0] + 6 && q[1] > L.mins[1] - 6 && q[1] < L.maxs[1] + 6 && Math.abs(q[2] - top) < 10) out.push(f);
    }
    return out;
  }
  updateLifts(dt, fighters) {
    for (const L of this.lifts || []) {
      const riders = this.ridersOf(L, fighters);
      let dz = L.dz;
      if (L.state === 'bottom') { L.wait -= dt; if (riders.length && L.wait <= 0) L.state = 'up'; }
      else if (L.state === 'up') { dz = Math.min(0, dz + L.speed * dt); if (dz >= 0) { L.state = 'top'; L.wait = 3; } }
      else if (L.state === 'top') { L.wait -= dt; if (L.wait <= 0) L.state = 'down'; }
      else if (L.state === 'down') { dz = Math.max(-L.height, dz - L.speed * dt); if (dz <= -L.height) { L.state = 'bottom'; L.wait = 1; } }
      const dy = (dz - L.dz) * QSCALE;
      if (dy) {
        for (const f of riders) { f.pos.y += dy; if (f.walkState) f.walkState.vz = 0; if (f.root) f.root.position.y += dy; }
        this.setLift(L, dz);
      }
    }
  }

  /** jump pads (trigger_push) and teleporters (misc_teleporter -> misc_teleporter_dest), Quake 2 rules */
  buildPads(bsp) {
    this.pads = []; this.teleports = [];
    const dests = {};
    for (const e of bsp.entities) if (e.classname === 'misc_teleporter_dest' && e.targetname && e.origin) dests[e.targetname] = e;
    for (const e of bsp.entities) {
      if (e.classname === 'trigger_push' && e.model) {
        const md = bsp.models[Number(e.model.slice(1))]; if (!md?.mins) continue;
        const [p, y] = (e.angles || `0 ${e.angle || 0} 0`).split(/\s+/).map((v) => Number(v) * Math.PI / 180);
        const sp = Number(e.speed || 1000) * 10;                 // Quake 2: velocity = movedir * speed * 10
        // Quake 2 angle -1/-2 = straight up/down
        const dir = e.angle === '-1' ? [0, 0, 1] : [Math.cos(p) * Math.cos(y), Math.cos(p) * Math.sin(y), -Math.sin(p)];
        this.pads.push({ mins: md.mins, maxs: md.maxs, v: dir.map((c) => c * sp) });
      }
      if (e.classname === 'misc_teleporter' && e.origin && dests[e.target]) {
        const o = e.origin.split(/\s+/).map(Number), d = dests[e.target], to = d.origin.split(/\s+/).map(Number);
        this.teleports.push({ at: o, to, angle: Number(d.angle || 0) });
      }
    }
    console.log(`${this.id}: ${this.pads.length} jump pads, ${this.teleports.length} teleporters`);
  }
  /** a fighter's feet in this map's own (Quake) frame */
  qOf(f) { return t2q({ x: f.pos.x - this.off.x, y: f.pos.y - this.off.y, z: f.pos.z - this.off.z }); }
  updatePads(fighters) {
    const now = performance.now();
    for (const f of fighters) {
      if (!f?.pos || f.dead || f.root?.visible === false) continue;
      const q = this.qOf(f);
      if ((f._padT || 0) > now || f.walkState?.flight) continue;   // (in the air on a pad's arc: no other pad grabs you)
      for (const P of this.pads) {
        // the trigger box against the walking box (32 x 32 x 56)
        if (q[0] + 16 < P.mins[0] || q[0] - 16 > P.maxs[0] || q[1] + 16 < P.mins[1] || q[1] - 16 > P.maxs[1] || q[2] + 56 < P.mins[2] || q[2] > P.maxs[2]) continue;
        f.walkState ||= { vz: 0 };
        if (P.landing && P.flightT > 0.2) {
          // guided: a true ballistic arc from where you stepped on to the pad's landing spot -- you always land there
          const from = f.pos.clone(), to = q2t(P.landing[0], P.landing[1], P.landing[2]).add(this.off);
          const T = P.flightT, g = Q_GRAVITY * QSCALE;
          f.walkState.flight = { from, to, T, t: 0, g, vx: (to.x - from.x) / T, vz: (to.z - from.z) / T, vy: (to.y - from.y + 0.5 * g * T * T) / T };
          f.walkState.fly = null; f.walkState.vz = 0;
        } else {
          f.walkState.vz = P.v[2];
          f.walkState.fly = { x: P.v[0] * QSCALE, z: -P.v[1] * QSCALE, t: now };
        }
        f._padT = now + (f.walkState?.flight ? f.walkState.flight.T * 1000 + 500 : 350);   // (guided: through the landing and a beat after)
        this.onLaunch?.(f);
        break;
      }
      for (const T of this.teleports) {
        if (Math.hypot(q[0] - T.at[0], q[1] - T.at[1]) > 36 || q[2] < T.at[2] - 40 || q[2] > T.at[2] + 64) continue;
        const p = q2t(T.to[0], T.to[1], T.to[2]).add(this.off); p.y = p.y - 24 / 32 + 0.12;
        this.moveTo(f, p, T.angle);
        f._padT = now + 600;
        this.onTeleport?.(f);
        break;
      }
    }
  }
  moveTo(f, p, angleDeg) {
    f.pos.copy(p);
    if (f.vel) f.vel.set(0, 0, 0);
    f.walkState = { vz: 0 };
    if (angleDeg !== undefined) {               // Quake yaw (0 = +x) -> our facing (atan2(x, z))
      const a = angleDeg * Math.PI / 180; f.facing = Math.atan2(Math.cos(a), -Math.sin(a));
      if ('facingTarget' in f) f.facingTarget = f.facing;
    }
    if (f.root) f.root.position.copy(f.pos);
  }
  /** off the platforms and down onto the ground far below: back onto a spawn (the melee charges a penalty) */
  updateFalls(fighters) {
    if (!this.fallOut || this.floorY === undefined) return;
    const limit = this.fallY ?? this.floorY + 0.4;            // deep space: fallen ~14 m below the lowest platform
    for (const f of fighters) {
      if (!f?.pos || f.dead || f.root?.visible === false) continue;
      if (f.pos.y > limit) continue;
      const sp = this.spawns[Math.floor(Math.random() * this.spawns.length)];
      if (!sp) continue;
      this.moveTo(f, sp.pos.clone());
      this.onFall?.(f);
    }
  }

  update(camPos, dt = 0, fighters = []) {
    if (this.starDome && this.active) this.starDome.material.uniforms.uTime.value += dt;   // (the dome needs no moving: see makeStarDome)
    if (!this.active) return;
    this.updateLifts(dt, fighters);
    this.updatePads(fighters);
    this.updateFalls(fighters);
    // the PVS lives in the map's own frame (the warzone is shifted 9 km over)
    this.vis?.update({ x: camPos.x - this.off.x, y: camPos.y - this.off.y, z: camPos.z - this.off.z });
  }
}
