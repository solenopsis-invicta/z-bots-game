// Head slice editor (?slice=1).
// Loads the un-split assets/xeno.glb and lets you place a sphere/ellipsoid or a pinchable
// cone (frustum) that defines the head. Every TRIANGLE whose centre is inside becomes Head; the rest is
// Body. (Small loose parts can optionally snap whole to whichever side holds most of them.)
// The result is saved as tools/head_slice.json, which tools/split.mjs uses to rebuild
// assets/xeno_split.glb.
//
// All coordinates are in the mesh's local space — the same space split.mjs works in.
import * as THREE from 'three';
import { SLICE_DEFAULTS, normalizeSlice, makeInside } from './sliceshape.js';

const STORE = 'xeno.headslice.v1';
const DEFAULTS = SLICE_DEFAULTS;

export class Slicer {
  constructor({ robot, camera, renderer, rig }) {
    this.robot = robot;
    this.camera = camera;
    this.renderer = renderer;
    this.rig = rig;
    this.swing = false;
    this.tint = true;

    let mesh = null;
    robot.model.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
    this.mesh = mesh;
    const g = mesh.geometry;
    this.geo = g;
    this.texMat = mesh.material;
    this.bodyTex = mesh.material.clone();
    this.bodyHidden = false;
    this.bodyTint = new THREE.MeshStandardMaterial({ color: 0x9aa1ad, roughness: 0.6, metalness: 0.05 });
    this.headTint = new THREE.MeshStandardMaterial({ color: 0x2bff9a, roughness: 0.5, metalness: 0.05 });

    // per-triangle centres + connected parts
    const pos = g.attributes.position;
    const idx = g.index.array;
    this.idx = idx;
    const nT = idx.length / 3;
    this.nT = nT;
    const C = new Float32Array(nT * 3);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let t = 0; t < nT; t++) {
      a.fromBufferAttribute(pos, idx[t * 3]); b.fromBufferAttribute(pos, idx[t * 3 + 1]); c.fromBufferAttribute(pos, idx[t * 3 + 2]);
      C[t * 3] = (a.x + b.x + c.x) / 3; C[t * 3 + 1] = (a.y + b.y + c.y) / 3; C[t * 3 + 2] = (a.z + b.z + c.z) / 3;
    }
    this.C = C;
    const n = pos.count, parent = new Int32Array(n);
    for (let i = 0; i < n; i++) parent[i] = i;
    const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    for (let t = 0; t < idx.length; t += 3) {
      let p = find(idx[t]), q = find(idx[t + 1]); if (p !== q) parent[q] = p;
      p = find(idx[t + 1]); q = find(idx[t + 2]); if (p !== q) parent[q] = p;
    }
    const compOf = new Map();
    this.triComp = new Int32Array(nT);
    const compVerts = [];
    for (let t = 0; t < nT; t++) {
      const r = find(idx[t * 3]);
      let id = compOf.get(r);
      if (id === undefined) { id = compOf.size; compOf.set(r, id); compVerts.push(new Set()); }
      this.triComp[t] = id;
      compVerts[id].add(idx[t * 3]).add(idx[t * 3 + 1]).add(idx[t * 3 + 2]);
    }
    this.compSize = Int32Array.from(compVerts.map((s) => s.size));
    this.nComp = compOf.size;

    // body = original mesh (index swapped), head = second mesh on a pivot group
    this.bodyGeo = new THREE.BufferGeometry();
    this.headGeo = new THREE.BufferGeometry();
    for (const k of Object.keys(g.attributes)) { this.bodyGeo.setAttribute(k, g.attributes[k]); this.headGeo.setAttribute(k, g.attributes[k]); }
    mesh.geometry = this.bodyGeo;
    this.pivotGroup = new THREE.Group();
    this.headMesh = new THREE.Mesh(this.headGeo, this.texMat);
    this.headMesh.castShadow = this.headMesh.receiveShadow = true;
    this.pivotGroup.add(this.headMesh);
    mesh.add(this.pivotGroup);

    // the sphere
    this.sphere = new THREE.Group();
    const sg = new THREE.SphereGeometry(1, 48, 32);
    this.shell = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: 0xffd23a, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
    this.wire = new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.SphereGeometry(1, 24, 16)), new THREE.LineBasicMaterial({ color: 0xffd23a, transparent: true, opacity: 0.55 }));
    this.sphere.add(this.shell, this.wire);
    mesh.add(this.sphere);
    this.coneGroup = new THREE.Group();
    this.coneInner = new THREE.Group();
    this.coneShell = new THREE.Mesh(new THREE.BufferGeometry(), this.shell.material);
    this.coneWire = new THREE.LineSegments(new THREE.BufferGeometry(), this.wire.material);
    this.coneInner.add(this.coneShell, this.coneWire);
    this.coneGroup.add(this.coneInner);
    mesh.add(this.coneGroup);
    this.pivotMark = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff3b52, depthTest: false }));
    this.pivotMark.renderOrder = 10;
    mesh.add(this.pivotMark);

    this.s = normalizeSlice(structuredClone(DEFAULTS));
    try { const saved = JSON.parse(localStorage.getItem(STORE) || 'null'); if (saved) this.s = normalizeSlice(saved); } catch {}
    fetch(`./tools/chars/${robot.char.id || 'xeno'}/head_slice.json`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (j && !localStorage.getItem(STORE)) { this.s = normalizeSlice(j); this.syncInputs(); this.dirty = true; }
    }).catch(() => {});

    if (robot.neckBase) robot.neckBase.visible = false;
    rig.minDist = 1.2; rig.minPitch = -1.2; rig.targetY = 2.05; rig.tDist = Math.min(rig.tDist, 3.2);

    this.buildPanel();
    this.bindPointer();
    this.dirty = true;
    window.__slicer = this;
  }

  classify() {
    const { C, nT, idx } = this;
    const inside = makeInside(this.s);
    const isHead = new Uint8Array(nT);
    for (let t = 0; t < nT; t++) isHead[t] = inside(C[t * 3], C[t * 3 + 1], C[t * 3 + 2]) ? 1 : 0;
    const snap = this.s.snapParts | 0;
    if (snap > 0) {
      const inC = new Int32Array(this.nComp), totC = new Int32Array(this.nComp);
      for (let t = 0; t < nT; t++) { totC[this.triComp[t]]++; inC[this.triComp[t]] += isHead[t]; }
      for (let t = 0; t < nT; t++) {
        const k = this.triComp[t];
        if (this.compSize[k] <= snap) isHead[t] = inC[k] * 2 > totC[k] ? 1 : 0;
      }
    }
    let nh = 0;
    for (let t = 0; t < nT; t++) nh += isHead[t];
    const hi = new Uint32Array(nh * 3), bi = new Uint32Array((nT - nh) * 3);
    let h = 0, b = 0;
    for (let t = 0; t < nT; t++) {
      const dst = isHead[t] ? hi : bi;
      const o = isHead[t] ? h : b;
      dst[o] = idx[t * 3]; dst[o + 1] = idx[t * 3 + 1]; dst[o + 2] = idx[t * 3 + 2];
      if (isHead[t]) h += 3; else b += 3;
    }
    this.headGeo.setIndex(new THREE.BufferAttribute(hi, 1));
    this.bodyGeo.setIndex(new THREE.BufferAttribute(bi, 1));
    this.headGeo.computeBoundingSphere(); this.bodyGeo.computeBoundingSphere();
    this.headGeo.computeBoundingBox(); this.bodyGeo.computeBoundingBox();
    this.stats.textContent = `head ${nh.toLocaleString()} tris · body ${(nT - nh).toLocaleString()} tris`;
  }

  applyTransforms() {
    const s = this.s;
    const cone = s.shape === 'cone';
    this.sphere.visible = !cone;
    this.coneGroup.visible = cone;
    this.sphere.position.fromArray(s.center);
    this.sphere.scale.set(s.radius * s.scale[0], s.radius * s.scale[1], s.radius * s.scale[2]);
    if (cone) {
      const c = s.cone, D = Math.PI / 180;
      const key = `${c.rTop},${c.rBottom},${c.height}`;
      if (key !== this.coneKey) {
        this.coneKey = key;
        const cg = new THREE.CylinderGeometry(Math.max(c.rTop, 1e-4), Math.max(c.rBottom, 1e-4), c.height, 48, 6, false);
        this.coneShell.geometry.dispose(); this.coneShell.geometry = cg;
        this.coneWire.geometry.dispose(); this.coneWire.geometry = new THREE.WireframeGeometry(new THREE.CylinderGeometry(Math.max(c.rTop, 1e-4), Math.max(c.rBottom, 1e-4), c.height, 24, 6, false));
      }
      this.coneGroup.position.fromArray(s.center);
      this.coneGroup.rotation.set(c.tiltX * D, c.yaw * D, c.tiltZ * D, 'YXZ');
      this.coneInner.scale.set(c.sx, 1, c.sz);
    }
    this.pivotGroup.position.fromArray(s.pivot);
    this.headMesh.position.set(-s.pivot[0], -s.pivot[1], -s.pivot[2]);
    this.pivotMark.position.fromArray(s.pivot);
  }

  save() {
    try { localStorage.setItem(STORE, JSON.stringify(this.s)); } catch {}
  }

  json() {
    const r = (v) => Math.round(v * 10000) / 10000;
    const s = this.s;
    const cone = Object.fromEntries(Object.entries(s.cone).map(([k, v]) => [k, r(v)]));
    return JSON.stringify({ shape: s.shape, center: s.center.map(r), radius: r(s.radius), scale: s.scale.map(r), cone, pivot: s.pivot.map(r), snapParts: s.snapParts | 0 }, null, 2) + '\n';
  }

  buildPanel() {
    // [label, key, index (or sub-key for cone), min, max, shape ('' = both)]
    const rows = [
      ['cx', 'center', 0, -0.6, 0.6, ''], ['cy', 'center', 1, 0.0, 1.2, ''], ['cz', 'center', 2, -0.6, 0.6, ''],
      ['radius', 'radius', -1, 0.05, 0.9, 'sphere'],
      ['stretch x', 'scale', 0, 0.3, 2, 'sphere'], ['stretch y', 'scale', 1, 0.3, 2, 'sphere'], ['stretch z', 'scale', 2, 0.3, 2, 'sphere'],
      ['top radius', 'cone', 'rTop', 0, 0.9, 'cone'], ['bottom radius', 'cone', 'rBottom', 0, 0.9, 'cone'],
      ['height', 'cone', 'height', 0.05, 1.6, 'cone'],
      ['stretch x', 'cone', 'sx', 0.3, 2.5, 'cone'], ['stretch z', 'cone', 'sz', 0.3, 2.5, 'cone'],
      ['tilt fwd/back°', 'cone', 'tiltX', -90, 90, 'cone'], ['tilt side°', 'cone', 'tiltZ', -90, 90, 'cone'], ['spin°', 'cone', 'yaw', -180, 180, 'cone'],
      ['pivot y', 'pivot', 1, 0.2, 1.0, ''], ['pivot z', 'pivot', 2, -0.3, 0.3, ''],
      ['snap parts ≤', 'snapParts', -1, 0, 2000, ''],
    ];
    const p = document.createElement('div');
    p.id = 'slicer';
    p.innerHTML = `
      <div class="sl-title">HEAD SLICE</div>
      <div class="sl-btns sl-shape"><button data-a="sphere">● Sphere</button><button data-a="cone">▲ Cone</button></div>
      <div class="sl-help"><b>Ctrl+drag</b> move shape (in view plane) · <b>Ctrl+wheel</b> grow/shrink<br>
      cone: <b>Ctrl+Shift+wheel</b> pinch top · <b>Ctrl+Alt+wheel</b> pinch bottom<br>
      drag orbit · wheel zoom · <b>T</b> swing head · <b>V</b> tint/texture · <b>B</b> hide body · <b>N</b> hide head</div>
      <div class="sl-rows"></div>
      <div class="sl-stats"></div>
      <div class="sl-btns">
        <button data-a="swing">Swing head (T)</button>
        <button data-a="tint">Tint / texture (V)</button>
        <button data-a="reset">Reset shape</button>
      </div>
      <div class="sl-btns">
        <button data-a="dl" class="pri">Download head_slice.json</button>
        <button data-a="copy">Copy JSON</button>
      </div>
      <div class="sl-note">Front of the robot faces <b>+z</b>. Green = head (rotates), grey = body.<br>
      Save the file to <b>robot-game/tools/head_slice.json</b> (or just tell Claude it's in Downloads).</div>`;
    const css = document.createElement('style');
    css.textContent = `
      #slicer { position: fixed; left: 20px; top: 20px; z-index: 10; width: 340px; padding: 14px 16px;
        background: rgba(6,12,18,.86); border: 1px solid rgba(95,243,255,.3); color: #d8eef3;
        font: 11px/1.5 ui-monospace, Menlo, Consolas, monospace; max-height: calc(100vh - 40px); overflow: auto; }
      #slicer .sl-title { color: #ffd23a; letter-spacing: .22em; margin-bottom: 6px; }
      #slicer .sl-help, #slicer .sl-note { color: rgba(216,238,243,.62); margin: 6px 0; }
      #slicer .sl-row { display: grid; grid-template-columns: 82px 1fr 62px; gap: 8px; align-items: center; margin: 3px 0; }
      #slicer input[type=range] { width: 100%; accent-color: #ffd23a; }
      #slicer input[type=number] { width: 62px; background: #0b1820; color: #fff; border: 1px solid rgba(95,243,255,.3); font: inherit; padding: 2px 4px; }
      #slicer .sl-stats { margin: 8px 0 4px; color: #5ff3ff; }
      #slicer .sl-btns { display: flex; gap: 6px; flex-wrap: wrap; margin: 6px 0; }
      #slicer button { background: #0e2a33; color: #5ff3ff; border: 1px solid rgba(95,243,255,.4); font: inherit; padding: 5px 9px; cursor: pointer; }
      #slicer button.pri { background: #3a3008; color: #ffd23a; border-color: rgba(255,210,58,.6); }
      #slicer button:hover { filter: brightness(1.3); }
      #slicer .sl-shape button.on { background: #3a3008; color: #ffd23a; border-color: rgba(255,210,58,.7); }
      #slicer .sl-row { grid-template-columns: 96px 1fr 62px; }`;
    document.head.appendChild(css);
    document.body.appendChild(p);
    this.stats = p.querySelector('.sl-stats');
    const box = p.querySelector('.sl-rows');
    this.inputs = [];
    for (const [label, key, i, min, max, shape] of rows) {
      const row = document.createElement('div');
      row.className = 'sl-row';
      const deg = typeof i === 'string' && /tilt|yaw/.test(i);
      const step = key === 'snapParts' ? 10 : deg ? 0.5 : 0.001;
      row.innerHTML = `<span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}"><input type="number" step="${key === 'snapParts' ? 10 : deg ? 1 : 0.005}">`;
      const [range, num] = row.querySelectorAll('input');
      const get = () => (i === -1 ? this.s[key] : this.s[key][i]);
      const set = (v) => { if (i === -1) this.s[key] = v; else this.s[key][i] = v; this.dirty = true; this.save(); this.syncInputs(); };
      range.addEventListener('input', () => set(Number(range.value)));
      num.addEventListener('change', () => set(Number(num.value)));
      this.inputs.push({ range, num, get, key, row, shape, deg });
      box.appendChild(row);
    }
    this.shapeBtns = p.querySelectorAll('.sl-shape button');
    this.syncInputs();
    p.addEventListener('click', async (e) => {
      const a = e.target?.dataset?.a;
      if (a === 'sphere' || a === 'cone') { this.s.shape = a; this.dirty = true; this.save(); this.syncInputs(); }
      if (a === 'swing') this.swing = !this.swing;
      if (a === 'tint') this.toggleTint();
      if (a === 'reset') { const shape = this.s.shape; this.s = normalizeSlice(structuredClone(DEFAULTS)); this.s.shape = shape; this.dirty = true; this.save(); this.syncInputs(); }
      if (a === 'dl') {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([this.json()], { type: 'application/json' }));
        link.download = 'head_slice.json'; link.click();
      }
      if (a === 'copy') {
        try { await navigator.clipboard.writeText(this.json()); this.stats.textContent = 'copied to clipboard'; } catch { this.stats.textContent = 'clipboard blocked — use Download'; }
      }
    });
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'KeyT') this.swing = !this.swing;
      if (e.code === 'KeyV') this.toggleTint();
      if (e.code === 'KeyB') { this.bodyHidden = !this.bodyHidden; this.bodyTint.visible = this.bodyTex.visible = !this.bodyHidden; }
      if (e.code === 'KeyN') this.headMesh.visible = !this.headMesh.visible;
    });
  }

  toggleTint() {
    this.tint = !this.tint;
    this.dirtyMat = true;
  }

  syncInputs() {
    for (const { range, num, get, key, row, shape, deg } of this.inputs || []) {
      row.style.display = !shape || shape === this.s.shape ? '' : 'none';
      const v = get();
      range.value = v;
      num.value = key === 'snapParts' ? v : deg ? Number(v).toFixed(1) : Number(v).toFixed(3);
    }
    for (const b of this.shapeBtns || []) b.classList.toggle('on', b.dataset.a === this.s.shape);
  }

  bindPointer() {
    const el = this.renderer.domElement;
    let drag = null;
    // capture phase on window so the orbit rig never sees Ctrl-drags
    addEventListener('pointerdown', (e) => {
      if (e.target !== el || !e.ctrlKey || e.button !== 0) return;
      e.stopPropagation(); e.preventDefault();
      drag = { x: e.clientX, y: e.clientY };
    }, true);
    addEventListener('pointermove', (e) => {
      if (!drag) return;
      e.stopPropagation();
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      // move in the camera's view plane, converted to mesh-local units
      const world = new THREE.Vector3();
      this.sphere.getWorldPosition(world);
      const dist = this.camera.position.distanceTo(world);
      const perPx = (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * dist) / el.clientHeight;
      const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
      const target = world.clone().addScaledVector(right, dx * perPx).addScaledVector(up, -dy * perPx);
      const local = this.mesh.worldToLocal(target);
      this.s.center = [local.x, local.y, local.z];
      this.dirty = true;
    }, true);
    addEventListener('pointerup', (e) => { if (drag) { drag = null; e.stopPropagation(); this.save(); this.syncInputs(); } }, true);
    addEventListener('wheel', (e) => {
      if (e.target !== el || !e.ctrlKey) return;
      e.preventDefault(); e.stopPropagation();
      const d = e.deltaY || e.deltaX; // Shift+wheel arrives as horizontal scroll in some browsers
      const k = Math.exp(-d * 0.0008);
      const clamp = (v) => THREE.MathUtils.clamp(v, 0, 0.9);
      if (this.s.shape === 'cone') {
        const c = this.s.cone;
        if (e.shiftKey) c.rTop = clamp(c.rTop * k + (k > 1 ? 0.002 : 0));
        else if (e.altKey) c.rBottom = clamp(c.rBottom * k + (k > 1 ? 0.002 : 0));
        else { c.rTop = clamp(c.rTop * k); c.rBottom = clamp(c.rBottom * k); c.height = THREE.MathUtils.clamp(c.height * k, 0.05, 1.6); }
      } else this.s.radius = THREE.MathUtils.clamp(this.s.radius * k, 0.05, 0.9);
      this.dirty = true; this.save(); this.syncInputs();
    }, { capture: true, passive: false });
  }

  update(t) {
    if (this.dirty) { this.dirty = false; this.applyTransforms(); this.classify(); }
    if (this.dirtyMat !== false) {
      this.dirtyMat = false;
      this.mesh.material = this.tint ? this.bodyTint : this.bodyTex;
      this.headMesh.material = this.tint ? this.headTint : this.texMat;
    }
    this.pivotGroup.rotation.y = this.swing ? Math.sin(t * 0.9) * 0.62 : 0;
  }
}
