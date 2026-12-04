// Baked maps (tools/arenas/bake.mjs): a map's built geometry ('ARB1' + JSON header + Float32 data), its lighting
// as an image, and a lean copy of the map without its lighting (the bake replaces it). A bake is only used for the
// exact (lean) map file it was made from: the fingerprint below.
import * as THREE from 'three';

/** a map file's fingerprint */
export function mapPrint(buf) { const u = new Uint8Array(buf); let h = u.length * 31; for (let i = 0; i < u.length; i += 97) h = (h * 33 + u[i]) | 0; return h; }

/** the bake for this map buffer, with its lighting image loaded -- null if missing, stale, or the image won't load */
export async function loadMapBake(url, mapBuf, lightmapUrl) {
  try {
    const r = await fetch(url); if (!r.ok) return null;
    const buf = await r.arrayBuffer(), dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x31425241) return null;
    const hl = dv.getUint32(4, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
    if (H.print !== mapPrint(mapBuf)) { console.warn(url, 'is for another version of the map: building live'); return null; }
    const F = new Float32Array(buf, 8 + hl), arr = (a) => F.subarray(a[0], a[0] + a[1]);
    const B = { AW: H.AW, AH: H.AH, faces: H.faces, pads: H.pads, groups: H.groups.map((g) => ({ name: g.name, model: g.model, faces: g.faces, pos: arr(g.pos), uv: arr(g.uv), uv1: arr(g.uv1), nrm: g.nrm ? arr(g.nrm) : null })) };
    if (lightmapUrl) {
      const im = await new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'none' }).loadAsync(lightmapUrl).catch(() => null);
      if (!im) return null;
      B.atlasTex = new THREE.Texture(im); B.atlasTex.needsUpdate = true;
    }
    return B;
  } catch { return null; }
}
