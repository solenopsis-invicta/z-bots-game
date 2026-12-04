// The baked human animation clips (tools/bakeclips.mjs): one small binary per sex, read in milliseconds
// instead of parsing ~30 MB of FBX. Returns { key: AnimationClip }.
import * as THREE from 'three';

export function parseClipBin(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x32504c43) return null;            // 'CLP2'
  const hl = dv.getUint32(4, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const base = 8 + hl, F = new Float32Array(buf, base, H.floats), Q = new Int16Array(buf, base + H.floats * 4);
  const out = {};
  for (const [k, C] of Object.entries(H.clips)) {
    const tracks = C.tracks.map((t) => {
      const times = F.slice(t.t[0], t.t[0] + t.t[1]);
      if (t.q) {
        const v = new Float32Array(t.v[1]); for (let i = 0; i < v.length; i++) v[i] = Q[t.v[0] + i] / 32767;
        for (let i = 0; i < v.length; i += 4) { const l = Math.hypot(v[i], v[i + 1], v[i + 2], v[i + 3]) || 1; v[i] /= l; v[i + 1] /= l; v[i + 2] /= l; v[i + 3] /= l; }
        return new THREE.QuaternionKeyframeTrack(t.n, times, v);
      }
      return new THREE.VectorKeyframeTrack(t.n, times, F.slice(t.v[0], t.v[0] + t.v[1]));
    });
    out[k] = new THREE.AnimationClip(k, C.duration, tracks);
  }
  return out;
}

/** fetch + parse one sex's baked clips (null if there's no baked file) */
export async function loadClipBin(url) {
  try { const r = await fetch(url); if (!r.ok) return null; return parseClipBin(await r.arrayBuffer()); } catch { return null; }
}
