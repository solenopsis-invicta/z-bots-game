const LABELS = {
  idle: 'IDLE',
  scan: 'OPTIC SCAN',
  nod: 'AFFIRMATIVE',
  shake: 'NEGATIVE',
  power: 'CORE SURGE',
  look: 'TRACKING',
  arms: 'ARM SWING',
  walk: 'WALKING',
};

export function initUI(robotRef, rig, { onAnim } = {}) {
  // robotRef: the robot, or a function returning the currently driven robot
  const R = () => (typeof robotRef === 'function' ? robotRef() : robotRef);
  const buttons = [...document.querySelectorAll('.lab button')];
  const chip = document.getElementById('stateChip');
  const fpsEl = document.getElementById('fps');
  const driveEl = document.getElementById('drive');
  const servoEl = document.getElementById('servo');
  const coreEl = document.getElementById('core');
  const linkEl = document.getElementById('link');

  const play = (name) => {
    R().play(name);
    onAnim?.(name);
    buttons.forEach((b) => b.classList.toggle('active', b.dataset.anim === name));
    if (servoEl) servoEl.textContent = name === 'idle' ? 'NOMINAL' : 'ACTIVE';
  };

  buttons.forEach((b) => {
    b.addEventListener('click', () => {
      play(b.dataset.anim);
      b.blur();
    });
  });

  let fpsAccum = 0;
  let fpsFrames = 0;
  let core = 98.2;

  return {
    play,
    tick(dt) {
      fpsAccum += dt;
      fpsFrames++;
      if (fpsAccum > 0.5) {
        if (fpsEl) fpsEl.textContent = Math.round(fpsFrames / fpsAccum);
        fpsAccum = 0;
        fpsFrames = 0;
      }
      const robot = R();
      if (chip) chip.textContent = LABELS[robot.state] || robot.state.toUpperCase();
      if (driveEl) driveEl.textContent = robot.speed > 0.25 ? 'TRACTION' : 'IDLE';
      if (coreEl) {
        core += (Math.sin(performance.now() * 0.0007) * 0.4 - (core - 98.2) * 0.05) * dt;
        coreEl.textContent = core.toFixed(1) + '%';
      }
      buttons.forEach((b) => b.classList.toggle('active', b.dataset.anim === robot.state));
      if (linkEl) linkEl.textContent = robot.ready ? 'STABLE' : 'SYNCING';
    },
    setUnit(c) {
      // header shows the robot you're driving
      const h = document.querySelector('.tl h1'), sub = document.querySelector('.tl .sub'), micro = document.querySelector('.tl .micro');
      if (h) h.textContent = c.name;
      if (sub) sub.textContent = c.sub;
      if (micro) micro.textContent = c.unit;
    },
    setProgress(p, text) {
      const fill = document.getElementById('loadFill');
      const txt = document.getElementById('loadTxt');
      if (fill) fill.style.width = Math.round(p * 100) + '%';
      if (txt && text) txt.textContent = text;
    },
    finishLoad() {
      const el = document.getElementById('loader');
      if (!el) return;
      this.setProgress(1, 'LINK ESTABLISHED');
      setTimeout(() => {
        el.classList.add('gone');
        setTimeout(() => el.remove(), 900);
      }, 450);
    },
  };
}
