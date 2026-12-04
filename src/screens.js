// Wall-mounted TVs with animated canvas content:
//   josephson    - how a Josephson junction (the robots' superconducting core) works
//   zlogo        - the Z logo on a flickering CRT-style main screen
//   transformer  - infographic: neural networks and how an LLM transformer predicts the next token
import * as THREE from 'three';

const W = 1024, H = 576;
const C = { bg: '#050b12', grid: 'rgba(95,243,255,0.07)', cyan: '#5ff3ff', dim: 'rgba(95,243,255,0.45)', ink: '#d8eef3', red: '#ff3b52', amber: '#ffb347', blue: '#3d7bff', violet: '#b07bff', green: '#6dff9e' };
const TAU = Math.PI * 2;

function frame(g, title, sub) {
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = C.grid; g.lineWidth = 1;
  for (let x = 0; x < W; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 0; y < H; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  g.fillStyle = C.cyan; g.font = 'bold 26px monospace'; g.textBaseline = 'top'; g.fillText(title, 28, 20);
  g.fillStyle = C.dim; g.font = '14px monospace'; g.fillText(sub, 30, 52);
  g.fillStyle = C.cyan; g.fillRect(28, 76, 260, 2);
}
function panel(g, x, y, w, h, label) {
  g.strokeStyle = 'rgba(95,243,255,0.35)'; g.lineWidth = 1.5; g.strokeRect(x, y, w, h);
  g.fillStyle = 'rgba(5,11,18,0.85)'; g.fillRect(x + 1, y + 1, w - 2, h - 2);
  if (label) { g.fillStyle = C.dim; g.font = '12px monospace'; g.textBaseline = 'top'; g.fillText(label, x + 8, y + 6); }
}
function axes(g, x, y, w, h, xl, yl) {
  g.strokeStyle = 'rgba(216,238,243,0.4)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + h); g.lineTo(x + w, y + h); g.stroke();
  g.fillStyle = 'rgba(216,238,243,0.55)'; g.font = '11px monospace';
  g.fillText(xl, x + w - 8 * xl.length, y + h + 4); g.fillText(yl, x + 4, y - 2);
}

// ---------------------------------------------------------------------------- Josephson junction
function josephson(g, t) {
  frame(g, 'JOSEPHSON JUNCTION // S-I-S', 'two superconductors, a ~1 nm insulating barrier, and Cooper pairs that tunnel straight through it');

  // 1. the junction: superconductor | insulator | superconductor with Cooper pairs
  const jx = 28, jy = 96, jw = 470, jh = 230;
  panel(g, jx, jy, jw, jh, '1 // CROSS-SECTION');
  const bx0 = jx + 20, by = jy + 40, bh = 150, half = 200, gap = 22;
  const grad = (x) => { const gr = g.createLinearGradient(x, by, x, by + bh); gr.addColorStop(0, '#1d4fbf'); gr.addColorStop(1, '#0d2a6b'); return gr; };
  g.fillStyle = grad(bx0); g.fillRect(bx0, by, half, bh);
  g.fillStyle = grad(bx0 + half + gap); g.fillRect(bx0 + half + gap, by, half, bh);
  g.fillStyle = 'rgba(255,179,71,0.35)'; g.fillRect(bx0 + half, by, gap, bh);
  g.fillStyle = C.amber; g.font = '11px monospace'; g.fillText('AlOx', bx0 + half - 3, by + bh + 6);
  g.fillStyle = C.ink; g.font = 'bold 15px monospace';
  g.fillText('S₁  ψ₁ = √n·e^(iφ₁)', bx0 + 10, by + 8); g.fillText('S₂  ψ₂ = √n·e^(iφ₂)', bx0 + half + gap + 10, by + 8);
  // Cooper pairs: two electrons orbiting each other, drifting right and tunnelling across
  for (let i = 0; i < 14; i++) {
    const speed = 38 + (i % 5) * 7;
    const span = half * 2 + gap - 40;
    const px = bx0 + 20 + ((t * speed + i * 67) % span);
    const py = by + 40 + ((i * 53) % (bh - 60)) + Math.sin(t * 2 + i) * 6;
    const inBarrier = px > bx0 + half - 6 && px < bx0 + half + gap + 6;
    const a = t * 6 + i, r = 6;
    g.fillStyle = inBarrier ? C.amber : C.cyan;
    g.beginPath(); g.arc(px + Math.cos(a) * r, py + Math.sin(a) * r, 3.2, 0, TAU); g.fill();
    g.beginPath(); g.arc(px - Math.cos(a) * r, py - Math.sin(a) * r, 3.2, 0, TAU); g.fill();
    g.strokeStyle = inBarrier ? 'rgba(255,179,71,0.5)' : 'rgba(95,243,255,0.35)';
    g.beginPath(); g.arc(px, py, r + 4, 0, TAU); g.stroke();
  }
  // phase phasors
  const phi1 = t * 1.3, dphi = Math.sin(t * 0.6) * 1.4;
  const ph = (cx, cy, ang, col, label) => {
    g.strokeStyle = 'rgba(216,238,243,0.3)'; g.beginPath(); g.arc(cx, cy, 22, 0, TAU); g.stroke();
    g.strokeStyle = col; g.lineWidth = 2.5; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(ang) * 22, cy - Math.sin(ang) * 22); g.stroke(); g.lineWidth = 1;
    g.fillStyle = col; g.font = '12px monospace'; g.fillText(label, cx - 10, cy + 26);
  };
  ph(bx0 + 160, by + bh - 34, phi1, C.cyan, 'φ₁');
  ph(bx0 + half + gap + 40, by + bh - 34, phi1 + dphi, C.violet, 'φ₂');
  g.fillStyle = C.ink; g.font = '13px monospace'; g.fillText(`Δφ = ${dphi.toFixed(2)} rad`, jx + 175, jy + jh - 22);

  // 2. equations
  const ex = 512, ey = 96;
  panel(g, ex, ey, 484, 120, '2 // THE JOSEPHSON RELATIONS');
  g.fillStyle = C.cyan; g.font = 'bold 22px monospace';
  g.fillText('I = I꜀ · sin(Δφ)', ex + 20, ey + 30);
  g.fillText('dΔφ/dt = 2eV / ħ', ex + 20, ey + 62);
  g.fillStyle = C.dim; g.font = '12px monospace';
  g.fillText('DC: current, zero volts', ex + 282, ey + 36);
  g.fillText('AC: voltage → oscillation', ex + 282, ey + 68);
  g.fillText('2e/h = 483.6 GHz/mV', ex + 282, ey + 92);

  // 3. current-phase relation with a moving operating point
  const cx = 512, cy = 226;
  panel(g, cx, cy, 236, 152, '3 // I vs Δφ');
  const gx = cx + 26, gy = cy + 30, gw = 196, gh = 96;
  axes(g, gx, gy, gw, gh, 'Δφ', 'I');
  g.strokeStyle = C.cyan; g.lineWidth = 2; g.beginPath();
  for (let i = 0; i <= 80; i++) { const p = (i / 80) * TAU; const x = gx + (i / 80) * gw, y = gy + gh / 2 - Math.sin(p) * gh * 0.42; i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke(); g.lineWidth = 1;
  const dp = ((dphi % TAU) + TAU) % TAU;
  g.fillStyle = C.amber; g.beginPath(); g.arc(gx + (dp / TAU) * gw, gy + gh / 2 - Math.sin(dp) * gh * 0.42, 5, 0, TAU); g.fill();

  // 4. I-V curve with Shapiro steps (microwave-driven junction: voltage locks to n·hf/2e)
  const vx = 760, vy = 226;
  panel(g, vx, vy, 236, 152, '4 // I-V  +  SHAPIRO STEPS');
  const sx = vx + 26, sy = vy + 30, sw = 196, sh = 96;
  axes(g, sx, sy, sw, sh, 'V', 'I');
  const stair = (u) => { const steps = 6, k = u * steps; const n = Math.floor(k), f = k - n; return (n + Math.min(1, f * 4) * (f > 0.75 ? 1 : 0.15)) / steps; };
  g.strokeStyle = C.violet; g.lineWidth = 2; g.beginPath();
  for (let i = 0; i <= 120; i++) { const u = i / 120; const x = sx + stair(u) * sw, y = sy + sh - u * sh; i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke(); g.lineWidth = 1;
  const su = (t * 0.12) % 1;
  g.fillStyle = C.amber; g.beginPath(); g.arc(sx + stair(su) * sw, sy + sh - su * sh, 5, 0, TAU); g.fill();

  // 5. tilted-washboard picture: the phase is a ball on a corrugated slope
  const wx = 28, wy = 338;
  panel(g, wx, wy, 470, 182, '5 // TILTED WASHBOARD  U(φ) = -E_J cos φ - (ħI/2e) φ');
  const tilt = 0.35 + 0.3 * (0.5 + 0.5 * Math.sin(t * 0.35));
  const U = (p) => -Math.cos(p) - tilt * p * 0.32;
  const px0 = wx + 20, pw = 430, py0 = wy + 100;
  g.strokeStyle = C.cyan; g.lineWidth = 2; g.beginPath();
  for (let i = 0; i <= 200; i++) { const p = (i / 200) * 5 * TAU; const x = px0 + (i / 200) * pw, y = py0 + U(p) * 22 + p * 3; i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke(); g.lineWidth = 1;
  const running = tilt > 0.6;
  const bp = running ? ((t * 3.2) % (5 * TAU)) : (2 * TAU + Math.sin(t * 3) * 0.6);
  g.fillStyle = running ? C.red : C.amber;
  g.beginPath(); g.arc(px0 + (bp / (5 * TAU)) * pw, py0 + U(bp) * 22 + bp * 3 - 7, 7, 0, TAU); g.fill();
  g.fillStyle = running ? C.red : C.green; g.font = 'bold 13px monospace';
  g.fillText(running ? 'I > I꜀  →  PHASE RUNS  →  VOLTAGE STATE' : 'I < I꜀  →  PHASE TRAPPED  →  ZERO-VOLTAGE SUPERCURRENT', wx + 12, wy + 156);

  // 6. SQUID loop: two junctions in a ring, a field threading it
  const qx = 512, qy = 388;
  panel(g, qx, qy, 484, 132, '6 // SQUID: TWO JUNCTIONS IN A LOOP');
  const rx = qx + 90, ry = qy + 72;
  g.strokeStyle = C.blue; g.lineWidth = 9; g.beginPath(); g.arc(rx, ry, 42, 0, TAU); g.stroke();
  g.lineWidth = 1;
  g.fillStyle = C.amber; g.fillRect(rx - 4, ry - 50, 8, 16); g.fillRect(rx - 4, ry + 34, 8, 16);
  const flux = Math.sin(t * 0.8);
  for (let i = -1; i <= 1; i++) { g.fillStyle = `rgba(176,123,255,${0.4 + 0.4 * Math.abs(flux)})`; g.font = 'bold 16px monospace'; g.fillText(flux > 0 ? '⊙' : '⊗', rx - 6 + i * 16, ry - 8); }
  g.fillStyle = C.ink; g.font = '13px monospace';
  g.fillText('Φ / Φ₀ = ' + (flux * 0.5).toFixed(3), qx + 160, qy + 34);
  g.fillText('Φ₀ = h/2e = 2.07e-15 Wb', qx + 160, qy + 56);
  g.fillStyle = C.dim; g.font = '12px monospace';
  g.fillText('I꜀ swings with each flux quantum: the most', qx + 160, qy + 82);
  g.fillText('sensitive magnetometer there is.', qx + 160, qy + 98);
  // critical-current modulation trace
  g.strokeStyle = C.violet; g.beginPath();
  for (let i = 0; i <= 60; i++) { const x = qx + 160 + i * 5, y = qy + 120 - Math.abs(Math.cos((i / 60) * TAU + t)) * 10; i ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();

  // ticker
  g.fillStyle = 'rgba(95,243,255,0.08)'; g.fillRect(0, H - 44, W, 44);
  g.fillStyle = C.cyan; g.font = '14px monospace';
  const tick = '   Z-BOT CORE TELEMETRY  ·  T 20.4 K  ·  Tc 92 K  ·  I꜀ 4.70 mA  ·  R_N 6.8 Ω  ·  I꜀R_N 32 mV  ·  QUENCH MARGIN NOMINAL  ·  YBCO GRAIN-BOUNDARY JUNCTION ARRAY  ·  ';
  const tw = g.measureText(tick).width, off = (t * 70) % tw;
  g.fillText(tick + tick, -off, H - 30);
}

// ---------------------------------------------------------------------------- Z logo CRT
let noiseCanvases = null;
function noise() {
  if (noiseCanvases) return noiseCanvases;
  noiseCanvases = [];
  for (let k = 0; k < 4; k++) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 144;
    const g = c.getContext('2d'), im = g.createImageData(256, 144);
    for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    g.putImageData(im, 0, 0); noiseCanvases.push(c);
  }
  return noiseCanvases;
}
function zlogo(g, t, img, intense) {
  g.fillStyle = '#020408'; g.fillRect(0, 0, W, H);
  const glitchy = intense || Math.sin(t * 0.9) > 0.93 || Math.random() < 0.015;
  if (Math.random() < (intense ? 0.22 : 0.012)) {                 // full static flash
    g.globalAlpha = 0.9; g.drawImage(noise()[Math.floor(Math.random() * 4)], 0, 0, W, H); g.globalAlpha = 1;
    return;
  }
  if (img && img.complete && img.naturalWidth) {
    const s = Math.min(W * 0.62 / img.naturalWidth, H * 0.66 / img.naturalHeight) * (1 + Math.sin(t * 1.4) * 0.012);
    const w = img.naturalWidth * s, h = img.naturalHeight * s, x = (W - w) / 2, y = (H - h) / 2 - 24;
    const flick = 0.82 + Math.random() * 0.18 - (Math.random() < 0.04 ? 0.45 : 0);
    g.globalAlpha = Math.max(0.2, flick);
    if (glitchy) {                              // horizontal tearing
      for (let sy = 0; sy < h; sy += 12) {
        const dx = (Math.random() - 0.5) * (Math.random() < 0.2 ? 80 : 10);
        g.drawImage(img, 0, (sy / h) * img.naturalHeight, img.naturalWidth, (12 / h) * img.naturalHeight, x + dx, y + sy, w, 12);
      }
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.25;
      g.drawImage(img, x + 6, y, w, h);         // chromatic ghost
      g.globalCompositeOperation = 'source-over';
    } else g.drawImage(img, x, y, w, h);
    g.globalAlpha = 1;
  }
  g.fillStyle = '#eaffff'; g.font = 'bold 30px monospace'; g.textAlign = 'center';
  g.fillText('Z - B O T S', W / 2, H - 92);
  g.fillStyle = 'rgba(234,255,255,0.55)'; g.font = '15px monospace';
  g.fillText(Math.floor(t * 1.2) % 2 ? 'NEXT GENERATION  //  UNIT X7-09 ONLINE' : 'DEFENDING THE CITIZENS OF EARTH', W / 2, H - 54);
  g.textAlign = 'left';
  // scanlines + rolling bar + vignette
  g.fillStyle = 'rgba(0,0,0,0.28)'; for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
  const bar = ((t * 90) % (H + 160)) - 80;
  const gr = g.createLinearGradient(0, bar - 60, 0, bar + 60);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.07)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, bar - 60, W, 120);
  g.globalAlpha = 0.06; g.drawImage(noise()[Math.floor(t * 24) % 4], 0, 0, W, H); g.globalAlpha = 1;
  const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.65)');
  g.fillStyle = v; g.fillRect(0, 0, W, H);
}

// ---------------------------------------------------------------------------- neural nets + transformers
const TOKENS = ['The', ' robot', ' can', "'t", ' melt'];
const NEXT = [[' because', 0.41], [' .', 0.23], [' in', 0.14], [' at', 0.09], [' easily', 0.06]];
function transformer(g, t) {
  frame(g, 'HOW A NEURAL NETWORK THINKS // TRANSFORMER LLM', 'text in → tokens → vectors → attention + feed-forward layers (× N) → probability of the next token');
  const stage = Math.floor(t / 3.2) % 5;
  const steps = ['1 TOKENIZE', '2 EMBED', '3 SELF-ATTENTION', '4 FEED-FORWARD MLP', '5 PREDICT NEXT TOKEN'];
  steps.forEach((s, i) => {
    g.fillStyle = i === stage ? C.cyan : 'rgba(95,243,255,0.12)';
    g.fillRect(28 + i * 194, 90, 186, 26);
    g.fillStyle = i === stage ? '#031014' : C.dim; g.font = 'bold 12px monospace'; g.fillText(s, 38 + i * 194, 97);
  });

  // left: tokens -> embeddings
  panel(g, 28, 128, 300, 250, 'TOKENS → EMBEDDINGS');
  TOKENS.forEach((tok, i) => {
    const y = 158 + i * 42;
    g.fillStyle = stage >= 0 ? 'rgba(95,243,255,0.14)' : 'transparent'; g.fillRect(40, y, 96, 28);
    g.strokeStyle = C.dim; g.strokeRect(40, y, 96, 28);
    g.fillStyle = C.ink; g.font = '14px monospace'; g.fillText(JSON.stringify(tok).slice(1, -1).replace(/ /g, '␣'), 48, y + 7);
    g.fillStyle = C.dim; g.font = '10px monospace'; g.fillText('#' + (1000 + i * 3571) % 50257, 140, y + 9);
    for (let d = 0; d < 12; d++) {
      const v = Math.sin(i * 2.3 + d * 1.7 + (stage >= 1 ? t * 0.8 : 0));
      g.fillStyle = v > 0 ? `rgba(95,243,255,${0.25 + 0.6 * v})` : `rgba(255,59,82,${0.25 - 0.6 * v})`;
      g.fillRect(196 + d * 10, y + 4, 8, 20);
    }
  });

  // centre: attention arcs + causal attention matrix  softmax(QKᵀ/√d)·V
  panel(g, 340, 128, 344, 250, 'SELF-ATTENTION  softmax(QKᵀ/√d)·V');
  const ax = 356, ay = 340, step = 64;
  TOKENS.forEach((tok, i) => { g.fillStyle = C.ink; g.font = '12px monospace'; g.fillText(tok.trim() || '·', ax + i * step, ay + 8); });
  const att = (q, k) => k > q ? 0 : (0.25 + 0.75 * Math.abs(Math.sin(q * 1.9 + k * 2.7 + t * 0.9))) / (q + 1);
  const qi = Math.floor(t * 0.9) % TOKENS.length;
  for (let k = 0; k <= qi; k++) {
    const w = att(qi, k), x0 = ax + qi * step + 14, x1 = ax + k * step + 14;
    g.strokeStyle = `rgba(176,123,255,${Math.min(1, 0.25 + w * 1.6)})`; g.lineWidth = 1 + w * 9;
    g.beginPath(); g.moveTo(x0, ay - 4); g.quadraticCurveTo((x0 + x1) / 2, ay - 40 - Math.abs(x0 - x1) * 0.55, x1, ay - 4); g.stroke();
  }
  g.lineWidth = 1;
  const mx = 560, my = 160, cell = 22;
  for (let q = 0; q < 5; q++) for (let k = 0; k < 5; k++) {
    const w = att(q, k);
    g.fillStyle = k > q ? 'rgba(255,255,255,0.03)' : `rgba(176,123,255,${Math.min(1, w * 2)})`;
    g.fillRect(mx + k * cell, my + q * cell, cell - 2, cell - 2);
  }
  g.strokeStyle = C.amber; g.strokeRect(mx - 1, my + qi * cell - 1, 5 * cell, cell);
  g.fillStyle = C.dim; g.font = '10px monospace'; g.fillText('query ↓  key →', mx, my + 5 * cell + 4); g.fillText('(causal mask)', mx, my + 5 * cell + 16);

  // right: a small MLP with pulses flowing forward
  panel(g, 696, 128, 300, 250, 'FEED-FORWARD NETWORK');
  const layers = [4, 7, 7, 4], lx = (l) => 730 + l * 80, ly = (l, n) => 170 + (n + 0.5) * (180 / layers[l]);
  for (let l = 0; l < layers.length - 1; l++) for (let a = 0; a < layers[l]; a++) for (let b = 0; b < layers[l + 1]; b++) {
    const wgt = Math.sin(a * 3.1 + b * 1.7 + l);
    g.strokeStyle = wgt > 0 ? `rgba(95,243,255,${0.08 + wgt * 0.25})` : `rgba(255,59,82,${0.08 - wgt * 0.2})`;
    g.beginPath(); g.moveTo(lx(l), ly(l, a)); g.lineTo(lx(l + 1), ly(l + 1, b)); g.stroke();
  }
  const pulse = (t * 0.9) % 1 * (layers.length - 1);
  for (let l = 0; l < layers.length; l++) for (let n = 0; n < layers[l]; n++) {
    const act = Math.max(0, Math.sin(n * 2.2 + l * 1.3 + t * 1.1));
    const lit = Math.abs(pulse - l) < 0.5;
    g.fillStyle = lit ? `rgba(109,255,158,${0.35 + act * 0.65})` : `rgba(95,243,255,${0.2 + act * 0.5})`;
    g.beginPath(); g.arc(lx(l), ly(l, n), 7, 0, TAU); g.fill();
  }
  const pl = Math.floor(pulse), pf = pulse - pl;
  for (let a = 0; a < layers[pl]; a++) for (let b = 0; b < layers[pl + 1]; b += 2) {
    g.fillStyle = C.green; g.beginPath();
    g.arc(lx(pl) + (lx(pl + 1) - lx(pl)) * pf, ly(pl, a) + (ly(pl + 1, b) - ly(pl, a)) * pf, 2.2, 0, TAU); g.fill();
  }
  g.fillStyle = C.dim; g.font = '11px monospace'; g.fillText('h = W₂·GELU(W₁x + b₁) + b₂', 712, 356);

  // bottom: next-token probabilities
  panel(g, 28, 390, 968, 130, 'OUTPUT: P(next token | "The robot can\'t melt")   — sample, append, repeat');
  NEXT.forEach(([tok, p], i) => {
    const wob = p * (1 + Math.sin(t * 2 + i) * 0.06);
    const y = 418 + i * 19;
    g.fillStyle = C.ink; g.font = '13px monospace'; g.fillText(tok.replace(/ /g, '␣'), 44, y);
    g.fillStyle = i === 0 ? C.green : 'rgba(95,243,255,0.6)'; g.fillRect(150, y + 2, wob * 1150, 12);
    g.fillStyle = C.dim; g.fillText((wob * 100).toFixed(1) + '%', 160 + wob * 1150, y);
  });
  g.fillStyle = C.dim; g.font = '12px monospace';
  g.fillText('× N layers: attention + MLP,', 730, 420);
  g.fillText('residual stream, layer norm', 730, 438);
  g.fillText('training: gradient descent', 730, 462);
  g.fillText('on next-token prediction', 730, 480);
}

// ---------------------------------------------------------------------------- the TV object
const PAINTERS = { josephson, zlogo, transformer };

export class Screen {
  constructor(scene, kind, { width = 2.4, light = 0x5ff3ff } = {}) {
    this.kind = kind;
    this.width = width;
    this.canvas = document.createElement('canvas'); this.canvas.width = W; this.canvas.height = H;
    this.g = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    if (kind === 'zlogo') { this.img = new Image(); this.img.src = './assets/ui/z_logo.png'; }
    const h = width * H / W;
    this.root = new THREE.Group();
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(width + 0.12, h + 0.12, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x15191e, metalness: 0.7, roughness: 0.4 }));
    bezel.position.z = 0.04;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(width, h), new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false }));
    screen.position.z = 0.085;
    this.screenMesh = screen;
    this.light = new THREE.PointLight(light, 2.2, width * 3.2, 2);
    this.light.position.set(0, 0, 0.9);
    this.root.add(bezel, screen, this.light);
    scene.add(this.root);
    this.t = Math.random() * 10; this.acc = 1;
  }

  /** hang it on a wall: pos = point on the wall surface, normal = direction out of the wall */
  mount(pos, normal, tilt = 0) {
    this.root.position.copy(pos);
    this.root.rotation.set(tilt, Math.atan2(normal.x, normal.z), 0, 'YXZ');   // tilt: lean with the wall
  }

  /** visible: false skips the (canvas draw + GPU upload) repaint while nobody can see it */
  update(dt, visible = true) {
    this.t += dt; this.acc += dt;
    if (!visible || this.acc < 1 / 15) return;   // repaint at 15 fps, only when in view
    this.acc = 0;
    PAINTERS[this.kind](this.g, this.t, this.img, this.intense);
    this.tex.needsUpdate = true;
    if (this.kind === 'zlogo') this.light.intensity = 1.6 + Math.random() * 1.2;
  }
}

/**
 * Find a flat stretch of wall for a screen: walk from `origin` along the horizontal axis `dir`
 * until we hit solid at the screen's centre height, then check the whole rectangle is backed
 * by wall at about the same depth (and open in front of it).
 */
export function findWall(collider, origin, dir, { minD = 2, maxD = 20, centerY = 2, width = 2.4, height = 1.35 } = {}) {
  const right = new THREE.Vector3(dir.z, 0, -dir.x);
  const at = (d, s, y) => origin.clone().addScaledVector(dir, d).addScaledVector(right, s).setY(origin.y + y);
  let hit = -1;
  for (let d = minD; d <= maxD; d += 0.1) if (collider.solidAt(at(d, 0, centerY))) { hit = d; break; }
  if (hit < 0) return null;
  // depth of the wall surface at a given height along the centre line (walls here may lean)
  const depthAt = (s, y) => {
    let d0 = -1;
    for (let d = Math.max(0.3, hit - 3); d <= hit + 3; d += 0.1) if (collider.solidAt(at(d, s, y))) { d0 = d; break; }
    if (d0 < 0) return null;
    let lo = d0 - 0.1, hi = d0;
    for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; if (collider.solidAt(at(m, s, y))) hi = m; else lo = m; }
    return lo;
  };
  const yLo = centerY - height / 2, yHi = centerY + height / 2;
  const dLo = depthAt(0, yLo), dHi = depthAt(0, yHi), dMid = depthAt(0, centerY);
  if (dLo === null || dHi === null || dMid === null) return null;
  const slope = (dLo - dHi) / height;              // >0: the wall leans out over us
  if (Math.abs(slope) > 0.45 || Math.abs((dLo + dHi) / 2 - dMid) > 0.2) return null;   // too steep or not planar
  // the whole rectangle must be backed by wall on that (possibly leaning) plane
  let good = 0, total = 0;
  for (const s of [-width / 2, -width / 4, 0, width / 4, width / 2]) for (const y of [yLo, centerY, yHi]) {
    total++;
    const d = dMid - (y - centerY) * slope;
    if (collider.solidAt(at(d + 0.25, s, y)) && !collider.solidAt(at(d - 0.3, s, y))) good++;
  }
  if (good / total < 0.85) return null;
  return { pos: at(dMid - 0.01, 0, centerY), normal: dir.clone().negate(), dist: dMid, tilt: Math.atan(slope) };
}
