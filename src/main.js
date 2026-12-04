import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createWorld } from './world.js';
import { createCity } from './city.js';
import { Xeno } from './robot.js';
import { CHARS } from './chars.js';
import { NPCManager, preloadNPCs } from './npcs.js';
import { setStance, updateRifle } from './riflepose.js';
import { loadComputer } from './computer.js';
import { loadShip } from './arenaship.js';
import { preloadVoids } from './voids.js';
import { Cinema } from './dialogue.js';
import { Story } from './story.js';
import { VoicePlayer } from './voice.js';
import { Weapons } from './weapons.js';
import { ChargePads } from './pads.js';
import { Moon } from './moon.js';
import { FrontEnd } from './menu.js';
import { Melee } from './melee.js';
import { LOW } from './tier.js';
import { setKTXRenderer } from './ktx.js';
import { Warzone, ARENAS } from './warzone.js';
let moon = null;
let weapons = null, pads = null;
// first person (C): camera at the robot's eyes, its head hidden, mouse-look with pointer lock
let fp = false, fpYaw = 0, fpPitch = 0, fpWasCutscene = false;
const _fpV = new THREE.Vector3();
function setFP(on) {
  fp = on;
  if (weapons) weapons.fp = on;
  fpYaw = active.facing; fpPitch = 0;
  refreshHeads();
  if (!on && document.pointerLockElement) document.exitPointerLock();
  if (!on && story) story.cameraBehind(active);
  story?.toast(on ? 'FIRST PERSON — CLICK TO MOUSE-LOOK · <b>C</b> TO EXIT' : 'THIRD PERSON', 2.2);
}
function refreshHeads() {
  const cut = !!story?.active;
  for (const r of robots) if (r.headPivot) r.headPivot.visible = !(fp && !cut && r === active);
}
function updateFP(dt) {
  if (fpWasCutscene) { fpYaw = active.facing; fpPitch = 0; fpWasCutscene = false; refreshHeads(); }
  if (keys.has('ArrowLeft')) fpYaw += 1.8 * dt;
  if (keys.has('ArrowRight')) fpYaw -= 1.8 * dt;
  if (keys.has('ArrowUp')) fpPitch = Math.min(1.25, fpPitch + 1.2 * dt);
  if (keys.has('ArrowDown')) fpPitch = Math.max(-1.25, fpPitch - 1.2 * dt);
  active.root.updateMatrixWorld(true);
  if (active.headPivot) active.headPivot.getWorldPosition(_fpV); else _fpV.copy(active.pos).setY(active.pos.y + active.char.height * 0.9);
  _fpV.x += Math.sin(fpYaw) * 0.14; _fpV.z += Math.cos(fpYaw) * 0.14; _fpV.y += 0.06;
  camera.position.copy(_fpV);
  camera.rotation.set(fpPitch, fpYaw + Math.PI, 0, 'YXZ');
}
import { Vitals, VitalsHUD, HeatFX } from './heat.js';
const vitalsHUD = new VitalsHUD(document.querySelector('.tl'));
let heatFX = null;
// HUD colour follows the robot you drive (Xeno cyan, Samur orange)
function applyTheme(c) {
  const t = c.theme || { c: '#5ff3ff', rgb: '95,243,255' }, st = document.documentElement.style;
  st.setProperty('--c', t.c);
  st.setProperty('--c-dim', `rgba(${t.rgb},0.45)`);
  st.setProperty('--line', `rgba(${t.rgb},0.22)`);
  vitalsHUD.setTheme(t.rgb);
}
let npcs = null, story = null, cinema = null;
import { RobotAudio } from './sfx.js';
import { OrbitRig } from './controls.js';
import { initUI } from './ui.js';
import { PartEditor } from './partedit.js';
import { Slicer } from './slicer.js';
let editor = null;
let slicer = null;

const params = new URLSearchParams(location.search);
const SLICE = params.get('slice') === '1';
const STILL = params.has('still');
const FRAMES = Number(params.get('frames') || 120);
const USE_BLOOM = params.get('bloom') === '1' || (!STILL && params.get('bloom') !== '0');

const app = document.getElementById('app');
// weak GPUs (src/tier.js): no antialiasing, and never more pixels than the screen's own (a laptop's 2x display is 4x the pixels)
const renderer = new THREE.WebGLRenderer({ antialias: !LOW, powerPreference: 'high-performance' });
renderer.setPixelRatio(STILL ? 1 : Math.min(devicePixelRatio, LOW ? 1 : 2));
setKTXRenderer(renderer);                           // (KTX2 textures: the low-spec models')
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = params.get('noshadow') !== '1';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.1, 220);

// Level: the downtown city (tools/city -> assets/maps/city.bsp) when both robots are loaded,
// the hangar lab for tooling/debug views. Override with ?level=city|lab.
const LEVEL = params.get('level') || (!SLICE && !params.get('asset') && !params.get('debug') && params.get('edit') !== '1' && params.get('solo') !== '1' ? 'city' : 'lab');
const world = LEVEL === 'city' ? createCity(scene, renderer, params.get('map') || 'gehenna') : createWorld(scene, renderer);  // ?map=gehenna|downtown

const composer = new EffectComposer(renderer);
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(innerWidth, innerHeight);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
// cutscenes can show a different world (Z-PRIME's server farm); null puts the game world back
function setView(sc, cam) { renderPass.scene = sc || scene; renderPass.camera = cam || camera; }
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.32, 0.8, 0.95);
{ const ss = bloom.setSize.bind(bloom); bloom.setSize = (w, h) => ss(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2))); }   // bloom at half resolution: looks the same, ~1/4 the cost
if (USE_BLOOM) composer.addPass(bloom);
composer.addPass(new OutputPass());

const rig = new OrbitRig(camera, renderer.domElement);
if (params.get('yaw')) rig.tYaw = rig.yaw = Number(params.get('yaw'));
if (params.get('pitch')) rig.tPitch = rig.pitch = Number(params.get('pitch'));
if (params.get('dist')) rig.tDist = rig.dist = Number(params.get('dist'));
if (params.get('ty')) rig.targetY = rig.smoothTarget.y = Number(params.get('ty'));

if (params.get('key')) world.keyLight.intensity = Number(params.get('key'));
if (params.get('plain') === '1' && world.deck) {
  world.deck.material = new THREE.MeshStandardMaterial({ color: 0x9aa4ad, roughness: 0.9, metalness: 0.0 });
  world.rim.visible = false; world.rim2.visible = false;
}

// Roster: both robots share the deck. Tooling/debug URLs (?asset, ?debug, ?slice, ?edit,
// ?solo=1) load a single robot at the origin; ?char=samur picks which one that is.
const PRIMARY = CHARS[params.get('char')] ? params.get('char') : 'xeno';
const DUO = !SLICE && !params.get('asset') && !params.get('debug') && params.get('edit') !== '1' && params.get('solo') !== '1';
const charFor = (id) => ({ ...CHARS[id], start: DUO ? CHARS[id].start : [0, 0, 0] });
const robot = new Xeno(scene, { char: charFor(PRIMARY), onPower: () => world.surge(robot.pos) });
const robots = [robot];
if (DUO) {
  const otherId = PRIMARY === 'xeno' ? 'samur' : 'xeno';
  const other = new Xeno(scene, { char: charFor(otherId), onPower: () => world.surge(other.pos) });
  robots.push(other);
}
let active = robot;
// servo sound (not in stills / tooling). Audio starts on the first key press or click.
const audio = !STILL && params.get('mute') !== '1' ? new RobotAudio(camera) : null;
// front end: boot TV + home menu (CAMPAIGN / SUPER MELEE); the game loads underneath. ?menu=0 skips it. The boot screen
// always runs: it holds on the logo until loading is done, so the load never shows
const FE = !STILL && DUO && LEVEL === 'city' && params.get('menu') !== '0' && params.get('intro') !== '0' ? new FrontEnd({ audio }) : null;
if (FE) FE.boot().then(() => FE.showMenu());
let melee = null;
const arenas = {};                                    // Super Melee arenas by id (src/warzone.js ARENAS)
if (audio) {
  window.__audio = audio;
  for (const r of robots) {
    audio.attach(r);
    r.onStep = (side, k) => audio.step(r, side, k, r.char.stepPitch || 1);
  }
  const unlock = () => audio.unlock();
  addEventListener('pointerdown', unlock); addEventListener('keydown', unlock);
}
for (const r of robots) r.auto = r !== active;
window.__robots = robots; window.__robot = robot; window.__THREE = THREE; window.__camera = camera; // for headless tooling
{
  // URL pose for stills: degrees, e.g. ?hipr=25&kneel=40&twistr=90&elbowl=60
  const keys = { hipr: 'hipR', hipl: 'hipL', kneer: 'kneeR', kneel: 'kneeL', elbowr: 'elbowR', elbowl: 'elbowL', twistr: 'twistR', twistl: 'twistL' };
  for (const [q, k] of Object.entries(keys)) if (params.get(q)) { robot.pose = robot.pose || {}; robot.pose[k] = Number(params.get(q)) * Math.PI / 180; }
}
if (params.get('armr') || params.get('arml')) {
  robot.armPose = { r: Number(params.get('armr') || 0) * Math.PI / 180, l: Number(params.get('arml') || 0) * Math.PI / 180 };
}
if (params.get('maxyaw')) robot.maxYaw = Number(params.get('maxyaw')) * Math.PI / 180;
if (params.get('headyaw') || params.get('headpitch')) {
  robot.debugHead = { yaw: Number(params.get('headyaw') || 0) * Math.PI / 180, pitch: Number(params.get('headpitch') || 0) * Math.PI / 180 };
}

const ui = initUI(() => active, rig);
window.__APP = { renderer, scene, camera, world, robot, rig, bloom };

const keys = new Set();
const ANIM_KEYS = {
  Digit1: 'idle', Digit2: 'scan', Digit3: 'nod',
  Digit4: 'shake', Digit5: 'power', Digit6: 'look', Digit7: 'arms', Digit8: 'walk',
  Numpad1: 'idle', Numpad2: 'scan', Numpad3: 'nod',
  Numpad4: 'shake', Numpad5: 'power', Numpad6: 'look',
};

window.addEventListener('keydown', (e) => {
  // never let the browser use these (Tab would move focus onto HUD buttons)
  if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Tab') e.preventDefault();
  if (document.activeElement && document.activeElement !== document.body && !(document.activeElement instanceof HTMLInputElement)) document.activeElement.blur();
  if (e.repeat || FE?.open) return;                     // the menus have the keyboard
  keys.add(e.code);
  if (melee?.active && ['KeyQ', 'Tab', 'KeyV', 'Backspace'].includes(e.code)) return;   // no story actions mid-fight
  if (melee?.pilot && ['KeyF', 'KeyR', 'KeyC', 'KeyE', 'KeyX'].includes(e.code)) return;        // piloting Krobarr: the melee has these
  if (melee?.active && melee.watch && (['KeyF', 'KeyR', 'KeyC', 'KeyE', 'KeyX', 'Space'].includes(e.code) || e.code.startsWith('Digit'))) return;   // watching: hands off (the melee's camera keys)
  if (melee?.active) {                                  // Super Melee: the fight's keys only, nothing from the story
    if (melee.live && !melee.pilot && !melee.watch && !active.dead) {
      if (e.code === 'KeyF' && weapons) { weapons.trigger = true; weapons.acquire(active); }
      if (e.code === 'KeyC') setFP(!fp);
      if (e.code === 'KeyR' && weapons && active.char.id === 'samur') weapons.rocket();
    }
    if (e.code === 'KeyM' && audio) audio.toggleMute();
    if (e.code === 'KeyH') { const h = document.getElementById('hud'); h.style.display = h.style.display === 'none' ? '' : 'none'; }
    return;
  }
  // the campaign's pause menu (Esc): W/S or arrows to pick, Enter / Space to go, Esc to resume
  if (storyPause.on) {
    const bs = [...storyPause.el.querySelectorAll('button')]; let i = bs.findIndex((b) => b.classList.contains('sel'));
    if (e.code === 'Escape') storyPause.set(false);
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') i = (i + 1) % bs.length;
    else if (e.code === 'ArrowUp' || e.code === 'KeyW') i = (i + bs.length - 1) % bs.length;
    else if ((e.code === 'Enter' || e.code === 'Space') && i >= 0) { storyPause.go(bs[i].dataset.p); return; }
    bs.forEach((b, j) => b.classList.toggle('sel', j === i));
    return;
  }
  const locked = (story && (story.active || story.talking || story.respawning)) || moon?.busy || active.dead;
  if (e.code === 'Escape' && story?.active) story.skipCutscene();
  else if (e.code === 'Escape' && story) { storyPause.set(true); return; }
  if (e.code === 'KeyQ' && story && !locked) story.interact();
  if (e.code === 'KeyV' && story?.voice && !story.active) {   // cycle Xeno's voice and play a sample
    const v = story.voice.cycleXeno();
    audio?.unlock?.();
    story.voice.say('Xeno', 'VOID?');
    story.cinema.showPrompt(`XENO VOICE: <b>${v.toUpperCase()}</b>`);
    story.toastUntil = story.time + 1.8;
  }
  if (locked) return;
  if (ANIM_KEYS[e.code]) ui.play(ANIM_KEYS[e.code]);
  if (e.code === 'Backspace') { robots.forEach((r) => r.reset()); rig.reset(); }
  if (e.code === 'KeyF' && weapons) { weapons.trigger = true; weapons.acquire(active); }
  if (e.code === 'KeyC') setFP(!fp);
  if (e.code === 'KeyR' && weapons) {
    if (active.char.id === 'samur') weapons.rocket();
    else story?.toast('ROCKETS: SAMUR ONLY', 1.2);
  }
  if (e.code === 'KeyM' && audio) audio.toggleMute();
  if (e.code === 'Tab' && cast().length > 1 && story && !story.canSwitch()) {
    story.toast(story.samurLeaving || story.samurFree ? 'WAIT FOR SAMUR' : 'SAMUR IS SEALED IN HIS POD — <b>Q</b> TO OPEN IT');
  } else if (e.code === 'Tab' && cast().length > 1) {
    // switch which robot you drive; the other one goes autonomous (only the story's own robots: never the
    // hidden Super Melee copies -- mirror twins, Mentor, Karak -- parked elsewhere in the same world)
    const C = cast();
    active = C[(C.indexOf(active) + 1) % C.length];
    for (const r of C) {
      r.auto = r !== active;
      if (!r.auto) { r.play('idle'); r.ai = { mode: 'idle', t: 3, target: null }; r.vel.set(0, 0, 0); r.lookAtPoint = null; }
      if (!r.collider && world.state?.collider && (!story || story.samurFree)) { r.collider = world.state.collider; r.walkState = { vz: 0 }; }
    }
    ui.setUnit(active.char);
    applyTheme(active.char);
    if (fp) { fpYaw = active.facing; refreshHeads(); }
  }
  if (e.code === 'KeyH') { const h = document.getElementById('hud'); h.style.display = h.style.display === 'none' ? '' : 'none'; }
});
// first-person mouse-look (click the game to capture the mouse, Esc releases it)
renderer.domElement.addEventListener('click', () => { if (fp && !story?.active) renderer.domElement.requestPointerLock?.(); });
addEventListener('mousemove', (e) => {
  if (!fp || document.pointerLockElement !== renderer.domElement) return;
  fpYaw -= e.movementX * 0.0022;
  fpPitch = Math.max(-1.25, Math.min(1.25, fpPitch - e.movementY * 0.0022));
});
window.addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'KeyF' && weapons) weapons.trigger = false; });
window.addEventListener('blur', () => { keys.clear(); if (weapons) weapons.trigger = false; });

// WASD walks the driven robot (camera-relative); hold Shift to run
function readMove() {
  return {
    x: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
    y: (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0),
    run: keys.has('ShiftLeft') || keys.has('ShiftRight'),
    jump: keys.has('Space'),
  };
}

/** the story's own robots (Xeno, Samur): not the melee's twins / infected copies */
const cast = () => robots.filter((r) => !r.isTwin && !r.infected);

// camera aims mostly at the driven robot but leans towards the other so both stay in frame
const _focus = new THREE.Vector3();
function cameraFocus() {
  if (melee?.active && melee.watch && (melee.p1 || melee.p2)) return melee.watchFocus(_focus);   // watching: the director, your free camera, or a fighter
  if (melee?.active && melee.pilot) {                                        // Super Melee: you're driving Krobarr / Zerot
    const d = melee.drone;                                                   // Zerot's claw in flight: the camera rides with it
    if (d) { melee._lastDrone = d.pos.clone(); melee._camF = Math.min(1, (melee._camF || 0) + 0.04); return _focus.copy(melee.pilot.pos).lerp(d.pos, melee._camF); }
    melee._camF = Math.max(0, (melee._camF || 0) - 0.05);
    if (melee._camF > 0 && melee._lastDrone) return _focus.copy(melee.pilot.pos).lerp(melee._lastDrone, melee._camF);
    return _focus.copy(melee.pilot.pos);
  }
  _focus.copy(active.pos);
  // aiming: pull in over the right shoulder so the crosshair looks past the robot
  // (aiming no longer moves the camera: you keep orbiting freely while the lock holds the aim)
  if (story) return _focus;   // story mode: the camera stays on the robot you drive
  const other = robots.find((r) => r !== active);
  if (other && other.ready) _focus.lerp(other.pos, 0.35);
  return _focus;
}

// city: pull the camera in front of any building between it and the robot
const _cv = new THREE.Vector3(), _cd = new THREE.Vector3();
/** watching, free camera: a fly-cam. It starts exactly where the camera is; dragging (or the arrows) turns your
 *  view from there (the rig's yaw / pitch, so nothing jumps), W/S fly the way you look (up and down included),
 *  A/D sidestep, E/Q rise / sink, Shift is fast, the wheel sets the speed */
function flyCam(dt) {
  if (!melee._fly) {                                   // a fresh free camera: the spawn point over the middle, looking down at it
    melee._fly = { pos: melee.camSpawn(), speed: 14, d0: rig.tDist };
    rig.tPitch = rig.pitch = 0.6;                       // ~35 degrees down
  }
  const F = melee._fly;
  if (rig.tDist !== F.d0) { F.speed = Math.min(80, Math.max(3, F.speed * Math.pow(rig.tDist / F.d0, 1.6))); rig.tDist = F.d0; }   // wheel = speed
  const cp = Math.cos(rig.pitch);
  const look = new THREE.Vector3(-Math.sin(rig.yaw) * cp, -Math.sin(rig.pitch), -Math.cos(rig.yaw) * cp);
  const side = new THREE.Vector3(Math.cos(rig.yaw), 0, -Math.sin(rig.yaw));
  const v = new THREE.Vector3();
  if (keys.has('KeyW')) v.add(look); if (keys.has('KeyS')) v.sub(look);
  if (keys.has('KeyD')) v.add(side); if (keys.has('KeyA')) v.sub(side);
  if (keys.has('KeyE')) v.y += 1; if (keys.has('KeyQ')) v.y -= 1;
  if (v.lengthSq()) F.pos.addScaledVector(v.normalize(), F.speed * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3 : 1) * dt);
  camera.position.copy(F.pos);
  camera.lookAt(F.pos.clone().add(look));
  melee._freeFocus.copy(F.pos).addScaledVector(look, 10); melee._freeFocus.y -= rig.targetY || 0;   // (the rig follows along, so going back to auto is smooth)
}

// ---- the campaign's pause menu (Esc, like Super Melee's): RESUME / QUIT TO MAIN MENU
const storyPause = (() => {
  const st = document.createElement('style');
  st.textContent = `#story_pause { position: fixed; inset: 0; z-index: 60; display: none; place-items: center; background: radial-gradient(ellipse at center, rgba(4,8,14,.55), rgba(4,8,14,.88)); color: #e8f4f8; font-family: "Helvetica Neue", "Inter", "Segoe UI", Arial, sans-serif; }
#story_pause.on { display: grid; }
#story_pause .box { text-align: center; }
#story_pause h2 { margin: 0 0 6px; font-size: clamp(30px, 6vw, 64px); letter-spacing: .15em; font-weight: 800; }
#story_pause p { margin: 0 0 26px; letter-spacing: .3em; font-size: 12px; opacity: .7; }
#story_pause button { display: block; width: 280px; margin: 10px auto; padding: 13px; font: inherit; font-size: 13px; letter-spacing: .3em; color: #e8f4f8; background: rgba(10,20,32,.8); border: 1px solid rgba(95,243,255,.45); cursor: pointer; transition: background .15s, transform .15s; }
#story_pause button:hover, #story_pause button.sel { background: rgba(95,243,255,.18); transform: scale(1.04); }`;
  document.head.appendChild(st);
  const el = document.createElement('div'); el.id = 'story_pause';
  el.innerHTML = '<div class="box"><h2>PAUSED</h2><p>CAMPAIGN</p><button data-p="resume">RESUME</button><button data-p="menu">QUIT TO MAIN MENU</button></div>';
  document.body.appendChild(el);
  const P = {
    on: false, el,
    set(on) {
      P.on = on; el.classList.toggle('on', on);
      if (on) { keys.clear(); if (weapons) weapons.trigger = false; el.querySelectorAll('button').forEach((b, i) => b.classList.toggle('sel', i === 0)); try { audio?.blip?.(520, 0.05); } catch { /* */ } }
    },
    go(a) { P.set(false); if (a === 'menu') location.href = location.pathname; },   // (back through the boot screen: a fresh start)
  };
  el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => P.go(b.dataset.p)));
  return P;
})();

function keepCameraOutOfWalls() {
  const col = melee?.active && melee.field ? melee.field.collider : moon?.active ? moon.collider : world.state?.collider;
  if (!col || params.get('noclip') === '1') return;
  const target = rig.smoothTarget;
  _cd.subVectors(camera.position, target);
  const len = _cd.length();
  if (len < 1e-4) return;
  // the furthest the camera may sit along its line (fine steps, so it doesn't stutter)
  const steps = Math.min(120, Math.ceil(len / 0.08));   // (fine steps close in; capped when the camera's far out)
  let allow = 1;
  for (let i = 1; i <= steps; i++) {
    _cv.copy(target).addScaledVector(_cd, i / steps);
    if (col.solidAt(_cv)) { allow = Math.max(0.15 / len, (i - 2) / steps); break; }
  }
  // pull in at once, ease back out (no popping in and out against walls)
  const k = keepCameraOutOfWalls.k ??= 1;
  keepCameraOutOfWalls.k = allow < k ? allow : k + (allow - k) * Math.min(1, 4 * (1 / 60));
  if (keepCameraOutOfWalls.k < 0.999) { camera.position.copy(target).addScaledVector(_cd, keepCameraOutOfWalls.k); camera.lookAt(target); }
}

let elapsed = 0;
function step(dt) {
  elapsed += dt;
  if (story) { if (melee?.active) story.updateTimers(dt); else story.update(dt); }   // (Super Melee: none of the story runs)
  const locked = (story && (story.active || story.talking || story.respawning)) || moon?.busy || active.dead || FE?.open || (melee?.active && !melee.live);
  if (melee) melee.update(dt);
  for (const a of Object.values(arenas)) if (a.active) a.update(camera.position, dt, [...robots, ...(melee?.squad?.list || [])]);
  if (weapons) { if (locked) weapons.trigger = false; weapons.pre(dt, locked); }
  if (fp && !locked) active.aimYaw = fpYaw;      // first person: the body turns with your view
  const pilot = melee?.active ? melee.pilot : null;
  if (pilot) melee.drive(locked ? { x: 0, y: 0 } : readMove(), camera, dt);
  const watching = melee?.active && melee.watch;
  for (const r of robots) r.update(dt, elapsed, camera, r === active && !locked && !pilot && !watching ? readMove() : { x: 0, y: 0 });
  if (weapons) weapons.update(dt, locked);
  if (moon) moon.update(dt);
  if (pads) pads.update(dt, elapsed, robots);
  // keep the robots from walking through each other
  for (let i = 0; i < robots.length; i++) for (let j = i + 1; j < robots.length; j++) {
    const a = robots[i], b = robots[j];
    if (!a.root.visible || !b.root.visible) continue;          // parked/hidden robots (e.g. a melee twin) don't shove
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz), min = 0.95;
    if (d > 1e-4 && d < min) {
      const push = (min - d) / 2, nx = dx / d, nz = dz / d;
      a.pos.x -= nx * push; a.pos.z -= nz * push; b.pos.x += nx * push; b.pos.z += nz * push;
    }
  }
  if (story && !melee?.active) story.afterRobots(dt);
  // vitals + heat (lava bath)
  heatFX ||= new HeatFX(scene);
  robots.forEach((r, i) => {
    if (!r.vitals) {
      r.vitals = new Vitals(i, r.char.tech);
      r.vitals.hex = !!r.char.hexVitals;                     // (Mentor / Karak: their host's vitals, in VOID hex)
      r.vitals.onMelt = (rb) => (melee?.active ? melee.ko(rb) : story?.meltdown(rb));
      r.vitals.onEmergency = (on, rb) => { if (on && rb === active && audio) { audio.blip(880, 0.14); setTimeout(() => audio.blip(660, 0.14), 160); } };
    }
    r.vitals.step(dt, r);
  });
  heatFX.update(dt, robots);
  vitalsHUD.update(dt, (melee?.active && melee.watch && melee.p1?.vitals ? melee.p1 : melee?.active && melee.pilot ? melee.pilot : active).vitals);
  if (audio) try {
    const lava = Math.max(...robots.map((r) => Math.min(1, (r.lavaDepth || 0) / 0.6)));
    if (lava > 0.3 && !step.inLava) audio.hiss(1.6, 0.4);
    step.inLava = lava > 0.3;
    audio.loopLevel('sizzle', Math.max(lava, weapons ? weapons.burnLevel * 0.8 : 0));
    audio.loopLevel('fan', active.vitals.s.cool);
  } catch (e) { console.warn('lava audio:', e); }   // sound must never stop the game
  if (npcs) npcs.update(dt, elapsed);
  if (story?.active) { if (fp && !fpWasCutscene) { fpWasCutscene = true; refreshHeads(); } }
  else if (fp) updateFP(dt);
  else {   // the cutscene drives the camera itself
    const flying = melee?.active && melee.watch && melee.camMode === 'free';
    if (flying !== !!rig.lookFree) {                    // free look: a wider pitch range (put back after)
      if (flying) { rig._mp = rig.minPitch; rig.minPitch = -1.35; rig.maxPitch = 1.45; } else { rig.minPitch = rig._mp ?? rig.minPitch; rig.maxPitch = 1.12; }
      rig.lookFree = flying;
    }
    rig.update(dt, keys, cameraFocus());
    if (flying) flyCam(dt); else keepCameraOutOfWalls();
  }
  world.update(dt, elapsed, LEVEL === 'city' ? cameraFocus() : active.pos, robots);
  ui.tick(dt);
  if (audio) audio.update();
  if (editor) editor.update(elapsed);
  if (slicer) slicer.update(elapsed);
}

rig.update(1 / 60, keys, cameraFocus());

if (params.get('walk') === '1') { keys.add('KeyW'); keys.add('ShiftLeft'); }
if (params.get('hideui') === '1') document.getElementById('hud').style.display = 'none';

let halted = false, lastT = performance.now();
// adaptive resolution: if frames run long, render a little smaller; climb back when there's headroom
const BASE_PR = STILL ? 1 : Math.min(devicePixelRatio, LOW ? 1 : 2);   // (low-spec: never above the screen's own pixels)
let resScale = 1, ftAvg = 1 / 60, resT = 0;
const FIXED_RES = params.get('res');
if (FIXED_RES) resScale = Number(FIXED_RES);
// quality tiers for cheap hardware: 3 = everything, 2 = plain low-res shadows, 1 = no shadows, 0 = no shadows and no
// bloom (the glow is the last thing to go -- it's most of the look).
// Stepped down automatically when the resolution can't go lower and frames are still slow; ?perf=low starts at 0.
let quality = 3, slowT = 0;
function setQuality(q) {
  quality = q;
  bloom.enabled = q >= 1 && USE_BLOOM;
  const shadows = q >= 2 && params.get('noshadow') !== '1', type = q >= 3 ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  if (renderer.shadowMap.enabled !== shadows || renderer.shadowMap.type !== type) {
    renderer.shadowMap.enabled = shadows; renderer.shadowMap.type = type;
    scene.traverse((o) => {
      if (o.isLight && o.shadow && o.castShadow) { const n = q >= 3 ? 2048 : 1024; if (o.shadow.mapSize.x > n) { o.shadow.mapSize.set(n, n); o.shadow.map?.dispose(); o.shadow.map = null; } }
      for (const m of [o.material].flat()) if (m) m.needsUpdate = true;   // (shadow changes recompile the materials)
    });
  }
  console.log('quality tier', q, ['no shadows, no bloom', 'no shadows', 'plain shadows', 'full'][q]);
}
if (params.get('perf') === 'low') setTimeout(() => setQuality(0), 0);
// (low-spec starts with the full lighting too -- bloom glow, soft shadows; it only steps down if frames really drag)
window.__quality = (q) => setQuality(q);               // (from the console: __quality(0..3))

function applyRes() {
  const pr = Math.max(0.5, BASE_PR * resScale);
  if (Math.abs(renderer.getPixelRatio() - pr) < 0.01) return;
  renderer.setPixelRatio(pr); composer.setPixelRatio(pr); composer.setSize(innerWidth, innerHeight);
}
function frame() {
  if (halted) return;
  const now = performance.now(), real = (now - lastT) / 1000; lastT = now;
  // the game runs on real time (same speed at 30, 60 or 144 fps); long hitches are clamped
  const dt = Math.min(1 / 30, Math.max(1 / 240, real));
  step((melee?.active && melee.paused) || storyPause.on ? 0 : dt);   // (paused: the world holds still, the screen keeps drawing)   // (Super Melee paused: the world holds still, the screen keeps drawing)
  world.state?.vis?.update(camera.position);       // hide what's behind walls (Quake PVS)
  composer.render();
  if (!FIXED_RES && !STILL) {
    ftAvg += (Math.min(0.1, real) - ftAvg) * 0.05;
    resT += real;
    if (resT > 1.0) {
      resT = 0;
      if (ftAvg > 1 / 48 && resScale > 0.6) { resScale = Math.max(0.6, resScale - 0.1); applyRes(); }
      else if (ftAvg < 1 / 58 && resScale < 1) { resScale = Math.min(1, resScale + 0.05); applyRes(); }
      // still slow at the lowest resolution for a few seconds: step quality down (and keep it there)
      slowT = ftAvg > 1 / 40 && resScale <= 0.61 ? slowT + 1 : 0;
      if (slowT >= 3 && quality > 0) { slowT = 0; setQuality(quality - 1); }
    }
  }
}
renderer.setAnimationLoop(frame);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  bloom.setSize(innerWidth, innerHeight);
});

// P: pose panel — drag sliders to pose the arms (and head) by hand
function buildPosePanel() {
  if (!active.armR && !active.armL && !active.joints?.LegR) return;
  const p = document.createElement('div');
  p.id = 'pose';
  p.style.cssText = 'position:fixed;right:24px;bottom:24px;z-index:10;width:280px;padding:12px 14px;display:none;' +
    'background:rgba(6,12,18,.85);border:1px solid rgba(95,243,255,.3);color:#d8eef3;font:11px/1.6 ui-monospace,Menlo,Consolas,monospace;';
  const rows = [['ARM R (gun)', 'armR', -100, 170], ['ELBOW R', 'elbowR', -10, 120], ['TWIST R', 'twistR', -180, 180],
    ['ARM L (blade)', 'armL', -100, 170], ['ELBOW L', 'elbowL', -10, 120], ['TWIST L', 'twistL', -180, 180],
    ['HIP R', 'hipR', -60, 70], ['KNEE R', 'kneeR', 0, 110], ['HIP L', 'hipL', -60, 70], ['KNEE L', 'kneeL', 0, 110],
    ['HEAD YAW', 'hy', -39, 39], ['HEAD PITCH', 'hp', -18, 17]];
  p.innerHTML = '<div style="color:#5ff3ff;letter-spacing:.2em;margin-bottom:6px">POSE · P</div>' + rows.map(([label, k, lo, hi]) =>
    `<div style="display:grid;grid-template-columns:96px 1fr 40px;gap:6px;align-items:center"><span>${label}</span>` +
    `<input type="range" min="${lo}" max="${hi}" step="1" value="0" data-k="${k}" style="accent-color:#5ff3ff"><b data-v="${k}">0°</b></div>`).join('') +
    '<div style="margin-top:8px;display:flex;gap:6px"><button data-a="release" style="font:inherit;background:#0e2a33;color:#5ff3ff;border:1px solid rgba(95,243,255,.4);padding:4px 8px;cursor:pointer">Release (animate)</button></div>';
  document.body.appendChild(p);
  const val = Object.fromEntries(rows.map((r) => [r[1], 0]));
  p.addEventListener('input', (e) => {
    const k = e.target.dataset.k; if (!k) return;
    val[k] = Number(e.target.value);
    p.querySelector(`[data-v="${k}"]`).textContent = `${val[k]}°`;
    active.pose = Object.fromEntries(Object.entries(val).filter(([k]) => k !== 'hy' && k !== 'hp').map(([k, v]) => [k, v * Math.PI / 180]));
    active.debugHead = { yaw: val.hy * Math.PI / 180, pitch: val.hp * Math.PI / 180 };
  });
  p.addEventListener('click', (e) => {
    if (e.target.dataset.a !== 'release') return;
    active.armPose = null; active.pose = null; active.debugHead = null;
    p.querySelectorAll('input').forEach((i) => { i.value = 0; });
    p.querySelectorAll('[data-v]').forEach((b) => { b.textContent = '0°'; });
    Object.keys(val).forEach((k) => { val[k] = 0; });
  });
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyP' && !(e.target instanceof HTMLInputElement)) p.style.display = p.style.display === 'none' ? '' : 'none';
  });
}

async function loadExtras() {
  const t = performance.now();
  await Promise.all([
    loadMarine().catch((e) => console.warn('edf', e)),
    loadComputer().then((x) => { melee.computerTpl = x; }).catch((e) => console.warn('supercomputer', e)),
    loadShip().then((x) => { melee.shipTpl = x; }).catch((e) => console.warn('spaceship', e)),
  ]);
  FE.makePortraits();
  // their shaders, compiled now (off to one side, for one frame), not at their first appearance in a fight
  try {
    const g = new THREE.Group(); g.position.set(0, -500, 0);
    for (const o of [melee._marine, melee.computerTpl, melee.shipTpl]) if (o) g.add(o.clone(true));
    scene.add(g); await renderer.compileAsync(scene, camera); scene.remove(g);
    if (melee._marine) weapons.prepareShatter(melee._marine);
  } catch (e) { console.warn('extras warm-up', e); }
  if (window.__bootTimes) window.__bootTimes['extras (behind the menu)'] = +((performance.now() - t) / 1000).toFixed(2);
}

/** REDCOAT (the EDF space marine): his own NPC manager (model, armour, clips) for the Void squad to spawn him
 *  from, and a posed copy (standing easy, rifle down) for his picker portrait */
async function loadMarine() {
  const hm = new NPCManager(scene, { collider: null, npcSpots: [] }, robots);
  await hm.load(['spacer_m']);
  moon.squad.humans = hm;
  const n = hm.spawn('spacer_m', new THREE.Vector3(0, 0, 0), 0);
  hm.npcs = hm.npcs.filter((o) => o !== n);
  n.root.removeFromParent();
  n.root.rotation.y = 0.32;                         // (a skinned body renders from its own bones: turn them, not the copy)
  setStance(n, 'carry');                           // rifle down at his side: nothing in front of his face
  hm.play(n, 'idle', 0); n.mixer.update(0.5);
  for (let i = 0; i < 4; i++) updateRifle(n, 1);
  n.root.updateMatrixWorld(true);
  // a head-and-shoulders close-up, aimed at his head (the rifle would drag an automatic framing off his face)
  const head = new THREE.Vector3(); n.model.getObjectByName('Bip01_Head')?.getWorldPosition(head); head.y += 0.02;
  n.root.userData.portrait = { at: head.toArray(), dist: 0.5, side: 0.03 };
  melee._marine = n.root;
}

/** everything the menus and a fight will need, loaded and uploaded to the GPU now (behind the Z screen):
 *  fonts, the picker portraits, the mirror-match twins, every texture and every shader variant */
async function warmUp() {
  ui.setProgress(1, 'PREPARING FIGHTERS');
  await FE.loadPortraitCache?.();                     // (portraits from earlier boots: not rendered again)
  try { await document.fonts.load('16px Tektur'); } catch { /* */ }
  const t1 = performance.now();
  await Promise.all([
    ...['xeno', 'samur'].map((id) => melee.twin(id).catch((e) => console.warn('twin', id, e))),
    ...['mentor', 'karak'].map((id) => melee.infectedTwin(id).catch((e) => console.warn('infected', id, e))),
    moon.squad.variantModel('voidkrobarr').then((m) => { melee._voidKrobarr = m; }).catch((e) => console.warn('paragon portrait', e)),
    moon.squad.variantModel('khann').then((m) => { melee._khann = m; }).catch((e) => console.warn('khann portrait', e)),
  ]);
  if (window.__bootTimes) window.__bootTimes['robot copies (warm-up)'] = +((performance.now() - t1) / 1000).toFixed(2);
  FE.makePortraits();
  await new Promise((r) => setTimeout(r, 0));
  ui.setProgress(1, 'READY');
  if (window.__bootTimes) window.__bootTimes['menu ready'] = +((performance.now() - (window.__bootT0 || 0)) / 1000).toFixed(2);
}

/** the GPU side of the warm-up (textures uploaded, every shader compiled, one hidden frame drawn) -- run behind the
 *  menu, not before it: the menu needs none of it. The campaign / a fight wait for it only if they start first. */
async function warmGPU() {
  const t1 = performance.now();
  // show the hidden things for a moment so the renderer prepares them too
  const shown = [];
  const show = (o) => { if (o && !o.visible) { o.visible = true; shown.push(o); } };
  for (const a of Object.values(arenas)) show(a.group);
  for (const r of robots) show(r.root);
  const kro = moon?.squad?.templates?.krobarr?.model, zer = moon?.squad?.templates?.zerot?.model, dic = moon?.squad?.templates?.dicer?.model, atx = moon?.squad?.templates?.attaxor?.model;
  const holder = new THREE.Group(); if (kro) holder.add(kro); if (zer) holder.add(zer); if (dic) holder.add(dic); if (atx) holder.add(atx); if (kro || zer || dic || atx) scene.add(holder);
  // draw the whole warzone once (not just what this camera sees) so its geometry is on the GPU too
  const culled = [];
  for (const a of Object.values(arenas)) a.group.traverse((o) => { if (o.isMesh && o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
  // a rocket and the laser parts
  let rocket = null; try { rocket = weapons.buildRocket().body; scene.add(rocket); } catch { /* */ }
  // explosions, ready before they happen: every fighter's shatter pieces cut now (not at the moment it dies), and
  // the effect materials (charred pieces, EDF bolts, sparks, the supercomputer's fire) compiled with the rest
  const fx = new THREE.Group(); scene.add(fx);
  try {
    for (const r of robots) weapons.prepareShatter(r.root);
    for (const t of Object.values(moon?.squad?.templates || {})) weapons.prepareShatter(t.model);
    if (melee?._marine) weapons.prepareShatter(melee._marine);
    const box = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    for (const m of weapons._charred?.values() || []) fx.add(new THREE.Mesh(box, m));
    const glow = new THREE.SpriteMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), smoke = new THREE.SpriteMaterial({ transparent: true, depthWrite: false });
    fx.add(new THREE.Sprite(glow), new THREE.Sprite(smoke));
    fx.add(new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)), new THREE.PointsMaterial({ size: 0.06, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    fx.position.copy(camera.position).add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(3));
  } catch (e) { console.warn('fx warm-up', e); }
  scene.traverse((o) => {
    for (const m of [o.material].flat()) if (m) for (const k of ['map', 'lightMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) if (m[k]?.isTexture) renderer.initTexture(m[k]);
  });
  for (const a of Object.values(arenas)) if (a.sky) renderer.initTexture(a.sky);
  try { await renderer.compileAsync(scene, camera); } catch { renderer.compile(scene, camera); }
  // one real (invisible) frame with it all in view, so uploads and buffers are done too
  const vis = renderer.domElement.style.visibility; renderer.domElement.style.visibility = 'hidden';
  try { composer.render(); } catch { /* */ }
  renderer.domElement.style.visibility = vis;
  for (const o of shown) o.visible = false;
  for (const o of culled) o.frustumCulled = true;
  if (kro) holder.remove(kro); if (zer) holder.remove(zer); if (dic) holder.remove(dic); if (atx) holder.remove(atx); if (kro || zer || dic || atx) scene.remove(holder);
  if (rocket) scene.remove(rocket);
  scene.remove(fx);
  if (window.__bootTimes) { console.log('boot times (s, since start; the last rows ran behind the menu):'); console.table(window.__bootTimes); }
  if (window.__bootTimes) window.__bootTimes['shaders (behind the menu)'] = +((performance.now() - t1) / 1000).toFixed(2);
}

async function boot() {
  try {
    const anim = params.get('anim');
    const primaryUrl = SLICE ? `./assets/${PRIMARY}.glb` : params.get('asset') ? `./assets/${params.get('asset').replace(/[^\w.-]/g, '')}.glb` : robot.char.asset;
    // everything that doesn't depend on anything else starts loading right now, side by side (the robots,
    // the city, the people, the Void bots, the Super Melee arena); each step's time goes to the console
    const T0 = performance.now(), times = {};
    const timed = (k, p) => p.then((v) => { times[k] = +((performance.now() - T0) / 1000).toFixed(2); return v; }, (e) => { times[k] = 'failed'; throw e; });
    window.__bootTimes = times; window.__bootT0 = T0;
    const cityP = LEVEL === 'city' ? timed('city', world.load()) : null;
    const npcP = LEVEL === 'city' && params.get('npcs') !== '0' ? timed('npc files', preloadNPCs()) : null;
    const voidsP = LEVEL === 'city' && !STILL ? timed('void bots', preloadVoids()) : null;
    const arenasP = FE && LEVEL === 'city' && !STILL ? timed('arena', Promise.all(ARENAS.map(async (cfg) => {
      const a = new Warzone({ scene, world, ...cfg });
      try {
        // never hold the menu hostage: an arena that isn't ready in 45 s is left out (the moon is the fallback)
        await Promise.race([a.load(), new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), 45000))]);
        arenas[cfg.id] = a;
      } catch (e) { console.warn('arena', cfg.id, e.message); scene.remove(a.group); }
    }))) : null;
    for (const p of [npcP, voidsP, arenasP]) p?.catch(() => { /* reported where they're awaited */ });
    await timed('robots', Promise.all(robots.map((r, i) => r.load(i === 0 ? primaryUrl : r.char.asset,
      (p) => ui.setProgress(p, `LOADING ${r.char.name} ${Math.round(p * 100)}%`)))));
    // the title screen shows Xeno as soon as he's loaded (the rest keeps loading behind the menu)
    if (FE) FE.showcase = { robot: robots.find((r) => r.char.id === 'xeno'), scene };
    ui.setUnit(active.char);
    if (LEVEL === 'city') {
      // map spawns + collision for every robot
      ui.setProgress(1, 'LOADING CITY');
      const st = await cityP;
      const spots = [st.spawns.player, st.spawns.robot];
      robots.forEach((r, i) => {
        const sp = spots[i] || spots[0];
        if (sp) {
          r.home.copy(sp.pos).add(new THREE.Vector3(i && !spots[i] ? 2 : 0, 0, 0));
          const a = sp.angle * Math.PI / 180;           // Quake yaw -> three facing
          r.homeFacing = Math.atan2(Math.cos(a), -Math.sin(a));
          r.wanderRadius = 7;
          r.reset();
        }
        r.collider = st.collider;
      });
      rig.minDist = 1.2;
      // human-scale camera: aim at chest height, sit a few metres back
      if (!params.get('ty')) rig.targetY = rig.smoothTarget.y = 1.15;
      if (!params.get('dist')) rig.tDist = rig.dist = 4.6;
      window.__city = st;
      // people: two scientists together at one map spot, the businessman at another
      if (params.get('npcs') !== '0') {
        npcs = new NPCManager(scene, st, robots);
        window.__npcs = npcs;
        await npcP; await npcs.load();
        const start = robots[0].pos;
        const spots = st.npcSpots.filter((p) => p.distanceTo(start) > 3).sort((a, b) => a.distanceTo(start) - b.distanceTo(start));
        const s1 = spots[0] || start.clone().add(new THREE.Vector3(3, 0, 0)), s2 = spots[1] || start.clone().add(new THREE.Vector3(-3, 0, 2));
        const lift = (p) => p.clone().setY(p.y + 0.12);
        // cast for now: just Dr. Emily (scientist_f) and Mr. Z (business_m)
        npcs.spawn('scientist_f', lift(s1), Math.PI);
        npcs.spawn('business_m', lift(s2), Math.random() * Math.PI * 2);
      }
      robots.forEach((r) => { r.inLevel = true; });
      // story mode: the opening cutscene (skip with ?intro=0, Esc during it)
      if (!STILL && npcs && params.get('intro') !== '0' && robots.length > 1) {
        cinema = new Cinema();
        story = new Story({ getActive: () => active, setView, scene, camera, cinema, audio, voice: audio ? new VoicePlayer(audio) : null, npcs, robots, level: st, rig });
        story.setup();
        window.__story = story;
      }
      // charging pads in several rooms (placed after the pods, and kept clear of them)
      {
        const podPos = story ? story.pods.map((p) => p.root.position) : [];
        const spots = (st.npcSpots || []).filter((p) => podPos.every((q) => p.distanceTo(q) > 3.5));
        pads = new ChargePads(scene, st.collider, spots, story ? story.pod.local(0, 0, 3) : robots[0].pos.clone(), 5);
        // and one in Xeno's pod, on the lift disc (it rises with him)
        if (story) pads.addPad(story.pod.platform, new THREE.Vector3(0, 0.062, 0), 0.85);
      }
      if (!STILL) {
        weapons = new Weapons({ scene, camera, robots, getActive: () => active, collider: st.collider, audio, npcs, story, cinema: story?.cinema });
        window.__weapons = weapons;
        if (story) story.weapons = weapons;
        // campaign: enough laser cuts through Xeno's tungsten (and on the moon Samur's rockets can too)
        weapons.onRobotKilled = (r) => {
          if (r.dead) return;
          if (r.onMoon && moon) { moon.killPlayer(r); return; }
          r.dead = true; r.aiAim = null;
          weapons.shatter(r);
          if (r === active) story?.toast('☠ UNIT DESTROYED — REBUILDING', 4);
          setTimeout(() => {                         // a fresh unit back where he started
            r.pos.copy(r.home); r.vel.set(0, 0, 0); r.walkState = { vz: 0 };
            r.hp = 100; r.vitals?.reset(); r.meltSink = 0; r.sink = 0;
            r.root.visible = true; r.dead = false;
            try { audio?.zap?.(); } catch { /* ignore */ }
            if (r === active) { story?.cameraBehind?.(r); story?.toast('UNIT REBUILT', 1.8); }
          }, 5000);
        };
        // the moon: teleporter beside the pods, Voids to fight
        if (story) {
          moon = new Moon({ scene, world, robots, weapons, story, cinema: story.cinema, audio, getActive: () => active, rig, avoid: pads ? pads.pads.map((p) => p.g.getWorldPosition(new THREE.Vector3())) : [] });
          story.moon = moon;
          window.__moon = moon;
          ui.setProgress(1, 'LOADING VOIDS');
          await voidsP; await moon.load();
          // the Super Melee warzone (Tokay's Towers); the game still runs if it isn't built
          if (FE) {
            ui.setProgress(1, 'LOADING ARENA');
            await arenasP;
            window.__arenas = arenas;
          }
        }
      }
      // start the camera on the most open side of the spawn (long free sightline, not against a wall)
      if (!params.get('yaw')) {
        const t = robot.pos, h = robot.pos.y + 1.9;
        let best = rig.tYaw, bestScore = -1;
        for (let k = 0; k < 24; k++) {
          const yaw = (k / 24) * Math.PI * 2;
          let free = 0;
          for (let d = 0.5; d <= 9; d += 0.5) {
            const p = new THREE.Vector3(t.x + Math.sin(yaw) * d, h + d * 0.2, t.z + Math.cos(yaw) * d);
            if (st.collider.solidAt(p)) break;
            free = d;
          }
          // prefer looking the way the robot faces (camera behind it) when equally open
          const behind = Math.cos(yaw - (robot.homeFacing + Math.PI));
          const score = free + behind * 0.6;
          if (score > bestScore) { bestScore = score; best = yaw; }
        }
        rig.tYaw = rig.yaw = best;
      }
    }
    if (audio) audio.load('./assets/sfx/servo.wav', './assets/sfx/steps.mp3').catch((e) => console.warn('robot audio:', e));
    ui.setProgress(1, 'LINK ESTABLISHED');
    // let the idle pose settle before the first visible frame
    for (let i = 0; i < 30; i++) { elapsed += 1 / 60; for (const r of robots) r.update(1 / 60, elapsed, camera, { x: 0, y: 0 }); rig.update(1 / 60, keys, cameraFocus()); }
    if (anim) robot.play(anim);
    else { robot.glance = 2.4; robot.glanceTimer = 9; }

    const debug = params.get('debug');
    if (debug && robot.head) {
      if (debug === 'parts') {
        robot.head.material = new THREE.MeshStandardMaterial({ color: 0x2bff9a, roughness: 0.35, metalness: 0.1 });
        robot.head.children.forEach(c => { if (c.name === 'NeckJoint') c.visible = false; });
      }
      if (debug === 'body') robot.head.visible = false;
      if (debug === 'split' || debug === 'headonly' || debug === 'bodyonly') {
        const unlit = params.get('unlit') === '1';   // flat colours, unaffected by the coloured stage lights
        const mat = (c) => unlit ? new THREE.MeshBasicMaterial({ color: c }) : new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.05 });
        if (unlit) { robot.head.material = mat(0x2bff9a); robot.model.getObjectByName('Body').material = new THREE.MeshLambertMaterial({ color: 0x9aa1ad }); }
        const colours = { ArmR: 0xffa23a, ForearmR: 0xff5a3a, ArmL: 0x4aa8ff, ForearmL: 0x7a5aff, LegR: 0xffe14a, ShinR: 0xc8ff4a, LegL: 0x4affd2, ShinL: 0xff4ad8 };
        for (const [n, j] of Object.entries(robot.joints || {})) {
          j.mesh.material = mat(colours[n] || 0xffffff);
          if (debug !== 'split') j.mesh.visible = false;
        }
      }
      if (debug === 'armsonly') {
        robot.model.getObjectByName('Body').visible = false; robot.head.visible = false;
        if (robot.neckBase) robot.neckBase.visible = false;
      }
      if (debug === 'split' || debug === 'bodyonly' || debug === 'headonly') {
        // head green, body flat grey, procedural neck pieces hidden: shows exactly which mesh owns each part
        robot.head.material = new THREE.MeshStandardMaterial({ color: 0x2bff9a, roughness: 0.5, metalness: 0.05 });
        robot.model.getObjectByName('Body').material = new THREE.MeshStandardMaterial({ color: 0x8a8f99, roughness: 0.6, metalness: 0.05 });
        robot.head.children.forEach(c => { if (c.name === 'NeckJoint') c.visible = false; });
        if (robot.neckBase) robot.neckBase.visible = false;
        if (debug === 'bodyonly') robot.head.visible = false;
        if (debug === 'headonly') robot.model.getObjectByName('Body').visible = false;
      }
    }

    if (SLICE) {
      slicer = new Slicer({ robot, camera, renderer, rig });
      document.getElementById('hud').style.display = 'none';
      robot.glanceTimer = 1e9;
    }

    if (params.get('edit') === '1') {
      if (!robot.debugHead) robot.debugHead = { yaw: 0, pitch: 0 };
      editor = new PartEditor({ robot, camera, renderer, rig });
      document.getElementById('hud').style.display = 'none';
    }

    if (STILL) {
      document.getElementById('loader')?.remove();
      for (let i = 0; i < FRAMES; i++) step(1 / 60);
      composer.render();
      halted = true;
      renderer.setAnimationLoop(null);
      window.__DONE = true;
      return;
    }

    ui.finishLoad();
    if (FE && story && moon) {
      FE.arenas = ARENAS.filter((a) => arenas[a.id]).map(({ id, name }) => ({ id, name }));
      melee = new Melee({ robots, weapons, moon, arenas, cinema: story.cinema, audio, rig, story, renderer,
        // mirror matches: a second copy of a robot (made on first use, parked and hidden outside the fight)
        makeTwin: (id) => {
          const t = new Xeno(scene, { char: charFor(id) });
          t.isTwin = true; t.root.visible = false;
          t.load(t.char.asset).catch((e) => console.warn('twin load:', e));
          robots.push(t);
          return t;
        },
        setActive: (r, show = r.char) => { if (fp && show !== r.char) setFP(false); active = r; r.auto = false; ui.setUnit(show); applyTheme(show); if (fp) { fpYaw = r.facing; refreshHeads(); } } });
      window.__melee = melee;
      melee.onSelect = () => FE.showSelect();
      melee.onMenu = () => { location.href = location.pathname; };   // fresh start for the campaign (through the boot screen, which hides the load)
      FE.onCampaign = async () => { await melee.gpuWarm; story.runIntro(); };   // (shaders compiled behind the menu: waits only if it's still going)
      // portraits for the Super Melee picker, rendered from the real models
      FE.portraits = () => ({ xeno: robots.find((r) => r.char.id === 'xeno')?.root, samur: robots.find((r) => r.char.id === 'samur')?.root, krobarr: moon.squad.templates.krobarr?.model, zerot: moon.squad.templates.zerot?.model, dicer: moon.squad.templates.dicer?.model, attaxor: moon.squad.templates.attaxor?.model, mentor: melee._inf?.['mentor:1']?.root, karak: melee._inf?.['karak:1']?.root, voidkrobarr: melee._voidKrobarr, khann: melee._khann, marine: melee._marine });
      FE.onFight = (cfg) => melee.start(cfg);
      // warm everything up behind the Z screen, so nothing stalls once the menus are up
      try { await warmUp(); } catch (e) { console.warn('warm-up:', e); }
      FE.setReady(true);
      // Super Melee's extras (the EDF trooper, the supercomputer, the spaceship) load behind the menu instead of
      // before it; their portraits appear when they land, and a fight waits for them only if it starts first
      melee.gpuWarm = warmGPU().catch((e) => console.warn('gpu warm-up:', e));
      melee.extras = loadExtras();
    } else if (story) cinema.title('Z-BOTS', 'PRESS ANY KEY').then(() => story.runIntro());
    buildPosePanel();
    window.__READY = true;
  } catch (err) {
    console.error(err);
    ui.setProgress(0, 'LINK FAILED — CHECK CONSOLE');
    window.__ERROR = String(err && err.message ? err.message : err);
  }
}

boot();
