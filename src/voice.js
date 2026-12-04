// Spoken dialogue: plays the Piper-rendered clips (assets/voices, built by tools/voices/build.py).
// Humans play clean; Xeno goes through a robot effects chain that depends on the chosen voice:
//   male    ring-modulated, metallic comb, a little grit
//   female  same idea, brighter and faster ring
//   deep    pitched way down, slow heavy ring mod, booming echo (the classic toy-villain robot)
const XENO_VOICES = ['male', 'female', 'deep'];

const FX = {
  male: { rate: 0.97, ring: 58, ringMix: 0.55, comb: 0.0065, combFb: 0.5, drive: 6, hp: 130, peak: [1900, 6], echo: 0 },
  female: { rate: 1.04, ring: 92, ringMix: 0.5, comb: 0.0042, combFb: 0.45, drive: 5, hp: 220, peak: [2600, 5], echo: 0 },
  deep: { rate: 0.72, ring: 31, ringMix: 0.7, comb: 0.0105, combFb: 0.6, drive: 14, hp: 50, peak: [700, 5], low: 7, echo: 0.19, echoFb: 0.32 },
};

export class VoicePlayer {
  constructor(audio) {
    this.audio = audio;              // RobotAudio (shares its AudioContext and mute)
    this.manifest = {};
    this.cache = new Map();
    this.current = null;
    let saved = null;
    try { saved = localStorage.getItem('xenoVoice'); } catch { /* ignore */ }
    const q = new URLSearchParams(location.search).get('voice');
    this.xenoVoice = XENO_VOICES.includes(q) ? q : XENO_VOICES.includes(saved) ? saved : 'male';
    this.ready = fetch('./assets/voices/manifest.json').then((r) => r.json()).then((m) => { this.manifest = m; }).catch(() => {});
  }

  get ctx() { return this.audio?.ctx; }

  cycleXeno() {
    this.xenoVoice = XENO_VOICES[(XENO_VOICES.indexOf(this.xenoVoice) + 1) % XENO_VOICES.length];
    try { localStorage.setItem('xenoVoice', this.xenoVoice); } catch { /* ignore */ }
    return this.xenoVoice;
  }

  async buffer(rel) {
    if (!this.cache.has(rel)) {
      this.cache.set(rel, fetch('./assets/voices/' + rel).then((r) => r.arrayBuffer()).then((b) => this.ctx.decodeAudioData(b)));
    }
    return this.cache.get(rel);
  }

  stop() {
    if (this.current) { try { this.current.stop(); } catch { /* already stopped */ } this.current = null; }
  }

  /** speak a line; resolves when the clip ends (immediately if there is no clip or sound is off) */
  async say(who, text) {
    this.stop();
    await this.ready;
    if (!this.manifest) return false;
    const entry = this.manifest[`${who}|${text}`];
    if (!entry || !this.ctx || this.ctx.state !== 'running' || this.audio.muted) return false;   // false = nothing spoken
    const robot = who === 'Xeno' || who === 'Samur' || who === 'ZPrime';   // all Z-bots (and Z-PRIME) share Xeno's voice setting
    const vid = robot ? 'xeno_' + this.xenoVoice : Object.keys(entry)[0];
    if (!entry[vid]) return false;
    let buf;
    try { buf = await this.buffer(entry[vid]); } catch { return false; }
    const ctx = this.ctx, src = ctx.createBufferSource();
    src.buffer = buf;
    const out = ctx.createGain(); out.gain.value = robot ? 1.0 : 1.15;
    out.connect(ctx.destination);
    if (robot) {
      const p = FX[this.xenoVoice];
      // Z-PRIME: the same voice, slower and booming through the machine hall
      this.robotChain(src, out, who === 'ZPrime' ? { ...p, rate: p.rate * 0.93, echo: Math.max(p.echo || 0, 0.27), echoFb: 0.46, low: (p.low || 0) + 3 } : p);
    }
    else src.connect(out);
    this.current = src;
    return new Promise((resolve) => {
      src.onended = () => { if (this.current === src) this.current = null; resolve(); };
      src.start();
    });
  }

  robotChain(src, out, p) {
    const ctx = this.ctx, now = ctx.currentTime;
    src.playbackRate.value = p.rate;
    const input = ctx.createGain();
    src.connect(input);
    // ring modulator (input x sine) mixed with the dry voice
    const ring = ctx.createGain(); ring.gain.value = 0;
    const osc = ctx.createOscillator(); osc.frequency.value = p.ring; osc.connect(ring.gain);
    osc.start(now); src.addEventListener('ended', () => osc.stop());
    const wet = ctx.createGain(); wet.gain.value = p.ringMix;
    const dry = ctx.createGain(); dry.gain.value = 1 - p.ringMix * 0.6;
    input.connect(ring).connect(wet); input.connect(dry);
    const mix = ctx.createGain(); wet.connect(mix); dry.connect(mix);
    // metallic comb filter
    const comb = ctx.createDelay(0.05); comb.delayTime.value = p.comb;
    const fb = ctx.createGain(); fb.gain.value = p.combFb;
    const combOut = ctx.createGain();
    mix.connect(combOut); mix.connect(comb); comb.connect(fb).connect(comb); comb.connect(combOut);
    // grit
    const shaper = ctx.createWaveShaper();
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(x * p.drive) / Math.tanh(p.drive); }
    shaper.curve = curve;
    const pre = ctx.createGain(); pre.gain.value = 0.55;
    combOut.connect(pre).connect(shaper);
    // tone
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = p.hp;
    const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = p.peak[0]; pk.gain.value = p.peak[1]; pk.Q.value = 1.1;
    let tail = shaper.connect(hp).connect(pk);
    if (p.low) { const ls = ctx.createBiquadFilter(); ls.type = 'lowshelf'; ls.frequency.value = 220; ls.gain.value = p.low; tail = tail.connect(ls); }
    const level = ctx.createGain(); level.gain.value = 0.8;
    tail.connect(level).connect(out);
    // booming echo for the deep voice
    if (p.echo) {
      const d = ctx.createDelay(1); d.delayTime.value = p.echo;
      const efb = ctx.createGain(); efb.gain.value = p.echoFb;
      const eout = ctx.createGain(); eout.gain.value = 0.45;
      level.connect(d); d.connect(efb).connect(d); d.connect(eout).connect(out);
    }
  }
}
