// Super Melee: two fighters, one arena (the lunar surface), first to zero hull loses.
// Player 1 is you; player 2 is the CPU (or a DUMMY that just stands there, for testing weapons).
// Fighters: Xeno and Samur (the rigged robots) and Krobarr (a Void cyborg: dual crossing purple lasers,
// VOID SIGHT vision, cyborg vitals). The campaign's rules still apply underneath (Samur heats up and
// melts under a laser); on top of them every fighter gets a hull bar so tungsten Xeno can lose too.
import * as THREE from 'three';
import { Vitals } from './heat.js';
import { SHOTS } from './marine.js';
import { ComputerProp } from './computer.js';
import { parkShip, updateShip, rayShip, pushShip } from './arenaship.js';

const NAMES = { marine: 'EDF', xeno: 'XENO', samur: 'SAMUR', krobarr: 'KROBARR', zerot: 'ZEROT', dicer: 'DICER', attaxor: 'ATTAXOR', mentor: 'MENTOR', karak: 'KARAK', voidkrobarr: 'PARAGON', khann: 'KHANN' };
const COLORS = { marine: '#f4f6fa', xeno: '#5ff3ff', samur: '#ffb347', krobarr: '#b77bff', zerot: '#ff3b4a', dicer: '#ffd800', attaxor: '#3a6bff', mentor: '#ff2244', karak: '#a03cff', voidkrobarr: '#ff2a4a', khann: '#ffd040' };
// fighters run by the Void squad code (rigged pawns) rather than the robot code
const PAWNS = ['krobarr', 'zerot', 'dicer', 'attaxor', 'voidkrobarr', 'khann', 'marine'];
const SAWBOTS = ['dicer', 'attaxor'];
// INFECT HOST: the robots' VOID recolours (same sculpt, same UVs): the same robot repainted with the
// recolour's textures (tools/infected/extract.mjs) and a VOID-coloured laser. Nothing else changes.
const INFECTED_ROBOTS = {
  mentor: { base: 'xeno', laser: 0x8cff1a, tex: { map: 'assets/infected/mentor_base.webp', metalnessMap: 'assets/infected/mentor_mr.webp', roughnessMap: 'assets/infected/mentor_mr.webp', normalMap: 'assets/infected/mentor_normal.webp' },
    char: { name: 'MENTOR', unit: 'MENTOR.EXE · INFECTED XENO', sub: 'ZEDD DYNAMICS HOST · VOID SUBROUTINES', theme: { c: '#ff2244', rgb: '255,34,68' } } },
  karak: { base: 'samur', laser: 0xa03cff, tex: { map: 'assets/infected/karak_base.png' },
    char: { name: 'KARAK', unit: 'KARAK.EXE · INFECTED SAMUR', sub: 'ZEDD DYNAMICS HOST · SECURITY PATCHES REJECTED', theme: { c: '#a03cff', rgb: '160,60,255' } } },
};
// ---- balance: hull % taken, by the target's armour (tungsten Xeno toughest, aluminium Samur softest)
// a robot laser on target (per second):        Xeno ~7.5 s to kill, Samur ~4.5 s, Krobarr ~5.5 s
const LASER_DPS = { xeno: 13, samur: 22, krobarr: 18, zerot: 18, dicer: 24, attaxor: 24, marine: 48 };   // (REDCOAT: a person: a held beam kills him in ~2 s)
// a rocket hit:                                  Xeno 7 hits, Samur 4, Krobarr 5
const ROCKET_DMG = { xeno: 15, samur: 25, krobarr: 20, zerot: 20, dicer: 26, attaxor: 26, marine: 100 };   // (one missile ends a human)
// Krobarr's crossing beams: 12 %/s each times this (both on target at the crossing point)
const XBEAM = { xeno: 0.8, samur: 1.4, krobarr: 1.1, zerot: 1.1, dicer: 1.5, attaxor: 1.5, marine: 3.2 };
// Zerot's claw drone, a direct hit (the blast nearby does part of it): about 3 hits to finish anyone
const CLAW_DMG = { xeno: 30, samur: 42, krobarr: 36, zerot: 36, dicer: 45, attaxor: 45, marine: 70 };
const CLAW_REGROW = 6;
// laser power: firing your laser drains it, and it recharges when you let go. Seconds of full beam / seconds
// to recharge from empty. Run it dry and the laser is offline until it's fully recharged. (Krobarr keeps his
// own rule: a 3 s hold, then a short cool-down.)
const LASER_POWER = { samur: [2, 2], xeno: [3, 2], zerot: [3, 2], khann: [3, 2], karak: [2, 2], mentor: [3, 2], marine: [1, 1.5] };   // (EDF: a 3-shot charge; its bar is the charge, see power())
// Zerot's sword, one clean hit: about 6 to finish anyone
const SWORD_DMG = { xeno: 13, samur: 19, krobarr: 16, zerot: 16, dicer: 20, attaxor: 20, marine: 34 };
// Dicer is work equipment, not a superhero: a saw chop, and each bite of the whirl (every 0.3 s in reach)
const SAW_DMG = { grind: { xeno: 4, samur: 6, krobarr: 5, zerot: 5, dicer: 6, attaxor: 6, marine: 9 }, whirl: { xeno: 2.5, samur: 3.5, krobarr: 3, zerot: 3, dicer: 3.5, attaxor: 3.5, marine: 5 } };
// Attaxor's mortar shell (direct hit; the blast does part of it) and his self-destruct (at point blank: it
// falls off over ~9 m). The bomb takes him too.
const MORTAR_DMG = { xeno: 12, samur: 17, krobarr: 14, zerot: 14, dicer: 18, attaxor: 18, marine: 60 };
const BOMB_DMG = { xeno: 60, samur: 85, krobarr: 70, zerot: 70, dicer: 90, attaxor: 90, marine: 120 };
// REDCOAT's rifle bolts, per bolt (9 a second): steady damage on robots, deadly to another human
const BOLT_DMG = { xeno: 4.8, samur: 6, krobarr: 5.4, zerot: 5.4, dicer: 6.2, attaxor: 6.2, mentor: 4.8, karak: 6, voidkrobarr: 5.4, khann: 5.4, marine: 9 };   // (doubled, Dec 3)
// every hit on a Redcoat (the leader or a squadmate) is multiplied by this: they go down fast
const REDCOAT_FRAGILE = 1.6;
// Zerot's (and Khann's) eye lasers, per eye, as a multiple of a robot laser on the same target (two eyes: 2x)
const ZEROT_EYES_X = 1.0;
// a robot's own laser, as a multiple of the standard (Xeno's kills as fast as Zerot's two eyes)
const SHOOTER_LASER_X = { xeno: 2 };
const KROBARR_ROCKET_CD = 2.4;
export const KROBARR_CHAR = { id: 'krobarr', name: 'KROBARR', unit: 'VOID // KR-0X · CYBORG', sub: 'CORRUPTED CYBORG ENFORCER',
  height: 2.4, theme: { c: '#b77bff', rgb: '183,123,255' }, tech: 'cyborg' };
export const ZEROT_CHAR = { id: 'zerot', name: 'ZEROT', unit: 'ZEROT.EXE · PID 0x7A3F', sub: 'TACTICAL INTELLIGENCE INFANTRY UNIT',
  height: 2.3, theme: { c: '#ff3b4a', rgb: '255,59,74' }, tech: 'virus' };
export const DICER_CHAR = { id: 'dicer', name: 'DICER', unit: 'DEEROTA DX-9 · VEGETATION MGMT', sub: 'AUTONOMOUS · TRACKED · WORK CLASS',
  height: 2.0, theme: { c: '#ffd800', rgb: '255,216,0' }, tech: 'samur' };
export const ATTAXOR_CHAR = { id: 'attaxor', name: 'ATTAXOR', unit: 'ATTAXOR.EXE · PID 0xA77A', sub: 'COMBAT REPURPOSING · SAFETY PROTOCOLS REMOVED',
  height: 2.0, theme: { c: '#3a6bff', rgb: '58,107,255' }, tech: 'virusax' };
// (his char id stays 'krobarr' so every rule and damage table treats him as Krobarr)
export const VOIDKROBARR_CHAR = { ...KROBARR_CHAR, tech: 'virushost', name: 'PARAGON', unit: 'PARAGON.EXE · INFECTED KROBARR', sub: 'ANTILUNAR HOST · VOID SUBROUTINES',
  theme: { c: '#ff2a4a', rgb: '255,42,74' } };
// Khann: Zerot's char id (every Zerot rule applies), his own name and colours
export const KHANN_CHAR = { ...ZEROT_CHAR, name: 'KHANN', unit: 'KHANN.EXE · PID 0x4B48', sub: 'VENUS RECOVERY · ACID-BLEACHED HULL', theme: { c: '#ffd040', rgb: '255,208,64' } };
export const MARINE_CHAR = { id: 'marine', name: 'EDF', unit: 'EDF · OSTI SQUADRON 67', sub: 'OUTER SPACE TACTICAL INFANTRY',
  height: 1.85, theme: { c: '#f4f6fa', rgb: '244,246,250' }, tech: 'human' };
// the first line of each VOID unit's hex monitor
// the VOID's units: their alerts (overheat, back online, critical) are the glitchy VOID alarm
const VOID_UNITS = ['zerot', 'khann', 'attaxor', 'voidkrobarr', 'mentor', 'karak'];
const VOID_HOST = { voidkrobarr: 'PID 0x9A6A · HOST KROBARR · ', khann: 'PID 0x4B48 · VENUS · ', mentor: 'PID 0x3E47 · HOST XENO · ', karak: 'PID 0x4A2A · HOST SAMUR · ' };
const PAWN_CHAR = { marine: MARINE_CHAR, khann: KHANN_CHAR, voidkrobarr: VOIDKROBARR_CHAR, krobarr: KROBARR_CHAR, zerot: ZEROT_CHAR, dicer: DICER_CHAR, attaxor: ATTAXOR_CHAR };
const SIGHT_TIME = 6, SIGHT_COOL = 12;

const CSS = `
@font-face { font-family: "Tektur"; src: url("assets/fonts/Tektur.ttf") format("truetype"); font-weight: 400 900; font-stretch: 75% 100%; font-display: block; }
#melee { position: fixed; inset: 0; z-index: 18; pointer-events: none; font-family: "Tektur", ui-monospace, Menlo, Consolas, monospace; color: #e8f4f8; display: none; }
#melee.on { display: block; }
#melee .bars { position: absolute; top: 16px; left: 50%; transform: translateX(-50%); width: min(980px, 94vw); display: grid; grid-template-columns: 1fr auto 1fr; gap: 18px; align-items: center; }
#melee .p { display: grid; gap: 5px; }
#melee .p.r { text-align: right; }
#melee .name { font-size: 13px; letter-spacing: .3em; }
#melee .name .fn { font-family: "Helvetica Neue", "Inter", "Segoe UI", Arial, sans-serif; font-weight: 700; font-size: 15px; letter-spacing: .2em; }
#melee .name small { opacity: .6; letter-spacing: .2em; font-size: 12px; margin: 0 8px; }
#melee .bar { height: 14px; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.25); position: relative; overflow: hidden;
  clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
#melee .bar i { position: absolute; inset: 0; transform-origin: left; transition: transform .15s; }
#melee .bar b { position: absolute; inset: 0; transform-origin: left; background: rgba(255,255,255,.55); transition: transform .9s .25s; }
#melee .p.r .bar i, #melee .p.r .bar b { transform-origin: right; }
#melee .wpn { height: 5px; background: rgba(255,255,255,.06); position: relative; overflow: hidden; clip-path: polygon(4px 0, 100% 0, calc(100% - 4px) 100%, 0 100%); }
#melee .wpn i { position: absolute; inset: 0; transform-origin: left; background: #7fd8ff; box-shadow: 0 0 8px #7fd8ff; }
#melee .p.r .wpn i { transform-origin: right; }
#melee .wtag { font-size: 10px; letter-spacing: .3em; color: #7fd8ff; opacity: .7; height: 12px; }
#melee .wtag.off { color: #ff3b52; opacity: 1; animation: wblink .4s steps(2) infinite; }
#melee .wtag.drain { color: #ffb347; opacity: 1; }
@keyframes wblink { 50% { opacity: .25 } }
#melee .vs { font-size: 22px; letter-spacing: .2em; color: #ffd84a; text-shadow: 0 0 12px rgba(255,216,74,.6); }
#melee .big { position: absolute; left: 0; right: 0; top: 38%; text-align: center; font-size: clamp(40px, 9vw, 110px); font-weight: 800; letter-spacing: .12em;
  color: #fff; text-shadow: 0 0 30px rgba(255,216,74,.8), 0 4px 0 #000; opacity: 0; transform: scale(1.6); transition: opacity .2s, transform .35s cubic-bezier(.2,1.6,.4,1); }
#melee .big.on { opacity: 1; transform: scale(1); }
#melee .help { position: absolute; bottom: 14px; left: 50%; transform: translateX(-50%); font-size: 12px; letter-spacing: .22em; opacity: .55; white-space: nowrap; }
#melee .ability { position: absolute; bottom: 40px; left: 50%; transform: translateX(-50%); width: 240px; font-size: 11px; letter-spacing: .3em; text-align: center; color: #b77bff; display: none; }
#melee .ability.on { display: block; }
#melee .ability .ln { margin-top: 5px; height: 2px; background: rgba(183,123,255,.2); }
#melee .ability .ln i { display: block; height: 100%; background: #b77bff; box-shadow: 0 0 8px #b77bff; }
#melee .results { position: absolute; inset: 0; display: none; place-items: center; background: radial-gradient(ellipse at center, rgba(4,8,14,.55), rgba(4,8,14,.88)); pointer-events: auto; }
#melee .results.on { display: grid; }
#melee .results .box { text-align: center; }
#melee .results h2 { margin: 0 0 6px; font-size: clamp(30px, 6vw, 64px); letter-spacing: .15em; font-family: "Helvetica Neue", "Inter", "Segoe UI", Arial, sans-serif; font-weight: 800; }
#melee .results p { margin: 0 0 26px; letter-spacing: .3em; font-size: 12px; opacity: .7; }
#melee .results button { display: block; width: 280px; margin: 10px auto; padding: 13px; font: inherit; font-size: 13px; letter-spacing: .3em; color: #e8f4f8;
  background: rgba(10,20,32,.8); border: 1px solid rgba(95,243,255,.45); cursor: pointer; transition: background .15s, transform .15s; }
#melee .results button:hover, #melee .results button.sel { background: rgba(95,243,255,.18); transform: scale(1.04); }
/* VOID SIGHT */
#voidsight { position: fixed; inset: 0; z-index: 17; pointer-events: none; display: none;
  background: repeating-linear-gradient(0deg, rgba(120,40,200,.09) 0 1px, transparent 1px 4px), radial-gradient(ellipse at center, transparent 45%, rgba(40,0,70,.65));
  animation: vsflick 3s steps(2) infinite; }
#voidsight.on { display: block; }
#voidsight .tag { position: absolute; top: 70px; left: 50%; transform: translateX(-50%); font: 13px "Tektur", ui-monospace, monospace; letter-spacing: .5em; color: #d9b8ff; text-shadow: 0 0 10px #8a3cff; }
@keyframes vsflick { 50% { opacity: .9 } }
`;

export class Melee {
  constructor({ robots, weapons, moon, arenas = {}, cinema, audio, rig, setActive, story, renderer, makeTwin }) {
    Object.assign(this, { robots, weapons, moon, arenas, cinema, audio, rig, setActive, story, renderer, makeTwin });
    this.active = false;
    this.squad = moon.squad;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.el = document.createElement('div'); this.el.id = 'melee';
    this.el.innerHTML = `
      <div class="bars">
        <div class="p l"><div class="name" id="m_n1"></div><div class="bar"><b id="m_g1"></b><i id="m_h1"></i></div><div class="wpn"><i id="m_w1"></i></div><div class="wtag" id="m_wt1"></div></div>
        <div class="vs">VS</div>
        <div class="p r"><div class="name" id="m_n2"></div><div class="bar"><b id="m_g2"></b><i id="m_h2"></i></div><div class="wpn"><i id="m_w2"></i></div><div class="wtag" id="m_wt2"></div></div>
      </div>
      <div class="big" id="m_big"></div>
      <div class="ability" id="m_ab">VOID SIGHT <span id="m_abt">READY · E</span><div class="ln"><i id="m_abl"></i></div></div>
      <div class="help" id="m_help"></div>
      <div class="results" id="m_res"><div class="box"><h2 id="m_win"></h2><p id="m_sub"></p>
        <button data-a="rematch">REMATCH</button><button data-a="select">ROBOT SELECT</button><button data-a="menu">MAIN MENU</button></div></div>
      <div class="results pause" id="m_pause"><div class="box"><h2>PAUSED</h2><p>SUPER MELEE</p>
        <button data-p="resume">RESUME</button><button data-p="select">ROBOT SELECT</button><button data-p="menu">QUIT TO MAIN MENU</button></div></div>`;
    document.body.appendChild(this.el);
    this.vs = document.createElement('div'); this.vs.id = 'voidsight'; this.vs.innerHTML = '<div class="tag">VOID SIGHT</div>'; document.body.appendChild(this.vs);
    this.$ = (id) => this.el.querySelector('#' + id);
    this.el.querySelectorAll('#m_res button').forEach((b) => b.addEventListener('click', () => this.choose(b.dataset.a)));
    this.el.querySelectorAll('#m_pause button').forEach((b) => b.addEventListener('click', () => this.pauseChoose(b.dataset.p)));
    addEventListener('keydown', (e) => {
      if (!this.active || e.repeat) return;
      // the pause menu (Esc): W/S or arrows to pick, Enter / Space to go, Esc to resume
      if (this.paused) {
        const bs = [...this.el.querySelectorAll('#m_pause button')];
        let i = bs.findIndex((b) => b.classList.contains('sel'));
        if (e.code === 'Escape') { this.pauseChoose('resume'); return; }
        if (e.code === 'ArrowDown' || e.code === 'KeyS') i = (i + 1) % bs.length;
        else if (e.code === 'ArrowUp' || e.code === 'KeyW') i = (i + bs.length - 1) % bs.length;
        else if ((e.code === 'Enter' || e.code === 'Space') && i >= 0) { this.pauseChoose(bs[i].dataset.p); return; }
        else return;
        bs.forEach((b, j) => b.classList.toggle('sel', j === i));
        return;
      }
      if (this.$('m_res').classList.contains('on')) {
        const bs = [...this.el.querySelectorAll('#m_res button')];
        let i = bs.findIndex((b) => b.classList.contains('sel'));
        if (e.code === 'ArrowDown' || e.code === 'KeyS') i = (i + 1) % bs.length;
        else if (e.code === 'ArrowUp' || e.code === 'KeyW') i = (i + bs.length - 1) % bs.length;
        else if ((e.code === 'Enter' || e.code === 'Space') && i >= 0) { this.choose(bs[i].dataset.a); return; }
        else return;
        bs.forEach((b, j) => b.classList.toggle('sel', j === i));
        return;
      }
      if (e.code === 'Escape') { this.pause(true); return; }
      if (this.watch) {                                     // your camera: C director / free, WASD flies it, 1 / 2 follow a fighter
        const free = () => { if (this.camMode === 'free') return; this._fly = null; this.camMode = 'free'; };   // (main.js starts it at the map's centre)
        if (e.code === 'KeyC') { if (this.camMode === 'director') free(); else this.camMode = 'director'; this.camTag(); }
        if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'].includes(e.code) && this.camMode !== 'free') { free(); this.camTag(); }
        if (e.code === 'KeyR' && this.camMode === 'free') { this._fly = null; this.camTag(); }   // back to the spawn point over the middle
        if (e.code === 'Digit1' || e.code === 'Digit2') { this.camMode = e.code === 'Digit1' ? 'follow1' : 'follow2'; this.camTag(); }
      }
      if (e.code === 'Tab' && !this.watch && this.live && !this.over) {   // Tab: drive the next teammate standing
        e.preventDefault();
        const team = [this.p1, ...(this.allies?.[1] || [])].filter((f) => f && !f.dead).sort((a, b) => (a._slotI ?? 0) - (b._slotI ?? 0));
        if (team.length > 1) {
          const i = team.indexOf(this.p1), next = team[(i + 1) % team.length];
          this.takeOver(1, next, this.p1);
          try { this.audio?.blip?.(660, 0.05); } catch { /* */ }
        }
        return;
      }
      if (e.code === 'KeyB') {                              // tap: back onto the floor; hold 1.2 s: reset the battle
        if (!this._bTimer) {
          const big = this.$('m_big');
          this._bTimer = setTimeout(() => {
            this._bTimer = null;
            big.classList.remove('on'); big.textContent = 'RESET'; void big.offsetWidth; big.classList.add('on');
            try { this.audio?.blip?.(440, 0.08); setTimeout(() => this.audio?.blip?.(220, 0.1), 120); } catch { /* */ }
            this.$('m_res').classList.remove('on'); this.round();
          }, 1200);
          this._bTick = setTimeout(() => { if (this._bTimer) { big.textContent = 'HOLD B · RESET'; big.classList.remove('on'); void big.offsetWidth; big.classList.add('on'); } }, 350);
        }
        return;
      }
      const P = this.pilot;
      if (P && this.live && !P.dead && P.type.id === 'attaxor') {
        // Attaxor: E flips the head open (mortar); F fires a shell when it's open, else grinds; R whirls;
        // X three times arms the self-destruct
        if (e.code === 'KeyE') { this.squad.mortarOpen(P, !P.mortar); try { this.audio?.hydraulic?.(P.mortar ? 'up' : 'land', 0.5); } catch { /* */ } }
        if (e.code === 'KeyF') {
          if (P.mortar) { this.weapons.acquire(P); this.weapons.lockHold = 1.2; this.squad.fireMortar(P, this.weapons.lock ? this.weapons.lockPoint() : this.weapons.aimPoint(P)); }
          else { P.grindHeld = true; P.fireHeld = true; this.squad.sawAttack(P, 'grind'); }
        }
        if (e.code === 'KeyR') this.squad.sawAttack(P, 'whirl');
        if (e.code === 'KeyX') { const n = this.squad.selfDestruct(P); if (n) this.$('m_abt').textContent = n >= 3 ? 'ARMED' : `SELF-DESTRUCT ${n}/3 · X`; }
      } else if (P && this.live && !P.dead && P.human) {
        // REDCOAT: hold F for full auto (snaps to aim, the bolts go where the lock / reticle is)
        if (e.code === 'KeyF') {
          this.weapons.acquire(P); this.weapons.lockHold = 1e9;
          P.fireHeld = true;
          P.aimFn = () => (this.weapons.lock ? this.weapons.lockPoint() : this.weapons.aimPoint(P));
        }
        if (e.code === 'KeyC') P.crouch = !P.crouch;      // crouch (toggle)
      } else if (P && this.live && !P.dead && P.type.id === 'dicer') {
        // Dicer: hold F to grind, R to whirl (that's all a mower has)
        if (e.code === 'KeyF') { P.grindHeld = true; P.fireHeld = true; this.squad.sawAttack(P, 'grind'); }
        if (e.code === 'KeyR') this.squad.sawAttack(P, 'whirl');
      } else if (P && this.live && !P.dead && P.type.weapon === 'eyes') {
        // Zerot: F = the eye lasers (lock-on, and they stay on the target like the robots' lasers)
        if (e.code === 'KeyF') {
          this.weapons.acquire(P); this.weapons.lockHold = 1e9;
          P.fireHeld = true;
          this.squad.startLaser(P, () => (this.weapons.lock ? this.weapons.lockPoint() : this.weapons.aimPoint(P)), 'hold');
        }
        // C = a swing of the sword
        if (e.code === 'KeyC') this.squad.swordSlash(P);
        // R = throw the claw; R again blows it up wherever it is
        if (e.code === 'KeyR') {
          if (P.drone) this.squad.detonate(P);
          else this.squad.launchClaw(P, (d) => this.steerDrone(d));
        }
      } else if (P && this.live && !P.dead) {
        if (e.code === 'KeyF') {
          // lock-on like the robots (the reticle sits on the target, the camera orbits freely, he faces it)...
          this.weapons.acquire(P); this.weapons.lockHold = 1e9;
          P.fireHeld = true; P._lasAim = null; P._lasT = performance.now();
          // ...but the laser is his own: it sweeps toward the lock and lags behind a moving target (no homing)
          this.squad.startLaser(P, () => {
            const want = this.weapons.lock ? this.weapons.lockPoint() : this.weapons.aimPoint(P);
            if (!want) return P._lasAim;
            const now = performance.now(), dt = Math.min(0.1, (now - P._lasT) / 1000); P._lasT = now;
            if (!P._lasAim || !this.weapons.lock) P._lasAim = want.clone();
            else P._lasAim.lerp(want, 1 - Math.exp(-1.6 * dt));
            return P._lasAim.clone();
          }, 'hold');
        }
        if (e.code === 'KeyE') this.sight(true);
        if (e.code === 'KeyR' && (P.rocketCd || 0) <= 0) {
          P.rocketCd = KROBARR_ROCKET_CD;
          this.squad.rocket(P, () => (this.weapons.lock ? this.weapons.lockPoint() : this.weapons.aimPoint(P)));
        }
      }
    });
    addEventListener('keyup', (e) => {
      if (e.code === 'KeyF' && this.pilot) { this.pilot.fireHeld = false; this.pilot.grindHeld = false; this.weapons.lockHold = 0; }
      if (e.code === 'KeyB' && this._bTimer) {             // a tap: unstick
        clearTimeout(this._bTimer); clearTimeout(this._bTick); this._bTimer = null;
        const big = this.$('m_big'); if (big.textContent === 'HOLD B · RESET') big.classList.remove('on');
        if (this.active && !this.watch) this.unstick();
      }
    });
    // weapon hooks: in a melee, hits cost hull
    // in a melee every hit counts, whoever fires at whoever (true = handled: no campaign rules)
    weapons.onRobotLaser = (shooter, target, dt) => {
      if (!this.active) return false;
      const x = shooter && !shooter.infected ? (SHOOTER_LASER_X[shooter.char?.id] ?? 1) : 1;
      this.damage(target, (LASER_DPS[target.char.id] ?? 18) * x * dt);
      return true;
    };
    weapons.onAnyRocket = (shooter, target) => {
      if (!this.active || shooter === target) return false;
      this.damage(target, ROCKET_DMG[target.char.id] ?? 20);
      target.heatExt = Math.max(target.heatExt || 0, 0.6);
      return true;
    };
    this.defaultBeamHit = this.squad.onBeamHit;
  }

  isPawn(f) { return !!f?.isEnemy; }
  /** where we fight: the warzone (Tokay's Towers) when it's loaded, else the moon */
  get field() { return this.wz || this.moon; }

  /** cfg: { p1, p2: 'xeno'|'samur'|'krobarr', cpu: 'cpu'|'dummy' } */
  async start(cfg) {
    // black at once: nothing of the campaign area shows while the fight gets ready (lifted in the arena, below)
    this.cinema?.fade?.(true, 0);
    if (this.gpuWarm) await this.gpuWarm;                 // (the shaders compiling behind the menu, if still going)
    if (this.extras) await this.extras;                   // (the background loads, if they're still going)
    this.cfg = cfg;
    this.watch = !!cfg.watch;                            // CPU vs CPU: you watch
    this._wc = null;
    this.camMode = 'director';                           // watching: 'director' | 'free' (WASD flies) | 'follow1' / 'follow2'
    this._freeFocus = new THREE.Vector3();
    this.rig.maxDist = this.watch ? 160 : 15;
    if (this.watch && !this._wheelHook) { this._wheelHook = true; this.renderer?.domElement.addEventListener('wheel', () => { if (this.watch && this._wc) this._wc.manual = 4; }); }
    if (Object.values(cfg).includes('marine') && this.audio && !this.audio._blastBufs) try { this.audio._renderBlasts(); } catch { /* */ }   // (the rifle's sound, ready before the first shot)
    this.active = true; this.el.classList.add('on'); this.$('m_res').classList.remove('on');
    // which robot plays each slot (P2 gets a twin when both picked the same robot)
    // the teams (up to four each; the first of each leads): one robot instance for every robot slot
    this.teamIds = cfg.teams || { 1: [cfg.p1], 2: [cfg.p2] };
    const used = new Set();
    const robotFor = async (id) => {
      if (INFECTED_ROBOTS[id]) { for (let k = 1; k < 9; k++) { const t = await this.infectedTwin(id, k); if (!used.has(t)) { used.add(t); return t; } } }
      const orig = this.robots.find((o) => o.char.id === id && !o.isTwin && !o.infected);
      if (orig && !used.has(orig)) { used.add(orig); return orig; }
      for (let k = 1; k < 9; k++) { const t = await this.twin(id, k); if (!used.has(t)) { used.add(t); return t; } }
      return null;
    };
    this.teamBots = { 1: [], 2: [] };
    for (const slot of [1, 2]) for (const id of this.teamIds[slot]) this.teamBots[slot].push(PAWNS.includes(id) ? null : await robotFor(id));
    this.slotBot = { 1: this.teamBots[1][0], 2: this.teamBots[2][0] };
    this.inMatch = [...used];
    this.spare = this.robots.filter((r) => !this.inMatch.includes(r));
    this.weapons.onAnyRocket ||= (shooter, target) => {
      if (!this.active || shooter === target) return false;
      this.damage(target, ROCKET_DMG[target.char.id] ?? 20); target.heatExt = Math.max(target.heatExt || 0, 0.6); return true;
    };
    // Krobarr's beams count in the melee
    this.squad.onBeamHit = (t, dmg, src) => {
      if (!this.live) return;
      if (src?.type?.weapon === 'eyes') this.damage(t, (LASER_DPS[t.char.id] ?? 18) * (dmg / 12) * ZEROT_EYES_X);   // each eye = a robot laser: both = twice Xeno's / Samur's
      else this.damage(t, dmg * (XBEAM[t.char.id] ?? 1));
    };
    this.squad.onSawHit = (t, kind) => { if (this.live) this.damage(t, SAW_DMG[kind]?.[t.char.id] ?? 5); };
    this.squad.onMortarHit = (t, k) => { if (this.live) this.damage(t, (MORTAR_DMG[t.char.id] ?? 14) * k); };
    // the self-destruct: the blast first (it can take the other one down too: a double K.O.), then him
    this.squad.onBomb = (t, k) => { if (!this.live) return; const dmg = (BOMB_DMG[t.char.id] ?? 70) * k; if (!t.ally && (t.mhp ?? 100) - dmg <= 0) this._bothDown = t; else this.damage(t, dmg); };   // (teammates caught in it: just damage)
    this.squad.onSelfDestruct = (v) => { if (!this.live) return; const other = this._bothDown; this._bothDown = null; this.ko(v, other); };
    this.squad.onSwordHit = (t) => { if (this.live) this.damage(t, SWORD_DMG[t.char.id] ?? 18); };
    this.squad.onBoltHit = (t) => { if (this.live) { this.damage(t, BOLT_DMG[t.infected || t.char.id] ?? 3.5); t.hurt = 0.15; t.heatExt = Math.max(t.heatExt || 0, 0.35); } };
    this.squad.onClawHit = (t, k) => { if (this.live) { this.damage(t, (CLAW_DMG[t.char.id] ?? 36) * k); if (t.vitals?.s) t.heatExt = 1; } };
    // the chosen arena (or any that loaded); the moon if none did
    const A = this.arenas;
    this.wz = A[cfg.map]?.ready ? A[cfg.map] : Object.values(A).find((a) => a.ready) || null;
    for (const a of Object.values(A)) if (a !== this.wz && a.active) a.leave();
    if (this.wz) {
      // falling off the platforms: back onto a spawn, and it costs you
      this.wz.onFall = (f) => { if (this.live) this.damage(f, 20); try { this.audio?.blip?.(220, 0.1); } catch { /* */ } };
      this.wz.onLaunch = () => { try { this.audio?.whoosh?.(); } catch { /* */ } };
      this.wz.onTeleport = () => { try { this.audio?.zap?.(); } catch { /* */ } };
    }
    if (this.wz) {
      const wz = this.wz, story = this.story;
      await this.cinema?.flash?.(0.3, true);
      if (story && !story.samurFree && story.samur) { story.samurPod.doorTarget = 1; story.samurPod.doorOpen = 1; story.releaseSamur(); }
      for (const r of this.inMatch) { r.collider = wz.collider; r.walkState = { vz: 0 }; r.vel.set(0, 0, 0); r.onMoon = true; r.inLevel = true; }
      this.weapons.collider = wz.collider;
      this.squad.getCollider = () => wz.collider; this.squad.bounds = (p) => wz.collider.clampArena(p);
      this.weapons.enemies = () => this.squad.alive;
      wz.enter();
      this.placeComputer();
      if (this.shipTpl && !this.ship) { this.ship = parkShip(this.squad.scene, this.wz, this.shipTpl); if (this.ship) console.log('spaceship parked beside the arena at', this.ship.base.toArray().map((v) => v.toFixed(0)).join(','), ', length', this.ship.len, 'm'); }
      if (this.ship) {
        this.ship.ship.visible = true; updateShip(this.ship, 0);
        // the hull is solid to every line through the level: shots, lasers, rockets, bolts, sight lines, debris
        const col = this.wz.collider, S = this.ship;
        if (!col._shipWrapped) {
          const lt = col.lineTrace.bind(col);
          col.lineTrace = (a, b) => { const tr = lt(a, b), h = rayShip(S, a, b); return h && h.fraction < tr.fraction ? h : tr; };
          col._shipWrapped = true;
        }
      }
      await this.cinema?.flash?.(0.5, false);
    } else await this.moon.arena(true, this.inMatch);
    // the game starts behind a black cover (the campaign intro fades it); lift it for the fight
    this.cinema?.fade?.(false, 0.6); this.cinema?.letterbox?.(false);
    for (const r of this.spare) { r.root.visible = false; r.onMoon = false; r.aiAim = null; r.auto = false; }
    this.round();
  }

  /** start position for a slot: two far-apart deathmatch spawns in the warzone, or either side on the moon */
  startFor(slot) {
    if (this.wz) { const sp = this._spawns || (this._spawns = this.wz.pickSpawns()); return { pos: sp[slot - 1].pos.clone(), toward: sp[2 - slot].pos }; }
    const x = slot === 1 ? -8 : 8, c = this.moon.away.pos.clone().add(new THREE.Vector3(x, 0, 6));
    c.y = this.moon.collider.groundAt(c.x, c.z);
    return { pos: c, toward: c.clone().add(new THREE.Vector3(-x, 0, 0)), x };
  }

  /** the CPU plays like a person at a keyboard: it makes a decision every ~0.3-0.9 s and holds those keys
   *  (approach / back off / strafe / stand, walking or running), its aim trails you and is a bit off
   *  (re-judged every so often), it needs a moment to react when you come into view, and it fires in
   *  uneven bursts with pauses. Beatable, not a bot. */
  cpuBrain(cpu, me, dt) {
    const B = cpu._brain ||= { next: 0, dir: new THREE.Vector3(), run: false, seen: 0, aim: null, err: new THREE.Vector3(), errT: 0, burst: 0, rest: 1.2, rocket: 3 };
    B.next -= dt; B.errT -= dt;
    const to = me.pos.clone().sub(cpu.pos); to.y = 0;
    const d = to.length() || 1; to.divideScalar(d);
    const side = new THREE.Vector3(-to.z, 0, to.x);
    const F = !!cpu.freak;
    // a freak breaks sideways the moment you shoot at it
    const shooting = (me.firePower || 0) > 0 || me.las || (me.fireHeld && me.isEnemy) || (me.burstT || 0) > 0;
    if (F && shooting && B.next > 0.15 && !B.dodging) { B.next = 0; B.dodging = true; }
    if (!shooting) B.dodging = false;
    if (B.next <= 0) {                                   // a new "key press"
      B.next = F ? 0.2 + Math.random() * 0.3 : 0.3 + Math.random() * 0.6;
      const r = F && Math.random() < 0.15 ? 0.3 : Math.random();       // (a freak never just stands there)
      if (d > 16) { B.dir.copy(to).addScaledVector(side, (Math.random() - 0.5) * 0.8); B.run = Math.random() < 0.65; }
      else if (d < 6) { B.dir.copy(to).multiplyScalar(-1).addScaledVector(side, Math.random() < 0.5 ? 0.7 : -0.7); B.run = Math.random() < 0.3; }
      else if (r < 0.18 && !F) { B.dir.set(0, 0, 0); B.run = false; B.next += 0.4; }        // just stands and shoots
      else if (r < 0.62) { B.dir.copy(side).multiplyScalar(Math.random() < 0.5 ? 1 : -1); B.run = Math.random() < 0.25; }
      else { B.dir.copy(to).addScaledVector(side, (Math.random() - 0.5) * 1.2); B.run = Math.random() < 0.35; }
      if (F && shooting) { B.dir.copy(side).multiplyScalar(Math.random() < 0.5 ? 1 : -1); B.run = true; }   // dodge
      if (B.dir.lengthSq() > 0) B.dir.normalize();
    }
    if (B.dir.lengthSq() > 0) { cpu.ai.mode = 'walk'; cpu.ai.t = 1; cpu.ai.target = cpu.pos.clone().addScaledVector(B.dir, 4); }
    else { cpu.ai.mode = 'idle'; cpu.ai.t = 1; cpu.ai.target = null; }
    cpu.aiRun = B.run;
    // seeing you: a reaction delay before it opens fire
    const chest = me.pos.clone().add(new THREE.Vector3(0, me.char.height * 0.55, 0));
    const eye = cpu.pos.clone().add(new THREE.Vector3(0, cpu.char.height * 0.8, 0));
    B.seeT = (B.seeT || 0) - dt;                       // (sight re-checked ~10 times a second, not every frame)
    if (B.seeT <= 0 || B.clear === undefined) { B.seeT = 0.1; B.clear = this.field.collider.lineTrace(eye, chest).fraction > 0.97; }
    const clear = B.clear;
    B.seen = clear ? B.seen + dt * (F ? 6 : 1) : 0;        // (a freak reacts ~instantly)
    // its aim: a misjudged point near you, followed with a lag (moving targets get missed)
    if (B.errT <= 0) { B.errT = 0.5 + Math.random() * 0.9; if (F) B.err.set(0, 0, 0); else B.err.set((Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 1.6).multiplyScalar(Math.min(1.4, 0.5 + d / 20)); }
    const want = chest.clone().add(B.err);
    if (!B.aim) B.aim = want.clone(); else B.aim.lerp(want, 1 - Math.exp(-(F ? 14 : 2.4) * dt));
    // uneven bursts and pauses
    if (B.burst > 0) { B.burst -= dt; if (B.burst <= 0) B.rest = F ? 0.1 + Math.random() * 0.3 : 0.7 + Math.random() * 1.8; }
    else { B.rest -= dt; if (B.rest <= 0 && B.seen > 0.45) B.burst = F ? 2.5 + Math.random() * 1.5 : 0.8 + Math.random() * 2.2; }
    cpu.aiAim = clear && B.seen > 0.45 && B.burst > 0 && d < 30 ? B.aim.clone() : null;
    if (cpu.char.id === 'samur' && clear && B.seen > 0.8 && d < 28) {
      B.rocket -= dt;
      if (B.rocket <= 0) {
        B.rocket = F ? 1.6 + Math.random() * 1.0 : 3.5 + Math.random() * 4;
        const lead = me.vel ? me.vel.clone().multiplyScalar(F ? Math.min(1.2, d / 22) : Math.random() * 0.6) : new THREE.Vector3();
        this.weapons.aiRocket?.(cpu, me.pos.clone().add(new THREE.Vector3(0, me.char.height * 0.5, 0)).add(lead).add(B.err));
      }
    }
  }

  /** a second copy of a robot for mirror matches (made once, kept) */
  async twin(id, n = 1) {
    this._twins ||= {};
    const key = n === 1 ? id : id + ':' + n;           // (a team can hold several of the same robot)
    let t = this._twins[key];
    if (!t) {
      t = this._twins[key] = this.makeTwin(id);
      for (let i = 0; i < 300 && !t.ready; i++) await new Promise((res) => setTimeout(res, 50));
      // a darker finish so you can tell the two apart
      t.root.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
        for (const m of [o.material].flat()) if (m.color) m.color.multiplyScalar(0.55);
      });
    }
    return t;
  }

  /** an infected robot: a copy of the host repainted in its VOID recolour, with a VOID laser (made once, kept) */
  async infectedTwin(id, n = 1) {
    const I = INFECTED_ROBOTS[id]; this._inf ||= {};
    const key = id + ':' + n;
    let t = this._inf[key];
    if (!t) {
      t = this._inf[key] = this.makeTwin(I.base);
      for (let i = 0; i < 300 && !t.ready; i++) await new Promise((res) => setTimeout(res, 50));
      this._texCache ||= {};
      const load = (url, srgb) => (this._texCache[url + srgb] ||= new THREE.TextureLoader().loadAsync(url).then((tx) => { tx.flipY = false; if (srgb) tx.colorSpace = THREE.SRGBColorSpace; return tx; }));
      const tex = {}; for (const [k, url] of Object.entries(I.tex)) tex[k] = await load(url, k === 'map');
      t.root.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        o.material = [o.material].flat().map((m) => { const c = m.clone(); for (const [k, tx] of Object.entries(tex)) if (c[k]) { tx.channel = c[k].channel; c[k] = tx; } c.needsUpdate = true; return c; });
        if (o.material.length === 1) o.material = o.material[0];
      });
      t.infected = id; t.laserColor = I.laser;
      t.char = { ...t.char, hexVitals: true }; if (t.vitals) t.vitals.hex = true; t.vitalsHost = VOID_HOST[id];   // the host's own heat (sounds, steam, meltdown), read out in VOID hex
      this.paintLaser(t, I.laser);
    }
    return t;
  }
  /** recolour a robot's laser (its rig may already exist) */
  paintLaser(r, c) {
    const rig = this.weapons.rigs?.get(r);
    if (!rig) return;
    rig.color = c; rig.halo?.material.color.set(c); rig.muzzleLight?.color.set(c);
    for (const a of [rig.right, rig.left]) a?.glow?.material.color.set(c);
  }

  /** (re)make a squad-run fighter (Krobarr, Zerot) for a slot */
  spawnPawn(slot, id) {
    const old = this['p' + slot];
    if (old && this.isPawn(old)) this.squad.remove(old);
    const st = this.startFor(slot);
    const v = this.squad.spawn(id, st.pos.clone());
    v.char = { ...v.char, ...PAWN_CHAR[id], height: v.char.height };
    const d = st.toward.clone().sub(st.pos); v.facing = Math.atan2(d.x, d.z);
    v.walkState = { vz: 0 };
    v.hp = 1e9; v.mhp = 100;
    v.onDamage = (amt) => this.damage(v, amt * 0.45);
    v.vitals = new Vitals(slot, PAWN_CHAR[id].tech);
    v.vitalsHost = VOID_HOST[id];
    // same footing as the robots: their top speed (the Void squad's own Krobarr only plods at 2.1 m/s)
    const dc = SAWBOTS.includes(id);
    v.type = { ...v.type, speed: (dc ? 0.55 : 0.62) * (this.robots[0]?._baseMax ?? this.robots[0]?.maxSpeed ?? 4.6), range: dc ? [1.2, 2.2] : v.human ? [9, 17] : [8, 14], fire: dc ? [0.6, 1.4] : v.type.fire };
    if (dc) v.sawKit = true;                           // no rockets in the ring: just the saws
    v.sloppy = true;                                   // aims like a person: reaction lag and misses
    v.ctl = slot === 1 && !this.watch ? 'player' : 'dummy';   // a CPU Krobarr is switched on at "FIGHT!"
    // every CPU is freakishly good: dead-on aim (no human error), fast reactions, relentless fire, tight range,
    // dodges and hops under fire (Zerot / Khann also: fast charge, held beams, the claw round walls)
    if ((slot === 2 && this.cfg.cpu === 'cpu') || this.watch) this.makeFreak(v);
    return v;
  }

  /** REDCOAT never fights alone: three squadmates beam in with him (either side), flank him and fight */
  spawnSquads() {
    this.clearSquads();
    this.allies = { 1: [], 2: [] };
    for (const slot of [1, 2]) {
      const L = this['p' + slot]; if (this.cfg['p' + slot] !== 'marine' || !L) continue;
      L.team = slot;
      const SLOTS = [new THREE.Vector3(-3.2, 0, 0.6), new THREE.Vector3(3.2, 0, 0.6), new THREE.Vector3(0, 0, -3.2)];
      SLOTS.forEach((off, i) => {
        const c = Math.cos(L.facing), sn = Math.sin(L.facing), k = 0.45;       // they start close in, then spread to their slots
        const p = new THREE.Vector3(L.pos.x + (off.x * c + off.z * sn) * k, L.pos.y + 0.3, L.pos.z + (-off.x * sn + off.z * c) * k);
        const col = this.field.collider;
        if (col.boxStuck?.(p)) { const f = col.freeSpot(p); if (f) p.set(f.x, f.y, f.z); else p.copy(L.pos); }   // (never inside a wall)
        const a = this.squad.spawn('marine', p); if (!a) return;
        a.char = { ...a.char, ...MARINE_CHAR, height: 1.85 }; a.facing = L.facing;
        a.ally = slot; a.team = slot; a.leader = L; a.slotOff = off;
        a.onDamage = (amt) => this.damage(a, amt * 0.45);   // (any generic hit on him is scored by the melee too)
        a.walkState = { vz: 0 }; a.hp = 1e9; a.mhp = 100; a.sloppy = true;
        a.type = { ...a.type, speed: 0.62 * (this.robots[0]?._baseMax ?? 4.6), range: [9, 17] };
        a.ctl = 'dummy';                                   // switched on at "FIGHT!"
        this.makeFreak(a); a.type = { ...a.type, speed: 0.62 * (this.robots[0]?._baseMax ?? 4.6), range: [9, 17] };
        a.fireT = 0.6 + i * 0.5;
        this.allies[slot].push(a);
      });
    }
    // who fights whom: everyone goes for the nearest of the other side
    const side = (s) => [this['p' + s], ...(this.allies[s] || [])].filter(Boolean);
    for (const s of [1, 2]) for (const f of side(s)) if (this.isPawn(f)) f.enemies = side(3 - s);
  }
  clearSquads() {
    for (const s of [1, 2]) for (const a of this.allies?.[s] || []) if (this.isPawn(a)) this.squad.remove(a);
    for (const f of this.fallen || []) if (f !== this.p1 && f !== this.p2 && this.isPawn(f)) this.squad.remove(f);
    this.allies = { 1: [], 2: [] }; this.fallen = [];
  }
  /** watching CPU vs CPU: a director. Hover high over both while they hunt each other; when they're locked in
   *  combat, drop down side-on and zoom to frame the pair. Shots blend slowly; dragging / zooming takes the
   *  camera for a few seconds. */
  /** a small flash of which camera you're on */
  camTag() {
    const big = this.$('m_big');
    big.textContent = { director: 'AUTO CAMERA', free: 'FREE CAMERA · CENTRE', follow1: 'FOLLOW P1', follow2: 'FOLLOW P2' }[this.camMode];
    big.classList.remove('on'); void big.offsetWidth; big.classList.add('on');
    clearTimeout(this._camTagT); this._camTagT = setTimeout(() => { if (!this.over) big.classList.remove('on'); }, 900);
  }
  /** the free camera's spawn point: above the middle of the map (the centre of its spawn points) */
  camSpawn() {
    const sp = this.wz?.spawns || [];
    const c = sp.length ? sp.reduce((a, x) => a.add(x.pos), new THREE.Vector3()).divideScalar(sp.length)
      : (this.p1 && this.p2 ? this.p1.pos.clone().lerp(this.p2.pos, 0.5) : new THREE.Vector3());
    return c.add(new THREE.Vector3(0, 14, 0));
  }

  /** the point the watching camera looks at (main.js asks every frame) */
  watchFocus(out) {
    const a = this.p1, b = this.p2;
    if (this.camMode === 'free') return out.copy(this._freeFocus);
    if (this.camMode === 'follow1' && a) return out.copy(a.pos);
    if (this.camMode === 'follow2' && b) return out.copy(b.pos);
    if (!a || !b) return out.copy((a || b).pos);
    if (a.dead !== b.dead) return out.copy((a.dead ? b : a).pos);
    return out.copy(a.pos).lerp(b.pos, 0.5);
  }
  watchCam(dt) {
    const a = this.p1, b = this.p2, rig = this.rig; if (!a || !b || !rig) return;
    if (this.camMode !== 'director') { this.watchMarks(this.camMode === 'free' ? 1 : 0.5); return; }   // yours: only the markers
    const C = this._wc ||= { mode: 'hover', hold: 0, yaw: rig.yaw, pitch: 1.2, dist: 30, manual: 0, spin: 0 };
    if (rig.dragging) C.manual = 4;
    if (C.manual > 0) { C.manual -= dt; C.yaw = rig.tYaw; C.pitch = rig.tPitch; C.dist = rig.tDist; return; }
    const sep = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
    const busy = (f) => f && !f.dead && ((f.firePower || 0) > 0 || f.las || f.aiAim || (f.burstT || 0) > 0 || (f.slashT || 0) > 0 || (f.sawT || 0) > 0 || f.drone || (f.throwT || 0) > 0);
    const engaged = !a.dead && !b.dead && (sep < 9 || (sep < 22 && (busy(a) || busy(b))));
    C.hold = engaged ? 2.5 : Math.max(0, C.hold - dt);
    C.mode = C.hold > 0 || a.dead || b.dead ? 'combat' : 'hover';
    // both shots look across the line between them, so the pair sits left and right in the frame (whichever
    // side the camera is already on); the distance is worked out from the real screen width so both fit
    const lx = b.pos.x - a.pos.x, lz = b.pos.z - a.pos.z, l = Math.hypot(lx, lz) || 1;
    const y1 = Math.atan2(-lz / l, lx / l), y2 = y1 + Math.PI;
    const near = (y) => Math.abs(Math.atan2(Math.sin(y - C.yaw), Math.cos(y - C.yaw)));
    const yaw = near(y1) < near(y2) ? y1 : y2;
    const cam = rig.camera, tanH = Math.tan(THREE.MathUtils.degToRad(cam?.fov ?? 36) / 2) * (cam?.aspect ?? 1.78);
    let pitch, dist;
    if (C.mode === 'combat') { pitch = 0.3; dist = Math.min(30, Math.max(7, (sep * 0.62 + 2.2) / tanH)); }
    else { pitch = 0.95; dist = Math.min(150, Math.max(16, (sep * 0.62 + 5) / tanH)); }   // (sideways reach at the focus = dist x tanH, whatever the pitch)
    if (a.dead || b.dead) { pitch = 0.22; dist = 6.5; }                  // the K.O.: in close on the one standing
    this.watchMarks(C.mode === 'combat' ? 0.25 : 1);
    // blend the shot (slow, like a crane), the angle the short way round
    const k = 1 - Math.exp(-dt * 1.6);
    C.yaw += Math.atan2(Math.sin(yaw - C.yaw), Math.cos(yaw - C.yaw)) * k;
    C.pitch += (pitch - C.pitch) * k; C.dist += (dist - C.dist) * k;
    rig.tYaw = C.yaw; rig.tPitch = C.pitch; rig.tDist = C.dist;
  }

  /** watching: a glowing marker over each fighter in its colour (easy to find from high up) */
  watchMarks(op) {
    const sc = this.squad?.scene; if (!sc) return;
    if (!this._marks) {
      this._marks = [1, 2].map(() => {
        const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.beginPath(); g.moveTo(10, 14); g.lineTo(54, 14); g.lineTo(32, 50); g.closePath(); g.fill();
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true, sizeAttenuation: false, toneMapped: false }));
        sp.scale.setScalar(0.035); sp.renderOrder = 998; sc.add(sp); return sp;
      });
    }
    [this.p1, this.p2].forEach((f, i) => {
      const m = this._marks[i]; if (!f || f.dead) { m.visible = false; return; }
      m.visible = true; m.material.color.set(COLORS[this.idOf(i + 1)] || '#fff'); m.material.opacity = op;
      m.position.set(f.pos.x, f.pos.y + (f.char?.height || 2) + 0.7 + Math.sin(performance.now() / 250) * 0.08, f.pos.z);
    });
  }

  /** B: glitch you out of wherever you're caught, back onto the floor you're on (or the last you stood on) */
  unstick(who = null) {
    const f = who || this.pilot || this.p1; if (!f || f.dead) return;
    const col = this.field.collider;
    let p = f.pos.clone();
    if (col.boxStuck?.(p)) { const fr = col.freeSpot(p); if (fr) p.set(fr.x, fr.y, fr.z); }
    // the floor under you
    let land = null;
    if (col.lineTrace) {
      const a = p.clone().add(new THREE.Vector3(0, 0.6, 0)), b = p.clone().add(new THREE.Vector3(0, -40, 0));
      const tr = col.lineTrace(a, b);
      if (tr.fraction < 1 && !tr.startsolid) land = a.lerp(b, tr.fraction).add(new THREE.Vector3(0, 0.05, 0));
    } else if (col.groundAt) land = new THREE.Vector3(p.x, col.groundAt(p.x, p.z), p.z);
    if (!land || (this.wz?.fallY !== undefined && land.y < this.wz.fallY + 2)) land = f._lastGround?.clone() || null;   // over the void: the last floor
    if (!land) { const st = this.startFor(f === this.p2 ? 2 : 1); land = st.pos.clone(); }
    if (col.boxStuck?.(land)) { const fr = col.freeSpot(land); if (fr) land.set(fr.x, fr.y, fr.z); }
    f.pos.copy(land); f.vel?.set(0, 0, 0); f.walkState = { vz: 0 }; f.onGround = true;
    if (f.root) f.root.position.copy(f.pos);
    if (!who) try { this.audio?.zap?.(); } catch { /* */ }
  }
  /** a pawn that wants to move but hasn't for a second (wedged in a wall, on a ledge lip, after a launch) is put
   *  back on its floor -- what B does, without needing B (robots free themselves already) */
  watchdog(dt) {
    for (const f of [this.p1, this.p2, ...(this.allies?.[1] || []), ...(this.allies?.[2] || [])]) {
      if (!f || f.dead || !this.isPawn(f) || f.walkState?.flight) continue;
      const W = f._wd ||= { p: f.pos.clone(), t: 0 };
      const wants = f === this.pilot ? !!f._want : (f.vel?.lengthSq() || 0) > 0.25;
      if (wants && f.pos.distanceToSquared(W.p) < 0.0025) {
        W.t += dt;
        if (W.t > 1.0) { this.unstick(f); W.t = 0; }
      } else { W.t = 0; W.p.copy(f.pos); }
    }
  }

  /** the Redcoat in slot `slot` is down: the nearest squadmate standing becomes that slot's fighter (you, or
   *  the CPU). false if there's nobody left to take over */
  promote(r) {
    const slot = r === this.p1 ? 1 : r === this.p2 ? 2 : 0;
    if (!slot) return false;
    const next = (this.allies?.[slot] || []).filter((a) => !a.dead).sort((a, b) => a.pos.distanceTo(r.pos) - b.pos.distanceTo(r.pos))[0];
    if (!next) return false;
    r.mhp = 0; r.dead = true; r.fireHeld = false; r.crouch = false; r.aiAim = null; r.las = null;
    if (r.human) this.squad.humanDown(r); else { this.weapons.shatter(r); if (this.isPawn(r)) r.root.visible = false; }
    (this.fallen ||= []).push(r);
    this.takeOver(slot, next);
    try { this.audio?.blip?.(330, 0.12); setTimeout(() => this.audio?.blip?.(495, 0.1), 140); } catch { /* */ }
    const big = this.$('m_big'); big.textContent = slot === 1 && !this.watch ? 'NEXT UNIT' : 'UNIT DOWN'; big.classList.remove('on'); void big.offsetWidth; big.classList.add('on');
    clearTimeout(this._bigT); this._bigT = setTimeout(() => { if (!this.over) big.classList.remove('on'); }, 1100);
    return true;
  }

  /** turn a CPU pawn into a freak (see spawnPawn) */
  makeFreak(v) {
    v.freak = true; v.sloppy = false;
    const T = v.type;
    v.type = T.weapon === 'eyes' ? { ...T, fire: [0.25, 0.6], range: [6, 12] }
      : v.human ? { ...T, fire: [0.25, 0.7], range: [8, 15] }
      : v.sawKit ? { ...T, fire: [0.3, 0.7] }
      : { ...T, fire: [1.1, 2.0], range: [9, 15] };
  }

  /** the supercomputer, on the floor in the middle of the arena (main.js loads the model behind the boot screen) */
  placeComputer() {
    this.computer?.dispose(); this.computer = null;
    const tpl = this.computerTpl, wz = this.wz; if (!tpl || !wz) return;
    const col = wz.collider, sp = wz.spawns || [];
    const floorAt = (p) => { const a = new THREE.Vector3(p.x, p.y + 1.5, p.z), b = new THREE.Vector3(p.x, p.y - 80, p.z), tr = col.lineTrace(a, b); return tr.fraction < 1 && !tr.startsolid ? a.lerp(b, tr.fraction).y : null; };
    const c = sp.reduce((a, x) => a.add(x.pos), new THREE.Vector3()).divideScalar(Math.max(1, sp.length));
    // the middle, if there's floor there; else the floor nearest the middle (searching outwards)
    let at = null;
    for (let r = 0; r <= 24 && !at; r += 2) for (let i = 0; i < (r ? 12 : 1) && !at; i++) {
      const p = c.clone().add(new THREE.Vector3(Math.cos(i / 12 * Math.PI * 2) * r, 12, Math.sin(i / 12 * Math.PI * 2) * r));
      const y = floorAt(p); if (y !== null && y > c.y - 14) { at = new THREE.Vector3(p.x, y, p.z); if (col.boxStuck?.(at.clone().setY(y + 0.1))) at = null; }
    }
    if (!at) return;
    const P = this.computer = new ComputerProp(this.squad.scene, tpl, at, 0, floorAt);
    this.squad.list.push(P.entity);
    P.onExplode = (core, R, dmg) => {
      try { this.audio?.boom?.(); } catch { /* */ }
      for (const f of [this.p1, this.p2, ...(this.allies?.[1] || []), ...(this.allies?.[2] || [])]) {
        if (!f || f.dead) continue;
        const d = f.pos.distanceTo(core); if (d < R) { this.damage(f, dmg * (1 - d / R)); f.heatExt = Math.max(f.heatExt || 0, 1); }
      }
    };
  }

  /** a CPU robot's target: the nearest of your side (you or a squadmate), re-judged every couple of seconds */
  cpuTarget(cpu) {
    const other = cpu.team ? 3 - cpu.team : cpu === this.p1 ? 2 : 1;
    const foes = [this['p' + other], ...(this.allies?.[other] || [])].filter((f) => f && !f.dead);
    cpu._ct = (cpu._ct || 0) - 1 / 60;
    if (!cpu._cpuT || cpu._cpuT.dead || cpu._ct <= 0) { cpu._ct = 2; cpu._cpuT = foes.sort((a, b) => a.pos.distanceTo(cpu.pos) - b.pos.distanceTo(cpu.pos))[0] || this['p' + other]; }
    return cpu._cpuT;
  }

  round() {
    this._spawns = null;
    for (const slot of [1, 2]) {
      const id = this.cfg['p' + slot];
      if (PAWNS.includes(id)) { const v = this['p' + slot] = this.spawnPawn(slot, id); v._id = id; v.team = slot; v._slotI = 0; continue; }
      const r = this.slotBot[slot];
      this['p' + slot] = r; r._id = id; r.team = slot; r._slotI = 0; r.ally = undefined;
      r.dead = false; r.root.visible = true; r.meltSink = 0; r.sink = 0;
      r.mhp = 100; r.hp = 100;
      r.vitals?.reset(); if (r.vitals) { r.vitals.melted = false; r.vitals.s.charge = 100; }
      const st = this.startFor(slot);
      if (this.wz) this.wz.placeAt(r, { pos: st.pos }, st.toward);
      else this.moon.place(r, st.x, 0, st.x < 0 ? Math.PI / 2 : -Math.PI / 2);
      r.aiAim = null; r.aiRocketAim = null; r.heatExt = 0;
      r.auto = (slot === 2 && this.cfg.cpu === 'cpu') || this.watch;
      r.ai = { mode: 'idle', t: 1, target: null };
      r._baseMax ??= r.maxSpeed;
      r.maxSpeed = r._baseMax;                                 // the CPU gets exactly your top speed (walks, runs when it decides to)
      r.aiRun = false; r._brain = null; r.freak = r.auto;   // (every CPU is a freak)
    }
    for (const f of [this.p1, this.p2]) if (f) { f.wpn = 100; f.wpnOffline = false; f.wpnScale = 1; }
    if (this.cfg.teams) this.spawnTeams(); else this.spawnSquads();
    if (this.computer?.entity.dead) this.computer.restore();   // (a fresh round: it's whole again)
    // a Krobarr CPU needs to know who to fight
    if (this.isPawn(this.p2)) this.p2.enemy = this.p1;
    if (this.isPawn(this.p1)) this.p1.enemy = this.p2;
    this.drive1();
    this.sightT = 0; this.sightCool = 0; this.sight(false);
    this.weapons.trigger = false; this.weapons.lock = null;
    this.rig.tYaw = this.rig.yaw = -Math.PI / 2 + 0.35; this.rig.tPitch = this.rig.pitch = 0.32; this.rig.tDist = this.rig.dist = this.pilot ? 7.5 : 6.5;
    this.hud();
    this.live = false; this.over = false;
    this.countdown();
  }

  /** the id of the unit now leading a side */
  idOf(slot) { return this['p' + slot]?._id || this.cfg['p' + slot]; }
  /** who you drive (team 1's leader): a robot, or a pawn (then the camera and HUD follow it; a spare robot stays
   *  parked); and the names, colours and help that go with it */
  drive1() {
    const id1 = this.idOf(1), id2 = this.idOf(2);
    this.pilot = this.isPawn(this.p1) && !this.watch ? this.p1 : null;
    const spare = this.spare.find((r) => !r.root.visible && !this.inMatch.includes(r)) || this.spare[0] || this.robots[0];
    if (this.watch) this.setActive(spare, this.isPawn(this.p1) ? PAWN_CHAR[id1] : this.p1.char);
    else if (this.pilot) this.setActive(spare, PAWN_CHAR[id1]);
    else this.setActive(this.p1, this.p1.infected ? { ...this.p1.char, ...INFECTED_ROBOTS[this.p1.infected].char } : this.p1.char);
    this.weapons.sightFor = this.pilot ? () => this.pilot : null;
    this.$('m_n1').innerHTML = `<span class="fn">${NAMES[id1]}</span><small>P1 · ${this.watch ? 'CPU' : 'YOU'}</small><small id="m_sq1"></small>`;
    this.$('m_n2').innerHTML = `<small id="m_sq2"></small><small>P2 · ${this.cfg.cpu === 'dummy' ? 'DUMMY' : 'CPU'}</small><span class="fn">${NAMES[id2]}</span>`;
    this.$('m_h1').style.background = COLORS[id1]; this.$('m_h2').style.background = COLORS[id2];
    const zr = id1 === 'zerot' || id1 === 'khann', dc = SAWBOTS.includes(id1), ax = id1 === 'attaxor';
    const mar = id1 === 'marine';
    this.$('m_help').textContent = mar
      ? 'WASD MOVE · SHIFT RUN · SPACE JUMP · HOLD F FULL AUTO (9 ROUNDS A CHARGE) · C CROUCH · DRAG ORBIT · ESC MENU'
      : ax
      ? 'WASD DRIVE · HOLD F GRIND · R WHIRL · E HEAD OPEN (F FIRES MORTAR) · X X X SELF-DESTRUCT · ESC MENU'
      : dc
      ? 'WASD DRIVE · SHIFT FULL THROTTLE · HOLD F GRIND · R WHIRL · DRAG ORBIT · ESC MENU'
      : zr
      ? 'WASD MOVE · SHIFT RUN · SPACE HOP · C SWORD · HOLD F EYE LASERS · R THROW CLAW (WASD STEERS IT · R DETONATES) · DRAG ORBIT · ESC MENU'
      : this.pilot
      ? 'WASD MOVE · SHIFT RUN · SPACE JUMP · HOLD F CROSS-LASERS · R ROCKETS · E VOID SIGHT · DRAG ORBIT · ESC MENU'
      : 'WASD MOVE · SHIFT RUN · HOLD F LASER · R ROCKET (SAMUR) · DRAG ORBIT · C FIRST PERSON · ESC MENU';
    if ((this.allies?.[1] || []).length) this.$('m_help').textContent += ' · TAB SWITCH UNIT';
    this.$('m_help').textContent += ' · B UNSTICK (HOLD B: RESET)';
    if (this.watch) this.$('m_help').textContent = 'WATCHING · C AUTO / FREE CAMERA · FREE: DRAG TO LOOK · W/S FLY WHERE YOU LOOK · A/D SIDESTEP · E/Q UP/DOWN · SHIFT FAST · WHEEL SPEED · R BACK TO CENTRE · 1 / 2 FOLLOW P1 / P2 · HOLD B: RESET · ESC MENU';
    this.$('m_ab').classList.toggle('on', !!this.pilot && !mar && !this.watch);
    this.$('m_ab').firstChild.textContent = ax ? 'MORTAR ' : dc ? 'WHIRL ' : zr ? 'CLAW DRONE ' : 'VOID SIGHT ';
    this.$('m_ab').style.color = ax ? '#ff3b4a' : dc ? '#ffd800' : zr ? '#ff3b4a' : '';
    this.hud();
  }

  /** the rest of each team: beamed in round their leader, every one a CPU (you drive the leader; Tab swaps) */
  spawnTeams() {
    this.clearSquads();
    this.allies = { 1: [], 2: [] };
    const OFF = [new THREE.Vector3(-2.6, 0, -1.4), new THREE.Vector3(2.6, 0, -1.4), new THREE.Vector3(0, 0, -3)];
    const ROBOT_MAX = this.robots[0]?._baseMax ?? this.robots[0]?.maxSpeed ?? 4.6;
    for (const slot of [1, 2]) {
      const L = this['p' + slot], ids = this.teamIds[slot], col = this.field.collider;
      const st = this.startFor(slot);
      for (let i = 1; i < ids.length; i++) {
        const id = ids[i], off = OFF[(i - 1) % OFF.length], c = Math.cos(L.facing), sn = Math.sin(L.facing);
        const p = new THREE.Vector3(L.pos.x + off.x * c + off.z * sn, L.pos.y + 0.3, L.pos.z - off.x * sn + off.z * c);
        if (col.boxStuck?.(p)) { const f = col.freeSpot(p); if (f) p.set(f.x, f.y, f.z); else p.copy(L.pos); }
        let a;
        if (PAWNS.includes(id)) {
          a = this.squad.spawn(id, p); if (!a) continue;
          a.char = { ...a.char, ...PAWN_CHAR[id], height: a.char.height }; a.facing = L.facing;
          a.walkState = { vz: 0 }; a.hp = 1e9; a.sloppy = true;
          const dc = SAWBOTS.includes(id);
          a.type = { ...a.type, speed: (dc ? 0.55 : 0.62) * ROBOT_MAX, range: dc ? [1.2, 2.2] : a.human ? [9, 17] : [8, 14], fire: dc ? [0.6, 1.4] : a.type.fire };
          if (dc) a.sawKit = true;
          this.makeFreak(a);
          a.onDamage = (amt) => this.damage(a, amt * 0.45);
          a.ctl = 'dummy';                                 // switched on at "FIGHT!"
        } else {
          a = this.teamBots[slot][i]; if (!a) continue;
          a.dead = false; a.root.visible = true; a.meltSink = 0; a.sink = 0; a.hp = 100;
          a.vitals?.reset(); if (a.vitals) { a.vitals.melted = false; a.vitals.s.charge = 100; }
          if (this.wz) this.wz.placeAt(a, { pos: p }, st.toward); else { a.pos.copy(p); a.facing = L.facing; }
          a.aiAim = null; a.aiRocketAim = null; a.heatExt = 0; a.ai = { mode: 'idle', t: 1, target: null };
          a._baseMax ??= a.maxSpeed; a.maxSpeed = a._baseMax; a.aiRun = false; a._brain = null;
          a.auto = false; a.freak = true;                  // (a CPU from "FIGHT!")
        }
        a._id = id; a.ally = slot; a.team = slot; a._slotI = i; a.mhp = 100;
        a.wpn = 100; a.wpnOffline = false; a.wpnScale = 1;
        this.allies[slot].push(a);
      }
    }
    const side = (s) => [this['p' + s], ...(this.allies[s] || [])].filter(Boolean);
    for (const s of [1, 2]) for (const f of side(s)) if (this.isPawn(f)) f.enemies = side(3 - s);
  }

  /** control of a side passes to `next` (a teammate): Tab, or the one you were driving went down (`old` then
   *  stays a CPU teammate if it's still standing) */
  takeOver(slot, next, old = null) {
    this.allies[slot] = (this.allies[slot] || []).filter((a) => a !== next);
    if (old && !old.dead) {
      old.ally = slot; this.allies[slot].push(old); old.fireHeld = false; old.grindHeld = false;
      if (this.isPawn(old)) { old.ctl = this.live ? undefined : 'dummy'; this.makeFreak(old); old.type = { ...old.type, speed: 0.62 * (this.robots[0]?._baseMax ?? 4.6) }; }
      else { old.auto = this.live; old.freak = true; old._brain = null; old.aiAim = null; }
    }
    next.ally = undefined; next.leader = null; next.burstT = 0; next.fireHeld = false;
    const player = slot === 1 && !this.watch, cpu = !player && (slot === 1 || this.cfg.cpu === 'cpu');
    if (this.isPawn(next)) {
      next.vitals ||= new Vitals(slot, PAWN_CHAR[next._id]?.tech);
      next.ctl = player ? 'player' : cpu && this.live ? undefined : 'dummy';
      if (player) next.freak = false;
    } else { next.auto = !player && cpu && this.live; next.freak = next.auto; next._brain = null; }
    this['p' + slot] = next;
    for (const a of this.allies[slot]) if (a.leader) a.leader = next;
    const side = (s) => [this['p' + s], ...(this.allies[s] || [])].filter(Boolean);
    for (const s of [1, 2]) for (const f of side(s)) if (this.isPawn(f)) f.enemies = side(3 - s);
    if (slot === 1) { this.weapons.lock = null; this.weapons.trigger = false; this.drive1(); }
    else this.$('m_n2').querySelector('.fn').textContent = NAMES[next._id];
    this.hud();
  }

  async countdown() {
    const big = this.$('m_big');
    for (const t of ['3', '2', '1', 'FIGHT!']) {
      big.textContent = t; big.classList.remove('on'); void big.offsetWidth; big.classList.add('on');
      try { this.audio?.blip?.(t === 'FIGHT!' ? 1320 : 660, 0.12); } catch { /* ignore */ }
      await new Promise((r) => setTimeout(r, t === 'FIGHT!' ? 700 : 750));
      if (!this.active) return;
    }
    big.classList.remove('on');
    this.live = true;
    if (this.isPawn(this.p2) && this.cfg.cpu === 'cpu') this.p2.ctl = undefined;   // the Void squad's AI takes him
    if (this.watch && this.isPawn(this.p1)) this.p1.ctl = undefined;
    for (const s of [1, 2]) for (const a of this.allies?.[s] || []) if (s === 1 || this.cfg.cpu === 'cpu') { if (this.isPawn(a)) a.ctl = undefined; else { a.auto = true; a.freak = true; } }   // teammates join in
  }

  damage(r, amt) {
    if (!Number.isFinite(amt)) return;                    // (a bad number must never stick: NaN health = unkillable)
    if (r?.prop) { if (this.live || this.watch) r.damage(amt); return; }   // the supercomputer
    if (r?.human) amt *= REDCOAT_FRAGILE;                 // a person: everything hurts more
    if (r?.ally && !r.dead && this.live) {               // a squadmate: down, but the fight goes on
      r.mhp = Math.max(0, r.mhp - amt); r.hurt = 0.15;
      if (r.mhp <= 0) {
        r.dead = true; r.aiAim = null; r.las = null; r.auto = false;
        if (r.human) this.squad.humanDown(r); else { this.weapons.shatter(r); if (this.isPawn(r)) r.root.visible = false; }
        try { this.audio?.blip?.(200, 0.1); } catch { /* */ }
      }
      return;
    }
    if (!r || r.dead || !this.live || (r !== this.p1 && r !== this.p2)) return;
    r.mhp = Math.max(0, (r.mhp ?? 100) - amt);
    if (r.mhp <= 0) this.ko(r);
  }

  /** a fighter is out (hull gone, or Samur melted) */
  ko(r, alsoDown = null) {
    if (!this.active || this.over) return;
    // a teammate (not a side's leader) going out -- self-destruct, a meltdown -- is just a teammate down
    if (r?.ally) {
      if (!r.dead && this.live) { r.mhp = 1; this.damage(r, 1e9); }
      if (alsoDown && alsoDown !== r) this.ko(alsoDown);
      return;
    }
    if (alsoDown?.ally) { if (!alsoDown.dead && this.live) { alsoDown.mhp = 1; this.damage(alsoDown, 1e9); } alsoDown = null; }
    // a fallen Redcoat with squadmates standing: control passes to one of them, the fight goes on
    const both = alsoDown && alsoDown !== r;
    const ra = this.promote(r), rb = both ? this.promote(alsoDown) : false;
    if (ra && (!both || rb)) return;
    if (ra) return this.ko(alsoDown);
    if (rb) alsoDown = null;
    if (alsoDown && alsoDown !== r) return this.doubleKo(r, alsoDown);
    this.over = true; this.live = false;
    r.mhp = 0; r.dead = true; r.aiAim = null; r.las = null;
    if (r.human) this.squad.humanDown(r);
    else { this.weapons.shatter(r); if (this.isPawn(r)) r.root.visible = false; }
    this.sight(false);
    this.hud();
    const winner = r === this.p1 ? this.p2 : this.p1;
    winner.aiAim = null; winner.auto = false; winner.las = null; winner.burstT = 0; winner.fireHeld = false; if (this.isPawn(winner)) winner.ctl = 'dummy';
    for (const s of [1, 2]) for (const a of this.allies?.[s] || []) { a.ctl = 'dummy'; a.burstT = 0; }
    const big = this.$('m_big'); big.textContent = 'K.O.'; big.classList.remove('on'); void big.offsetWidth; big.classList.add('on');
    setTimeout(() => {
      if (!this.active) return;
      big.classList.remove('on');
      const wid = winner._id || (winner === this.p1 ? this.cfg.p1 : this.cfg.p2);
      this.$('m_win').textContent = `${NAMES[wid]} WINS`;
      this.$('m_win').style.color = COLORS[wid];
      this.$('m_sub').textContent = this.watch ? (winner === this.p1 ? 'CPU 1 VICTORY' : 'CPU 2 VICTORY') : winner === this.p1 ? 'PLAYER 1 VICTORY' : `PLAYER 2 (${this.cfg.cpu.toUpperCase()}) VICTORY`;
      const res = this.$('m_res'); res.classList.add('on');
      res.querySelectorAll('button').forEach((b, i) => b.classList.toggle('sel', i === 0));
    }, 2600);
  }

  /** both fighters out at once (Attaxor's self-destruct took the other one with him) */
  doubleKo(a, b) {
    this.over = true; this.live = false;
    for (const r of [a, b]) {
      r.mhp = 0; r.dead = true; r.aiAim = null; r.las = null;
      if (r.human) this.squad.humanDown(r);
      else { this.weapons.shatter(r); if (this.isPawn(r)) r.root.visible = false; }
    }
    this.sight(false); this.hud();
    const big = this.$('m_big'); big.textContent = 'DOUBLE K.O.'; big.classList.remove('on'); void big.offsetWidth; big.classList.add('on');
    setTimeout(() => {
      if (!this.active) return;
      big.classList.remove('on');
      this.$('m_win').textContent = 'DRAW'; this.$('m_win').style.color = '#ff3b4a';
      this.$('m_sub').textContent = 'NOTHING LEFT STANDING';
      const res = this.$('m_res'); res.classList.add('on');
      res.querySelectorAll('button').forEach((b, i) => b.classList.toggle('sel', i === 0));
    }, 2600);
  }

  /** Esc: freeze the fight and offer resume / robot select / quit (main.js runs the world at dt 0 while paused) */
  pause(on) {
    this.paused = on;
    const el = this.$('m_pause'); el.classList.toggle('on', on);
    if (on) {
      if (this.pilot) { this.pilot.fireHeld = false; this.pilot.grindHeld = false; }
      this.weapons.trigger = false; this.weapons.lockHold = 0;
      el.querySelectorAll('button').forEach((b, i) => b.classList.toggle('sel', i === 0));
      try { this.audio?.blip?.(520, 0.05); } catch { /* */ }
    }
  }
  pauseChoose(a) {
    this.pause(false);
    if (a === 'select' || a === 'menu') this.choose(a);
  }

  choose(a) {
    if (a === 'rematch') { this.$('m_res').classList.remove('on'); this.round(); }
    else if (a === 'select') { this.stop(); this.onSelect?.(); }
    else if (a === 'menu') { this.stop(); this.onMenu?.(); }
  }

  stop() {
    if (this.paused) this.pause(false);
    if (this.computer) { this.squad.list = this.squad.list.filter((v) => v !== this.computer.entity); this.computer.dispose(); this.computer = null; }
    if (this.ship) this.ship.ship.visible = false;
    for (const m of this._marks || []) m.visible = false;
    this.rig.maxDist = 15;
    this.weapons.onAnyRocket = null;
    this.active = false; this.live = false; this.el.classList.remove('on'); this.$('m_res').classList.remove('on');
    for (const r of this.robots) { r.aiAim = null; r.auto = false; r.aiRun = false; if (r._baseMax) r.maxSpeed = r._baseMax; if (r.isTwin) r.root.visible = false; }
    for (const f of [this.p1, this.p2]) if (this.isPawn(f)) this.squad.remove(f);
    this.clearSquads();
    this.p1 = this.p2 = this.pilot = null;
    this.weapons.sightFor = null;
    this.squad.onBeamHit = this.defaultBeamHit;
    this.sight(false);
  }

  hud() {
    for (const s of [1, 2]) {
      const el = this.$('m_sq' + s), A = this.allies?.[s] || []; if (!el) continue;
      const total = this.cfg?.teams ? this.teamIds?.[s]?.length || 1 : this.cfg?.['p' + s] === 'marine' ? 4 : 1;
      el.textContent = total > 1 ? `${this.cfg?.teams ? 'TEAM' : 'SQUAD'} ${A.filter((a) => !a.dead).length + (this['p' + s]?.dead ? 0 : 1)}/${total}` : '';
    }
    for (const [r, i] of [[this.p1, 1], [this.p2, 2]]) {
      const k = Math.max(0, (r?.mhp ?? 100) / 100);
      this.$('m_h' + i).style.transform = `scaleX(${k})`;
      this.$('m_g' + i).style.transform = `scaleX(${k})`;
    }
  }

  // ---- VOID SIGHT: Krobarr's scouter. The view turns into a violet scan and the opponent shows through
  //      everything (an x-ray silhouette); it heats his optic implant and drains his bio-cell
  sight(on) {
    const P = this.pilot;
    if (on) {
      if (!P || (P.type.id !== 'krobarr' && P.type.id !== 'voidkrobarr') || this.sightCool > 0 || this.sightT > 0) return;
      this.sightT = SIGHT_TIME; P.voidSight = true;
      try { this.audio?.zap?.(); } catch { /* ignore */ }
    } else { this.sightT = 0; if (P) P.voidSight = false; }
    const live = this.sightT > 0;
    this.vs.classList.toggle('on', live);
    if (this.renderer) this.renderer.domElement.style.filter = live ? 'grayscale(1) sepia(1) hue-rotate(225deg) saturate(2.6) contrast(1.35) brightness(0.9)' : '';
    const foe = P ? (P === this.p1 ? this.p2 : this.p1) : null;
    this.xray(foe, live);
    if (!live) for (const f of [this.p1, this.p2]) if (f && f !== foe) this.xray(f, false);
  }
  xray(f, on) {
    if (!f?.root) return;
    if (on && !f._xray) {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.35, 0.6), transparent: true, opacity: 0.45, depthTest: false, depthWrite: false, toneMapped: false });
      f._xray = [];
      f.root.traverse((o) => {
        if (!o.isMesh || o.userData.isXray) return;
        let m;
        if (o.isSkinnedMesh) { m = new THREE.SkinnedMesh(o.geometry, mat); m.bind(o.skeleton, o.bindMatrix); m.frustumCulled = false; }
        else m = new THREE.Mesh(o.geometry, mat);
        m.userData.isXray = true; m.renderOrder = 999; m.raycast = () => {};
        o.add(m); f._xray.push(m);
      });
    }
    for (const m of f._xray || []) m.visible = on;
  }

  // ---- you driving Krobarr: camera-relative, like the robots
  drive(move, camera, dt) {
    const P = this.pilot;
    if (!P || !this.live || P.dead || P.beam < 1) { if (P) P.vel.multiplyScalar(Math.exp(-dt * 8)); return; }
    const f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0; if (f.lengthSq() < 1e-4) f.set(0, 0, -1); f.normalize();
    const rgt = new THREE.Vector3(-f.z, 0, f.x);
    const want = f.multiplyScalar(move.y).addScaledVector(rgt, move.x);
    P._want = want.lengthSq() > 0.01;                    // (for the stuck watchdog)
    if (want.lengthSq() > 1) want.normalize();
    // Zerot steering his claw: WASD flies the claw (camera-relative), he stands and watches it
    this._steer = P.drone ? want.clone() : null;
    if (P.drone) want.set(0, 0, 0);
    if (P.slashT > 0) want.multiplyScalar(0.3);          // planted for the swing
    const ROBOT_MAX = this.robots[0]?._baseMax ?? this.robots[0]?.maxSpeed ?? 4.6;
    const dicer = SAWBOTS.includes(P.type.id);
    const speed = ROBOT_MAX * (move.run && !P.crouch ? 1 : 0.62) * (dicer ? 0.85 : 1) * (dicer && P.sawT > 0 ? 0.45 : 1) * (P.crouch ? 0.55 : 1);
    P.vel.lerp(want.multiplyScalar(speed), 1 - Math.exp(-dt * 8));
    const col = this.field.collider;
    P.walkState ||= { vz: 0 };
    // embedded in the level (pushed into a wall, spawned in an edge): out to the nearest free spot, or every move is refused
    if (col.boxStuck?.(P.pos)) { const f = col.freeSpot(P.pos); if (f) P.pos.set(f.x, f.y, f.z); }
    const before = P.pos.clone();
    // Space: a huge cyborg bound (~6 m: up onto ledges); you steer in the air
    // (Zerot: just a slight hop, about a metre, on hydraulics)
    const zr = P.type.weapon === 'eyes';            // Zerot, Khann
    if (move.jump && P.crouch) P.crouch = false;          // (Space stands a crouching marine up)
    else if (move.jump && P.onGround && !P._jumpHeld && !P.drone && !dicer) {
      P.walkState.vz = P.human ? 300 : zr ? 270 : 560; P.onGround = false;
      try { if (zr) this.audio?.hydraulic?.('up'); else if (!P.human) this.audio?.whoosh?.(); } catch { /* */ }
    }
    P._jumpHeld = !!move.jump;
    const wasAir = P.onGround === false;
    const wr = col.walk(P.pos, P.vel.clone().multiplyScalar(dt), P.walkState, dt);
    P.pos.copy(wr.pos); P.onGround = wr.onGround;        // walls, steps, falling
    if (zr && wasAir && P.onGround && (P._airT || 0) > 0.15) { try { this.audio?.hydraulic?.('land', 0.5); } catch { /* */ } }
    P._airT = P.onGround ? 0 : (P._airT || 0) + dt;
    if (dt > 0) { P.vel.x = (P.pos.x - before.x) / dt; P.vel.z = (P.pos.z - before.z) / dt; }
    let face = null;
    const at = P.human && P.fireHeld ? P.aimFn?.() : P.drone && !P.las ? P.drone.pos : P.las ? (P._lasAim || (this.weapons.lock ? this.weapons.lockPoint() : this.weapons.aimPoint(P))) : this.weapons.lock ? this.weapons.lockPoint() : null;
    if (at) face = Math.atan2(at.x - P.pos.x, at.z - P.pos.z);
    else if (P.vel.lengthSq() > 0.05) face = Math.atan2(P.vel.x, P.vel.z);
    if (face !== null) {
      const a = face; let d = a - P.facing; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      P.facing += d * (1 - Math.exp(-dt * 9));
    }
    // fighters don't walk through each other (the robots get this in the main loop)
    for (const o of [this.p1, this.p2, ...this.robots]) {
      if (!o || o === P || o.dead || !o.root?.visible) continue;
      const dx = P.pos.x - o.pos.x, dz = P.pos.z - o.pos.z, dd = Math.hypot(dx, dz), min = 1.1;
      if (dd > 1e-4 && dd < min) { P.pos.x += (dx / dd) * (min - dd); P.pos.z += (dz / dd) * (min - dd); }
    }
  }

  /** the player's claw: the WASD direction (relative to the camera, which follows the claw); nothing pressed = straight on */
  steerDrone() { return this._steer && this._steer.lengthSq() > 0.01 ? this._steer.clone() : null; }
  /** the claw in flight that the camera should follow (yours) */
  get drone() { return this.pilot?.drone || null; }

  // ---- per frame: Krobarr(s), the CPU, VOID SIGHT, vitals; Samur's own meltdown counts as a KO
  /** laser power: drains while you fire, refills when you don't; empty = offline until full again */
  power(dt) {
    for (const [f, i] of [[this.p1, 1], [this.p2, 2]]) {
      if (!f) continue;
      const id = this.idOf(i), P = LASER_POWER[id], bar = this.$('m_w' + i).parentElement, tag = this.$('m_wt' + i);
      bar.style.visibility = P ? '' : 'hidden';
      if (!P) { tag.textContent = ''; f.wpnOffline = false; f.wpnScale = 1; continue; }
      const firing = this.live && (f.firePower || 0) > 0 && !f.dead;
      if (id === 'marine') {                              // the EDF rifle: SHOTS a charge (src/marine.js keeps the count)
        f.wpn = Math.max(0, Math.min(100, ((f.shots ?? SHOTS) / SHOTS) * 100)); f.wpnScale = 1;
        this.$('m_w' + i).style.transform = `scaleX(${f.wpn / 100})`;
        this.$('m_w' + i).style.background = f.shotLock ? '#ff3b52' : '';
        tag.textContent = f.shotLock ? 'RECHARGING' : `${Math.floor(f.shots ?? SHOTS)} / ${SHOTS} ROUNDS`;
        tag.className = 'wtag' + (f.shotLock ? ' off' : firing ? ' drain' : '');
        f.wpnOffline = false;
        continue;
      }
      f.wpn = Math.max(0, Math.min(100, (f.wpn ?? 100) + (firing ? -100 / P[0] : 100 / P[1]) * dt));
      const isVoid = VOID_UNITS.includes(id), lv = f === this.p1 ? 0.075 : 0.04;
      if (f.wpn <= 0 && !f.wpnOffline) { f.wpnOffline = true; f.las && (f.fireHeld = false); try { if (isVoid) this.audio?.voidAlarm?.('overheat', lv); else this.audio?.blip?.(180, 0.12); } catch { /* */ } }
      else if (f.wpnOffline && f.wpn >= 100) { f.wpnOffline = false; try { if (isVoid) this.audio?.voidAlarm?.('online', lv); else this.audio?.blip?.(880, 0.06); } catch { /* */ } }
      f.wpnScale = 1;
      this.$('m_w' + i).style.transform = `scaleX(${f.wpn / 100})`;
      this.$('m_w' + i).style.background = f.wpnOffline ? '#ff3b52' : firing ? '#ffb347' : '';
      tag.textContent = id === 'marine' ? (f.wpnOffline ? 'RIFLE OVERHEATED' : firing ? 'FULL AUTO' : f.wpn < 100 ? 'COOLING' : 'RIFLE READY')
        : f.wpnOffline ? 'LASER RECHARGING' : firing ? 'LASER' : f.wpn < 100 ? 'RECHARGING' : 'LASER READY';
      tag.className = 'wtag' + (f.wpnOffline ? ' off' : firing ? ' drain' : '');
    }
  }

  update(dt) {
    if (!this.active) return;
    if (this.live) this.watchdog(dt);
    updateShip(this.ship, dt);
    if (this.ship) for (const f of [this.p1, this.p2, ...(this.allies?.[1] || []), ...(this.allies?.[2] || [])]) pushShip(this.ship, f);   // nobody passes through the hull
    if (this.computer) {                                  // the supercomputer: its explosion, and nobody walks through it
      this.computer.update(dt);
      for (const f of [this.p1, this.p2, ...(this.allies?.[1] || []), ...(this.allies?.[2] || [])]) this.computer.pushOut(f);
    }
    if (this.watch && !this.live) this.watchCam(dt);
    this.power(dt);
    { const f = this.pilot || this.p1, ws = f?.walkState;
      if (f && !f.dead && ws && !ws.flight && !ws.fly && Math.abs(ws.vz || 0) < 1 && f.onGround !== false) (f._lastGround ||= new THREE.Vector3()).copy(f.pos); }
    for (const [f, id] of [[this.p1, this.idOf(1)], [this.p2, this.idOf(2)]]) {
      if (!f?.vitals || !VOID_UNITS.includes(id)) continue;
      const st = f.vitals.status, crit = ['SEGFAULT', 'DETONATING', 'TERMINATED'].includes(st);
      if (crit && f._lastCrit !== st) { try { this.audio?.voidAlarm?.('critical', f === this.p1 ? 0.075 : 0.04); } catch { /* */ } }
      f._lastCrit = crit ? st : null;
    }
    this.squad.update(dt);                                 // the moon's own update is off during a melee
    for (const f of [this.p1, this.p2]) if (this.isPawn(f) && f.vitals && !f.dead) { f.vitals.step(dt, f); f.rocketCd = Math.max(0, (f.rocketCd || 0) - dt); }
    this.hud();
    if (this.sightT > 0) { this.sightT -= dt; if (this.sightT <= 0) { this.sight(false); this.sightCool = SIGHT_COOL; } }
    else this.sightCool = Math.max(0, this.sightCool - dt);
    if (this.pilot?.type.id === 'attaxor') {
      const P = this.pilot;
      if (P.sdT) { this.$('m_abl').style.width = Math.round(P.sdT / 2.4 * 100) + '%'; this.$('m_abt').textContent = `DETONATION ${P.sdT.toFixed(1)} S`; }
      else if (!(P.sdPress || []).length) {
        this.$('m_abl').style.width = Math.round((1 - (P.mortarCd || 0) / 1.5) * 100) + '%';
        this.$('m_abt').textContent = P.mortar ? ((P.mortarCd || 0) > 0 ? 'RELOADING' : 'HEAD OPEN · F FIRE') : 'E OPEN HEAD';
      }
    } else if (this.pilot?.type.id === 'dicer') {
      const P = this.pilot, k = P.sawKind === 'whirl' && P.sawT > 0 ? P.sawT / 2.2 : 1 - (P.whirlCd || 0) / 5;
      this.$('m_abl').style.width = Math.round(Math.max(0, k) * 100) + '%';
      this.$('m_abt').textContent = P.sawKind === 'whirl' && P.sawT > 0 ? 'SPINNING' : P.whirlCd > 0 ? 'COOLING' : 'READY · R';
    } else if (this.pilot?.type.weapon === 'eyes') {
      const P = this.pilot, k = P.drone ? 1 - P.drone.life / 7 : P.clawCd > 0 ? 1 - P.clawCd / CLAW_REGROW : 1;
      this.$('m_abl').style.width = Math.round(Math.max(0, k) * 100) + '%';
      this.$('m_abt').textContent = P.drone ? 'IN FLIGHT · R DETONATE' : P.clawCd > 0 || P.throwT > 0 ? 'REGROWING' : 'READY · R';
    } else if (this.pilot) {
      const k = this.sightT > 0 ? this.sightT / SIGHT_TIME : 1 - this.sightCool / SIGHT_COOL;
      this.$('m_abl').style.width = Math.round(k * 100) + '%';
      this.$('m_abt').textContent = this.sightT > 0 ? 'ACTIVE' : this.sightCool > 0 ? 'RECHARGING' : 'READY · E';
    }
    if (!this.live) return;
    for (const r of [this.p1, this.p2]) {
      if (!this.isPawn(r) && r.vitals?.s.charge !== undefined) r.vitals.s.charge = Math.min(100, r.vitals.s.charge + 0.6 * dt);   // slow recharge in the arena
    }
    // CPU fighting: P2 when it's a CPU, and P1 too when you're watching (a pawn CPU runs on the Void squad's own AI)
    const cpus = [...(this.watch ? [this.p1, this.p2] : [this.p2]), ...(this.allies?.[1] || []), ...(this.allies?.[2] || [])];
    for (const cpu of cpus) {
      const slot = cpu?.team || (cpu === this.p1 ? 1 : 2), foe = this['p' + (3 - slot)];
      if (!cpu || (cpu === this.p2 && this.cfg.cpu !== 'cpu') || (cpu.ally && !this.isPawn(cpu) && !cpu.auto)) { if (cpu && !this.isPawn(cpu)) cpu.aiAim = null; continue; }
      // a CPU pawn walks, and breaks into a run now and then, like a person would
      if (this.isPawn(cpu) && !cpu.dead && !cpu.freak) {
        cpu._runT = (cpu._runT ?? 1) - dt;
        if (cpu._runT <= 0) { const run = Math.random() < 0.35; cpu._runT = run ? 0.8 + Math.random() * 1.5 : 1.5 + Math.random() * 3; cpu.type.speed = (this.robots[0]?._baseMax ?? 4.6) * (run ? 1 : 0.62); }
      }
      const tgt = this.isPawn(cpu) || cpu.dead ? null : this.cpuTarget(cpu);
      if (!tgt || tgt.dead) { if (!this.isPawn(cpu)) cpu.aiAim = null; continue; }
      this.cpuBrain(cpu, tgt, dt);
    }
    if (this.watch) this.watchCam(dt);
  }
}
