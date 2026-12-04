// City test levels, loaded from Quake-format maps with their baked lighting:
//   gehenna (default): Quetoo map by Jester & Panjoo (CC BY 3.0), assets/maps/gehenna (see CREDITS.md),
//     compiled to a Quake 2 BSP by tools/gehenna/build.py.
//   downtown: the generated Quake 1 map from tools/city (city.map -> city.bsp + .lit).
// Adds sky, haze, sun/sky lights for the robots, contact shadows, and collision for walking.
import * as THREE from 'three';
import { loadMapBake } from './mapbake.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { parseBSP, buildBSPMeshes, BSPCollider, q2t } from './bsp.js';
import { parseQ2BSP, Q2Collider, Q2Vis, SURF } from './q2bsp.js';

const SUN_MANGLE = [-125, -32];   // downtown: keep in sync with "_sun_mangle" in tools/city/gen_city.py

export const LEVELS = {
  // "gehenna" by Steve "Jester" Veihl & Panjoo, made for Quetoo (CC BY 3.0; Quetoo textures CC BY-SA 4.0).
  // Compiled from Quetoo's source map to a Quake 2 BSP with baked lighting by tools/gehenna/build.py.
  gehenna: {
    format: 'q2', base: './assets/maps/gehenna', bsp: 'gehenna.bsp', texJson: 'v2',
    // the lava tub in the middle of the floor: take its glass lid (and the clips on it) off so robots can climb in
    openTubs: [[-456, -296, -164, -232, 40, -120]],
    // the four yellow pads (padbase/padfx-yellow, the map's jump pads): moon teleporters go on these
    // (three.js coords of each pad's centre, top surface; found from the BSP faces)
    moonPads: [[8, 2.28, -20.25], [18, -3.72, 14.25], [-11, -2.97, -10.25], [-30.41, 0.03, 17.41]],
    sunDir: [0.3, 0.4, -0.85], sunColor: 0xffb090, sunIntensity: 0.9,
    hemi: [0x9fb4d0, 0x40342e, 0.9], fog: [0x1a1512, 0.004], lightIntensity: 2.2,
  },
  downtown: { format: 'q1', base: './assets/maps', bsp: 'city.bsp', lit: 'city.lit', textures: './assets/textures/city' },
};

/** how a campaign level's map turns into geometry (shared by the game and the offline bake, tools/arenas/bake.mjs) */
export function cityGeoOptions(LV) {
  return {
    skipFace: (ti, mt, vs, V) => {
      if ((ti.flags & (SURF.SKY | SURF.NODRAW)) !== 0) return true;
      // glass lids removed from open tubs
      if (LV.openTubs && mt.name.endsWith('/glass')) {
        return LV.openTubs.some((r) => vs.every((v) => V[v * 3] >= r[0] && V[v * 3] <= r[3] && V[v * 3 + 1] >= r[1] && V[v * 3 + 1] <= r[4] && V[v * 3 + 2] >= r[2] && V[v * 3 + 2] <= r[5]));
      }
      return false;
    },
    unlitFace: (ti) => (ti.flags & (SURF.WARP | SURF.LIGHT)) !== 0,
  };
}

export function createCity(scene, renderer, levelName = 'gehenna') {
  const LV = LEVELS[levelName] || LEVELS.gehenna;
  // sky: vertical gradient on an equirect background (warm horizon, deep blue zenith)
  const c = document.createElement('canvas');
  c.width = 4; c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#3d6fb8');
  grad.addColorStop(0.36, '#86aee0');
  grad.addColorStop(0.49, '#f2cfa6');
  grad.addColorStop(0.52, '#c9a98a');
  grad.addColorStop(1.0, '#6f6258');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 512);
  const sky = new THREE.CanvasTexture(c);
  sky.mapping = THREE.EquirectangularReflectionMapping;
  sky.colorSpace = THREE.SRGBColorSpace;
  scene.background = sky;
  scene.fog = LV.fog ? new THREE.FogExp2(LV.fog[0], LV.fog[1]) : new THREE.FogExp2(0xd8c3ad, 0.0065);
  if (LV.format === 'q2') {
    // Quake 2 skybox faces: rt=+X lf=-X bk=+Y ft=-Y up=+Z dn=-Z (Quake axes) ->
    // three.js cube order px nx py ny pz nz with three = (qx, qz, -qy)
    const cube = new THREE.CubeTextureLoader().setPath(`${LV.base}/env/`).load(['rt.jpg', 'lf.jpg', 'up.jpg', 'dn.jpg', 'ft.jpg', 'bk.jpg']);
    cube.colorSpace = THREE.SRGBColorSpace;
    scene.background = cube;
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  // lights for the robots/trees (the city itself is lit by its baked lightmaps)
  const yaw = SUN_MANGLE[0] * Math.PI / 180, pitch = SUN_MANGLE[1] * Math.PI / 180;
  const travel = (LV.sunDir ? q2t(...LV.sunDir) : q2t(Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch))).multiplyScalar(32).normalize();
  const sun = new THREE.DirectionalLight(LV.sunColor ?? 0xffd9b0, LV.sunIntensity ?? 2.6);
  sun.position.copy(travel).multiplyScalar(-60);
  const sunTarget = new THREE.Object3D();
  scene.add(sun, sunTarget);
  sun.target = sunTarget;
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 140 });
  sun.shadow.bias = -0.0006;
  const hemi = new THREE.HemisphereLight(...(LV.hemi || [0xa8c6f0, 0x8a7766, 1.1]));
  scene.add(hemi);

  const root = new THREE.Group();
  root.name = 'City';
  scene.add(root);

  const state = { ready: false, collider: null, spawns: {}, npcSpots: [], trees: [] };

  // contact shadows, one per robot (registered in update)
  const blobTex = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const x = cv.getContext('2d'), gr = x.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, 'rgba(0,0,0,0.62)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(cv);
  })();
  const blobs = new Map();

  // shockwave for the core-surge animation
  const waves = [];
  function surge(pos) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 64), new THREE.MeshBasicMaterial({ color: 0xff6a4a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(pos.x, (pos.y || 0) + 0.05, pos.z);
    scene.add(m);
    waves.push({ m, t: 0 });
  }

  // our own animated water (stands in for the map's Quake 2 stock "e1u1/water6")
  let waterTex = null;
  function waterMaterial() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const x = cv.getContext('2d');
    x.fillStyle = '#1d4f5c'; x.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 900; i++) {
      const px = Math.random() * 128, py = Math.random() * 128, r = 2 + Math.random() * 9;
      const gr = x.createRadialGradient(px, py, 0, px, py, r);
      gr.addColorStop(0, `rgba(${120 + Math.random() * 60},${190 + Math.random() * 50},${200 + Math.random() * 40},0.10)`);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = gr; x.fillRect(px - r, py - r, r * 2, r * 2);
    }
    waterTex = new THREE.CanvasTexture(cv);
    waterTex.wrapS = waterTex.wrapT = THREE.RepeatWrapping;
    waterTex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: waterTex, color: new THREE.Color(1.1, 1.2, 1.25), transparent: true, opacity: 0.82, depthWrite: false });
  }

  // an open spot `dist` metres from a spawn that a robot can stand on and walk to
  function freeSpotNear(sp, dist = 2.5) {
    const col = state.collider, base = sp.pos;
    const a0 = sp.angle * Math.PI / 180;
    for (const da of [90, -90, 180, 45, -45, 135, -135, 0]) {
      const a = a0 + da * Math.PI / 180;
      const q0 = [base.x * 32, -base.z * 32, base.y * 32 + 24 + 2];
      const q1 = [q0[0] + Math.cos(a) * dist * 32, q0[1] + Math.sin(a) * dist * 32, q0[2]];
      const tr = col.trace(q0, q1, 2);
      if (tr.startsolid || tr.fraction < 1) continue;
      const down = col.trace(q1, [q1[0], q1[1], q1[2] - 40], 2);
      if (down.fraction === 1 || down.startsolid) continue;   // no floor there
      return { pos: new THREE.Vector3(q1[0] / 32, (down.end[2] - 24) / 32 + 0.12, -q1[1] / 32), angle: sp.angle };
    }
    return null;
  }

  // our own lava (stands in for Quake 2's "brlava"): bright, slowly churning
  let lavaTex = null;
  function lavaMaterial(url) {
    lavaTex = new THREE.TextureLoader().load(url);
    lavaTex.colorSpace = THREE.SRGBColorSpace;
    lavaTex.wrapS = lavaTex.wrapT = THREE.RepeatWrapping;
    return new THREE.MeshBasicMaterial({ map: lavaTex, color: new THREE.Color(1.9, 1.5, 1.3) });
  }

  async function load() {
    let bsp, built;
    if (LV.format === 'q2') {
      // the bake (tools/arenas/bake.mjs): the built geometry + lighting image, and a lean copy of the map without its
      // lighting -- used while they match; else the full map, built here
      const stem = LV.bsp.replace(/\.bsp$/, '');
      const [lean, tj] = await Promise.all([
        fetch(`${LV.base}/${stem}.lean.bsp`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
        fetch(`${LV.base}/textures.json`).then((r) => (r.ok ? r.json() : {})),
      ]);
      let bake = lean ? await loadMapBake(`${LV.base}/${stem}.arena`, lean, `${LV.base}/${stem}.lightmap.png`) : null;
      const bspBuf = bake ? lean : await fetch(`${LV.base}/${LV.bsp}`).then((r) => r.arrayBuffer());
      if (!bake) console.log(`${LV.bsp}: no current bake -- building the map's meshes now (node tools/arenas/bake.mjs ${levelName})`);
      // textures.json: { name: [w, h] } (simple) or { dims, ext, glow } (gehenna)
      const dims = LV.texJson === 'v2' ? tj.dims : tj;
      const ext = LV.texJson === 'v2' ? tj.ext : {};
      const glow = LV.texJson === 'v2' ? tj.glow || {} : {};
      const texLoader = new THREE.TextureLoader();
      const glowMats = [];
      bsp = parseQ2BSP(bspBuf, dims);
      const transByName = {};
      for (const ti of bsp.texinfo) if (ti.flags & (SURF.TRANS33 | SURF.TRANS66)) transByName[bsp.miptex[ti.miptex].name] = ti.flags & SURF.TRANS33 ? 0.35 : 0.62;
      built = buildBSPMeshes(bsp, {
        ...cityGeoOptions(LV),
        ...(bake ? { baked: bake } : {}),
        textureUrl: (n) => `${LV.base}/textures/${n}${ext[n] || '.png'}`,
        lightIntensity: LV.lightIntensity ?? 2.0,
        linearLight: true,
        special: (name, lmTex) => {
          if (name.includes('water')) return waterMaterial();
          if (name.endsWith('/lava')) return lavaMaterial(`${LV.base}/textures/${name}${ext[name] || '.png'}`);
          if (glow[name] || transByName[name]) {
            // light panels / machinery: base texture x baked light + their additive glow layer;
            // glass: translucent
            const tex = texLoader.load(`${LV.base}/textures/${name}${ext[name] || '.png'}`);
            tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 8;
            const m = new THREE.MeshBasicMaterial({ map: tex, lightMap: lmTex, lightMapIntensity: LV.lightIntensity ?? 2.0 });
            if (glow[name]) {
              const g = texLoader.load(`${LV.base}/textures/${glow[name]}`);
              g.colorSpace = THREE.SRGBColorSpace; g.wrapS = g.wrapT = THREE.RepeatWrapping;
              m.onBeforeCompile = (sh) => {   // add the glow layer on top (Quetoo "blend src_alpha one" stage)
                sh.uniforms.glowMap = { value: g };
                sh.uniforms.glowGain = { value: 1.4 };
                sh.fragmentShader = 'uniform sampler2D glowMap; uniform float glowGain;\n' + sh.fragmentShader.replace(
                  '#include <opaque_fragment>',
                  '{ vec4 gl = texture2D(glowMap, vMapUv); outgoingLight += gl.rgb * gl.a * glowGain; }\n#include <opaque_fragment>');
                glowMats.push(sh);
              };
            }
            if (transByName[name]) { m.transparent = true; m.opacity = transByName[name]; m.depthWrite = false; m.side = THREE.DoubleSide; }
            return m;
          }
          if (name.endsWith('/light')) return new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.05, 1.85) });
          if (name.endsWith('/pureblack')) return new THREE.MeshBasicMaterial({ color: 0x050505 });
          return null;
        },
      });
      state.collider = new Q2Collider(bsp);
      state.vis = new Q2Vis(bsp, built.group);     // PVS culling (if the map was compiled with vis)
      console.log('world chunks:', built.group.children.length, state.vis.ok ? '· PVS culling on' : '· no PVS data (frustum culling only)');
      if (LV.openTubs) console.log('open tubs: removed', state.collider.removeBrushesIn(LV.openTubs), 'lid brushes');
    } else {
      const [bspBuf, litBuf] = await Promise.all([
        fetch(`${LV.base}/${LV.bsp}`).then((r) => r.arrayBuffer()),
        fetch(`${LV.base}/${LV.lit}`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
      ]);
      bsp = parseBSP(bspBuf, litBuf);
      built = buildBSPMeshes(bsp, { textureBase: LV.textures });
      state.collider = new BSPCollider(bsp);
    }
    root.add(built.group);
    await built.ready;

    const dm = [];
    for (const e of bsp.entities) {
      if (!e.origin) continue;
      const [x, y, z] = e.origin.split(/\s+/).map(Number);
      const p = q2t(x, y, z);
      // spawn a little above the floor and let the walker settle (touching counts as stuck)
      const sp = { pos: p.clone().setY(p.y - 24 / 32 + 0.12), angle: Number(e.angle || 0) };
      if (e.classname === 'info_player_start') state.spawns.player = sp;
      if (e.classname === 'info_robot_start') state.spawns.robot = sp;
      if (/^info_player_(deathmatch|team\d)$/.test(e.classname)) dm.push(sp);
      if (e.classname === 'misc_tree') state.trees.push({ pos: p, angle: Number(e.angle || 0) });
      if (e.classname === 'info_npc_spot') state.npcSpots.push(p);
    }
    // Quake 2 deathmatch maps: the player robot takes the spawn nearest the middle of the
    // map; the second robot stands in the first open, reachable spot ~2.5 m beside it
    if (!state.spawns.player && dm.length) {
      const bb = new THREE.Box3().setFromObject(built.group), mid = bb.getCenter(new THREE.Vector3());
      const flat = (v) => Math.hypot(v.x - mid.x, v.z - mid.z);
      const first = dm.slice().sort((a, b) => flat(a.pos) - flat(b.pos))[0];
      state.spawns.player = first;
      state.spawns.robot = freeSpotNear(first) || dm.find((s) => s !== first);
    }
    if (!state.npcSpots.length) state.npcSpots = dm.map((s) => s.pos);
    state.moonPads = (LV.moonPads || []).map((p) => new THREE.Vector3(...p));
    buildTrees(state.trees);
    state.ready = true;
    state.stats = { faces: built.faces, atlas: built.atlasSize, entities: bsp.entities.length, spawns: dm.length, brushes: bsp.brushes?.length };
    return state;
  }

  // simple stylised-but-solid street trees: tapered trunk + clustered canopy, instanced
  function buildTrees(list) {
    if (!list.length) return;
    const rnd = (() => { let s = 1234; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    const trunkGeo = new THREE.CylinderGeometry(0.11, 0.19, 1, 7);
    trunkGeo.translate(0, 0.5, 0);
    const leafGeo = new THREE.IcosahedronGeometry(1, 1);
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5a4636 });
    const leafMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    const BLOBS = 5;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, list.length * BLOBS);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const col = new THREE.Color();
    list.forEach((t, i) => {
      const h = 2.6 + rnd() * 1.4;
      m.compose(t.pos, q.identity(), s.set(1, h, 1));
      trunks.setMatrixAt(i, m);
      for (let k = 0; k < BLOBS; k++) {
        const a = (k / BLOBS) * Math.PI * 2 + rnd();
        const r = k === 0 ? 0 : 0.7 + rnd() * 0.5;
        const size = k === 0 ? 1.55 + rnd() * 0.4 : 1.0 + rnd() * 0.45;
        p.set(t.pos.x + Math.cos(a) * r, t.pos.y + h + (k === 0 ? 0.9 : 0.25 + rnd() * 0.8), t.pos.z + Math.sin(a) * r);
        q.setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3));
        m.compose(p, q, s.set(size, size * (0.8 + rnd() * 0.25), size));
        leaves.setMatrixAt(i * BLOBS + k, m);
        leaves.setColorAt(i * BLOBS + k, col.setHSL(0.24 + rnd() * 0.07, 0.42 + rnd() * 0.15, 0.24 + rnd() * 0.1));
      }
    });
    trunks.castShadow = leaves.castShadow = true;
    root.add(trunks, leaves);
  }

  function update(dt, t, focusPos, robots = []) {
    if (waterTex) { waterTex.offset.x = t * 0.035; waterTex.offset.y = Math.sin(t * 0.6) * 0.04; }
    if (lavaTex) { lavaTex.offset.x = t * 0.02; lavaTex.offset.y = Math.sin(t * 0.3) * 0.08; }
    // keep the robots' shadow camera centred on the action
    if (focusPos) {
      sunTarget.position.set(focusPos.x, focusPos.y || 0, focusPos.z);
      sun.position.copy(sunTarget.position).addScaledVector(travel, -60);
    }
    for (const r of robots) {
      let b = blobs.get(r);
      if (!b) {
        b = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
        b.rotation.x = -Math.PI / 2; b.renderOrder = 1;
        scene.add(b); blobs.set(r, b);
      }
      b.position.set(r.pos.x, (r.pos.y || 0) + 0.03, r.pos.z);
      b.visible = r.root ? r.root.visible && !(r.lavaDepth > 0.05) : true;   // none while melted / wading
    }
    for (let i = waves.length - 1; i >= 0; i--) {
      const w = waves[i]; w.t += dt;
      const k = w.t / 1.3;
      w.m.scale.setScalar(1 + k * 14); w.m.material.opacity = 0.9 * (1 - k);
      if (k >= 1) { scene.remove(w.m); w.m.geometry.dispose(); w.m.material.dispose(); waves.splice(i, 1); }
    }
  }

  return { load, update, surge, keyLight: sun, state, isCity: true };
}
