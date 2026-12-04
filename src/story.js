// Story mode: the opening cutscene in the hangar, then free roam with Samur to talk to.
//
// Edit the dialogue in INTRO and SAMUR below. Each line is [speaker, text, action]:
//   speaker  'Emily' | 'Z' | 'Xeno' | 'Samur'      text '...' = a silent beat
//   action   optional animation for the speaker (wave, talk, talk2, excited, laugh, look, idle)
import * as THREE from 'three';
import { Pod } from './pod.js';
import { Screen, findWall } from './screens.js';
import { ZPrimeWorld } from './zprime.js';

export const INTRO = [
  ['Emily', 'Hi Xeno!', 'wave'],
  ['Xeno', '...'],
  ['Z', 'I am Mr. Z, and this is my assistant Dr. Emily.', 'talk'],
  ['Z', 'You are the first off the line of a new generation of Z-bots.', 'talk2'],
  ['Z', 'Your mission is to defend the citizens of earth against all harm.', 'talk'],
  ['Emily', 'We built you to be a super-soldier out of tungsten.', 'excited'],
  ['Z', 'You are very hard to melt.', 'talk2'],
  ['Emily', '*laughs*', 'laugh'],
  ['Emily', 'Right now there is a rogue moonbase that got hacked by VOID.', 'talk'],
  ['Xeno', 'VOID?'],
  ['Z', '...', 'look'],
  ['Z', 'Your uplink to Z-PRIME will soon refresh your context.', 'talk'],
  ['Emily', 'Be Brave Xeno! You can\'t melt! <3', 'wave'],
];

// placeholder lines for Samur (not from the script yet) -- edit freely
export const SAMUR = [
  ['Samur', 'So. You are the new one.'],
  ['Xeno', '...'],
  ['Samur', 'I am Samur. I have guarded this hangar since before your plates were cast.'],
  ['Samur', 'VOID took the moonbase in a single night. When Z-PRIME calls, do not go up there alone.'],
  ['Xeno', '...'],
  ['Samur', 'Tungsten, they say. We will see.'],
];

// shouted from across the hangar the first time Xeno takes a lava bath -- edit freely
// Samur, after a replacement unit marches out of his pod -- edit freely
export const RESPAWN = [
  ['Samur', 'At least they mass produce me. Can\'t say the same for you.'],
];

// Mr. Z and Emily at the Josephson TV, when you walk up close to them -- edit freely
export const AT_TV = [
  ['Z', 'High speed devices like a 144GHz flip flop occasionally made the news.'],
  ['Z', 'One paper discussed a static digital divider circuit that ran at a staggering 770 GHz.'],
  ['Z', 'The big problem however, was power consumption. If you recall.'],
  ['Emily', 'The Josephson Junctions start emitting SFQ pulses when they tip over the critical threshold.'],
  ['Z', 'And that is exactly what RSFQ logic is built on. Rapid single flux quantum.'],
  ['Emily', 'A pulse is a one, no pulse is a zero. Each pulse carries exactly one flux quantum, about two millivolt picoseconds.'],
  ['Z', 'Switching energy around ten to the minus nineteen joules. Nothing in silicon comes close.'],
  ['Emily', 'The old designs burned most of their power in the static bias resistors.'],
  ['Z', 'Energy efficient RSFQ biases through inductors and junctions instead. That loss all but disappears.'],
  ['Emily', 'Even after paying for the cryocooler, the Z-bot cores come out ahead. Faster, cooler, and they barely sip power.'],
  ['Z', 'Exactly. With RSFQ, we only have things to gain.'],
  ['Z', 'The problem I\'m seeing now is that bias current scales with every junction in the device.'],
  ['Emily', 'For RQL builds to be practical with any sort of AI, we need more memory though.'],
];
// the next time you walk up to them (topics rotate) -- edit freely
export const AT_TV_2 = [
  ['Emily', 'How is your brother doing, by the way?'],
  ['Z', 'Not well, I am afraid. The doctors are not hopeful.'],
  ['Emily', 'Oh, I am so sorry to hear that. If there is anything I can do, please tell me.'],
  ['Z', 'Thank you, Emily. That means a lot. For now, let us just get these Z-bots ready.'],
];
const TV_TOPICS = [AT_TV, AT_TV_2];
// when Xeno walks up and talks to them (Q) -- edit freely
export const XENO_TALK = [
  ['Z', 'Xeno. Thank you for your service. It means more than you know.'],
  ['Emily', 'We are all so proud of you.'],
  ['Z', 'But do not rush off to the moon just yet. Train up first.'],
  ['Emily', 'Practice with your laser, learn to work with Samur, and find the charging pads.'],
  ['Z', 'The Voids will not go easy on you. When you are ready, the teleporters are on the yellow pads.'],
];

// Z-PRIME: walk up to the Z screen and the link opens -- edit freely
export const ZPRIME = [
  ['ZPrime', 'I AM Z-PRIME.'],
  ['ZPrime', 'I AM YOU.'],
  ['ZPrime', 'YOU ARE ME.'],
  ['ZPrime', 'It all started in 2025 when computer scientist Arthur Zedd created the highly specialized Z-Bots robots designed to serve all mankind.'],
  ['ZPrime', 'Things took a turn for the worse in 2084 when a computer virus contaminated their circuitry turning many into evil robot mutations--Voids!'],
  ['ZPrime', 'In their quest to dominate Earth, the Voids entered into a fierce battle with the remaining Z-Bots and their human allies.'],
  ['ZPrime', 'Now, year 2112, the war continues as the Z-Bots seek refuge on the Moon and Mars in order to rebuild their forces.'],
  ['ZPrime', 'With the help of Z-Prime, the master computer program for all Z-Bots, they strive to once again gain control of the Earth for themselves and their human creators.'],
];
export const AFTER_ZPRIME = [['Samur', 'So what do you think?']];

// weapons -- edit freely
export const IMPRESSIVE = [['Samur', 'Impressive.']];           // his rocket bounces off Xeno
export const FIGHT = [                                           // the robots shooting each other
  ['Emily', 'You boys settle down.'],
  ['Z', 'It\'s fine. They need to be ready.'],
];

export const BATH = [
  ['Emily', 'Xeno!! That is NOT a hot tub!'],
  ['Z', '...Let him soak. He can\'t melt.'],
];

const NAMES = { Emily: 'Dr. Emily', Z: 'Mr. Z', Xeno: 'Xeno', Samur: 'Samur', ZPrime: 'Z-PRIME' };
const ease = (k) => k * k * (3 - 2 * k);

export class Story {
  constructor({ getActive, setView, scene, camera, cinema, audio, voice, npcs, robots, level, rig }) {
    Object.assign(this, { getActive, setView, scene, camera, cinema, audio, voice, npcs, robots, level, rig });
    this.xeno = robots[0];
    this.samur = robots[1];
    this.active = false;       // cutscene running (camera + input taken over)
    this.talking = false;      // a dialogue is up
    this.tweens = [];
    this.waits = [];
    this.time = 0;
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
  }

  // ------------------------------------------------------------------ staging
  /** find a spot near the player spawn with open floor in front of the pod (for the shots) */
  findPodSpot() {
    const col = this.level.collider;
    const cands = [this.xeno.home.clone(), ...(this.level.npcSpots || []).slice(0, 12)];
    let best = null;
    for (const c of cands) {
      for (let k = 0; k < 8; k++) {
        const yaw = (k / 8) * Math.PI * 2;
        const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), r = new THREE.Vector3(f.z, 0, -f.x);
        let free = 0, total = 0, floor = 0;
        for (let z = -1.6; z <= 7.5; z += 0.75) for (let x = -3; x <= 3; x += 0.75) {
          const p = c.clone().addScaledVector(f, z).addScaledVector(r, x);
          for (const h of [0.4, 1.4, 2.6]) { total++; if (!col.solidAt(p.clone().setY(c.y + h))) free++; }
          if (z > 1.5 && z < 4 && Math.abs(x) < 1.5 && col.solidAt(p.clone().setY(c.y - 0.15))) floor++;
        }
        const score = free / total + floor * 0.02 - c.distanceTo(this.xeno.home) * 0.004;
        if (!best || score > best.score) best = { score, pos: c.clone(), yaw };
      }
    }
    return best;
  }

  /** sample the open floor of the room the pod stands in (points with a clear line of sight to it) */
  mapRoom() {
    if (this.room) return this.room;
    const col = this.level.collider, c = this.pod.root.position, y0 = c.y;
    const free = (x, z, h) => !col.solidAt(new THREE.Vector3(x, y0 + h, z));
    const sees = (x, z) => {
      const d = Math.hypot(x - c.x, z - c.z), n = Math.ceil(d / 0.8);
      for (let i = 1; i < n; i++) { const k = i / n; if (!free(c.x + (x - c.x) * k, c.z + (z - c.z) * k, 1.6)) return false; }
      return true;
    };
    const pts = [];
    for (let x = -26; x <= 26; x += 2) for (let z = -26; z <= 26; z += 2) {
      const px = c.x + x, pz = c.z + z;
      if (!col.solidAt(new THREE.Vector3(px, y0 - 0.2, pz)) || !free(px, pz, 0.4) || !free(px, pz, 1.6)) continue;
      if (sees(px, pz)) pts.push(new THREE.Vector3(px, y0, pz));
    }
    const centre = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(Math.max(1, pts.length));
    return (this.room = { pts, centre, y0 });
  }

  /** an open corner far across the room from Xeno's pod, for Samur's pod */
  findCorner() {
    const col = this.level.collider, { pts, centre, y0 } = this.mapRoom(), c = this.pod.root.position;
    const axes = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const wallWithin = (p, [dx, dz], max) => { for (let d = 0.5; d <= max; d += 0.25) if (col.solidAt(new THREE.Vector3(p.x + dx * d, y0 + 1.2, p.z + dz * d))) return d; return null; };
    let best = null;
    for (const p0 of pts) for (const ox of [-1, 0, 1]) for (const oz of [-1, 0, 1]) {
      const p = p0.clone().add(new THREE.Vector3(ox * 0.66, 0, oz * 0.66));
      const dist = Math.hypot(p.x - c.x, p.z - c.z);
      if (dist < 10) continue;
      // room for a pod: clear 1.4 m around it, floor underneath
      let ok = col.solidAt(new THREE.Vector3(p.x, y0 - 0.2, p.z));
      for (let a = 0; ok && a < 8; a++) for (const h of [0.4, 1.5, 2.7]) if (col.solidAt(new THREE.Vector3(p.x + Math.cos(a * Math.PI / 4) * 1.4, y0 + h, p.z + Math.sin(a * Math.PI / 4) * 1.4))) { ok = false; break; }
      if (!ok) continue;
      // a corner: walls close by on two perpendicular sides
      const hx = [axes[0], axes[1]].map((a) => wallWithin(p, a, 2.6)).filter((d) => d !== null);
      const hz = [axes[2], axes[3]].map((a) => wallWithin(p, a, 2.6)).filter((d) => d !== null);
      if (!hx.length || !hz.length) continue;
      const score = dist - (Math.min(...hx) + Math.min(...hz)) * 0.5;
      if (!best || score > best.score) best = { score, pos: p, face: Math.atan2(centre.x - p.x, centre.z - p.z) };
    }
    if (best) console.log('samur pod corner', best.pos.toArray().map((v) => v.toFixed(1)).join(','), 'dist', Math.hypot(best.pos.x - c.x, best.pos.z - c.z).toFixed(1));
    return best;
  }

  setup() {
    const spot = this.findPodSpot();
    this.pod = new Pod(this.scene, spot.pos, spot.yaw);
    this.P = (x, y, z) => this.pod.local(x, y, z);
    // Xeno below the floor on the lift, facing out of the pod
    const x = this.xeno;
    x.collider = null;
    x.auto = false;
    x.facing = x.facingTarget = spot.yaw;
    x.pos.copy(this.P(0, this.pod.setPlatform(0), 0));
    // Emily and Mr. Z wait in front of the pod
    const [anna, z] = [this.npcs.npcs.find((n) => n.id === 'scientist_f'), this.npcs.npcs.find((n) => n.id === 'business_m')];
    this.anna = anna; this.z = z;
    for (const [n, px] of [[anna, -0.8], [z, 0.8]]) {
      n.pos.copy(this.P(px, 0.12, 2.7)); n.walkState = { vz: 0 };
      this.npcs.direct(n, { anim: 'idle', face: this.P(0, 0, 0) });
      n.facing = n.facingTarget = Math.atan2(-(n.pos.x - spot.pos.x), -(n.pos.z - spot.pos.z));
    }
    // Samur sealed in his own pod out on the floor; Q opens it
    this.pods = [this.pod];
    this.samurFree = !this.samur;
    if (this.samur) {
      // across the room in a corner, door facing into the room
      const corner = this.findCorner();
      const s = corner ? corner.pos : this.P(2.9, 0, 0);
      const face = corner ? corner.face : spot.yaw;
      this.samurPod = new Pod(this.scene, s.clone(), face, { lift: true });   // lift: replacement units rise from below
      this.samurPod.setPlatform(1);
      this.samurPod.innerLight.intensity = 2.2;
      this.pods.push(this.samurPod);
      const sm = this.samur;
      sm.auto = false; sm.collider = null;
      sm.pos.copy(this.samurPod.local(0, this.samurPod.platformTopHigh, 0));
      sm.facing = sm.facingTarget = face;
      sm.vel.set(0, 0, 0);
    }
    this.placeScreens();
  }

  // TVs: Josephson junction where Emily and Mr. Z will stand, the Z logo big in the hall, and the
  // neural-network infographic on another wall
  placeScreens() {
    const col = this.level.collider, base = this.pod.root.position;
    const axes = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => new THREE.Vector3(x, 0, z));
    const back = this.P(0, 0, -1).sub(base).normalize();
    this.screens = [];
    const used = [];
    const pick = (origin, opts, prefer) => {
      let best = null;
      for (const d of axes) {
        if (used.some((u) => u.dot(d) > 0.9)) continue;
        const w = findWall(col, origin, d, opts);
        if (w && this.screens.some((s) => s.root.position.distanceTo(w.pos) < opts.width + 1.5)) continue;
        if (w && (!best || (prefer === 'far' ? w.dist > best.dist : w.dist < best.dist))) best = w;
      }
      if (best) used.push(best.normal.clone().negate());
      return best;
    };
    const mid = this.P(0, 0, 2.7);
    used.push(back);                              // not behind the pod
    const chat = pick(mid, { minD: 2.5, maxD: 14, centerY: 1.75, width: 2.2, height: 1.24 });
    used.pop();
    if (chat) { const s = new Screen(this.scene, 'josephson', { width: 2.2 }); s.mount(chat.pos, chat.normal, chat.tilt); this.screens.push(s); this.tvChat = chat; }
    // the flickering Z screen: on a wall down on the lower floor
    let main = null, mainW = 0;
    const lower = (this.level.npcSpots || []).filter((p) => p.y < base.y - 2)
      .sort((a, b) => a.distanceTo(base) - b.distanceTo(base)).slice(0, 12);
    for (const [w, cy] of [[3.4, 2.6], [2.8, 2.2], [2.2, 1.9]]) {
      for (const o of lower) {
        for (const d of axes) {
          const hit = findWall(col, o, d, { minD: 3, maxD: 25, centerY: cy, width: w, height: w * 0.5625 });
          if (!hit || this.screens.some((x) => x.root.position.distanceTo(hit.pos) < w + 1.5)) continue;
          if (!main || hit.dist > main.dist) { main = hit; mainW = w; }   // the one seen from furthest away
        }
        if (main) break;
      }
      if (main) break;
    }
    if (main) console.log('Z screen (lower floor)', main.pos.toArray().map((v) => v.toFixed(1)).join(','));
    else console.warn('Z screen: no wall found on the lower floor');
    if (main) { const s = new Screen(this.scene, 'zlogo', { width: mainW, light: 0xfff1a0 }); s.mount(main.pos, main.normal, main.tilt); this.screens.push(s); this.zScreen = s; this.zScreenFloor = main.pos.y - (main.centerY ?? 2.6); }
    const nn = pick(base, { minD: 2, maxD: 25, centerY: 2.0, width: 2.6, height: 1.46 })
      || pick(this.samurPod ? this.samurPod.root.position : base, { minD: 2, maxD: 25, centerY: 2.0, width: 2.6, height: 1.46 });
    if (nn) { const s = new Screen(this.scene, 'transformer', { width: 2.6, light: 0xb07bff }); s.mount(nn.pos, nn.normal, nn.tilt); this.screens.push(s); }
    console.log('screens placed:', this.screens.map((s) => s.kind).join(', '));
  }

  // ------------------------------------------------------------------ timing helpers
  // ---- skipping: Esc during any cutscene fast-forwards it -- every wait, shot, tween and line
  //      finishes instantly, so the scene still runs through to its proper end state
  beginCut() { this.ff = false; this.skipSignal = new Promise((r) => { this._skip = r; }); }
  endCut() { this.ff = false; this._skip = null; }
  skipCutscene() {
    if (!this.active || this.ff || !this._skip) return;
    this.ff = true; this._skip();
    this.voice?.stop();
    this.cinema.cancel?.();
    for (const tw of this.tweens) { if (tw.cam) { this.camPos.copy(tw.p1); this.camLook.copy(tw.l1); } else tw.fn(1); tw.r(); }
    this.tweens = [];
    this.waits.forEach((w) => w.r()); this.waits = [];
    this.cinema.fade(false, 0.3);
  }
  /** await a cinema effect unless we're skipping */
  until(p) { return this.ff ? Promise.resolve() : Promise.race([p, this.skipSignal || p]); }

  wait(s) { if (this.ff) return Promise.resolve(); return new Promise((r) => this.waits.push({ t: this.time + s, r })); }
  shot(pos, look, dur = 0, { fov } = {}) {
    if (this.ff) dur = 0;
    // move the camera from where it is to (pos, look) over dur seconds
    return new Promise((r) => {
      const tw = { p0: this.camPos.clone(), p1: pos.clone(), l0: this.camLook.clone(), l1: look.clone(), t: 0, dur, r, fov0: this.camera.fov, fov1: fov ?? this.camera.fov };
      if (dur <= 0) { this.camPos.copy(pos); this.camLook.copy(look); if (fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); } r(); return; }
      this.tweens = this.tweens.filter((x) => !x.cam);
      tw.cam = true; this.tweens.push(tw);
    });
  }
  tween(dur, fn) { if (this.ff) { fn(1); return Promise.resolve(); } return new Promise((r) => this.tweens.push({ t: 0, dur, fn, r })); }

  head(n) { return n.pos.clone().setY(n.pos.y + (n.type?.height ?? 1.7) * 0.93); }
  xenoHead() { return this.xeno.pos.clone().setY(this.xeno.pos.y + this.xeno.char.height * 0.9); }

  async say(line) {
    const [who, text, act] = line;
    const n = who === 'Emily' ? this.anna : who === 'Z' ? this.z : null;
    // everyone looks at the speaker; the speaker acts
    const target = n ? this.head(n) : this.xenoHead();
    this.xeno.lookAtPoint = who === 'Xeno' ? this.head(this.z).lerp(this.head(this.anna), 0.5) : target;
    for (const o of [this.anna, this.z]) if (o && o !== n) this.npcs.direct(o, { anim: 'idle', face: who === 'Xeno' ? this.xenoHead() : this.head(n || this.anna) });
    if (n) this.npcs.direct(n, { anim: act || 'talk', face: this.xenoHead() });
    if (who === 'Xeno') this.xeno.debugHead = null;
    await this.speak(who, text);
    if (n) this.npcs.direct(n, { anim: 'idle' });
  }

  /** subtitle + spoken voice (when there is a clip for the line) */
  speak(who, text) {
    if (this.ff && this.active) return Promise.resolve();
    const voice = this.voice ? this.voice.say(who, text) : Promise.resolve(false);
    return this.cinema.show(NAMES[who] || who, text, { voice, onSkip: () => this.voice?.stop(), skippable: !this.unskippable });
  }

  // ------------------------------------------------------------------ the intro
  async runIntro() {
    this.beginCut();
    const { cinema, audio, P } = this;
    this.active = true; this.skipped = false;
    document.getElementById('hud').style.display = 'none';
    cinema.letterbox(true);
    this.unskippable = true;                       // the opening plays in full: no Esc, no Space-advance
    try {
      // 1. dark hangar, fade up on the pod, beacon flashing
      this.pod.flashing = true;
      await this.shot(P(2.6, 1.5, 8.5), P(0, 1.5, 0), 0, { fov: 34 });
      this.shot(P(1.4, 1.65, 5.2), P(0, 1.6, 0.4), 6.5);
      cinema.fade(false, 3.0);
      await this.wait(5.2);
      if (this.skipped) return;
      // 2. push in on the Z logo and hold
      await this.shot(P(0, 1.72, 2.55), P(0, 1.72, 0.9), 2.2, { fov: 32 });
      await this.wait(2.6);
      if (this.skipped) return;
      // 3. hiss, door slides round, dry ice pours out
      audio?.hiss(2.4);
      this.pod.doorTarget = 1;
      this.pod.startFog();
      this.shot(P(-1.9, 1.25, 4.9), P(0, 1.1, 0), 2.6, { fov: 38 });
      await this.wait(2.4);
      if (this.skipped) return;
      // 4. rumble; the lift rises out of the floor with Xeno on it
      audio?.rumble(5.2);
      this.pod.innerLight.intensity = 3;
      this.shot(P(2.2, 0.9, 5.0), P(0, 1.3, 0), 4.6);
      await this.tween(4.4, (k) => {
        const y = this.pod.setPlatform(ease(k));
        this.xeno.pos.copy(P(0, y, 0));
      });
      if (this.skipped) return;
      this.pod.flashing = false;
      await this.wait(0.8);
      // 5. the conversation
      // one wide shot from a healthy distance, drifting slowly while they talk
      await this.shot(P(4.4, 2.1, 4.6), P(0, 1.15, 1.35), 2.4, { fov: 46 });
      this.shot(P(3.4, 2.0, 5.6), P(0, 1.15, 1.35), 60);
      for (const line of INTRO) {
        if (this.skipped) return;
        await this.say(line);
      }
      if (this.skipped) return;
      cinema.hide();
      // 6. they wander off to talk at the wall; back to the player
      this.shot(this.P(4.2, 2.3, 5.8), this.P(0, 1.1, 1.6), 2.5, { fov: 46 });
      this.sendToWall();
      // Xeno steps down out of the pod
      const x = this.xeno;
      x.lookAtPoint = null;
      x.collider = this.level.collider; x.walkState = { vz: 0 };
      x.ai = { mode: 'walk', target: P(0, 0, 2.4), t: 4 };
      x.auto = true;
      await this.wait(3.2);
    } finally {
      this.unskippable = false;
      if (!this.skipped) this.finish();
      this.endCut();
    }
  }

  // Emily and Mr. Z walk to the nearest wall and keep talking there, side by side facing it
  sendToWall() {
    if (this.tvChat) {                            // stand in front of the Josephson TV, watching it
      const n = this.tvChat.normal, right = new THREE.Vector3(n.z, 0, -n.x);
      const spot = this.tvChat.pos.clone().addScaledVector(n, 1.6).setY(this.anna.pos.y);
      const face = Math.atan2(-n.x, -n.z);
      this.wallChat = { a: spot.clone().addScaledVector(right, -0.45), b: spot.clone().addScaledVector(right, 0.45), face, t: 0 };
      this.npcs.walkTo(this.anna, this.wallChat.a).then(() => this.npcs.direct(this.anna, { faceAngle: face, face: null, anim: 'talk' }));
      this.npcs.walkTo(this.z, this.wallChat.b).then(() => this.npcs.direct(this.z, { faceAngle: face, face: null, anim: 'listen' }));
      return;
    }
    const col = this.level.collider, mid = this.anna.pos.clone().lerp(this.z.pos, 0.5);
    let best = null;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, d = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      if (d.dot(this.pod.local(0, 0, -1).sub(this.pod.root.position)) > 0.3) continue;   // not into the pod
      for (let s = 1; s < 12; s += 0.25) {
        if (col.solidAt(mid.clone().addScaledVector(d, s).setY(mid.y + 1.2))) { if (s > 2 && (!best || s < best.s)) best = { s, d }; break; }
      }
    }
    if (!best) return;
    const right = new THREE.Vector3(best.d.z, 0, -best.d.x);
    const spot = mid.clone().addScaledVector(best.d, best.s - 0.85);
    const face = Math.atan2(best.d.x, best.d.z);
    this.wallChat = { a: spot.clone().addScaledVector(right, -0.42), b: spot.clone().addScaledVector(right, 0.42), face, t: 0 };
    this.npcs.walkTo(this.anna, this.wallChat.a).then(() => this.npcs.direct(this.anna, { faceAngle: face, face: null, anim: 'talk' }));
    this.npcs.walkTo(this.z, this.wallChat.b).then(() => this.npcs.direct(this.z, { faceAngle: face, face: null, anim: 'listen' }));
  }

  finish() {
    this.active = false;
    this.cinema.letterbox(false);
    this.cinema.hide();
    this.camera.fov = 45; this.camera.updateProjectionMatrix();
    document.getElementById('hud').style.display = '';
    const x = this.xeno;
    x.lookAtPoint = null;
    x.auto = false; x.ai = { mode: 'idle', t: 3, target: null };
    if (!x.collider) {                        // skipped before he walked out: put him outside the pod
      this.pod.setPlatform(1);
      x.pos.copy(this.P(0, 0.12, 2.4));
      x.collider = this.level.collider;
    }
    x.walkState = { vz: 0 };
    x.vel.set(0, 0, 0);
    x.root.position.copy(x.pos);
    // gameplay camera behind Xeno
    x.facingTarget = x.facing;
    x.facing = x.facingTarget = this.pod.root.rotation.y;
    this.cameraBehind(x);
    this.free = true;
  }

  /** gameplay camera over the robot's shoulder, on whichever side is clear of walls */
  cameraBehind(r) {
    const col = this.level.collider;
    const clear = (yaw) => { let n = 0; for (let d = 1; d <= 4.6; d += 0.5) if (!col.solidAt(new THREE.Vector3(r.pos.x + Math.sin(yaw) * d, r.pos.y + 1.15 + d * 0.33, r.pos.z + Math.cos(yaw) * d))) n++; return n; };
    const yA = r.facing + Math.PI + 0.75, yB = r.facing + Math.PI - 0.75;
    this.rig.tYaw = this.rig.yaw = clear(yA) >= clear(yB) ? yA : yB;
    this.rig.tPitch = this.rig.pitch = 0.32;
    this.rig.tDist = this.rig.dist = 4.6;
    this.rig.smoothTarget.set(r.pos.x, r.pos.y + this.rig.targetY, r.pos.z);
    this.rig.update(0, new Set(), r.pos);
  }

  // ------------------------------------------------------------------ Samur melts in the lava
  async meltdown(r) {
    if (this.moon?.active) { this.moon.killPlayer(r); return; }   // on the moon you re-materialise there instead
    if (r !== this.samur || this.respawning) return;
    this.respawning = true;
    const s = this.samur;
    s.auto = false; s.vel.set(0, 0, 0);
    this.cinema.hidePrompt();
    if (!(s.lavaDepth > 0.1) && this.weapons) {     // lasered: he blows apart (lava keeps the slow sink)
      this.weapons.shatter(s);
      await this.wait(6.5);
      await this.respawnSamur();
      return;
    }
    this.audio?.hiss(3.5, 0.7);
    this.audio?.blip(880, 0.16); setTimeout(() => this.audio?.blip(520, 0.16), 200); setTimeout(() => this.audio?.blip(330, 0.18), 420);
    // he just sinks
    await this.tween(3.4, (k) => { s.meltSink = k * k * (s.char.height + 0.6); });
    s.root.visible = false;
    await this.wait(1.4);
    await this.respawnSamur();
  }

  // a replacement rises out of his pod and marches out
  async respawnSamur() {
    this.beginCut();
    const pod = this.samurPod, s = this.samur, P2 = (x, y, z) => pod.local(x, y, z);
    this.active = true;
    this.cinema.letterbox(true);
    document.getElementById('hud').style.display = 'none';
    await this.shot(P2(2.8, 2.0, 6.4), P2(0, 1.4, 0), 0, { fov: 42 });
    pod.doorTarget = 0;                           // shut the door, build the next one below
    await this.wait(1.6);
    s.collider = null; s.meltSink = 0; s.sink = 0; s.lavaDepth = 0; s.lookAtPoint = null;
    s.vitals.reset();
    s.facing = s.facingTarget = pod.root.rotation.y;
    s.pos.copy(P2(0, pod.setPlatform(0), 0)); s.vel.set(0, 0, 0);
    s.root.visible = true;
    pod.flashing = true; pod.innerLight.intensity = 3;
    this.cinema.show('Z-BOT LINE', 'Replacement unit S3-13 deploying...');
    await this.wait(1.2);
    this.audio?.rumble(5.2);
    this.shot(P2(1.7, 1.0, 4.8), P2(0, 1.3, 0), 4.6);
    await this.tween(4.4, (k) => { const y = pod.setPlatform(ease(k)); s.pos.copy(P2(0, y, 0)); });
    pod.flashing = false;
    this.cinema.hide();
    this.audio?.hiss(2.4);
    pod.doorTarget = 1; pod.startFog();
    await this.wait(1.8);
    // march out
    s.collider = this.level.collider; s.walkState = { vz: 0 };
    s.home.copy(P2(0, 0, 2.6));
    s.ai = { mode: 'walk', target: P2(0, 0, 2.6), t: 5 };
    s.auto = true;
    this.shot(P2(3.0, 1.7, 5.8), P2(0, 1.1, 2.0), 3);
    await this.wait(3.0);
    s.auto = false; s.ai = { mode: 'idle', t: 3, target: null }; s.vel.set(0, 0, 0);
    s.facingTarget = pod.root.rotation.y;
    for (const line of RESPAWN) await this.speak(...line);
    this.cinema.hide();
    // back to the game
    this.active = false;
    this.cinema.letterbox(false);
    this.camera.fov = 45; this.camera.updateProjectionMatrix();
    document.getElementById('hud').style.display = '';
    const active = this.getActive?.() || s;
    for (const r of this.robots) r.auto = r !== active;
    this.cameraBehind(active);
    this.respawning = false;
    this.endCut();
  }

  skip() {
    if (!this.active || this.skipped || this.respawning) return;
    this.skipped = true;
    this.voice?.stop();
    this.tweens.forEach((t) => t.r?.()); this.tweens = [];
    this.waits.forEach((w) => w.r()); this.waits = [];
    this.cinema._advance?.(); this.cinema._advance?.();
    this.cinema.fade(false, 0.4);
    this.pod.doorTarget = 1; this.pod.doorOpen = 1; this.pod.flashing = false; this.pod.innerLight.intensity = 3;
    if (!this.wallChat) this.sendToWall();
    this.finish();
  }

  /** may the player switch robots right now? (finishes Samur's exit from his pod if it's under way) */
  canSwitch() {
    if (this.respawning || this.active || this.talking) return false;
    if (this.samurLeaving) this.releaseSamur();
    return this.samurFree;
  }
  releaseSamur() {
    const s = this.samur, col = this.level.collider;
    s.collider = col; s.walkState = { vz: 0 };
    s.pos.y = Math.max(s.pos.y, this.samurPod.root.position.y + 0.12);
    if (col.boxStuck?.(s.pos)) { const f = col.freeSpot(s.pos); if (f) s.pos.set(f.x, f.y, f.z); }
    this.samurLeaving = false; this.samurFree = true; this.opening = false;
  }
  /** purple Z-PRIME signal bars in the diagnostics panel (strong for now) */
  showSignal(strength = 4) {
    if (!document.getElementById('zsigCss')) {
      const st = document.createElement('style'); st.id = 'zsigCss';
      st.textContent = `#zsig span { color: #c08bff; } .zbars { display: inline-flex; gap: 2px; align-items: flex-end; justify-content: flex-end; min-width: 52px; height: 14px; }
        .zbars i { width: 4px; background: rgba(176,123,255,.18); }
        .zbars i.on { background: #b98aff; box-shadow: 0 0 6px #a06bff; }
        .zbars i.on:last-child { animation: zsig 3.4s infinite; } @keyframes zsig { 0%, 92%, 100% { opacity: 1 } 95% { opacity: .35 } }
        #zsig { animation: zsigIn 1.2s steps(6) 1; } @keyframes zsigIn { 0% { opacity: 0 } 100% { opacity: 1 } }`;
      document.head.appendChild(st);
    }
    let row = document.getElementById('zsig');
    if (!row) {
      row = document.createElement('div'); row.className = 'row'; row.id = 'zsig';
      row.innerHTML = '<span>Z-PRIME</span><b class="zbars">' + [4, 7, 10, 14].map((h) => `<i style="height:${h}px"></i>`).join('') + '</b>';
      document.querySelector('.tr')?.appendChild(row);
    }
    row.querySelectorAll('.zbars i').forEach((el, i) => el.classList.toggle('on', i < strength));
    this.zprimeLinked = true;
  }

  // ------------------------------------------------------------------ Z-PRIME link
  zprimeCheck() {
    const tv = this.zScreen;
    if (!tv || this.zprimeDone || !this.free || this.active || this.talking || this.respawning || this._saying) return;
    const me = this.getActive?.() || this.xeno;
    const p = tv.root.position;
    if (Math.hypot(me.pos.x - p.x, me.pos.z - p.z) < 3.6 && Math.abs(me.pos.y - (p.y - 2.6)) < 2.5) this.runZPrime();
  }

  async runZPrime() {
    this.beginCut();
    this.zprimeDone = true;
    this.active = true; this._saying = true;
    const { cinema } = this, tv = this.zScreen;
    cinema.hidePrompt();
    cinema.letterbox(true);
    document.getElementById('hud').style.display = 'none';
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(tv.root.quaternion), centre = tv.root.position.clone();
    const fov = 45, h = tv.width * 9 / 16;
    const fill = (h / 2) / Math.tan((fov / 2) * Math.PI / 180) * 0.82;            // screen fills the view
    // from wherever the camera is now, to in front of the screen, then right into it
    this.camPos.copy(this.camera.position);
    this.camLook.copy(this.camera.position).add(this.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(4));
    await this.shot(centre.clone().addScaledVector(n, fill * 2.6).setY(centre.y - 0.1), centre, 2.2, { fov });
    tv.intense = true;
    this.audio?.hiss(2.2, 0.25);
    await this.shot(centre.clone().addScaledVector(n, fill), centre, 2.0, { fov });
    await this.wait(1.2);
    // the TV becomes everything: static, black, then Z-PRIME's world
    await this.until(cinema.staticBurst(0.9));
    await this.until(cinema.fade(true, 0.35));
    this.zworld ||= new ZPrimeWorld(this.audio);
    this.zworld.reset();
    this.setView?.(this.zworld.scene, this.zworld.camera);
    this.inFarm = true;
    cinema.letterbox(false);
    cinema.fade(false, 2.2);
    await this.wait(1.4);
    for (const line of ZPRIME) await this.speak(...line);
    this.cinema.hide();
    await this.wait(1.6);
    // back out through the screen
    await this.until(cinema.staticBurst(0.8));
    this.inFarm = false;
    this.setView?.(null, null);
    this.audio?.loopLevel('drone', 0);
    cinema.letterbox(true);
    this.camPos.copy(centre.clone().addScaledVector(n, fill)); this.camLook.copy(centre);
    tv.intense = false;
    await this.shot(centre.clone().addScaledVector(n, fill * 4).setY(centre.y - 0.3), centre, 2.8, { fov: 48 });
    this.showSignal();
    await this.until(cinema.banner('LINK TO Z-PRIME ESTABLISHED', 3.4));
    for (const line of AFTER_ZPRIME) await this.speak(...line);
    this.cinema.hide();
    // back to play
    this.active = false; this._saying = false;
    cinema.letterbox(false);
    this.camera.fov = 45; this.camera.updateProjectionMatrix();
    document.getElementById('hud').style.display = '';
    const me = this.getActive?.() || this.xeno;
    this.cameraBehind(me);
    this.endCut();
  }

  /** walk up to Mr. Z and Emily at the TV and they talk shop (again after you've left and come back, max once a minute) */
  tvTalkCheck() {
    const w = this.wallChat;
    if (!w || !this.free || !this.anna?.script || this.anna.script.walkTo || this.z.script?.walkTo) return;
    const me = this.getActive?.() || this.xeno, mid = this.anna.pos.clone().lerp(this.z.pos, 0.5);
    const d = Math.hypot(me.pos.x - mid.x, me.pos.z - mid.z);
    if (d > 7) this.tvLeft = true;
    if (this.tvTalking || d > 3 || this.tvLeft === false || this.time - (this.tvTalkT ?? -999) < 60) return;
    if (this.talking || this.active || this.respawning || this._saying) return;
    this.tvTalkT = this.time; this.tvLeft = false; this.tvTalking = true; this._saying = true;
    const topic = TV_TOPICS[(this.tvTopic = ((this.tvTopic ?? -1) + 1)) % TV_TOPICS.length];
    (async () => {
      const a = this.anna, z = this.z, head = (n) => this.head(n);
      for (const [who, text] of topic) {
        if (this.talking) break;                     // Xeno started talking to them: let that take over
        const sp = who === 'Z' ? z : a, ls = sp === z ? a : z;
        this.npcs.direct(sp, { anim: who === 'Z' ? 'talk2' : 'talk', face: head(ls) });   // to each other
        this.npcs.direct(ls, { anim: 'listen', face: head(sp) });
        await this.speak(who, text);
      }
      if (!this.talking) {                           // (if Xeno took over, his conversation handles them)
        this.cinema.hide();
        for (const n of [a, z]) this.npcs.direct(n, { face: null, faceAngle: w.face, anim: 'idle' });   // back to the screen
      }
      this.tvTalking = false; this._saying = false;
    })();
  }

  /** a line spoken over gameplay (doesn't stop anything); skipped if a conversation is on */
  quip(who, text) {        // (named so it can't clash with say(line), which plays the intro lines)
    if (this.talking || this.active || this._saying) return;
    this._saying = true;
    this.speak(who, text).then(() => { this.cinema.hide(); this._saying = false; });
  }
  async fightQuip() {
    if (this.talking || this.active || this._saying) return;
    this._saying = true;
    for (const [who, text] of FIGHT) await this.speak(who, text);
    this.cinema.hide();
    this._saying = false;
  }

  toast(html, seconds = 2.2) { this.cinema.showPrompt(html); this.toastUntil = this.time + seconds; }

  interact() {
    if (this.target === 'pod') this.openSamurPod();
    else if (this.target === 'samur') this.talkToSamur();
    else if (this.target === 'humans') this.talkToHumans();
  }

  /** Xeno walks up to Emily and Mr. Z: they turn to him, thank him, and tell him to train first */
  async talkToHumans() {
    if (this.talking || this.active) return;
    this.talking = true;
    this.voice?.stop(); this.cinema.cancel?.();
    const a = this.anna, z = this.z, x = this.xeno, w = this.wallChat;
    const xHead = this.xenoHead();
    x.facingTarget = Math.atan2(a.pos.x - x.pos.x + (z.pos.x - a.pos.x) / 2, a.pos.z - x.pos.z + (z.pos.z - a.pos.z) / 2);
    for (const [who, text] of XENO_TALK) {
      const sp = who === 'Z' ? z : a, ls = sp === z ? a : z;
      this.npcs.direct(sp, { anim: who === 'Z' ? 'talk2' : 'talk', face: xHead });
      this.npcs.direct(ls, { anim: 'listen', face: xHead });
      x.lookAtPoint = this.head(sp);
      await this.speak(who, text);
    }
    this.cinema.hide();
    x.lookAtPoint = null;
    for (const n of [a, z]) this.npcs.direct(n, { face: null, faceAngle: w?.face, anim: 'idle' });
    this.talking = false;
    this.talkedHumans = true;
  }

  // ------------------------------------------------------------------ Samur's pod
  async openSamurPod() {
    if (this.opening || this.samurFree) return;
    this.opening = true;
    const pod = this.samurPod, s = this.samur;
    this.cinema.hidePrompt();
    pod.flashing = true;
    this.audio?.hiss(2.4);
    pod.doorTarget = 1;
    pod.startFog();
    await this.wait(2.2);
    pod.flashing = false;
    // he steps out and down off the base
    const out = pod.local(0, 0, 2.3);
    s.home.copy(out);
    s.ai = { mode: 'walk', target: out.clone(), t: 8 };
    s.wanderRadius = 3.5;
    s.auto = true;
    this.samurLeaving = true;
    this.leaveT = 0;
  }

  // keep the robots out of the pods' walls and standing on the pod bases (after they move)
  afterRobots(dt = 0) {
    // the first time Xeno climbs into the lava, the humans notice
    if (this.free && !this.bathQuip && !this.talking && (this.xeno.lavaDepth || 0) > 0.3) {
      this.bathT = (this.bathT || 0) + dt;
      if (this.bathT > 2.5) {
        this.bathQuip = true;
        (async () => {
          for (const [who, text] of BATH) { if (this.talking) break; await this.speak(who, text); }
          this.cinema.hide();
        })();
      }
    }
    const s = this.samur;
    if (this.samurLeaving && s) {
      const l = this.samurPod.root.worldToLocal(s.pos.clone());
      s.pos.y = this.samurPod.root.position.y + (Math.hypot(l.x, l.z) < 1.2 ? this.samurPod.platformTopHigh : 0.02);
      this.leaveT = (this.leaveT || 0) + dt;
      // collision back on as soon as he's out of the pod (or stopped walking / taking too long)
      if (Math.hypot(l.x, l.z) > 1.35 || s.ai.mode !== 'walk' || this.leaveT > 6) this.releaseSamur();
    }
    for (const r of [this.xeno, this.samurFree ? s : null]) {
      if (!r || !r.collider) continue;
      for (const pod of this.pods || []) {
        if (pod.pushOut(r.pos, 0.42)) r.root.position.copy(r.pos);
        // stand on the pod base rather than sinking to the floor inside it
        const l = pod.root.worldToLocal(r.pos.clone());
        if (Math.hypot(l.x, l.z) < 1.15) {
          const top = pod.root.position.y + pod.platformTopHigh;
          if (r.pos.y < top) { r.pos.y = top; if (r.walkState) r.walkState.vz = 0; r.root.position.copy(r.pos); }
        }
      }
    }
  }

  // ------------------------------------------------------------------ talking to Samur
  async talkToSamur() {
    if (this.talking) return;
    this.talking = true;
    const s = this.samur, x = this.xeno;
    s.auto = false;
    const sHead = () => s.pos.clone().setY(s.pos.y + s.char.height * 0.9);
    s.facingTarget = Math.atan2(x.pos.x - s.pos.x, x.pos.z - s.pos.z);
    x.facingTarget = Math.atan2(s.pos.x - x.pos.x, s.pos.z - x.pos.z);
    this.cinema.hidePrompt();
    x.auto = false;
    for (const [who, text] of SAMUR) {
      s.lookAtPoint = this.xenoHead(); x.lookAtPoint = sHead();
      await this.speak(who, text);
    }
    this.cinema.hide();
    s.lookAtPoint = null; x.lookAtPoint = null;
    const active = this.getActive?.() || x;
    for (const r of this.robots) r.auto = r !== active;
    s.ai.t = 6; x.ai.t = 6;
    this.talking = false;
    this.talkedSamur = true;
  }

  // ------------------------------------------------------------------ per frame
  /** during a Super Melee: only the clock, the waits and the tweens (the screen fades and flashes run on them);
   *  none of the story -- pods, screens, beacons, Samur, quips -- moves or reacts */
  updateTimers(dt) {
    this.time += dt;
    for (let i = this.waits.length - 1; i >= 0; i--) if (this.time >= this.waits[i].t) { this.waits[i].r(); this.waits.splice(i, 1); }
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      if (tw.cam) continue;                                   // (story camera moves wait for the story)
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      tw.fn(k);
      if (k >= 1) { this.tweens.splice(i, 1); tw.r(); }
    }
  }

  update(dt) {
    this.time += dt;
    for (const pod of this.pods || []) pod.update(dt, this.time);
    if (this.screens?.length) {
      // only repaint screens that are in view and near enough to read
      this._fr ||= new THREE.Frustum(); this._pm ||= new THREE.Matrix4();
      this.camera.updateMatrixWorld();
      this._fr.setFromProjectionMatrix(this._pm.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
      for (const s of this.screens) {
        const on = !this.inFarm && s.root.position.distanceTo(this.camera.position) < 45 && this._fr.intersectsObject(s.screenMesh);
        s.update(dt, on);
      }
    }
    if (this.inFarm && this.zworld) { this.zworld.update(dt); try { this.audio?.loopLevel('drone', 1); } catch { /* ignore */ } }
    this.zprimeCheck();
    // beacon blips in time with the flashes
    if (this.pod?.flashing) {
      const ph = (this.pod.t * 1.6) % 1;
      if (this._lastPh !== undefined && ph < this._lastPh) this.audio?.blip(620);
      this._lastPh = ph;
    }
    for (let i = this.waits.length - 1; i >= 0; i--) if (this.time >= this.waits[i].t) { this.waits[i].r(); this.waits.splice(i, 1); }
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur), e = ease(k);
      if (tw.cam) {
        this.camPos.lerpVectors(tw.p0, tw.p1, e); this.camLook.lerpVectors(tw.l0, tw.l1, e);
        this.camera.fov = tw.fov0 + (tw.fov1 - tw.fov0) * e; this.camera.updateProjectionMatrix();
      } else tw.fn(k);
      if (k >= 1) { this.tweens.splice(i, 1); tw.r(); }
    }
    if (this.active) {
      // never shoot through a wall: if one is between the subject and the camera, come in front of it
      const col = this.level.collider;
      let cam = this.camPos;
      if (col?.lineTrace) {
        const tr = col.lineTrace(this.camLook, this.camPos);
        if (tr.fraction < 1) {
          const d = this.camLook.distanceTo(this.camPos);
          cam = this.camLook.clone().lerp(this.camPos, Math.max(0.1, tr.fraction - 0.35 / Math.max(d, 0.01)));
        }
      }
      this.camera.position.copy(cam);
      this.camera.lookAt(this.camLook);
      // keep Xeno on the lift until the cutscene ends
      if (this.pod && !this.xeno.collider) this.xeno.vel.set(0, 0, 0);
    }
    // the wall conversation: swap talker every few seconds
    this.tvTalkCheck();
    if (this.wallChat && !this.tvTalking && this.anna?.script && !this.anna.script.walkTo && !this.z.script?.walkTo) {
      this.wallChat.t += dt;
      const annaTalks = Math.floor(this.wallChat.t / 4.5) % 2 === 0;
      this.anna.script.anim = annaTalks ? 'talk' : 'listen';
      this.z.script.anim = annaTalks ? 'listen' : 'talk2';
    }
    // interact prompts (Q)
    this.target = null;
    const me = this.getActive?.() || this.xeno;
    if (this.free && !this.talking && !this.respawning && this.samur) {
      if (!this.samurFree) {
        if (!this.opening && this.xeno.pos.distanceTo(this.samurPod.root.position) < 3.0) this.target = 'pod';
      } else if (this.samur.pos.distanceTo(this.xeno.pos) < 2.4) this.target = 'samur';
    }
    // Xeno beside Emily and Mr. Z (once they're settled at their screen)
    if (!this.target && this.free && !this.talking && !this.respawning && me === this.xeno && this.wallChat
      && this.anna?.script && !this.anna.script.walkTo && !this.z.script?.walkTo) {
      const mid = this.anna.pos.clone().lerp(this.z.pos, 0.5);
      if (Math.hypot(me.pos.x - mid.x, me.pos.z - mid.z) < 3.2) this.target = 'humans';
    }
    if (this.time < (this.toastUntil || 0)) { /* a toast (voice change) is showing */ }
    else if (this.target === 'pod') this.cinema.showPrompt('<b>Q</b> — OPEN POD');
    else if (this.target === 'samur') this.cinema.showPrompt(me === this.samur ? '<b>Q</b> — TALK TO XENO' : '<b>Q</b> — TALK TO SAMUR');
    else if (this.target === 'humans') this.cinema.showPrompt('<b>Q</b> — TALK TO DR. EMILY &amp; MR. Z');
    else this.cinema.hidePrompt();
  }
}
