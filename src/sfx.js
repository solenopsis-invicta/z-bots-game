// Robot sound.
//
// Servo (assets/sfx/servo.wav, seven servo runs): one steady stretch is cut into a seamless
// loop (tail crossfaded into head). Every robot gets an arm-servo voice whose volume and
// pitch follow how fast its arm joints turn (robot.servo.arms, rad/s): swinging, elbow
// bends and forearm twists. Silent at rest.
//
// Steps (assets/sfx/steps.mp3, three heavy mech stomps): sliced into three one-shots. The
// robot calls step() at the instant a foot plants (end of that leg's swing in the gait);
// a stomp plays from that side of the robot, round-robin through the variants with a
// little pitch jitter so consecutive steps never sound identical.
import * as THREE from 'three';

const SERVO_LOOP = { from: 5.0, to: 7.8 };          // run 2: the brightest, steadiest whine
const STEP_SLICES = [[0.04, 1.0], [1.04, 2.0], [2.04, 2.77]];

export class RobotAudio {
  constructor(camera) {
    this.listener = new THREE.AudioListener();
    camera.add(this.listener);
    this.ctx = this.listener.context;
    this.voices = [];      // arm servo loops
    this.feet = new Map(); // robot -> { pool, next }
    this.servoLoop = null;
    this.steps = null;
    this.muted = false;
    this.servoVolume = 0.55;
    this.stepVolume = 0.9;
    // everything we make ourselves goes through one compressor (a pile of explosions can't clip or overload),
    // and one-shot sounds spend from a small budget that refills over time (a chaotic second can't start
    // dozens of little synth graphs at once)
    this.master = this.ctx.createDynamicsCompressor();
    this.master.threshold.value = -16; this.master.knee.value = 10; this.master.ratio.value = 8;
    this.master.attack.value = 0.003; this.master.release.value = 0.25;
    this.master.connect(this.ctx.destination);
    this._tokens = 14; this._tokT = 0;
  }

  /** may a one-shot sound start now? (cost: how heavy it is) -- ~30 a second at most, 14 in a burst */
  _ok(cost = 1) {
    const now = this.ctx.currentTime;
    this._tokens = Math.min(14, this._tokens + (now - this._tokT) * 30); this._tokT = now;
    if (this._tokens < cost) return false;
    this._tokens -= cost; return true;
  }

  async load(servoUrl, stepsUrl) {
    const [servo, steps] = await Promise.all([servoUrl, stepsUrl].map(async (u) =>
      this.ctx.decodeAudioData(await (await fetch(u)).arrayBuffer())));
    this.servoLoop = this.makeLoop(servo, SERVO_LOOP.from, SERVO_LOOP.to);
    this.steps = STEP_SLICES.map(([a, b]) => this.slice(steps, a, b));
    for (const v of this.voices) this.start(v);
  }

  // cut [t0, t1] and crossfade its last `xf` seconds over its start (equal power) so it loops cleanly
  makeLoop(src, t0, t1, xf = 0.18) {
    const sr = src.sampleRate;
    const a = Math.floor(t0 * sr), b = Math.floor(t1 * sr), f = Math.floor(xf * sr);
    const len = b - a - f;
    const out = this.ctx.createBuffer(src.numberOfChannels, len, sr);
    for (let c = 0; c < src.numberOfChannels; c++) {
      const s = src.getChannelData(c), d = out.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = s[a + i];
      for (let i = 0; i < f; i++) {
        const t = i / f;
        d[i] = s[a + i] * Math.sin(t * Math.PI / 2) + s[b - f + i] * Math.cos(t * Math.PI / 2);
      }
    }
    return out;
  }

  // one-shot slice, mixed to mono (the panner places it) with a short fade-out tail
  slice(src, t0, t1, fade = 0.12) {
    const sr = src.sampleRate;
    const a = Math.floor(t0 * sr), len = Math.min(src.length - a, Math.floor((t1 - t0) * sr)), f = Math.floor(fade * sr);
    const out = this.ctx.createBuffer(1, len, sr);
    const d = out.getChannelData(0);
    for (let c = 0; c < src.numberOfChannels; c++) {
      const s = src.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] += s[a + i] / src.numberOfChannels;
    }
    for (let i = 0; i < f; i++) d[len - 1 - i] *= i / f;
    return out;
  }

  attach(robot) {
    // arm servo, at shoulder height
    const pa = new THREE.PositionalAudio(this.listener);
    pa.setRefDistance(4);
    pa.setRolloffFactor(1.1);
    pa.position.set(0, 1.75, 0);
    robot.root.add(pa);
    const v = { robot, pa, started: false, phase: Math.random() };
    this.voices.push(v);
    if (this.servoLoop) this.start(v);

    // feet: a small pool of one-shot voices per side so overlapping stomps don't cut off
    const pool = { R: [], L: [] };
    for (const side of ['R', 'L']) {
      for (let i = 0; i < 2; i++) {
        const s = new THREE.PositionalAudio(this.listener);
        s.setRefDistance(5);
        s.setRolloffFactor(1.0);
        s.position.set(side === 'R' ? 0.35 : -0.35, 0.1, 0);   // rig naming: R limbs are on +x
        robot.root.add(s);
        pool[side].push(s);
      }
    }
    this.feet.set(robot, { pool, next: { R: 0, L: 0 }, variant: Math.floor(Math.random() * 3) });
  }

  /** stop a body's sounds and forget it (a fighter removed from the scene) */
  detach(robot) {
    for (const v of this.voices.filter((o) => o.robot === robot)) { try { if (v.pa.isPlaying) v.pa.stop(); } catch { /* */ } v.pa.removeFromParent(); }
    this.voices = this.voices.filter((o) => o.robot !== robot);
    const f = this.feet.get(robot);
    if (f) { for (const s of [...f.pool.R, ...f.pool.L]) { try { if (s.isPlaying) s.stop(); } catch { /* */ } s.removeFromParent(); } this.feet.delete(robot); }
  }

  start(v) {
    if (v.started || !this.servoLoop) return;
    v.pa.setBuffer(this.servoLoop);
    v.pa.setLoop(true);
    v.pa.setVolume(0);
    v.pa.offset = v.phase * this.servoLoop.duration;  // two robots never sound identical
    v.pa.play();
    v.started = true;
  }

  // a foot just planted. intensity 0..1 (walking speed); pitch: per-character weight
  step(robot, side, intensity = 1, pitch = 1) {
    if (!this.steps || this.muted || this.ctx.state !== 'running') return;
    const f = this.feet.get(robot);
    if (!f) return;
    const voice = f.pool[side][f.next[side]];
    f.next[side] = (f.next[side] + 1) % f.pool[side].length;
    f.variant = (f.variant + 1 + Math.floor(Math.random() * 2)) % this.steps.length;
    if (voice.isPlaying) voice.stop();
    voice.setBuffer(this.steps[f.variant]);
    voice.setLoop(false);
    voice.setPlaybackRate(pitch * (0.94 + Math.random() * 0.1));
    voice.setVolume(this.stepVolume * (0.45 + 0.55 * THREE.MathUtils.clamp(intensity, 0, 1)));
    voice.play();
  }

  // ---- synthesized cutscene effects (no sound files needed) ----------------------------
  _noise(seconds) {
    const n = Math.floor(this.ctx.sampleRate * seconds), b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { last = last * 0.96 + (Math.random() * 2 - 1) * 0.04; d[i] = last * 6 + (Math.random() * 2 - 1) * 0.15; }
    return b;
  }
  _out(gain) { const g = this.ctx.createGain(); g.gain.value = 0; g.connect(this.master); return g; }

  /** deep machinery rumble (lift / floor) */
  rumble(seconds = 4, level = 0.9) {
    if (!this._ok(2)) return;                     // (the burst budget)
    if (this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime, out = this._out();
    const src = this.ctx.createBufferSource(); src.buffer = this._noise(seconds + 1);
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 110; lp.Q.value = 0.8;
    const osc = this.ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 38;
    const og = this.ctx.createGain(); og.gain.value = 0.18;
    const olp = this.ctx.createBiquadFilter(); olp.type = 'lowpass'; olp.frequency.value = 90;
    src.connect(lp).connect(out); osc.connect(olp).connect(og).connect(out);
    out.gain.setValueAtTime(0, now);
    out.gain.linearRampToValueAtTime(level, now + 0.8);
    out.gain.setValueAtTime(level, now + seconds - 1.2);
    out.gain.linearRampToValueAtTime(0, now + seconds);
    osc.frequency.linearRampToValueAtTime(52, now + seconds);
    src.start(now); osc.start(now); src.stop(now + seconds + 0.1); osc.stop(now + seconds + 0.1);
  }

  /** pneumatic door hiss */
  hiss(seconds = 2.2, level = 0.5) {
    if (!this._ok(1)) return;                     // (the burst budget)
    if (this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime, out = this._out();
    const src = this.ctx.createBufferSource();
    const n = Math.floor(this.ctx.sampleRate * seconds), b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    src.buffer = b;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 0.6;
    src.connect(bp).connect(out);
    out.gain.setValueAtTime(0, now);
    out.gain.linearRampToValueAtTime(level, now + 0.05);
    out.gain.exponentialRampToValueAtTime(0.001, now + seconds);
    bp.frequency.exponentialRampToValueAtTime(900, now + seconds);
    src.start(now); src.stop(now + seconds);
  }

  /** continuous filtered-noise loops whose level is set every frame: 'fan' (cooling), 'sizzle' (lava) */
  loopLevel(name, v) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._loops = this._loops || {};
    let L = this._loops[name];
    if (!L) {
      let buf = this._noise(3);
      if (name === 'sizzle') {
        const n = Math.floor(this.ctx.sampleRate * 3); buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.02 ? 1 : 0.35);   // crackle
      }
      const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;   // a source's buffer can only be set once
      const f = this.ctx.createBiquadFilter();
      f.type = name === 'fan' ? 'bandpass' : name === 'beam' ? 'bandpass' : 'highpass';
      f.frequency.value = name === 'fan' ? 380 : name === 'beam' ? 1400 : 2600; f.Q.value = name === 'beam' ? 2.5 : 0.8;
      const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master); src.start();
      if (name === 'drone') {                     // Z-PRIME's machine hall: deep detuned hum
        f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 0.7;
        for (const [fr, ty] of [[55, 'sawtooth'], [55.6, 'sawtooth'], [82.4, 'triangle'], [110.3, 'sine']]) {
          const o = this.ctx.createOscillator(); o.type = ty; o.frequency.value = fr;
          const og = this.ctx.createGain(); og.gain.value = 0.22; o.connect(og).connect(f); o.start();
        }
      }
      if (name === 'beam') {                      // electric hum under the hiss
        const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 96;
        const o2 = this.ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 193;
        const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
        const og = this.ctx.createGain(); og.gain.value = 0.35;
        o.connect(lp); o2.connect(lp); lp.connect(og).connect(g); o.start(); o2.start();
      }
      L = this._loops[name] = { g, f };
    }
    const now = this.ctx.currentTime, tgt = this.muted ? 0 : v;
    L.g.gain.setTargetAtTime(tgt * (name === 'fan' ? 0.5 : name === 'beam' ? 0.32 : name === 'drone' ? 0.6 : 0.18), now, name === 'beam' ? 0.05 : name === 'drone' ? 1.2 : 0.25);
    if (name === 'fan') L.f.frequency.setTargetAtTime(260 + v * 900, now, 0.5);
  }

  /** a machine jumping: 'up' = hydraulic thunk + piston hiss + servo whine; 'land' = a heavy metal clank */
  hydraulic(kind = 'up', level = 0.6) {
    if (!this._ok(1)) return;                     // (the burst budget)
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime, out = this._out(1);
    out.gain.setValueAtTime(level, now); out.gain.exponentialRampToValueAtTime(0.001, now + (kind === 'up' ? 0.55 : 0.4));
    // the thunk: a low knock that drops in pitch
    const o = this.ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(kind === 'up' ? 95 : 70, now); o.frequency.exponentialRampToValueAtTime(kind === 'up' ? 38 : 30, now + 0.18);
    const og = this.ctx.createGain(); og.gain.setValueAtTime(1, now); og.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    o.connect(og).connect(out); o.start(now); o.stop(now + 0.3);
    // metal: a short inharmonic ring
    for (const [f, d] of kind === 'up' ? [[410, 0.12], [690, 0.09]] : [[260, 0.3], [530, 0.22], [1170, 0.12]]) {
      const m = this.ctx.createOscillator(); m.type = 'square'; m.frequency.value = f * (0.97 + Math.random() * 0.06);
      const mg = this.ctx.createGain(); mg.gain.setValueAtTime(0.12, now); mg.gain.exponentialRampToValueAtTime(0.001, now + d);
      const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 1.5; bp.Q.value = 6;
      m.connect(bp).connect(mg).connect(out); m.start(now); m.stop(now + d + 0.02);
    }
    // the piston: a burst of air (take-off) or a short scrape (landing)
    const n = this.ctx.createBufferSource(); n.buffer = this._noise(0.6);
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(kind === 'up' ? 3200 : 1400, now); f.Q.value = 1.2;
    if (kind === 'up') f.frequency.exponentialRampToValueAtTime(900, now + 0.45);
    const ng = this.ctx.createGain(); ng.gain.setValueAtTime(0.0001, now); ng.gain.linearRampToValueAtTime(kind === 'up' ? 0.5 : 0.25, now + 0.03); ng.gain.exponentialRampToValueAtTime(0.001, now + (kind === 'up' ? 0.5 : 0.2));
    n.connect(f).connect(ng).connect(out); n.start(now); n.stop(now + 0.6);
    if (kind === 'up') {                           // servo whine winding up under it
      const w = this.ctx.createOscillator(); w.type = 'sawtooth';
      w.frequency.setValueAtTime(180, now); w.frequency.exponentialRampToValueAtTime(520, now + 0.3);
      const wl = this.ctx.createBiquadFilter(); wl.type = 'lowpass'; wl.frequency.value = 1400;
      const wg = this.ctx.createGain(); wg.gain.setValueAtTime(0.06, now); wg.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      w.connect(wl).connect(wg).connect(out); w.start(now); w.stop(now + 0.4);
    }
  }

  /** a saw motor: whine pitch follows the blade speed (rad/s), level 0..1; call every frame */
  sawWhine(speed, level = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    let W = this._saw;
    if (!W) {
      const o = this.ctx.createOscillator(); o.type = 'sawtooth';
      const o2 = this.ctx.createOscillator(); o2.type = 'square';
      const n = this.ctx.createBufferSource(); n.buffer = this._noise(2); n.loop = true;
      const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3;
      const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3000;
      const og = this.ctx.createGain(); og.gain.value = 0.5; const ng = this.ctx.createGain(); ng.gain.value = 0.35;
      const g = this.ctx.createGain(); g.gain.value = 0;
      o.connect(og); o2.connect(og); og.connect(bp); n.connect(hp).connect(ng).connect(g); bp.connect(g); g.connect(this.master);
      o.start(); o2.start(); n.start();
      W = this._saw = { o, o2, bp, g };
    }
    const now = this.ctx.currentTime, s = Math.abs(speed);
    const f = 70 + s * 22;
    W.o.frequency.setTargetAtTime(f, now, 0.08); W.o2.frequency.setTargetAtTime(f * 1.5, now, 0.08); W.bp.frequency.setTargetAtTime(f * 3, now, 0.08);
    W.g.gain.setTargetAtTime(this.muted ? 0 : level * Math.min(1, s / 40) * 0.22, now, 0.06);
  }

  /** laser charge-up: rising whine over `seconds` */
  laserCharge(seconds = 1) {
    if (!this._ok(1)) return;                     // (the burst budget)
    if (this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime, out = this._out();
    const o = this.ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(180, now); o.frequency.exponentialRampToValueAtTime(1900, now + seconds);
    const o2 = this.ctx.createOscillator(); o2.type = 'sine';
    o2.frequency.setValueAtTime(360, now); o2.frequency.exponentialRampToValueAtTime(3800, now + seconds);
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000;
    o.connect(lp); o2.connect(lp); lp.connect(out);
    out.gain.setValueAtTime(0, now); out.gain.linearRampToValueAtTime(0.09, now + seconds * 0.9); out.gain.linearRampToValueAtTime(0, now + seconds + 0.08);
    o.start(now); o2.start(now); o.stop(now + seconds + 0.1); o2.stop(now + seconds + 0.1);
  }

  /** lightning crackle */
  /** an energy-rifle blast (the space marine's full-auto rifle): a falling "pew" through a short metallic comb
   *  (the twang) with a click on the front. Rendered ONCE (offline) into a few variations; each shot is then
   *  one buffer playing through one gain, and only a handful at a time -- four marines on full auto would
   *  otherwise build ~36 little synth graphs a second and choke the browser's audio thread. level: 0..1 */
  blaster(level = 1) {
    if (this.muted || this.ctx.state !== 'running' || level <= 0.01) return;
    if (!this._blastBufs) { this._renderBlasts(); return; }
    if (!this._blastBufs.length || (this._blastVoices || 0) >= 6 || !this._ok(0.5)) return;
    const c = this.ctx, now = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this._blastBufs[Math.floor(Math.random() * this._blastBufs.length)];
    src.playbackRate.value = 0.97 + Math.random() * 0.06;
    const g = c.createGain(); g.gain.value = 0.42 * level;
    src.connect(g).connect(this.master);
    this._blastVoices = (this._blastVoices || 0) + 1;
    src.onended = () => { this._blastVoices--; try { g.disconnect(); } catch { /* */ } };
    src.start(now);
  }
  _renderBlasts() {
    this._blastBufs = [];
    const sr = this.ctx.sampleRate, T = 0.26, len = Math.ceil(sr * (T + 0.08));
    for (const p of [0.94, 0.99, 1.04, 1.09]) {
      const c = new OfflineAudioContext(1, len, sr);
      const out = c.createGain(); out.connect(c.destination);
      const bus = c.createGain();
      const dl = c.createDelay(0.05); dl.delayTime.value = 0.0027 / p; const fb = c.createGain(); fb.gain.value = 0.58;
      bus.connect(dl); dl.connect(fb).connect(dl);
      const mix = c.createGain(); mix.gain.value = 0.8; bus.connect(mix); dl.connect(mix);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(2600 * p, 0); bp.frequency.exponentialRampToValueAtTime(420 * p, T); bp.Q.value = 0.9;
      mix.connect(bp).connect(out);
      for (const [type, f0, f1, gv] of [['sawtooth', 2300, 150, 0.5], ['square', 3400, 230, 0.22], ['sine', 1250, 95, 0.55]]) {
        const o = c.createOscillator(); o.type = type;
        o.frequency.setValueAtTime(f0 * p, 0); o.frequency.exponentialRampToValueAtTime(f1 * p, T);
        const og = c.createGain(); og.gain.value = gv; o.connect(og).connect(bus); o.start(0); o.stop(T + 0.05);
      }
      const nb = c.createBuffer(1, Math.floor(sr * 0.03), sr), nd = nb.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      const n = c.createBufferSource(); n.buffer = nb;
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
      const ng = c.createGain(); ng.gain.setValueAtTime(0.7, 0); ng.gain.exponentialRampToValueAtTime(0.001, 0.025);
      n.connect(hp).connect(ng).connect(out); n.start(0);
      out.gain.setValueAtTime(0.0001, 0); out.gain.exponentialRampToValueAtTime(1, 0.004); out.gain.exponentialRampToValueAtTime(0.001, T + 0.04);
      c.startRendering().then((buf) => this._blastBufs.push(buf)).catch((e) => console.warn('blaster render', e));
    }
  }

  zap() {
    if (!this._ok(2)) return;                     // (the burst budget)
    if (this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime, out = this._out();
    const n = Math.floor(this.ctx.sampleRate * 0.7), b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
    let burst = 0;
    for (let i = 0; i < n; i++) { if (Math.random() < 0.004) burst = 1; burst *= 0.995; d[i] = (Math.random() * 2 - 1) * (0.15 + burst); }
    const src = this.ctx.createBufferSource(); src.buffer = b;
    const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 700;
    src.connect(hp).connect(out);
    out.gain.setValueAtTime(0.5, now); out.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    src.start(now); src.stop(now + 0.7);
    // distant thunder
    const th = this.ctx.createBufferSource(); th.buffer = this._noise(2);
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160;
    const tg = this._out(); th.connect(lp).connect(tg);
    tg.gain.setValueAtTime(0, now + 0.05); tg.gain.linearRampToValueAtTime(0.5, now + 0.2); tg.gain.exponentialRampToValueAtTime(0.001, now + 1.9);
    th.start(now); th.stop(now + 2);
  }

  /** rocket launch */
  whoosh() {
    if (!this._ok(1)) return;                     // (the burst budget)
    if (this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime, out = this._out();
    const src = this.ctx.createBufferSource(); src.buffer = this._noise(1.2);
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(300, now); bp.frequency.exponentialRampToValueAtTime(2400, now + 0.5);
    src.connect(bp).connect(out);
    out.gain.setValueAtTime(0, now); out.gain.linearRampToValueAtTime(0.7, now + 0.04); out.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
    src.start(now); src.stop(now + 1.2);
  }

  /** explosion */
  boom() {
    if (!this._ok(2)) return;                     // (the burst budget)
    if (this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime, out = this._out();
    const n = Math.floor(this.ctx.sampleRate * 2.2), b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1);
    const src = this.ctx.createBufferSource(); src.buffer = b;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2200, now); lp.frequency.exponentialRampToValueAtTime(90, now + 1.6);
    src.connect(lp).connect(out);
    const thump = this.ctx.createOscillator(); thump.type = 'sine';
    thump.frequency.setValueAtTime(90, now); thump.frequency.exponentialRampToValueAtTime(32, now + 0.5);
    const tg = this.ctx.createGain(); tg.gain.setValueAtTime(0.9, now); tg.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    thump.connect(tg).connect(out);
    out.gain.setValueAtTime(1.0, now); out.gain.exponentialRampToValueAtTime(0.001, now + 2.1);
    src.start(now); src.stop(now + 2.2); thump.start(now); thump.stop(now + 0.75);
  }

  /** short alarm blip, for the beacon */
  /** VOID alerts (a Void unit's weapon overheating, coming back online, its process going critical): glitchy,
   *  tonal, electronic. Phrygian notes over a low G (the half-step above the root is the unease), detuned square +
   *  saw through a squelchy resonant filter, an FM warble, the pitch jumping sample-and-hold style, stutters
   *  (hard retriggers) and a random place in the stereo field for each note.
   *    kind 'overheat': a warbling alarm that stutters and collapses downward
   *         'online'  : a corrupted rising reboot arpeggio
   *         'critical': a crazed cascade, up and down at once */
  voidAlarm(kind = 'overheat', level = 0.07) {
    if (!this._ok(4)) return;                     // (the burst budget)
    if (this.muted || this.ctx.state !== 'running') return;
    const c = this.ctx, t0 = c.currentTime, SCALE = [0, 1, 3, 5, 7, 8, 10, 12, 13, 15, 17, 19, 20, 24];
    const note = (semi, at, dur, o = {}) => {
      const f = 196 * Math.pow(2, semi / 12), now = t0 + at;
      const out = this._out(), pan = c.createStereoPanner(); pan.pan.value = (Math.random() * 2 - 1) * 0.85;
      out.disconnect(); out.connect(pan).connect(this.master);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(o.cut || 3200, now); lp.Q.value = 7; lp.connect(out);
      if (o.sweep) lp.frequency.exponentialRampToValueAtTime(260, now + dur);
      const mod = c.createOscillator(); mod.type = 'square'; mod.frequency.value = o.warble || 20 + Math.random() * 60;
      const md = c.createGain(); md.gain.value = f * (o.depth ?? 0.04); mod.connect(md);
      for (const [type, det, g] of [['square', 0, 0.55], ['sawtooth', 9 + Math.random() * 10, 0.4]]) {
        const osc = c.createOscillator(); osc.type = type; osc.detune.value = det;
        osc.frequency.setValueAtTime(f, now);
        const n = o.hold ?? 3;                                    // sample-and-hold jumps between scale neighbours
        for (let k = 1; k < n; k++) osc.frequency.setValueAtTime(f * Math.pow(2, (SCALE[Math.floor(Math.random() * 5)] - 3) / 12), now + (dur * k) / n);
        if (o.fall) osc.frequency.exponentialRampToValueAtTime(f / o.fall, now + dur);
        if (o.rise) osc.frequency.exponentialRampToValueAtTime(f * o.rise, now + dur);
        md.connect(osc.frequency);
        const og = c.createGain(); og.gain.value = g; osc.connect(og).connect(lp);
        osc.start(now); osc.stop(now + dur + 0.03);
      }
      mod.start(now); mod.stop(now + dur + 0.03);
      const hits = o.stutter || 1, seg = dur / hits, L = level * (o.gain ?? 1);
      out.gain.setValueAtTime(0, now);
      for (let k = 0; k < hits; k++) { const a = now + k * seg; out.gain.setValueAtTime(L * (k % 2 ? 0.6 : 1), a); out.gain.setValueAtTime(0, a + seg * 0.78); }
    };
    if (kind === 'overheat') {
      // two-note alarm (root against the half-step above), warbling, stuttering, then it all collapses
      const seq = [[13, 0.13], [12, 0.13], [13, 0.13], [12, 0.13], [1, 0.11], [0, 0.11]];
      let t = 0;
      seq.forEach(([n, d], i) => { note(n + 12, t, d, { warble: 9 + i * 6, depth: 0.03 + i * 0.015, stutter: Math.random() < 0.5 ? 3 : 1, hold: 2 }); t += d + 0.012; });
      note(12, t, 0.42, { fall: 6, sweep: true, depth: 0.12, warble: 45, stutter: 5, gain: 1.1 });
    } else if (kind === 'online') {
      // a reboot: a rising arpeggio that skips and repeats like a corrupted boot sequence
      const steps = [0, 3, 7, 12, 7, 13, 15, 19, 24];
      steps.forEach((n, i) => { const rep = Math.random() < 0.3; note(n + 12, i * 0.055, 0.05, { hold: 2, stutter: rep ? 2 : 1, depth: 0.02, gain: 0.8 }); });
      note(24 + 12, steps.length * 0.055, 0.16, { rise: 1.06, depth: 0.05, warble: 70, gain: 0.7 });
    } else {
      // critical: two lines at once, one climbing and one falling, with stutters everywhere
      for (let i = 0; i < 10; i++) {
        note(SCALE[i] + 12, i * 0.045, 0.06, { stutter: 2, hold: 3, depth: 0.08 });
        note(SCALE[13 - i] + 12, i * 0.045 + 0.02, 0.06, { stutter: 3, hold: 2, depth: 0.1, gain: 0.7 });
      }
      note(1, 0.48, 0.5, { fall: 3, sweep: true, depth: 0.2, warble: 33, stutter: 6, gain: 1.2 });
    }
  }

  blip(freq = 660, level = 0.12) {
    if (!this._ok(0.5)) return;                     // (the burst budget)
    if (this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime, out = this._out();
    const o = this.ctx.createOscillator(); o.type = 'square'; o.frequency.value = freq;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    o.connect(lp).connect(out);
    out.gain.setValueAtTime(0, now); out.gain.linearRampToValueAtTime(level, now + 0.01);
    out.gain.setValueAtTime(level, now + 0.09); out.gain.linearRampToValueAtTime(0, now + 0.14);
    o.start(now); o.stop(now + 0.16);
  }

  // browsers only allow audio after a user gesture
  unlock() {
    if (this.ctx.state !== 'running') this.ctx.resume();
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  update() {
    const now = this.ctx.currentTime;
    for (const v of this.voices) {
      if (!v.started || !v.pa.source) continue;
      const speed = v.robot.servo?.arms || 0;                            // rad/s across the arm joints
      const drive = THREE.MathUtils.clamp((speed - 0.15) / 2.6, 0, 1);    // dead zone for idle sway
      v.pa.gain.gain.setTargetAtTime(this.muted ? 0 : this.servoVolume * Math.pow(drive, 0.8), now, 0.06);
      v.pa.source.playbackRate.setTargetAtTime(0.88 + 0.32 * drive, now, 0.08);
    }
  }
}
