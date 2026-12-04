// Rig cache: rigging a bot (slicing the fused sculpt, labelling every vertex, weighting it) takes seconds
// of CPU, so it's done once, offline (tools/rigbake.mjs), and shipped next to the model as <model>.rig.
// At load the game rebuilds the skinned model straight from it -- no rigging at run time.
//
// File: 'RIG1' + uint32 header length + JSON header + binary blocks (each 4-byte aligned):
//   header.n0          vertex count of the model's (single) original mesh -- the cache only fits that model
//   header.bones       [{ name, parent, p, q, s, userData }] in creation order (parents first)
//   header.skeleton    bone names in skeleton order (what skinIndex points at)
//   header.groups      per attribute set: { n, src (Uint32: which original vertex each one copies),
//                      skinIndex (Uint8 x4), skinWeight (Uint16 x4, /65535), parts? (Int8) }
//   header.meshes      per skinned mesh: { name, group, index (Uint32), parts? (Int8) }
import * as THREE from 'three';

const MAGIC = 0x31474952;   // 'RIG1' little-endian

/** a fingerprint of a model's geometry (so a cache never lands on a model that changed under it) */
export function fingerprint(geo) {
  const pa = geo.attributes.position, n = pa.count, step = Math.max(1, Math.floor(n / 4096));
  let h = n * 31;
  for (let i = 0; i < n; i += step) for (let k = 0; k < 3; k++) h = (h * 33 + Math.round(pa.getComponent(i, k) * 1e4)) | 0;
  return h + ':' + (geo.index ? geo.index.count : 0);
}

/** pack a rigged model (after rigX(root) ran on it) into a cache file (ArrayBuffer) */
export function captureRig(root, n0, extra = {}, print = null) {
  const blocks = [];
  let off = 0;
  const put = (typed) => { const pad = (4 - (off % 4)) % 4; if (pad) { blocks.push(new Uint8Array(pad)); off += pad; } const at = off; blocks.push(new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength)); off += typed.byteLength; return { at, n: typed.length, type: typed.constructor.name }; };
  const bones = []; root.traverse((o) => { if (o.isBone) bones.push(o); });
  const H = {
    v: 1, n0, print,
    bones: bones.map((b) => ({ name: b.name, parent: b.parent?.isBone ? b.parent.name : null, p: b.position.toArray(), q: b.quaternion.toArray(), s: b.scale.toArray(), userData: b.userData })),
    skeleton: null, groups: [], meshes: [], extra,
  };
  const groups = new Map();
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    H.skeleton ||= o.skeleton.bones.map((b) => b.name);
    const g = o.geometry, key = g.attributes.position;
    let gi = groups.get(key);
    if (gi === undefined) {
      gi = H.groups.length; groups.set(key, gi);
      const n = key.count, src = g.userData.src || Uint32Array.from({ length: n }, (_, i) => i);
      const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
      const SI = new Uint8Array(n * 4), SW = new Uint16Array(n * 4);
      for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { SI[i * 4 + k] = si.getComponent(i, k); SW[i * 4 + k] = Math.round(Math.max(0, Math.min(1, sw.getComponent(i, k))) * 65535); }
      const grp = { n, src: put(Uint32Array.from(src)), skinIndex: put(SI), skinWeight: put(SW) };
      const parts = extra.groupParts?.[gi];
      if (parts) grp.parts = put(Int8Array.from(parts));
      H.groups.push(grp);
    }
    const m = { name: o.name, group: gi, index: put(Uint32Array.from(g.index.array)), castShadow: o.castShadow, receiveShadow: o.receiveShadow };
    if (extra.indexLo?.[H.meshes.length]) m.indexLo = put(Uint32Array.from(extra.indexLo[H.meshes.length]));   // (the low-spec triangle list)
    if (o.userData.parts) m.parts = put(Int8Array.from(o.userData.parts));
    H.meshes.push(m);
  });
  delete H.extra.groupParts; delete H.extra.indexLo;
  const head = new TextEncoder().encode(JSON.stringify(H));
  const pre = 8 + head.length, prePad = (4 - (pre % 4)) % 4;
  const out = new Uint8Array(pre + prePad + off);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, true); dv.setUint32(4, head.length + prePad, true);
  out.set(head, 8); out.fill(0x20, 8 + head.length, pre + prePad);   // (pad the JSON with spaces)
  let p = pre + prePad; for (const b of blocks) { out.set(b, p); p += b.length; }
  return out.buffer;
}

/** read a cache file; null if it isn't one */
export function parseRig(buf) {
  const dv = new DataView(buf);
  if (buf.byteLength < 8 || dv.getUint32(0, true) !== MAGIC) return null;
  const hl = dv.getUint32(4, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const base = 8 + hl, T = { Uint32Array, Uint8Array, Uint16Array, Int8Array };
  const get = (d) => (d ? new T[d.type](buf, base + d.at, d.n) : null);
  for (const g of H.groups) { g.src = get(g.src); g.skinIndex = get(g.skinIndex); g.skinWeight = get(g.skinWeight); g.parts = get(g.parts); }
  for (const m of H.meshes) { m.index = get(m.index); m.parts = get(m.parts); m.indexLo = get(m.indexLo); }
  return H;
}

/** fetch <model>.rig (null if there isn't one) */
export async function loadRig(url) {
  try {
    const r = await fetch(url); if (!r.ok) return null;
    return parseRig(await r.arrayBuffer());
  } catch { return null; }
}

/** rebuild the rigged model from its cache: bones, the cut mesh(es), skin weights. root holds the model as
 *  loaded (one plain mesh). Returns { skeleton, bones, meshes, groups } or null if the cache doesn't fit. */
export function applyRig(root, H) {
  const plain = []; root.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) plain.push(o); });
  if (!H || plain.length !== 1 || plain[0].geometry.attributes.position.count !== H.n0) return null;
  if (H.print && fingerprint(plain[0].geometry) !== H.print) { console.warn('rig cache is for another version of this model: rigging live'); return null; }
  const o = plain[0], g0 = o.geometry;
  // bones (parents come first)
  const bones = {};
  for (const b of H.bones) {
    const bone = new THREE.Bone(); bone.name = b.name;
    bone.position.fromArray(b.p); bone.quaternion.fromArray(b.q); bone.scale.fromArray(b.s); bone.userData = b.userData || {};
    (b.parent ? bones[b.parent] : root).add(bone); bones[b.name] = bone;
  }
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(H.skeleton.map((n) => bones[n]));
  // attribute sets: the original vertices, plus the copies made at the cuts
  const groups = H.groups.map((G) => {
    const attrs = {};
    for (const [name, at] of Object.entries(g0.attributes)) {
      const sz = at.itemSize, arr = new Float32Array(G.n * sz);
      for (let i = 0; i < G.n; i++) { const s = G.src[i]; for (let k = 0; k < sz; k++) arr[i * sz + k] = at.getComponent(s, k); }
      attrs[name] = new THREE.BufferAttribute(arr, sz);
    }
    attrs.skinIndex = new THREE.Uint16BufferAttribute(Uint16Array.from(G.skinIndex), 4);
    const w = new Float32Array(G.n * 4); for (let i = 0; i < w.length; i++) w[i] = G.skinWeight[i] / 65535;
    attrs.skinWeight = new THREE.BufferAttribute(w, 4);
    return { attrs, parts: G.parts };
  });
  const meshes = H.meshes.map((M) => {
    const geo = new THREE.BufferGeometry();
    for (const [k, at] of Object.entries(groups[M.group].attrs)) geo.setAttribute(k, at);
    geo.setIndex(new THREE.BufferAttribute(globalThis.__LOW_TIER && M.indexLo ? M.indexLo : M.index, 1));   // (low tier: the lighter list, same vertices and weights)
    geo.userData.src = H.groups[M.group].src;
    const sm = new THREE.SkinnedMesh(geo, o.material);
    sm.name = M.name; sm.castShadow = M.castShadow ?? o.castShadow; sm.receiveShadow = M.receiveShadow ?? o.receiveShadow; sm.renderOrder = o.renderOrder;
    sm.position.copy(o.position); sm.quaternion.copy(o.quaternion); sm.scale.copy(o.scale);
    sm.frustumCulled = false;
    if (M.parts) sm.userData.parts = M.parts;
    o.parent.add(sm);
    sm.updateMatrixWorld(true);
    sm.bind(skeleton, sm.matrixWorld);
    return sm;
  });
  o.parent.remove(o);
  return { skeleton, bones, meshes, groups };
}
