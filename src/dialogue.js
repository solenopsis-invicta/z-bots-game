// Cinematic overlay: letterbox bars, a fade layer, a title card and a subtitle/dialogue box.
// show(speaker, text) types the line out and resolves when the player advances (Space / Enter /
// click) or after a reading-time delay; "..." lines are silent beats.

const CSS = `
#cine { position: fixed; inset: 0; z-index: 20; pointer-events: none; font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
#cine .bar { position: absolute; left: 0; right: 0; height: 0; background: #000; transition: height .9s ease; }
#cine .bar.top { top: 0; } #cine .bar.bot { bottom: 0; }
#cine.letterbox .bar { height: 11vh; }
#cine .fade { position: absolute; inset: 0; background: #000; opacity: 1; transition: opacity 1.6s ease; }
#cine .box { position: absolute; left: 50%; bottom: 3.2vh; transform: translateX(-50%); width: min(880px, 92vw);
  color: #e8f4f8; opacity: 0; transition: opacity .25s; text-align: center; }
#cine .box.on { opacity: 1; }
#cine .who { font-size: 12px; letter-spacing: .32em; color: #5ff3ff; text-transform: uppercase; margin-bottom: 8px; }
#cine .who.xeno { color: #ff5a6e; } #cine .who.samur { color: #ffb347; } #cine .who.zprime { color: #c08bff; letter-spacing: .5em; }
#cine .static { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; image-rendering: pixelated; }
#cine .banner { position: absolute; left: 0; right: 0; top: 42%; text-align: center; font-size: clamp(18px, 3.2vw, 38px); letter-spacing: .4em; color: #e9d8ff;
  text-shadow: 0 0 24px rgba(176,123,255,.9), 0 0 4px #fff; opacity: 0; transition: opacity .6s; }
#cine .banner.on { opacity: 1; animation: bflick 2.2s steps(1) 1; }
@keyframes bflick { 0% { opacity: .2 } 8% { opacity: 1 } 12% { opacity: .3 } 16% { opacity: 1 } }
#cine .line { font-size: clamp(16px, 2.1vw, 23px); line-height: 1.45; text-shadow: 0 2px 8px #000; min-height: 1.5em; }
#cine .hint { margin-top: 8px; font-size: 12px; letter-spacing: .25em; color: rgba(232,244,248,.45); }
#cine .title { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
  color: #e8f4f8; background: #000; pointer-events: auto; cursor: pointer; transition: opacity 1s; }
#cine .title h1 { font-size: clamp(40px, 8vw, 96px); letter-spacing: .4em; margin: 0 0 0 .4em; font-weight: 700; color: #eaffff;
  text-shadow: 0 0 30px rgba(95,243,255,.45); }
#cine .title p { letter-spacing: .4em; font-size: 12px; color: rgba(232,244,248,.6); animation: blink 1.6s infinite; }
@keyframes blink { 50% { opacity: .25; } }
#cine .skip { position: absolute; top: 12vh; right: 24px; font-size: 12px; letter-spacing: .25em; color: rgba(232,244,248,.4); opacity: 0; transition: opacity .5s; }
#cine.letterbox .skip { opacity: 1; }
#prompt { position: fixed; left: 50%; bottom: 14vh; transform: translateX(-50%); z-index: 15; padding: 8px 14px;
  font: 12px/1 ui-monospace, Menlo, Consolas, monospace; letter-spacing: .2em; color: #e8f4f8; background: rgba(6,12,18,.7);
  border: 1px solid rgba(95,243,255,.35); opacity: 0; transition: opacity .2s; pointer-events: none; }
#prompt.on { opacity: 1; }
#prompt b { color: #5ff3ff; }
`;

export class Cinema {
  constructor() {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.el = document.createElement('div');
    this.el.id = 'cine';
    this.el.innerHTML = `<div class="bar top"></div><div class="bar bot"></div><div class="fade"></div>
      
      <div class="skip">ESC — SKIP</div>
      <div class="box"><div class="who"></div><div class="line"></div><div class="hint"></div></div>`;
    document.body.appendChild(this.el);
    this.fadeEl = this.el.querySelector('.fade');
    this.box = this.el.querySelector('.box');
    this.who = this.el.querySelector('.who');
    this.line = this.el.querySelector('.line');
    this.prompt = document.createElement('div'); this.prompt.id = 'prompt'; document.body.appendChild(this.prompt);
    this._advance = null;
    const adv = () => { if (this._advance) this._advance(); };
    addEventListener('keydown', (e) => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); adv(); } });
    addEventListener('pointerdown', (e) => { if (this.box.classList.contains('on')) adv(); });
  }

  letterbox(on) { this.el.classList.toggle('letterbox', on); }

  /** white teleport flash: in=true fades to white, false fades back */
  flash(seconds = 0.4, into = true) {
    if (!this.whiteEl) {
      this.whiteEl = document.createElement('div');
      this.whiteEl.style.cssText = 'position:absolute;inset:0;background:#f4ecff;opacity:0;pointer-events:none;';
      this.el.appendChild(this.whiteEl);
    }
    this.whiteEl.style.transition = `opacity ${seconds}s ease`;
    void this.whiteEl.offsetWidth;
    this.whiteEl.style.opacity = into ? 1 : 0;
    return new Promise((r) => setTimeout(r, seconds * 1000));
  }

  /** full-screen TV static for `seconds` (peaks in the middle) */
  staticBurst(seconds = 0.8) {
    if (!this.staticEl) {
      this.staticEl = document.createElement('canvas'); this.staticEl.className = 'static';
      this.staticEl.width = 320; this.staticEl.height = 180;
      this.el.insertBefore(this.staticEl, this.fadeEl);
    }
    const c = this.staticEl, g = c.getContext('2d'), t0 = performance.now();
    return new Promise((resolve) => {
      const frame = () => {
        const k = (performance.now() - t0) / (seconds * 1000);
        if (k >= 1) { c.style.opacity = 0; resolve(); return; }
        const im = g.createImageData(320, 180);
        for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = v * 0.85; im.data[i + 1] = v * 0.75; im.data[i + 2] = v; im.data[i + 3] = 255; }
        g.putImageData(im, 0, 0);
        c.style.opacity = Math.sin(k * Math.PI) * (0.75 + Math.random() * 0.25);
        requestAnimationFrame(frame);
      };
      frame();
    });
  }

  /** big centred message */
  banner(text, seconds = 3.5) {
    if (!this.bannerEl) { this.bannerEl = document.createElement('div'); this.bannerEl.className = 'banner'; this.el.appendChild(this.bannerEl); }
    this.bannerEl.textContent = text;
    this.bannerEl.classList.remove('on'); void this.bannerEl.offsetWidth; this.bannerEl.classList.add('on');
    return new Promise((r) => setTimeout(() => { this.bannerEl.classList.remove('on'); r(); }, seconds * 1000));
  }
  fade(toBlack, seconds = 1.6) {
    this.fadeEl.style.transitionDuration = seconds + 's';
    this.fadeEl.style.opacity = toBlack ? 1 : 0;
    return new Promise((r) => setTimeout(r, seconds * 1000));
  }

  title(name, sub) {
    return new Promise((resolve) => {
      const t = document.createElement('div');
      t.className = 'title';
      t.innerHTML = `<h1>${name}</h1><p>${sub}</p>`;
      this.el.appendChild(t);
      const go = () => {
        removeEventListener('keydown', go); t.removeEventListener('pointerdown', go);
        t.style.opacity = 0; setTimeout(() => t.remove(), 1000);
        resolve();
      };
      addEventListener('keydown', go); t.addEventListener('pointerdown', go);
    });
  }

  /** Type out a line; resolves when the player advances (or after reading time when auto). */
  show(speaker, text, { auto = true, cancel, voice, onSkip, skippable = true } = {}) {
    return new Promise((resolve) => {
      this.who.textContent = speaker;
      this.who.className = 'who ' + speaker.toLowerCase().replace(/[^a-z]/g, '');
      this.line.textContent = '';
      this.box.classList.add('on');
      const chars = [...text];
      let i = 0, done = false;
      const tick = setInterval(() => {
        if (i < chars.length) { this.line.textContent += chars[i++]; }
        else { clearInterval(tick); done = true; }
      }, text === '...' ? 260 : 28);
      let timer = null, over = false;
      const finish = () => { if (over) return; over = true; clearInterval(tick); clearTimeout(timer); this._advance = null; this._finishCur = null; resolve(); };
      this._finishCur = finish;
      this._advance = skippable ? () => {
        if (!done) { clearInterval(tick); this.line.textContent = text; done = true; return; }
        onSkip?.(); finish();
      } : null;
      const read = text === '...' ? 1.9 : 1.6 + chars.length * 0.055;
      const autoGo = () => { this.line.textContent = text; finish(); };
      // spoken lines advance shortly after the voice finishes; silent ones after a reading delay
      if (auto && voice) voice.then((spoke) => { if (!over) timer = setTimeout(autoGo, spoke === false ? read * 1000 : 650); });
      else if (auto) timer = setTimeout(autoGo, read * 1000 + chars.length * 28);
      if (cancel) cancel.then(finish);
    });
  }
  hide() { this.box.classList.remove('on'); }
  /** end whatever line is showing right now (skipping a cutscene) */
  cancel() { this._finishCur?.(); this.hide(); }

  showPrompt(html) { this.prompt.innerHTML = html; this.prompt.classList.add('on'); }
  hidePrompt() { this.prompt.classList.remove('on'); }
}
