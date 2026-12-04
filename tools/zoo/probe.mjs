// offline: centroid and bounds of the raw vertices inside named boxes (for fitting joints)
//   node tools/zoo/probe.mjs <in.glb> '{"name":"expr on x,y,z", ...}'
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const P = (await io.read(process.argv[2])).getRoot().listMeshes()[0].listPrimitives()[0].getAttribute('POSITION').getArray();
for (const [name, f] of Object.entries(JSON.parse(process.argv[3]))) {
  const F = new Function('x', 'y', 'z', 'return ' + f); let n = 0; const s = [0, 0, 0], mn = [9, 9, 9], mx = [-9, -9, -9];
  for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i+1], z = P[i+2]; if (!F(x, y, z)) continue; n++; [x, y, z].forEach((v, k) => { s[k] += v; mn[k] = Math.min(mn[k], v); mx[k] = Math.max(mx[k], v); }); }
  console.log(name.padEnd(12), String(n).padStart(7), 'c', s.map((v) => (v / n).toFixed(3)).join(','), ' min', mn.map((v) => v.toFixed(2)).join(','), ' max', mx.map((v) => v.toFixed(2)).join(','));
}
