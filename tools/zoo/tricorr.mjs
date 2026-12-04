// offline: do two raw GLBs list the same surface triangles in the same order (same sculpt, maybe rescaled)?
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const load = async (f) => { const p = (await io.read(f)).getRoot().listMeshes()[0].listPrimitives()[0]; return { P: p.getAttribute('POSITION').getArray(), I: p.getIndices().getArray() }; };
const [A, B] = await Promise.all(process.argv.slice(2, 4).map(load));
const cen = (M, t) => [0, 1, 2].map((k) => (M.P[M.I[t]*3+k] + M.P[M.I[t+1]*3+k] + M.P[M.I[t+2]*3+k]) / 3);
// scale B onto A by the bounding boxes' heights
const h = (M) => { let lo = 9, hi = -9; for (let i = 1; i < M.P.length; i += 3) { lo = Math.min(lo, M.P[i]); hi = Math.max(hi, M.P[i]); } return hi - lo; };
const s = h(A) / h(B);
let worst = 0, sum = 0, n = 0;
for (let t = 0; t < A.I.length; t += 3 * 997) { const a = cen(A, t), b = cen(B, t).map((v) => v * s); const d = Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]); worst = Math.max(worst, d); sum += d; n++; }
console.log('scale', s.toFixed(4), 'sampled', n, 'mean centroid gap', (sum / n).toFixed(4), 'worst', worst.toFixed(4));
