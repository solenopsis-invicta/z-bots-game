// Head/body part editor (?edit=1).
// Every connected piece of the mesh is a "part". Click a part to move it between
// Head (rotates) and Body (static). Changes are exported as tools/head_parts.json,
// which tools/split.mjs applies when it rebuilds assets/xeno_split.glb.
//
// Part signatures are `${vertexCount}@${cx},${cy},${cz}` in the splitter's space,
// so they match the components split.mjs computes from assets/xeno.glb.
import * as THREE from 'three';

const HEAD_TINT = new THREE.Color(0x2bff9a);
const BODY_TINT = new THREE.Color(0xb8bec8);
const TO_HEAD = new THREE.Color(0xffd23a); // body part queued to become head
const TO_BODY = new THREE.Color(0xff4fd8); // head part queued to become body
const HOVER = new THREE.Color(0xffffff);
const STORE = 'xeno.headparts.v1';

function components(mesh) {
  const g = mesh.geometry;
  const pos = g.attributes.position;
  const idx = g.index.array;
  const n = pos.count;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let t = 0; t < idx.length; t += 3) {
    let a = find(idx[t]), b = find(idx[t + 1]); if (a !== b) parent[b] = a;
    a = find(idx[t + 1]); b = find(idx[t + 2]); if (a !== b) parent[b] = a;
  }
  // only vertices used by triangles count (matches the splitter's per-triangle rebuild)
  const used = new Uint8Array(n);
  for (let t = 0; t < idx.length; t++) used[idx[t]] = 1;
  mesh.updateMatrix();
  const m = mesh.matrix; // node-local transform = quantization + head pivot -> splitter space
  const v = new THREE.Vector3();
  const map = new Map();
  const vertComp = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if (!used[i]) { vertComp[i] = -1; continue; }
    const r = find(i);
    let c = map.get(r);
    if (!c) { c = { id: map.size, n: 0, sx: 0, sy: 0, sz: 0, verts: [] }; map.set(r, c); }
    v.fromBufferAttribute(pos, i).applyMatrix4(m);
    c.n++; c.sx += v.x; c.sy += v.y; c.sz += v.z; c.verts.push(i);
    vertComp[i] = c.id;
  }
  const list = [...map.values()];
  for (const c of list) {
    c.sig = `${c.n}@${(c.sx / c.n).toFixed(3)},${(c.sy / c.n).toFixed(3)},${(c.sz / c.n).toFixed(3)}`;
    c.mesh = mesh;
  }
  return { list, vertComp };
}

export class PartEditor {
  constructor({ robot, camera, renderer, rig }) {
    this.robot = robot;
    this.camera = camera;
    this.renderer = renderer;
    this.rig = rig;
    this.ray = new THREE.Raycaster();
    this.hover = null;
    this.queued = new Map(); // sig -> 'head' | 'body'
    try { for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(STORE) || '{}'))) this.queued.set(k, v); } catch {}

    const head = robot.head;
    const body = robot.model.getObjectByName('Body');
    this.meshes = [];
    for (const [mesh, owner] of [[head, 'head'], [body, 'body']]) {
      const { list, vertComp } = components(mesh);
      const mat = mesh.material.clone();
      mat.vertexColors = true;
      mesh.material = mat;
      const col = new THREE.BufferAttribute(new Float32Array(mesh.geometry.attributes.position.count * 3), 3);
      mesh.geometry.setAttribute('color', col);
      this.meshes.push({ mesh, owner, list, vertComp, col });
    }
    head.children.forEach((c) => { if (c.name === 'NeckJoint') c.visible = false; });
    if (robot.neckBase) robot.neckBase.visible = false;

    this.buildPanel();
    this.paintAll();
    this.bind();
    window.__parts = this; // for headless tooling
  }

  ownerOf(part, entry) {
    const q = this.queued.get(part.sig);
    return q || entry.owner;
  }

  paint(entry, part) {
    const q = this.queued.get(part.sig);
    let c = entry.owner === 'head' ? HEAD_TINT : BODY_TINT;
    if (q && q !== entry.owner) c = q === 'head' ? TO_HEAD : TO_BODY;
    if (this.hover && this.hover.part === part) c = HOVER;
    for (const i of part.verts) entry.col.setXYZ(i, c.r, c.g, c.b);
  }

  paintAll() {
    for (const e of this.meshes) {
      for (const p of e.list) this.paint(e, p);
      e.col.needsUpdate = true;
    }
    this.refreshPanel();
  }

  pickAt(clientX, clientY) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const hits = this.ray.intersectObjects(this.meshes.map((e) => e.mesh), false);
    for (const h of hits) {
      if (!h.object.visible) continue;
      const e = this.meshes.find((m) => m.mesh === h.object);
      const ci = e.vertComp[h.face.a];
      if (ci < 0) continue;
      return { entry: e, part: e.list[ci], point: h.point };
    }
    return null;
  }

  toggle(hit) {
    const { entry, part } = hit;
    const now = this.ownerOf(part, entry);
    const next = now === 'head' ? 'body' : 'head';
    if (next === entry.owner) this.queued.delete(part.sig); else this.queued.set(part.sig, next);
    try { localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(this.queued))); } catch {}
    this.paint(entry, part);
    entry.col.needsUpdate = true;
    this.refreshPanel();
  }

  exportJSON() {
    // merge queued changes onto the overrides already in the build
    const base = this.baseOverrides || { head: [], body: [] };
    const head = new Set(base.head), body = new Set(base.body);
    for (const [sig, to] of this.queued) {
      if (to === 'head') { body.delete(sig); head.add(sig); } else { head.delete(sig); body.add(sig); }
    }
    return JSON.stringify({ head: [...head], body: [...body] }, null, 2) + '\n';
  }

  bind() {
    const el = this.renderer.domElement;
    let down = null;
    el.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    el.addEventListener('pointermove', (e) => {
      const h = this.pickAt(e.clientX, e.clientY);
      const prev = this.hover;
      this.hover = h;
      if (prev) { this.paint(prev.entry, prev.part); prev.entry.col.needsUpdate = true; }
      if (h) { this.paint(h.entry, h.part); h.entry.col.needsUpdate = true; }
      this.info.textContent = h ? `${h.entry.owner.toUpperCase()} part · ${h.part.sig}` : 'hover a part';
    });
    el.addEventListener('pointerup', (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]);
      down = null;
      if (moved > 5) return; // that was an orbit drag
      const h = this.pickAt(e.clientX, e.clientY);
      if (h) this.toggle(h);
    });
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyT') this.swing = !this.swing;
      if (e.code === 'KeyX') this.robot.head.visible = !this.robot.head.visible;
    });
  }

  buildPanel() {
    const p = document.createElement('div');
    p.id = 'partedit';
    p.innerHTML = `
      <div class="pe-title">HEAD / BODY PART EDITOR</div>
      <div class="pe-legend">
        <span><i style="background:#2bff9a"></i>head</span>
        <span><i style="background:#b8bec8"></i>body</span>
        <span><i style="background:#ffd23a"></i>→ head</span>
        <span><i style="background:#ff4fd8"></i>→ body</span>
      </div>
      <div class="pe-help">Click a part to move it · drag to orbit · T swing head · X hide head</div>
      <div class="pe-info">hover a part</div>
      <div class="pe-count"></div>
      <div class="pe-btns">
        <button data-a="dl">Download head_parts.json</button>
        <button data-a="copy">Copy</button>
        <button data-a="clear">Clear</button>
      </div>
      <div class="pe-note">Save as <b>robot-game/tools/head_parts.json</b>, then run <b>node tools/split.mjs</b> and hard-refresh.</div>`;
    const css = document.createElement('style');
    css.textContent = `
      #partedit { position: fixed; left: 24px; bottom: 24px; z-index: 10; width: 330px; padding: 14px 16px;
        background: rgba(6,12,18,.82); border: 1px solid rgba(95,243,255,.3); color: #d8eef3;
        font: 11px/1.5 ui-monospace, Menlo, Consolas, monospace; letter-spacing: .04em; }
      #partedit .pe-title { color: #5ff3ff; letter-spacing: .22em; margin-bottom: 8px; }
      #partedit .pe-legend { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 6px; }
      #partedit .pe-legend i { display: inline-block; width: 10px; height: 10px; margin-right: 5px; vertical-align: -1px; }
      #partedit .pe-help, #partedit .pe-note { color: rgba(216,238,243,.6); }
      #partedit .pe-info { margin: 8px 0 2px; color: #fff; min-height: 1.5em; word-break: break-all; }
      #partedit .pe-btns { display: flex; gap: 6px; margin: 8px 0; flex-wrap: wrap; }
      #partedit button { background: #0e2a33; color: #5ff3ff; border: 1px solid rgba(95,243,255,.4);
        font: inherit; padding: 5px 9px; cursor: pointer; }
      #partedit button:hover { background: #154050; }`;
    document.head.appendChild(css);
    document.body.appendChild(p);
    this.panel = p;
    this.info = p.querySelector('.pe-info');
    this.count = p.querySelector('.pe-count');
    p.addEventListener('click', async (e) => {
      const a = e.target?.dataset?.a;
      if (a === 'dl') {
        const blob = new Blob([this.exportJSON()], { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob); link.download = 'head_parts.json'; link.click();
      } else if (a === 'copy') {
        try { await navigator.clipboard.writeText(this.exportJSON()); this.info.textContent = 'copied'; } catch { this.info.textContent = 'clipboard blocked — use Download'; }
      } else if (a === 'clear') {
        this.queued.clear();
        try { localStorage.removeItem(STORE); } catch {}
        this.paintAll();
      }
    });
    fetch('./tools/head_parts.json', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null)
      .then((j) => { if (j) this.baseOverrides = j; }).catch(() => {});
  }

  refreshPanel() {
    const toHead = [...this.queued.values()].filter((v) => v === 'head').length;
    const toBody = this.queued.size - toHead;
    const head = this.meshes.find((m) => m.owner === 'head').list.length;
    const body = this.meshes.find((m) => m.owner === 'body').list.length;
    this.count.textContent = `${head} head parts · ${body} body parts · pending: ${toHead} → head, ${toBody} → body`;
  }

  update(t) {
    if (!this.rest) this.rest = { ...this.robot.debugHead };
    this.robot.debugHead = this.swing ? { yaw: Math.sin(t * 0.9) * 0.62, pitch: 0 } : this.rest;
  }
}
