// Shared slice-volume test, used by the browser slicer (src/slicer.js) and the asset
// splitter (tools/split.mjs) so the preview and the build cut exactly the same triangles.
// Pure JS, no three.js.
//
// slice = {
//   shape: 'sphere' | 'cone',
//   center: [x, y, z],
//   // sphere / ellipsoid
//   radius, scale: [sx, sy, sz],
//   // cone (truncated cone / frustum, axis = local +y)
//   cone: { height, rTop, rBottom, sx, sz, tiltX, tiltZ, yaw }   // angles in degrees
// }

export const SLICE_DEFAULTS = {
  shape: 'sphere',
  center: [0, 0.73, -0.04],
  radius: 0.43,
  scale: [1, 1, 1],
  cone: { height: 0.7, rTop: 0.3, rBottom: 0.42, sx: 1, sz: 1, tiltX: 0, tiltZ: 0, yaw: 0 },
  pivot: [0, 0.56, -0.01],
  snapParts: 300,
};

export function normalizeSlice(s) {
  const d = SLICE_DEFAULTS;
  return {
    shape: s.shape || 'sphere',
    center: s.center || [...d.center],
    radius: s.radius ?? d.radius,
    scale: s.scale || [...d.scale],
    cone: { ...d.cone, ...(s.cone || {}) },
    pivot: s.pivot || [...d.pivot],
    snapParts: s.snapParts ?? d.snapParts,
  };
}

// Returns (x, y, z) => boolean for points in the splitter's (mesh-local) space.
export function makeInside(sl) {
  const s = normalizeSlice(sl);
  const [cx, cy, cz] = s.center;
  if (s.shape === 'cone') {
    const c = s.cone;
    const D = Math.PI / 180;
    // object rotation = Ry(yaw) * Rx(tiltX) * Rz(tiltZ)  (three.js Euler order 'YXZ');
    // world -> local applies the inverse: Ry(-yaw), then Rx(-tiltX), then Rz(-tiltZ)
    const cy_ = Math.cos(-c.yaw * D), sy_ = Math.sin(-c.yaw * D);
    const cx_ = Math.cos(-c.tiltX * D), sx_ = Math.sin(-c.tiltX * D);
    const cz_ = Math.cos(-c.tiltZ * D), sz_ = Math.sin(-c.tiltZ * D);
    const h2 = c.height / 2;
    return (x, y, z) => {
      let px = x - cx, py = y - cy, pz = z - cz;
      // Ry
      let t = cy_ * px + sy_ * pz; pz = -sy_ * px + cy_ * pz; px = t;
      // Rx
      t = cx_ * py - sx_ * pz; pz = sx_ * py + cx_ * pz; py = t;
      // Rz
      t = cz_ * px - sz_ * py; py = sz_ * px + cz_ * py; px = t;
      if (py < -h2 || py > h2) return false;
      const r = c.rBottom + (c.rTop - c.rBottom) * ((py + h2) / c.height);
      if (r <= 0) return false;
      const u = px / (r * c.sx), w = pz / (r * c.sz);
      return u * u + w * w < 1;
    };
  }
  const [sx, sy, sz] = s.scale;
  const R = s.radius;
  return (x, y, z) => {
    const dx = (x - cx) / (R * sx), dy = (y - cy) / (R * sy), dz = (z - cz) / (R * sz);
    return dx * dx + dy * dy + dz * dz < 1;
  };
}
