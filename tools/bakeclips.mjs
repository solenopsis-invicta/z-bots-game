// Bake the human animation clips (Rocketbox FBX, ~30 MB and ~3 s of parsing per sex) into one small binary per sex,
// exactly as src/npcs.js uses them (root motion pinned to the vertical bob, only the root's position track kept):
//   assets/npcs/anims/<m|f>_clips.bin = 'CLP2' + uint32 header length + JSON header + data: times and positions as
//   Float32, rotations as Int16 (x / 32767: ~0.002 degrees), a track that never moves as a single key
// The game reads it in milliseconds; the FBX files stay as the source (and the fallback).
//   node tools/bakeclips.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis;
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const src = readFileSync('src/npcs.js', 'utf8');
const CLIPS = Function('return ' + src.slice(src.indexOf('const CLIPS = {') + 'const CLIPS = '.length, src.indexOf('};', src.indexOf('const CLIPS = {')) + 1))();
for (const sx of ['m', 'f']) {
  const header = { v: 2, clips: {} }, chunks = [], qchunks = []; let off = 0, qoff = 0;
  const putQ = (arr) => { const q = Int16Array.from(arr, (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767)); const at = [qoff, q.length]; qchunks.push(q); qoff += q.length; return at; };
  const seen = new Map();                                 // identical arrays (most tracks share their times) stored once
  const put = (arr) => { const f = Float32Array.from(arr), key = f.length + ':' + f[0] + ':' + f[f.length - 1] + ':' + f[f.length >> 1];
    if (seen.has(key)) { const s = seen.get(key); if (s.arr.length === f.length && s.arr.every((x, i) => x === f[i])) return s.at; }
    const at = [off, f.length]; chunks.push(f); off += f.length; seen.set(key, { arr: f, at }); return at; };
  let n = 0, raw = 0;
  for (const [k, name] of Object.entries(CLIPS)) {
    const file = `assets/npcs/anims/${sx}_${name}.fbx`; if (!existsSync(file)) continue;
    const d = readFileSync(file); raw += d.length;
    const clip = new FBXLoader().parse(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength), '').animations[0]; if (!clip) continue;
    const rootPos = clip.tracks.find((t) => t.name.endsWith('.position'));
    if (rootPos) { const v = rootPos.values, x0 = v[0], z0 = v[2]; for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; } }
    const tracks = clip.tracks.filter((t) => t === rootPos || !t.name.endsWith('.position'))
    header.clips[k] = { duration: clip.duration, tracks: tracks.map((t) => {
      const q = t.name.endsWith('.quaternion'), w = q ? 4 : 3, v = t.values;
      let still = true; for (let i = w; i < v.length && still; i++) if (Math.abs(v[i] - v[i % w]) > 1e-5) still = false;
      const times = still ? [0] : t.times, vals = still ? Array.from(v.slice(0, w)) : v;
      return { n: t.name, q: q ? 1 : 0, t: put(times), v: q ? putQ(vals) : put(vals) };
    }) };
    n++;
  }
  header.floats = off;                                    // (Float32 block first, then the Int16 block)
  const head = new TextEncoder().encode(JSON.stringify(header)), pre = 8 + head.length, pad = (4 - (pre % 4)) % 4;
  const out = new Uint8Array(pre + pad + off * 4 + qoff * 2), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x32504c43, true); dv.setUint32(4, head.length + pad, true); out.set(head, 8); out.fill(0x20, pre, pre + pad);
  let p = pre + pad; for (const c of chunks) { out.set(new Uint8Array(c.buffer), p); p += c.byteLength; }
  for (const c of qchunks) { out.set(new Uint8Array(c.buffer), p); p += c.byteLength; }
  writeFileSync(`assets/npcs/anims/${sx}_clips.bin`, out);
  console.log(`${sx}: ${n} clips, ${(raw / 1e6).toFixed(1)} MB of FBX -> ${(out.length / 1e6).toFixed(2)} MB`);
}
