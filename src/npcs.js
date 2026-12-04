// Human NPCs: Microsoft Rocketbox avatars (MIT, assets/npcs/LICENSE.md) with Rocketbox
// animations, loaded straight from FBX. They share one skeleton, so any animation plays on
// any avatar (male/female clip sets).
//
// Behaviour (per NPC, simple state machine):
//   idle    - stand in their role (scientists check documents, the businessman takes a call),
//             breathe, look around
//   stroll  - walk to another spot on the map (map spawn points + nearby open ground)
//   chat    - when two NPCs meet: face each other, one talks while the other listens
//   watch   - a robot within ~4 m: turn and watch it; sometimes wave
//   flee    - a robot charging within ~1.8 m: run several metres away
// Movement uses the level's collision (same walker as the robots), so they climb stairs and
// slide along walls.
import * as THREE from 'three';
import { addVisor } from './visor.js';
import { attachRailgun } from './railgun.js';
import { initRifle, updateRifle } from './riflepose.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bindTrooper } from './trooper.js';
import { loadClipBin } from './clipbin.js';
import { asset } from './tier.js';
import { withKTX2 } from './ktx.js';
const BAKED = {};                                    // per sex: the baked clips, fetched once
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const BASE = './assets/npcs';
export const NPC_TYPES = {
  scientist_m: { dir: 'Medical_Male_03', sex: 'm', height: 1.78, role: 'docs', label: 'Scientist' },
  scientist_f: { dir: 'Medical_Female_02', sex: 'f', height: 1.67, role: 'docs', label: 'Scientist' },
  business_m: { dir: 'Business_Male_01', sex: 'm', height: 1.8, role: 'phone', label: 'Businessman' },
  // the Zedd Dynamics trooper: Rocketbox Military_Male_01 (MIT), repainted near-future (tools/soldier/repaint.py)
  soldier_m: { dir: 'Military_Male_01', sex: 'm', height: 1.83, role: 'look', label: 'Trooper' },
  // the space soldier: Rocketbox Fire_Male_07 (MIT) -- full-face mask + breathing gear -- repainted red and black with
  // a spaceship insignia (tools/spacesoldier/repaint.py), plus a silver scanner visor (src/visor.js),
  // chunky armour plates where the reflective bands were and layered shoulder pads (tools/spacesoldier/armor.mjs)
  spacer_m: { dir: 'Fire_Male_07', sex: 'm', height: 1.85, role: 'look', label: 'EDF Trooper', gun: 'rail', stance: 'aim',
    // his body: the Sketchfab trooper (ART_LOLL, CC BY 4.0), untouched, skinned onto this skeleton (src/trooper.js)
    body: { glb: 'assets/npcs/edf_trooper/trooper.glb', skin: 'assets/npcs/edf_trooper/skin.json' } },
};
const CLIPS = {
  idle: 'idle_breathe_01', walk: 'walk_neutral_01', run: 'run_neutral_01', talk: 'gestic_talk_neutral_01',
  listen: 'gestic_listen_accept_01', look: 'idle_look_around_01', wave: 'wave_01', docs: 'documents_check',
  phone: 'cell_phone_talk_01', laugh: 'gestic_laugh_loud', talk2: 'gestic_talk_neutral_02', excited: 'gestic_talk_excited_01',
};
const WALK_SPEED = 1.1, RUN_SPEED = 3.4;      // m/s (the walk clip covers ~1.0 m/s)
const WHITE_PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function loaderFor(dir, noTextures = false) {
  // the FBX files point at the artists' original Windows texture paths: map them by filename
  // to our converted copies (colour/normal -> .jpg, opacity -> .png, specular -> skipped)
  const mgr = new THREE.LoadingManager();
  mgr.setURLModifier((url) => {
    const m = url.replace(/\\/g, '/').match(/([^/]+)\.tga[^/]*$/i);
    if (!m) return url;
    const b = m[1];
    if (noTextures || /specular/i.test(b)) return WHITE_PX;      // (noTextures: another body replaces this one's)
    return `${BASE}/${dir}/${b}${/opacity/i.test(b) ? '.png' : '.jpg'}`;
  });
  // FBXLoader only fetches .tga textures through a registered handler (otherwise it uses a
  // blank placeholder): serve them with a plain image loader, which goes through the URL
  // modifier above to our converted .jpg/.png copies
  mgr.addHandler(/\.tga$/i, new THREE.TextureLoader(mgr));
  return new FBXLoader(mgr);
}

// each FBX is fetched and parsed once per page load; preloadNPCs() starts them all straight away
const FBX = new Map();
const fbxOnce = (loader, url) => { if (!FBX.has(url)) FBX.set(url, loader.loadAsync(url)); return FBX.get(url); };
/** start loading the people (avatars + their animations) now, before the level is ready for them */
export function preloadNPCs(cast = ['scientist_m', 'scientist_f', 'business_m']) {
  const animLoader = new FBXLoader();
  const sexes = [...new Set(cast.map((c) => NPC_TYPES[c].sex))];
  const jobs = sexes.map((sx) => (BAKED[sx] ||= loadClipBin(`${BASE}/anims/${sx}_clips.bin`)));   // (the baked clips; the FBX files only if they're missing)
  for (const id of new Set(cast)) { const t = NPC_TYPES[id]; jobs.push(fbxOnce(loaderFor(t.dir, !!t.body), `${BASE}/${t.dir}/${t.dir}.fbx`).catch(() => null)); }
  return Promise.all(jobs);
}

// ---- armour (baked per character: pieces of geometry in their bone's local space)
let ARMOR_MATS = null;
function armorMats(dir) {
  if (ARMOR_MATS) return ARMOR_MATS;
  const ins = new THREE.TextureLoader().load(`${dir}/insignia.png`); ins.colorSpace = THREE.SRGBColorSpace; ins.anisotropy = 4;
  ARMOR_MATS = {
    plate: new THREE.MeshStandardMaterial({ color: 0x1d1f24, metalness: 0.85, roughness: 0.4, side: THREE.DoubleSide }),          // black gunmetal
    trim: new THREE.MeshStandardMaterial({ color: 0x8c0b12, metalness: 0.7, roughness: 0.35, side: THREE.DoubleSide }),           // crimson edges
    decal: new THREE.MeshStandardMaterial({ map: ins, transparent: true, alphaTest: 0.4, metalness: 0.4, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide }),
  };
  return ARMOR_MATS;
}
async function loadArmor(dir) {
  const J = await (await fetch(`${dir}/armor.json`)).json();
  const mats = armorMats(dir);
  // build the geometry once; spawned copies share it
  return J.pieces.map((pc) => ({ bone: pc.bone, meshes: Object.entries(pc.groups).map(([name, g]) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
    if (g.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
    geo.setIndex(g.idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
    return { geo, mat: mats[name] };
  }) }));
}
function attachArmor(npc, pieces) {
  for (const pc of pieces) {
    const bone = npc.model.getObjectByName(pc.bone); if (!bone) continue;
    for (const { geo, mat } of pc.meshes) {
      const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.name = 'armor';
      bone.add(m);
    }
  }
}

export class NPCManager {
  constructor(scene, level, robots) {
    this.scene = scene;
    this.level = level;          // city state: { collider, npcSpots, spawns }
    this.robots = robots;
    this.npcs = [];
    this.templates = {};
    this.clips = { m: {}, f: {} };
  }

  async load(cast = ['scientist_m', 'scientist_f', 'business_m']) {
    this.armor ||= {};
    const animLoader = new FBXLoader();
    const sexes = [...new Set(cast.map((c) => NPC_TYPES[c].sex))];
    // animations: the baked clips (tools/bakeclips.mjs -- milliseconds), else the FBX files (seconds of parsing)
    const baked = {};
    await Promise.all(sexes.map(async (sx) => { const c = await (BAKED[sx] ||= loadClipBin(`${BASE}/anims/${sx}_clips.bin`)); if (c) { baked[sx] = true; Object.assign(this.clips[sx], c); } }));
    // (the FBX route: strip horizontal root motion so the walker drives position)
    await Promise.all(sexes.filter((sx) => !baked[sx]).flatMap((sx) => Object.entries(CLIPS).map(async ([k, n]) => {
      try {
        const fbx = await fbxOnce(animLoader, `${BASE}/anims/${sx}_${n}.fbx`);
        const clip = fbx.animations[0];
        if (!clip) return;
        // root bone's position track (first one): keep the vertical bob, pin x/z
        const rootPos = clip.tracks.find((t) => t.name.endsWith('.position'));
        if (rootPos) {
          const v = rootPos.values, x0 = v[0], z0 = v[2];
          for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; }
        }
        // other bones' position tracks only carry the rig's fixed offsets; drop them
        clip.tracks = clip.tracks.filter((t) => t === rootPos || !t.name.endsWith('.position'));
        clip.name = k;
        this.clips[sx][k] = clip;
      } catch { /* clip missing for this sex (e.g. no female phone call) */ }
    })));
    // avatars
    await Promise.all([...new Set(cast)].map(async (id) => {
      const t = NPC_TYPES[id];
      const fbx = await fbxOnce(loaderFor(t.dir, !!t.body), `${BASE}/${t.dir}/${t.dir}.fbx`);
      // the FBX files carry their own ambient lights (from the scene settings): drop them
      const lights = []; fbx.traverse((o) => { if (o.isLight) lights.push(o); });
      lights.forEach((l) => l.removeFromParent());
      fbx.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = true;
        o.frustumCulled = false;   // skinned bounds don't follow animation
        for (const m of [].concat(o.material)) {
          if (m.alphaMap || m.transparent) { m.transparent = false; m.alphaTest = 0.45; m.side = THREE.DoubleSide; }
          if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
          // exported with a black diffuse (the texture replaced it in Max) and unused vertex colours
          m.color?.setRGB(1, 1, 1);
          m.vertexColors = false;
          m.shininess = Math.min(m.shininess ?? 20, 18);
          if (m.specular) m.specular.setScalar(0.12);
        }
      });
      // normalise to the character's real height, feet on the ground
      const box = new THREE.Box3().setFromObject(fbx);
      const s = t.height / (box.max.y - box.min.y);
      fbx.scale.setScalar(s);
      fbx.updateMatrixWorld(true);
      box.setFromObject(fbx);
      fbx.position.y -= box.min.y;
      fbx.updateMatrixWorld(true);
      if (t.body) {                                     // another body on this skeleton (the EDF trooper)
        const [gl, S] = await Promise.all([withKTX2(new GLTFLoader()).loadAsync(asset(t.body.glb)), fetch(t.body.skin).then((r) => r.json())]);
        bindTrooper(fbx, gl.scene, S);
      }
      if (t.armor) this.armor[id] = await loadArmor(`${BASE}/${t.dir}`);
      this.templates[id] = fbx;
    }));
  }

  spawn(id, pos, facing = 0) {
    const t = NPC_TYPES[id];
    const model = SkeletonUtils.clone(this.templates[id]);
    const root = new THREE.Group();
    root.add(model);
    root.position.copy(pos);
    this.scene.add(root);
    const mixer = new THREE.AnimationMixer(model);
    const actions = {};
    for (const [k, clip] of Object.entries(this.clips[t.sex])) actions[k] = mixer.clipAction(clip);
    const npc = {
      id, type: t, root, model, mixer, actions, pos: pos.clone(), facing, facingTarget: facing,
      state: 'idle', stateT: 0, timer: 2 + Math.random() * 4, target: null, speed: 0,
      walkState: { vz: 0 }, partner: null, current: null, home: pos.clone(),
    };
    this.play(npc, t.role in actions ? t.role : 'idle', 0);
    mixer.setTime(Math.random() * 5);
    if (t.visor) addVisor(npc);
    if (this.armor?.[id]) attachArmor(npc, this.armor[id]);
    if (t.gun === 'rail') { attachRailgun(npc); initRifle(npc); }
    this.npcs.push(npc);
    return npc;
  }

  /** take over an NPC for a cutscene: { anim, face (Vector3), faceAngle, walkTo, onArrive } */
  direct(npc, script) { npc.script = { ...(npc.script || {}), ...script }; }
  release(npc) { npc.script = null; npc.state = 'idle'; npc.stateT = 0; npc.timer = 3; }
  walkTo(npc, target, opts = {}) {
    return new Promise((resolve) => this.direct(npc, { ...opts, walkTo: target.clone(), onArrive: resolve }));
  }

  play(npc, name, fade = 0.35) {
    const a = npc.actions[name] || npc.actions.idle;
    if (!a || npc.current === a) return;
    a.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (npc.current) npc.current.fadeOut(fade);
    npc.current = a;
  }

  // a random reachable spot: map spawn points or open ground near home
  pickSpot(npc) {
    const spots = this.level.npcSpots || [];
    if (spots.length && Math.random() < 0.55) {
      const near = spots.filter((p) => p.distanceTo(npc.pos) < 22 && p.distanceTo(npc.pos) > 3);
      if (near.length) return near[Math.floor(Math.random() * near.length)].clone();
    }
    const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 6;
    return new THREE.Vector3(npc.home.x + Math.cos(a) * r, npc.pos.y, npc.home.z + Math.sin(a) * r);
  }

  update(dt, t) {
    const col = this.level.collider;
    for (const n of this.npcs) {
      n.stateT += dt; n.timer -= dt;
      // nearest robot
      let robot = null, rd = 1e9;
      for (const r of this.robots) { const d = r.pos.distanceTo(n.pos); if (d < rd) { rd = d; robot = r; } }
      const robotFast = robot && robot.speed > 1.6;

      let want = 0;    // desired speed
      if (n.script) {
        // cutscene / story control: walk to a spot, then hold an animation facing a point
        const sc = n.script;
        if (sc.walkTo) {
          const d = Math.hypot(sc.walkTo.x - n.pos.x, sc.walkTo.z - n.pos.z);
          if (d < 0.3) { sc.walkTo = null; const cb = sc.onArrive; sc.onArrive = null; cb?.(); }
          else { want = WALK_SPEED; n.facingTarget = Math.atan2(sc.walkTo.x - n.pos.x, sc.walkTo.z - n.pos.z); this.play(n, 'walk', 0.3); }
        }
        if (!sc.walkTo) {
          this.play(n, sc.anim || 'idle', 0.4);
          if (sc.face) n.facingTarget = Math.atan2(sc.face.x - n.pos.x, sc.face.z - n.pos.z);
          else if (sc.faceAngle !== undefined) n.facingTarget = sc.faceAngle;
        }
      } else {
        // ---- reactions override the routine
        if (robot && rd < 1.9 && robotFast && n.state !== 'flee') {
          const away = n.pos.clone().sub(robot.pos).setY(0).normalize();
          n.target = n.pos.clone().addScaledVector(away, 7 + Math.random() * 3);
          n.state = 'flee'; n.stateT = 0; n.timer = 4;
          if (n.partner) { n.partner.partner = null; n.partner = null; }
        } else if (robot && rd < 4.2 && (n.state === 'idle' || n.state === 'stroll' || (n.state === 'chat' && rd < 2.6)) && n.stateT > 1) {
          // a robot wanders close: stop and watch it (breaking off a chat if it gets right up close)
          if (n.partner) { n.partner.partner = null; n.partner = null; }
          n.state = 'watch'; n.stateT = 0; n.timer = 3 + Math.random() * 3; n.waved = false;
        }

        switch (n.state) {
          case 'idle':
            this.play(n, n.stateT % 14 < 9 ? n.type.role : (n.stateT % 14 < 11.5 ? 'look' : 'idle'));
            if (n.timer <= 0) {
              // meet someone for a chat sometimes, otherwise stroll
              const other = this.npcs.find((o) => o !== n && !o.partner && o.state !== 'flee' && o.pos.distanceTo(n.pos) < 12);
              if (other && Math.random() < 0.45) {
                n.partner = other; other.partner = n;
                const mid = n.pos.clone().lerp(other.pos, 0.5);
                const dir = other.pos.clone().sub(n.pos).setY(0).normalize();
                n.target = mid.clone().addScaledVector(dir, -0.55); other.target = mid.clone().addScaledVector(dir, 0.55);
                n.state = other.state = 'meet'; n.stateT = other.stateT = 0; n.timer = other.timer = 12;
                other.talker = false; n.talker = true;
              } else {
                n.target = this.pickSpot(n); n.state = 'stroll'; n.stateT = 0; n.timer = 14;
              }
            }
            break;
          case 'stroll': case 'meet': case 'flee': {
            const d = n.target ? Math.hypot(n.target.x - n.pos.x, n.target.z - n.pos.z) : 0;
            if (!n.target || d < 0.35 || n.timer <= 0) {
              if (n.state === 'meet' && n.partner) { n.state = 'chat'; n.stateT = 0; n.timer = 9 + Math.random() * 7; }
              else { n.state = 'idle'; n.stateT = 0; n.timer = 4 + Math.random() * 6; n.partner = null; }
              break;
            }
            want = n.state === 'flee' ? RUN_SPEED : WALK_SPEED;
            n.facingTarget = Math.atan2(n.target.x - n.pos.x, n.target.z - n.pos.z);
            this.play(n, n.state === 'flee' ? 'run' : 'walk', 0.25);
            break;
          }
          case 'chat': {
            const p = n.partner;
            if (!p || p.partner !== n) { n.state = 'idle'; n.stateT = 0; n.timer = 3; n.partner = null; break; }
            n.facingTarget = Math.atan2(p.pos.x - n.pos.x, p.pos.z - n.pos.z);
            // take turns talking every few seconds
            const talking = (Math.floor(n.stateT / 4.5) % 2 === 0) === !!n.talker;
            this.play(n, talking ? 'talk' : 'listen');
            if (n.timer <= 0) { n.state = 'idle'; n.stateT = 0; n.timer = 5 + Math.random() * 5; n.partner = null; }
            break;
          }
          case 'watch':
            if (robot) n.facingTarget = Math.atan2(robot.pos.x - n.pos.x, robot.pos.z - n.pos.z);
            if (!n.waved && n.stateT > 0.8 && Math.random() < 0.35) { n.waved = true; this.play(n, 'wave'); n.waveT = 2.2; }
            if (n.waveT > 0) n.waveT -= dt; else this.play(n, 'look');
            if (n.timer <= 0 || rd > 6) { n.state = 'idle'; n.stateT = 0; n.timer = 3 + Math.random() * 4; }
            break;
        }

      }
      // ---- move + turn
      n.speed = damp(n.speed, want, 8, dt);
      n.facing += wrap(n.facingTarget - n.facing) * (1 - Math.exp(-6 * dt));
      if (n.speed > 0.02 && col) {
        const dir = new THREE.Vector3(Math.sin(n.facing), 0, Math.cos(n.facing));
        const before = n.pos.clone();
        n.pos.copy(col.walk(n.pos, dir.multiplyScalar(n.speed * dt), n.walkState, dt).pos);
        const moved = before.distanceTo(n.pos) / Math.max(dt, 1e-3);
        if (moved < 0.15 * n.speed && n.stateT > 0.6) n.timer = Math.min(n.timer, 0.2);   // blocked: give up on this target
      } else if (col) {
        n.pos.copy(col.walk(n.pos, new THREE.Vector3(), n.walkState, dt).pos);
      }
      // robots push people out of the way
      for (const r of this.robots) {
        const dx = n.pos.x - r.pos.x, dz = n.pos.z - r.pos.z, d = Math.hypot(dx, dz);
        if (d < 0.75 && d > 1e-4) { n.pos.x += dx / d * (0.75 - d); n.pos.z += dz / d * (0.75 - d); }
      }
      // animation speed follows ground speed so feet don't slide
      if (n.current === n.actions.walk) n.current.timeScale = Math.max(0.6, n.speed / WALK_SPEED);
      if (n.current === n.actions.run) n.current.timeScale = Math.max(0.6, n.speed / RUN_SPEED);
      n.root.position.copy(n.pos);
      n.root.rotation.y = n.facing;
      n.mixer.update(dt);
      if (n.rifle) updateRifle(n, dt);
    }
  }
}
