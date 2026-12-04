// Quake 2 BSP (IBSP v38) support: parse into the structure buildBSPMeshes() understands,
// plus brush-based box collision (how Quake 2 itself collides players with the world).
//
// Differences from Quake 1 handled here:
//  - texinfo carries the texture *name* (and surface flags); sizes come from the .wal
//    headers, passed in as `dims` (Quake 2 BSPs don't store them)
//  - lighting is already RGB and face.lightofs is a byte offset (Q1 code wants a sample index)
//  - collision uses the map's convex solid brushes instead of pre-expanded clip hulls
import { BSPCollider, q2t, t2q } from './bsp.js';

export const SURF = { LIGHT: 0x1, SLICK: 0x2, SKY: 0x4, WARP: 0x8, TRANS33: 0x10, TRANS66: 0x20, FLOWING: 0x40, NODRAW: 0x80 };
const CONTENTS = { SOLID: 1, WINDOW: 2, WATER: 32, PLAYERCLIP: 0x10000, MONSTERCLIP: 0x20000 };
const MASK_WALK = CONTENTS.SOLID | CONTENTS.WINDOW | CONTENTS.PLAYERCLIP | CONTENTS.MONSTERCLIP;
const DIST_EPSILON = 0.03125;

export function parseQ2BSP(buf, dims = {}) {
  const dv = new DataView(buf);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'IBSP' || dv.getInt32(4, true) !== 38) throw new Error('not a Quake 2 BSP (IBSP v38)');
  const lump = (i) => ({ ofs: dv.getInt32(8 + i * 8, true), len: dv.getInt32(12 + i * 8, true) });
  const td = new TextDecoder();

  // 0 entities
  let l = lump(0);
  const entities = [];
  for (const m of td.decode(new Uint8Array(buf, l.ofs, l.len)).replace(/\0.*$/s, '').matchAll(/\{([^}]*)\}/g)) {
    const e = {};
    for (const kv of m[1].matchAll(/"([^"]*)"\s+"([^"]*)"/g)) e[kv[1]] = kv[2];
    entities.push(e);
  }
  // 1 planes
  l = lump(1);
  const planes = [];
  for (let o = l.ofs; o < l.ofs + l.len; o += 20)
    planes.push({ n: [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)], d: dv.getFloat32(o + 12, true), type: dv.getInt32(o + 16, true) });
  // 2 vertices, 11 edges, 12 surfedges
  l = lump(2); const verts = new Float32Array(buf.slice(l.ofs, l.ofs + l.len));
  l = lump(11); const edges = new Uint16Array(buf.slice(l.ofs, l.ofs + l.len));
  l = lump(12); const surfedges = new Int32Array(buf.slice(l.ofs, l.ofs + l.len));
  // 5 texinfo (vecs, flags, value, name[32], next) -> Q1-style texinfo + miptex table
  l = lump(5);
  const miptex = [], mtIndex = new Map(), texinfo = [];
  for (let o = l.ofs; o < l.ofs + l.len; o += 76) {
    const f = (k) => dv.getFloat32(o + k * 4, true);
    const name = td.decode(new Uint8Array(buf, o + 40, 32)).replace(/\0.*$/s, '').toLowerCase();
    if (!mtIndex.has(name)) {
      const [w, h] = dims[name] || [64, 64];
      mtIndex.set(name, miptex.length);
      miptex.push({ name, w, h });
    }
    texinfo.push({ s: [f(0), f(1), f(2), f(3)], t: [f(4), f(5), f(6), f(7)], flags: dv.getInt32(o + 32, true), value: dv.getInt32(o + 36, true), miptex: mtIndex.get(name) });
  }
  // 6 faces (same layout as BSP29); lightofs bytes -> RGB sample index
  l = lump(6);
  const faces = [];
  for (let o = l.ofs; o < l.ofs + l.len; o += 20) {
    const lo = dv.getInt32(o + 16, true);
    faces.push({ plane: dv.getUint16(o, true), side: dv.getInt16(o + 2, true), firstedge: dv.getInt32(o + 4, true), numedges: dv.getInt16(o + 8, true), texinfo: dv.getInt16(o + 10, true), styles: [dv.getUint8(o + 12), dv.getUint8(o + 13), dv.getUint8(o + 14), dv.getUint8(o + 15)], lightofs: lo >= 0 ? lo / 3 : -1 });
  }
  // 7 lighting (RGB)
  l = lump(7);
  const rgb = new Uint8Array(buf, l.ofs, l.len);
  // 13 models
  l = lump(13);
  const models = [];
  for (let o = l.ofs; o < l.ofs + l.len; o += 48)
    models.push({ mins: [0, 4, 8].map((k) => dv.getFloat32(o + k, true)), maxs: [12, 16, 20].map((k) => dv.getFloat32(o + k, true)),
      head: [dv.getInt32(o + 36, true)], firstface: dv.getInt32(o + 40, true), numfaces: dv.getInt32(o + 44, true) });
  // 14 brushes, 15 brushsides
  l = lump(15);
  const brushsides = [];
  for (let o = l.ofs; o < l.ofs + l.len; o += 4) brushsides.push([dv.getUint16(o, true), dv.getInt16(o + 2, true)]);   // plane, texinfo
  l = lump(14);
  const brushes = [];
  for (let o = l.ofs; o < l.ofs + l.len; o += 12) {
    const first = dv.getInt32(o, true), num = dv.getInt32(o + 4, true), contents = dv.getInt32(o + 8, true);
    const sides = [];
    const box = [-1e9, -1e9, -1e9, 1e9, 1e9, 1e9];
    let sky = false;
    for (let i = 0; i < num; i++) {
      const [pi, ti] = brushsides[first + i], p = planes[pi];
      if (ti >= 0 && texinfo[ti] && (texinfo[ti].flags & 4)) sky = true;   // SURF_SKY on any side: a sky brush
      sides.push(p);
      // axial sides give the brush's bounding box (Quake 2 qbsp always adds axial bevels)
      for (let a = 0; a < 3; a++) {
        if (p.n[a] === 1) box[3 + a] = Math.min(box[3 + a], p.d);
        if (p.n[a] === -1) box[a] = Math.max(box[a], -p.d);
      }
    }
    brushes.push({ sides, contents, box, sky });
  }

  // 4 nodes, 8 leafs, 9 leaffaces, 3 visibility (PVS) -- for visibility culling (Q2Vis)
  l = lump(4);
  const q2nodes = [];
  for (let o = l.ofs; o < l.ofs + l.len; o += 28) q2nodes.push({ plane: dv.getInt32(o, true), c: [dv.getInt32(o + 4, true), dv.getInt32(o + 8, true)] });
  l = lump(8);
  const q2leafs = [];
  for (let o = l.ofs; o < l.ofs + l.len; o += 28) q2leafs.push({ cluster: dv.getInt16(o + 4, true), ff: dv.getUint16(o + 20, true), nf: dv.getUint16(o + 22, true) });
  l = lump(9);
  const leafFaces = new Uint16Array(buf.slice(l.ofs, l.ofs + l.len));
  l = lump(3);
  let vis = null;
  if (l.len > 4) {
    const n = dv.getInt32(l.ofs, true), pvs = new Int32Array(n);
    for (let i = 0; i < n; i++) pvs[i] = dv.getInt32(l.ofs + 4 + i * 8, true);
    vis = { n, pvs, data: new Uint8Array(buf, l.ofs, l.len) };
  }

  return { q2: true, entities, planes, verts, edges, surfedges, miptex, texinfo, faces, rgb, mono: null, models, brushes, q2nodes, q2leafs, leafFaces, vis };
}

// Box-vs-brush collision with the same walk()/slide() behaviour as the Quake 1 collider.
// The robot box is mins (-r,-r,-24) maxs (r,r,top) around the hull origin (feet + 24).
export class Q2Collider extends BSPCollider {
  constructor(bsp, { radius = 16, top = 32 } = {}) {   // Quake 2 player box: 32 x 32 x 56 units
    super({ ...bsp, models: [{ head: [0, 0, 0, 0] }] });
    this.mins = [-radius, -radius, -24];
    this.maxs = [radius, radius, top];
    this.solid = bsp.brushes.filter((b) => (b.contents & MASK_WALK) && b.sides.length);
    this.lavas = bsp.brushes.filter((b) => (b.contents & 8) && b.sides.length);   // CONTENTS_LAVA
    this.buildGrid();
  }

  // spatial grid (256-unit columns) so traces and point tests only look at nearby brushes
  buildGrid() {
    const G = this.G = 256;
    this.grid = new Map(); this.big = []; this.stamp = 0;
    for (const b of this.solid) {
      const x0 = Math.floor(b.box[0] / G), x1 = Math.floor(b.box[3] / G), y0 = Math.floor(b.box[1] / G), y1 = Math.floor(b.box[4] / G);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 80) { this.big.push(b); continue; }   // huge (e.g. the sealing shell): always checked
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const k = (x + 4096) * 8192 + (y + 4096);
        let c = this.grid.get(k); if (!c) this.grid.set(k, (c = [])); c.push(b);
      }
    }
  }
  /** brushes whose columns overlap the Quake-space rectangle */
  candidates(lx, ly, hx, hy) {
    const G = this.G, st = ++this.stamp, out = this.big.slice();
    const x0 = Math.floor(lx / G), x1 = Math.floor(hx / G), y0 = Math.floor(ly / G), y1 = Math.floor(hy / G);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) return this.solid;    // enormous query: just check everything
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const c = this.grid.get((x + 4096) * 8192 + (y + 4096));
      if (c) for (const b of c) if (b._st !== st) { b._st = st; out.push(b); }
    }
    return out;
  }

  trace(q1, q2) {
    const tr = { fraction: 1, allsolid: false, startsolid: false, end: q2.slice(), normal: [0, 0, 0] };
    const { mins, maxs } = this;
    // swept box bounds for quick rejection
    const lo = [0, 1, 2].map((a) => Math.min(q1[a], q2[a]) + mins[a] - 1);
    const hi = [0, 1, 2].map((a) => Math.max(q1[a], q2[a]) + maxs[a] + 1);
    for (const b of this.candidates(lo[0], lo[1], hi[0], hi[1])) {
      const bx = b.box;
      if (bx[0] > hi[0] || bx[3] < lo[0] || bx[1] > hi[1] || bx[4] < lo[1] || bx[2] > hi[2] || bx[5] < lo[2]) continue;
      this._clipBoxToBrush(q1, q2, b, tr);
      if (tr.allsolid) break;
    }
    if (tr.fraction < 1) tr.end = [0, 1, 2].map((a) => q1[a] + tr.fraction * (q2[a] - q1[a]));
    else if (tr.startsolid) tr.end = q1.slice();
    return tr;
  }

  // CM_ClipBoxToBrush
  _clipBoxToBrush(p1, p2, brush, tr) {
    let enterfrac = -1, leavefrac = 1, clip = null, getout = false, startout = false;
    for (const pl of brush.sides) {
      const n = pl.n;
      // push the plane out by the box corner that leads into it
      const ofs = (n[0] < 0 ? this.maxs[0] : this.mins[0]) * n[0] + (n[1] < 0 ? this.maxs[1] : this.mins[1]) * n[1] + (n[2] < 0 ? this.maxs[2] : this.mins[2]) * n[2];
      const dist = pl.d - ofs;
      const d1 = p1[0] * n[0] + p1[1] * n[1] + p1[2] * n[2] - dist;
      const d2 = p2[0] * n[0] + p2[1] * n[1] + p2[2] * n[2] - dist;
      if (d2 > 0) getout = true;
      if (d1 > 0) startout = true;
      if (d1 > 0 && d2 >= d1) return;        // completely in front of this side
      if (d1 <= 0 && d2 <= 0) continue;      // completely behind
      if (d1 > d2) {                         // entering
        const f = (d1 - DIST_EPSILON) / (d1 - d2);
        if (f > enterfrac) { enterfrac = f; clip = n; }
      } else {                               // leaving
        const f = (d1 + DIST_EPSILON) / (d1 - d2);
        if (f < leavefrac) leavefrac = f;
      }
    }
    if (!startout) { tr.startsolid = true; if (!getout) tr.allsolid = true; return; }
    if (enterfrac < leavefrac && enterfrac > -1 && enterfrac < tr.fraction) {
      tr.fraction = Math.max(0, enterfrac);
      tr.normal = clip.slice();
    }
  }

  /** lava surface height (three.js y) under/around these feet, or null when not in a lava pool */
  lavaTopAt(v) {
    const q = t2q(v);
    outer: for (const b of this.lavas) {
      const bx = b.box;
      // only when at/below the surface (not on a bridge or ledge just above it)
      if (q[0] < bx[0] || q[0] > bx[3] || q[1] < bx[1] || q[1] > bx[4] || q[2] > bx[5] + 1 || q[2] < bx[2] - 96) continue;
      const z = bx[5] - 2;
      for (const pl of b.sides) if (pl.n[0] * q[0] + pl.n[1] * q[1] + pl.n[2] * z - pl.d > 0) continue outer;
      if (q[2] > bx[5] - 6 && this.solidAt({ x: v.x, y: v.y - 0.1, z: v.z })) continue;   // standing on something at the surface
      return bx[5] / 32;
    }
    return null;
  }

  /** drop solid brushes lying entirely inside these Quake-unit boxes [x0,y0,z0,x1,y1,z1] */
  removeBrushesIn(boxes) {
    const inside = (b, r) => b.box[0] >= r[0] && b.box[1] >= r[1] && b.box[2] >= r[2] && b.box[3] <= r[3] && b.box[4] <= r[4] && b.box[5] <= r[5];
    const before = this.solid.length;
    this.solid = this.solid.filter((b) => !boxes.some((r) => inside(b, r)));
    this.buildGrid();
    return before - this.solid.length;
  }

  /** thin line trace (weapons): {fraction, normal (three.js axes)}; a and b are three.js points */
  lineTrace(a, b) {
    const m = this.mins, M = this.maxs;
    this.mins = [0, 0, 0]; this.maxs = [0, 0, 0];
    const tr = this.trace(t2q(a), t2q(b));
    this.mins = m; this.maxs = M;
    const n = tr.normal;
    return { fraction: tr.startsolid ? 0 : tr.fraction, normal: [n[0], n[2], -n[1]], startsolid: tr.startsolid };
  }

  /** is the walking box embedded in solid at these feet? (tested a hair above, so standing on a floor isn't "stuck") */
  boxStuck(feet) {
    const q = t2q({ x: feet.x, y: feet.y + 0.06, z: feet.z }); q[2] += 24;
    return this.trace(q, q).startsolid;
  }
  /** nearest feet position where the box is free, searching outwards and a little upwards */
  freeSpot(feet) {
    for (let r = 0; r <= 3; r += 0.25) {
      const n = r === 0 ? 1 : Math.max(8, Math.round(r * 10));
      for (let i = 0; i < n; i++) for (const dy of [0.05, 0.35, 0.75]) {
        const a = (i / n) * Math.PI * 2;
        const p = { x: feet.x + Math.sin(a) * r, y: feet.y + dy, z: feet.z + Math.cos(a) * r };
        if (!this.boxStuck(p)) return p;
      }
    }
    return null;
  }

  /** solid brushes whose bounds come within r metres of feet (and up to h metres above them) */
  brushesNear(feet, r, h) {
    const q = t2q(feet), R = r * 32;
    return this.candidates(q[0] - R, q[1] - R, q[0] + R, q[1] + R).filter((b) => { const bx = b.box;
      return !(bx[0] > q[0] + R || bx[3] < q[0] - R || bx[1] > q[1] + R || bx[4] < q[1] - R || bx[5] < q[2] || bx[2] > q[2] + h * 32); });
  }
  /** point-in-solid against a short list of brushes (from brushesNear) */
  solidAtIn(list, v) {
    const q = t2q(v);
    outer: for (const b of list) {
      const bx = b.box;
      if (q[0] < bx[0] || q[0] > bx[3] || q[1] < bx[1] || q[1] > bx[4] || q[2] < bx[2] || q[2] > bx[5]) continue;
      for (const pl of b.sides) if (pl.n[0] * q[0] + pl.n[1] * q[1] + pl.n[2] * q[2] - pl.d > 0) continue outer;
      return true;
    }
    return false;
  }

  // camera: is this point inside any solid brush?
  solidAt(v) {
    const q = t2q(v);
    outer: for (const b of this.candidates(q[0], q[1], q[0], q[1])) {
      const bx = b.box;
      if (q[0] < bx[0] || q[0] > bx[3] || q[1] < bx[1] || q[1] > bx[4] || q[2] < bx[2] || q[2] > bx[5]) continue;
      for (const pl of b.sides) if (pl.n[0] * q[0] + pl.n[1] * q[1] + pl.n[2] * q[2] - pl.d > 0) continue outer;
      return true;
    }
    return false;
  }
}

export { q2t };

// Quake 2 PVS visibility culling: hide world chunks that can't possibly be seen from the camera's
// cluster (walls in the way), on top of three.js's frustum culling. No-op if the map has no vis data.
export class Q2Vis {
  constructor(bsp, group) {
    this.bsp = bsp;
    this.ok = !!bsp.vis && bsp.vis.n > 0 && !!bsp.q2nodes?.length;
    this.meshes = group.children;
    this.cur = -2;
    if (!this.ok) return;
    const fc = new Map();
    for (const leaf of bsp.q2leafs) {
      if (leaf.cluster < 0) continue;
      for (let k = leaf.ff; k < leaf.ff + leaf.nf; k++) {
        const f = bsp.leafFaces[k];
        let set = fc.get(f); if (!set) fc.set(f, (set = new Set())); set.add(leaf.cluster);
      }
    }
    for (const m of this.meshes) {
      const set = new Set();
      for (const f of m.userData.faces || []) for (const c of fc.get(f) || []) set.add(c);
      m.userData.clusters = set.size ? Int32Array.from(set) : null;   // null: always drawn
    }
    this.row = new Uint8Array((bsp.vis.n + 7) >> 3);
  }
  clusterAt(v) {
    const { q2nodes, q2leafs, planes, models } = this.bsp, q = t2q(v);
    let n = models[0].head[0];
    for (let guard = 0; n >= 0 && guard < 4096; guard++) {
      const nd = q2nodes[n], p = planes[nd.plane];
      n = p.n[0] * q[0] + p.n[1] * q[1] + p.n[2] * q[2] - p.d >= 0 ? nd.c[0] : nd.c[1];
    }
    return q2leafs[-1 - n]?.cluster ?? -1;
  }
  update(camPos) {
    if (!this.ok) return;
    const c = this.clusterAt(camPos);
    if (c === this.cur) return;
    this.cur = c;
    if (c < 0) { for (const m of this.meshes) m.visible = true; return; }   // outside / in a wall: draw everything
    const { data, pvs } = this.bsp.vis, row = this.row, len = row.length;
    let i = pvs[c], o = 0;                         // run-length decode the row
    row.fill(0);
    while (o < len && i < data.length) { const b = data[i++]; if (b) row[o++] = b; else { o += data[i++]; } }
    for (const m of this.meshes) {
      const cl = m.userData.clusters;
      if (!cl) { m.visible = true; continue; }
      let vis = false;
      for (let k = 0; k < cl.length && !vis; k++) vis = (row[cl[k] >> 3] & (1 << (cl[k] & 7))) !== 0;
      m.visible = vis;
    }
  }
}
