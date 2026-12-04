// Quake BSP (BSP29 / BSP2) loader for three.js + Quake-style hull collision.
//
// Geometry: world faces grouped by texture into one mesh each. Texture UVs come from the
// BSP texinfo; materials use the full-colour images in assets/textures/<set>/<name>.jpg
// (the palettised WAD copies only exist for the map tools). Baked lighting from the
// colour .lit file (or the mono lighting lump) is packed into one lightmap atlas (uv1).
//
// Collision: Quake's clip hulls. Hull 2 (64 x 64 x 88 units) fits the robots; trace()
// is SV_RecursiveHullCheck, move() is a slide + step-up + ground-snap walker.
//
// Coordinates: Quake units are Z-up, 32 units = 1 m. three.js here is Y-up, metres:
//   three = (qx, qz, -qy) / 32
import * as THREE from 'three';

export const QSCALE = 1 / 32;
export const q2t = (x, y, z, out = new THREE.Vector3()) => out.set(x * QSCALE, z * QSCALE, -y * QSCALE);
export const t2q = (v) => [v.x / QSCALE, -v.z / QSCALE, v.y / QSCALE];

const L = { ENTITIES: 0, PLANES: 1, TEXTURES: 2, VERTEXES: 3, NODES: 5, TEXINFO: 6, FACES: 7, LIGHTING: 8, CLIPNODES: 9, LEAFS: 10, EDGES: 12, SURFEDGES: 13, MODELS: 14 };
const CONTENTS_EMPTY = -1, CONTENTS_SOLID = -2, CONTENTS_SKY = -6;
const DIST_EPSILON = 0.03125;

export function parseBSP(buf, litBuf = null) {
  const dv = new DataView(buf);
  const magic = String.fromCharCode(...new Uint8Array(buf, 0, 4));
  const bsp2 = magic === 'BSP2';
  if (!bsp2 && dv.getInt32(0, true) !== 29) throw new Error('not a Quake BSP29/BSP2 file');
  const lump = (i) => ({ ofs: dv.getInt32(4 + i * 8, true), len: dv.getInt32(8 + i * 8, true) });

  // entities
  const entText = new TextDecoder().decode(new Uint8Array(buf, lump(L.ENTITIES).ofs, lump(L.ENTITIES).len)).replace(/\0.*$/s, '');
  const entities = [];
  for (const m of entText.matchAll(/\{([^}]*)\}/g)) {
    const e = {};
    for (const kv of m[1].matchAll(/"([^"]*)"\s+"([^"]*)"/g)) e[kv[1]] = kv[2];
    entities.push(e);
  }

  // planes
  let l = lump(L.PLANES);
  const planes = [];
  for (let o = l.ofs; o < l.ofs + l.len; o += 20)
    planes.push({ n: [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)], d: dv.getFloat32(o + 12, true), type: dv.getInt32(o + 16, true) });

  // vertices / edges / surfedges
  l = lump(L.VERTEXES);
  const verts = new Float32Array(buf.slice(l.ofs, l.ofs + l.len));
  l = lump(L.EDGES);
  const edges = bsp2 ? new Uint32Array(buf.slice(l.ofs, l.ofs + l.len)) : new Uint16Array(buf.slice(l.ofs, l.ofs + l.len));
  l = lump(L.SURFEDGES);
  const surfedges = new Int32Array(buf.slice(l.ofs, l.ofs + l.len));

  // textures (names + sizes)
  l = lump(L.TEXTURES);
  const miptex = [];
  if (l.len > 0) {
    const n = dv.getInt32(l.ofs, true);
    for (let i = 0; i < n; i++) {
      const ofs = dv.getInt32(l.ofs + 4 + i * 4, true);
      if (ofs < 0) { miptex.push(null); continue; }
      const o = l.ofs + ofs;
      const name = new TextDecoder().decode(new Uint8Array(buf, o, 16)).replace(/\0.*$/s, '').toLowerCase();
      miptex.push({ name, w: dv.getUint32(o + 16, true), h: dv.getUint32(o + 20, true) });
    }
  }

  // texinfo
  l = lump(L.TEXINFO);
  const texinfo = [];
  for (let o = l.ofs; o < l.ofs + l.len; o += 40) {
    const f = (k) => dv.getFloat32(o + k * 4, true);
    texinfo.push({ s: [f(0), f(1), f(2), f(3)], t: [f(4), f(5), f(6), f(7)], miptex: dv.getInt32(o + 32, true), flags: dv.getInt32(o + 36, true) });
  }

  // faces
  l = lump(L.FACES);
  const faces = [];
  const fsize = bsp2 ? 28 : 20;
  for (let o = l.ofs; o < l.ofs + l.len; o += fsize) {
    if (bsp2) faces.push({ plane: dv.getInt32(o, true), side: dv.getInt32(o + 4, true), firstedge: dv.getInt32(o + 8, true), numedges: dv.getInt32(o + 12, true), texinfo: dv.getInt32(o + 16, true), styles: [dv.getUint8(o + 20), dv.getUint8(o + 21), dv.getUint8(o + 22), dv.getUint8(o + 23)], lightofs: dv.getInt32(o + 24, true) });
    else faces.push({ plane: dv.getUint16(o, true), side: dv.getUint16(o + 2, true), firstedge: dv.getInt32(o + 4, true), numedges: dv.getUint16(o + 8, true), texinfo: dv.getUint16(o + 10, true), styles: [dv.getUint8(o + 12), dv.getUint8(o + 13), dv.getUint8(o + 14), dv.getUint8(o + 15)], lightofs: dv.getInt32(o + 16, true) });
  }

  // lighting: prefer the colour .lit ("QLIT", version, then RGB per mono sample)
  l = lump(L.LIGHTING);
  const mono = new Uint8Array(buf, l.ofs, l.len);
  let rgb = null;
  if (litBuf && litBuf.byteLength >= 8 && String.fromCharCode(...new Uint8Array(litBuf, 0, 4)) === 'QLIT') rgb = new Uint8Array(litBuf, 8);

  // nodes / leafs (hull 0, for point contents), clipnodes (hulls 1-3), models
  l = lump(L.NODES);
  const nodes = [];
  const nsize = bsp2 ? 44 : 24;
  for (let o = l.ofs; o < l.ofs + l.len; o += nsize)
    nodes.push(bsp2 ? { plane: dv.getInt32(o, true), c: [dv.getInt32(o + 4, true), dv.getInt32(o + 8, true)] }
                    : { plane: dv.getInt32(o, true), c: [dv.getInt16(o + 4, true), dv.getInt16(o + 6, true)] });
  l = lump(L.LEAFS);
  const leafContents = [];
  const lsize = bsp2 ? 44 : 28;
  for (let o = l.ofs; o < l.ofs + l.len; o += lsize) leafContents.push(dv.getInt32(o, true));
  l = lump(L.CLIPNODES);
  const clipnodes = [];
  const csize = bsp2 ? 12 : 8;
  for (let o = l.ofs; o < l.ofs + l.len; o += csize)
    clipnodes.push(bsp2 ? { plane: dv.getInt32(o, true), c: [dv.getInt32(o + 4, true), dv.getInt32(o + 8, true)] }
                        : { plane: dv.getInt32(o, true), c: [dv.getInt16(o + 4, true), dv.getInt16(o + 6, true)] });
  l = lump(L.MODELS);
  const models = [];
  for (let o = l.ofs; o < l.ofs + l.len; o += 64)
    models.push({ head: [0, 1, 2, 3].map((k) => dv.getInt32(o + 36 + k * 4, true)), firstface: dv.getInt32(o + 56, true), numfaces: dv.getInt32(o + 60, true) });

  return { bsp2, entities, planes, verts, edges, surfedges, miptex, texinfo, faces, mono, rgb, nodes, leafContents, clipnodes, models };
}

// ---------------------------------------------------------------------------- geometry
// options:
//   textureUrl(name)          -> URL of the colour image for a texture name (default <textureBase>/<name>.jpg)
//   special(name, lmTex)      -> a ready material for this texture, or null to use the image
//   skipFace(texinfo, mt)     -> true to leave a face out (sky, clip, nodraw...)
//   unlitFace(texinfo, mt)    -> true for faces drawn without a lightmap (water, light panels)
//   linearLight               -> treat lightmap bytes as linear light (Quake-engine style: keeps shadows readable)
// floorTexture: { name, size (Quake units per tile), keep(name) } -- every walkable (upward) face whose own texture
// isn't kept is drawn with that texture instead, tiled flat in world space (its lightmap stays)
export function bakeBSPGroups(bsp, { textureBase, textureUrl, special, skipFace, unlitFace, skipPrefixes = ['sky', 'clip', 'skip', 'trigger'], lightIntensity = 3.2, linearLight = false, submodels = false, floorTexture = null } = {}) {
  textureUrl = textureUrl || ((n) => `${textureBase}/${n}.jpg`);
  const world = bsp.models[0];
  const faceVerts = (f) => {
    const out = [];
    for (let i = 0; i < f.numedges; i++) {
      const se = bsp.surfedges[f.firstedge + i];
      const vi = se >= 0 ? bsp.edges[se * 2] : bsp.edges[-se * 2 + 1];
      out.push(vi);
    }
    return out;
  };

  // pass 1: lightmap rectangles
  const blocks = [];
  const faceList = [];
  for (let mi = 0; mi < (submodels ? bsp.models.length : 1); mi++) {
    const md = mi ? bsp.models[mi] : world;
    for (let fi = md.firstface; fi < md.firstface + md.numfaces; fi++) faceList.push([fi, mi]);
  }
  for (const [fi, model] of faceList) {
    const f = bsp.faces[fi];
    const ti = bsp.texinfo[f.texinfo], mt = bsp.miptex[ti.miptex];
    if (!mt) continue;
    const vs = faceVerts(f);
    if (skipFace ? skipFace(ti, mt, vs, bsp.verts) : skipPrefixes.some((p) => mt.name.startsWith(p))) continue;
    let smin = 1e9, smax = -1e9, tmin = 1e9, tmax = -1e9;
    for (const v of vs) {
      const x = bsp.verts[v * 3], y = bsp.verts[v * 3 + 1], z = bsp.verts[v * 3 + 2];
      const s = x * ti.s[0] + y * ti.s[1] + z * ti.s[2] + ti.s[3];
      const t = x * ti.t[0] + y * ti.t[1] + z * ti.t[2] + ti.t[3];
      smin = Math.min(smin, s); smax = Math.max(smax, s); tmin = Math.min(tmin, t); tmax = Math.max(tmax, t);
    }
    const ms = Math.floor(smin / 16), mt2 = Math.floor(tmin / 16);
    const w = Math.ceil(smax / 16) - ms + 1, h = Math.ceil(tmax / 16) - mt2 + 1;
    blocks.push({ fi, model, f, ti, mt, vs, ms, mt2, w, h, lit: f.lightofs >= 0 && f.styles[0] !== 255 && !(unlitFace && unlitFace(ti, mt)) });
  }

  // shelf-pack lightmaps (1-texel border each side so bilinear filtering never bleeds)
  const AW = 4096;
  const order = blocks.filter((b) => b.lit).sort((a, b) => b.h - a.h);
  let x = 0, y = 0, shelf = 0;
  for (const b of order) {
    const bw = b.w + 2, bh = b.h + 2;
    if (x + bw > AW) { x = 0; y += shelf; shelf = 0; }
    b.ax = x + 1; b.ay = y + 1; x += bw; shelf = Math.max(shelf, bh);
  }
  const AH = Math.max(4, 1 << Math.ceil(Math.log2(y + shelf + 1)));
  const atlas = new Uint8Array(AW * AH * 4);
  const put = (px, py, r, g, b) => { const k = (py * AW + px) * 4; atlas[k] = r; atlas[k + 1] = g; atlas[k + 2] = b; atlas[k + 3] = 255; };
  for (const b of order) {
    const src = (i) => bsp.rgb ? [bsp.rgb[(b.f.lightofs + i) * 3], bsp.rgb[(b.f.lightofs + i) * 3 + 1], bsp.rgb[(b.f.lightofs + i) * 3 + 2]] : [bsp.mono[b.f.lightofs + i], bsp.mono[b.f.lightofs + i], bsp.mono[b.f.lightofs + i]];
    for (let j = -1; j <= b.h; j++) for (let i = -1; i <= b.w; i++) {
      const si = Math.min(b.w - 1, Math.max(0, i)), sj = Math.min(b.h - 1, Math.max(0, j));
      put(b.ax + i, b.ay + j, ...src(sj * b.w + si));
    }
  }
  // pass 2: triangles grouped per texture AND per ~16 m cell, so each chunk has tight bounds and
  // three.js can frustum-cull it (one mesh per texture spanning the whole map can never be culled);
  // each chunk also remembers its faces, for PVS visibility culling (Q2Vis)
  const groups = new Map();
  const tmp = new THREE.Vector3();
  const CELL = 512;                                // Quake units
  for (const b of blocks) {
    let cx = 0, cy = 0, cz = 0;
    for (const v of b.vs) { cx += bsp.verts[v * 3]; cy += bsp.verts[v * 3 + 1]; cz += bsp.verts[v * 3 + 2]; }
    const pl = bsp.planes[b.f.plane];
    const sgn = b.f.side ? -1 : 1;
    const floor = floorTexture && pl.n[2] * sgn > 0.7 && b.lit && !floorTexture.keep?.(b.mt.name);
    const tname = floor ? floorTexture.name : b.mt.name;
    const k = b.vs.length, key = (b.model ? `*${b.model}|${tname}` : `${tname}|${Math.floor(cx / k / CELL)},${Math.floor(cy / k / CELL)},${Math.floor(cz / k / (CELL * 0.75))}`);
    let g = groups.get(key);
    if (!g) { g = { name: tname, model: b.model, pos: [], uv: [], uv1: [], nrm: [], faces: [] }; groups.set(key, g); }
    g.faces.push(b.fi);
    q2t(pl.n[0] * sgn, pl.n[1] * sgn, pl.n[2] * sgn, tmp);
    const n = [tmp.x / QSCALE, tmp.y / QSCALE, tmp.z / QSCALE];
    const corner = b.vs.map((v) => {
      const X = bsp.verts[v * 3], Y = bsp.verts[v * 3 + 1], Z = bsp.verts[v * 3 + 2];
      const s = X * b.ti.s[0] + Y * b.ti.s[1] + Z * b.ti.s[2] + b.ti.s[3];
      const t = X * b.ti.t[0] + Y * b.ti.t[1] + Z * b.ti.t[2] + b.ti.t[3];
      const lu = b.lit ? (b.ax + (s / 16 - b.ms) + 0.5) / AW : 0;
      const lv = b.lit ? (b.ay + (t / 16 - b.mt2) + 0.5) / AH : 0;
      return { p: q2t(X, Y, Z), uv: floor ? [X / floorTexture.size, Y / floorTexture.size] : [s / b.mt.w, t / b.mt.h], uv1: [lu, lv] };
    });
    // Quake faces wind clockwise seen from the front; three.js wants counter-clockwise
    for (let i = 1; i < corner.length - 1; i++) {
      for (const c of [corner[0], corner[i + 1], corner[i]]) {
        g.pos.push(c.p.x, c.p.y, c.p.z); g.uv.push(...c.uv); g.uv1.push(...c.uv1); g.nrm.push(...n);
      }
    }
  }

  return { atlas, AW, AH, faces: blocks.length,
    groups: [...groups.values()].map((g) => ({ name: g.name, model: g.model, faces: g.faces, pos: Float32Array.from(g.pos), uv: Float32Array.from(g.uv), uv1: Float32Array.from(g.uv1), nrm: Float32Array.from(g.nrm) })) };
}

/** the meshes for a map: from a bake (opts.baked: { groups, atlas | atlasTex, AW, AH, faces }) or worked out now */
export function buildBSPMeshes(bsp, { textureBase, textureUrl, special, skipFace, unlitFace, skipPrefixes = ['sky', 'clip', 'skip', 'trigger'], lightIntensity = 3.2, linearLight = false, submodels = false, floorTexture = null } = {}) {
  textureUrl = textureUrl || ((n) => `${textureBase}/${n}.jpg`);
  const B = arguments[1]?.baked || bakeBSPGroups(bsp, arguments[1] || {});
  const { AW, AH } = B;
  let lmTex;
  if (B.atlasTex) {                                // a baked lightmap image (loaded as a texture)
    lmTex = B.atlasTex;
    lmTex.colorSpace = linearLight ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    lmTex.magFilter = THREE.LinearFilter; lmTex.minFilter = THREE.LinearFilter;
    lmTex.generateMipmaps = false; lmTex.channel = 1; lmTex.flipY = false; lmTex.needsUpdate = true;
  } else {
    const atlas = B.atlas;
    const lmTex = new THREE.DataTexture(atlas, AW, AH, THREE.RGBAFormat);
    lmTex.colorSpace = linearLight ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    lmTex.magFilter = THREE.LinearFilter; lmTex.minFilter = THREE.LinearFilter;
    lmTex.generateMipmaps = false; lmTex.channel = 1; lmTex.flipY = false;
    lmTex.needsUpdate = true;
  }
  const groups = B.groups;
  const loader = new THREE.TextureLoader();
  const pending = [];
  const group = new THREE.Group();
  group.name = 'BSPWorld';
  const mats = new Map();                          // one material (and texture load) per texture name
  for (const g of groups) {
    const name = g.name;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(g.pos, 3));
    if (g.nrm) geo.setAttribute('normal', new THREE.BufferAttribute(g.nrm, 3)); else geo.computeVertexNormals();   // (a bake leaves them out: flat faces)
    geo.setAttribute('uv', new THREE.BufferAttribute(g.uv, 2));
    geo.setAttribute('uv1', new THREE.BufferAttribute(g.uv1, 2));
    geo.computeBoundingSphere();
    let mat = mats.get(name);
    const sp = mat ? null : special ? special(name, lmTex) : null;
    if (mat) { /* shared */ } else if (sp) {
      mat = sp;
    } else if (name.startsWith('light_')) {
      mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.0, 1.4) });   // fullbright lamp glass
    } else {
      // `ready` waits for every image -- but a missing/broken one counts as done (never hang the load)
      let done;
      pending.push(new Promise((res) => { done = res; }));
      const tex = loader.load(textureUrl(name), () => done(), undefined, (e) => { console.warn('texture failed:', name, e?.message || ''); done(); });
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 8;
      mat = new THREE.MeshBasicMaterial({ map: tex, lightMap: lmTex, lightMapIntensity: lightIntensity });
    }
    mats.set(name, mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.userData.faces = g.model ? [] : g.faces;    // brush models aren't in the PVS leaves: always drawn
    mesh.userData.model = g.model;
    mesh.matrixAutoUpdate = false;                 // the world never moves
    group.add(mesh);
  }
  // `ready` resolves once every texture image has arrived (stills wait for it)
  return { group, lightmap: lmTex, atlasSize: [AW, AH], faces: B.faces, ready: Promise.all(pending) };
}

// ---------------------------------------------------------------------------- collision
export class BSPCollider {
  constructor(bsp) {
    this.bsp = bsp;
    this.head = bsp.models[0].head;
  }

  // hull 0 (point) contents via nodes/leafs
  pointContents0(q) {
    let n = this.head[0];
    const { nodes, planes, leafContents } = this.bsp;
    while (n >= 0) {
      const nd = nodes[n], p = planes[nd.plane];
      const d = p.n[0] * q[0] + p.n[1] * q[1] + p.n[2] * q[2] - p.d;
      n = d < 0 ? nd.c[1] : nd.c[0];
    }
    return leafContents[-1 - n];
  }

  hullContents(num, q) {
    const { clipnodes, planes } = this.bsp;
    while (num >= 0) {
      const nd = clipnodes[num], p = planes[nd.plane];
      const d = p.n[0] * q[0] + p.n[1] * q[1] + p.n[2] * q[2] - p.d;
      num = d < 0 ? nd.c[1] : nd.c[0];
    }
    return num;
  }

  // SV_RecursiveHullCheck. q1/q2 are hull-origin points in Quake units.
  trace(q1, q2, hull = 2) {
    const tr = { fraction: 1, allsolid: true, startsolid: false, end: q2.slice(), normal: [0, 0, 0] };
    this._check(this.head[hull], 0, 1, q1, q2, tr, hull);
    if (tr.allsolid) tr.startsolid = true;
    return tr;
  }

  _check(num, p1f, p2f, p1, p2, tr, hull) {
    if (num < 0) {
      if (num !== CONTENTS_SOLID) tr.allsolid = false;
      else tr.startsolid = true;
      return true;
    }
    const { clipnodes, planes } = this.bsp;
    const nd = clipnodes[num], pl = planes[nd.plane];
    const t1 = pl.n[0] * p1[0] + pl.n[1] * p1[1] + pl.n[2] * p1[2] - pl.d;
    const t2 = pl.n[0] * p2[0] + pl.n[1] * p2[1] + pl.n[2] * p2[2] - pl.d;
    if (t1 >= 0 && t2 >= 0) return this._check(nd.c[0], p1f, p2f, p1, p2, tr, hull);
    if (t1 < 0 && t2 < 0) return this._check(nd.c[1], p1f, p2f, p1, p2, tr, hull);
    let frac = t1 < 0 ? (t1 + DIST_EPSILON) / (t1 - t2) : (t1 - DIST_EPSILON) / (t1 - t2);
    frac = Math.min(1, Math.max(0, frac));
    let midf = p1f + (p2f - p1f) * frac;
    let mid = [p1[0] + frac * (p2[0] - p1[0]), p1[1] + frac * (p2[1] - p1[1]), p1[2] + frac * (p2[2] - p1[2])];
    const side = t1 < 0 ? 1 : 0;
    if (!this._check(nd.c[side], p1f, midf, p1, mid, tr, hull)) return false;
    if (this.hullContents(nd.c[side ^ 1], mid) !== CONTENTS_SOLID) return this._check(nd.c[side ^ 1], midf, p2f, mid, p2, tr, hull);
    if (tr.allsolid) return false;
    tr.normal = side ? [-pl.n[0], -pl.n[1], -pl.n[2]] : pl.n.slice();
    while (this.hullContents(this.head[hull], mid) === CONTENTS_SOLID) {
      frac -= 0.1;
      if (frac < 0) { tr.fraction = midf; tr.end = mid; return false; }
      midf = p1f + (p2f - p1f) * frac;
      mid = [p1[0] + frac * (p2[0] - p1[0]), p1[1] + frac * (p2[1] - p1[1]), p1[2] + frac * (p2[2] - p1[2])];
    }
    tr.fraction = midf; tr.end = mid;
    return false;
  }

  // slide along walls (up to 4 planes)
  slide(q, d, hull) {
    let pos = q.slice(), rem = d.slice();
    const planes = [];
    for (let it = 0; it < 4; it++) {
      if (Math.hypot(...rem) < 1e-4) break;
      const tr = this.trace(pos, [pos[0] + rem[0], pos[1] + rem[1], pos[2] + rem[2]], hull);
      if (tr.allsolid) return pos;
      pos = tr.end;
      if (tr.fraction === 1) break;
      const left = 1 - tr.fraction;
      rem = rem.map((v) => v * left);
      planes.push(tr.normal);
      for (const n of planes) {
        const back = rem[0] * n[0] + rem[1] * n[1] + rem[2] * n[2];
        if (back < 0) rem = rem.map((v, i) => v - n[i] * back * 1.001);
      }
    }
    return pos;
  }

  /**
   * Walk a body: feet position (three.js metres) moved by a horizontal delta (metres).
   * Steps up ledges <= stepUp (Quake units), snaps down onto the ground, and falls under
   * gravity when there is nothing below. Returns { pos, onGround }.
   */
  walk(feet, delta, state, dt, { hull = 2, hullBottom = 24, stepUp = 22, gravity = 800 } = {}) {
    const q0 = t2q(feet); q0[2] += hullBottom;
    const d = [delta.x / QSCALE, -delta.z / QSCALE, 0];
    const flat = (a) => Math.hypot(a[0] - q0[0], a[1] - q0[1]);
    // plain slide vs. step up -> slide -> step down: keep whichever gets further
    const a = this.slide(q0, d, hull);
    let best = a;
    const up = this.trace(q0, [q0[0], q0[1], q0[2] + stepUp], hull);
    if (!up.startsolid) {
      const b0 = this.slide(up.end, d, hull);
      const down = this.trace(b0, [b0[0], b0[1], b0[2] - stepUp], hull);
      if (down.fraction < 1 && down.normal[2] > 0.7 && flat(down.end) > flat(a) + 0.01) best = down.end;
    }
    // ground: snap down a step's height when walking, otherwise fall
    state.vz = state.vz || 0;
    const probe = this.trace(best, [best[0], best[1], best[2] - (stepUp + 2)], hull);
    let onGround = false;
    if (probe.fraction < 1 && probe.normal[2] > 0.7 && state.vz <= 0) { best = probe.end; state.vz = 0; onGround = true; }
    else {
      state.vz -= gravity * dt;
      const fall = this.trace(best, [best[0], best[1], best[2] + state.vz * dt], hull);
      best = fall.end;
      if (fall.fraction < 1 && fall.normal[2] > 0.7) { state.vz = 0; onGround = true; }
    }
    best[2] -= hullBottom;
    return { pos: q2t(best[0], best[1], best[2]), onGround };
  }

  // is this three.js point inside solid world geometry? (hull 0)
  solidAt(v) {
    const c = this.pointContents0(t2q(v));
    return c === CONTENTS_SOLID || c === CONTENTS_SKY;
  }
}
