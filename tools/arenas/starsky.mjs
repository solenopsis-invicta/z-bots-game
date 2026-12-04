// The real night sky as an arena skybox: NASA SVS "Deep Star Maps 2020" (an HDR all-sky map built from the
// Hipparcos-2, Tycho-2 and Gaia DR2 star catalogues, Milky Way included; credit NASA/Goddard Space Flight
// Center Scientific Visualization Studio; Gaia DR2: ESA/Gaia/DPAC) turned into the six cube faces three.js
// wants (rt lf up dn ft bk = +x -x +y -y +z -z). The sky is turned so the Milky Way arches across the
// arena at an angle; exposure comes from the image itself.
//   node tools/arenas/starsky.mjs <starmap_2020_8k.exr> assets/maps/longyard/env [faceSize=2048]
import * as THREE from 'three';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [inp, outDir, sizeArg = '2048'] = process.argv.slice(2);
const N = +sizeArg;
const buf = readFileSync(inp);
const loader = new EXRLoader(); loader.setDataType(THREE.FloatType);
const ex = loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const W = ex.width, H = ex.height, D = ex.data, C = D.length / (W * H);   // RGBA (4) floats, rows bottom-up
console.log('star map', W, 'x', H, 'channels', C);

// exposure: put the brightest stars (99.97th percentile of the sky's luminance) near white
const lum = new Float32Array(W * H);
for (let i = 0; i < W * H; i++) lum[i] = 0.2126 * D[i * C] + 0.7152 * D[i * C + 1] + 0.0722 * D[i * C + 2];
const sorted = Float32Array.from(lum.filter((_, i) => i % 7 === 0)).sort();
const pick = (q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
const hi = pick(0.9997), mid = pick(0.6);
const K = +(process.env.EXPOSE ?? 18) / hi;               // high: the Milky Way's glow and dust come up, bright stars roll off
console.log('luminance median', pick(0.5).toExponential(2), 'p60', mid.toExponential(2), 'p99.97', hi.toExponential(2));

// sky orientation: tilt so the galactic plane makes a diagonal arch over the arena
const rot = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(+(process.env.TILT ?? 62)), THREE.MathUtils.degToRad(+(process.env.TURN ?? 35)), THREE.MathUtils.degToRad(+(process.env.ROLL ?? 18)), 'YXZ'));

const sample = (u, v) => {                     // bilinear, u wraps, v clamps; v = 0 at the top (north)
  const x = u * W - 0.5, y = (1 - v) * H - 0.5;  // EXR rows run bottom-up
  const x0 = Math.floor(x), y0 = Math.max(0, Math.min(H - 2, Math.floor(y))), fx = x - x0, fy = Math.max(0, Math.min(1, y - y0));
  const out = [0, 0, 0];
  for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
    const xi = ((x0 + dx) % W + W) % W, k = ((y0 + dy) * W + xi) * C;
    out[0] += D[k] * w; out[1] += D[k + 1] * w; out[2] += D[k + 2] * w;
  }
  return out;
};
const FACES = { rt: (u, v) => [1, -v, -u], lf: (u, v) => [-1, -v, u], up: (u, v) => [u, 1, v], dn: (u, v) => [u, -1, -v], ft: (u, v) => [u, -v, 1], bk: (u, v) => [-u, -v, -1] };
mkdirSync(outDir, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'starsky-'));
const d = new THREE.Vector3();
for (const [name, f] of Object.entries(FACES)) {
  const img = Buffer.alloc(N * N * 3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / N * 2 - 1, v = (j + 0.5) / N * 2 - 1;
    d.set(...f(u, v)).normalize().applyMatrix4(rot);
    // celestial sphere: y is the pole; right ascension round it
    const ra = Math.atan2(d.x, d.z), dec = Math.asin(Math.max(-1, Math.min(1, d.y)));
    const c = sample((ra / (2 * Math.PI) + 1) % 1, 0.5 - dec / Math.PI);
    // filmic-style curve: faint glow lifted, bright stars rolled off; a touch more saturation in the band
    const L = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) * K;
    const t = 1 - Math.exp(-L * 1.6), s = L > 1e-9 ? t / L : 0;
    for (let k = 0; k < 3; k++) {
      let x = c[k] * K * s;
      x = x + (x - t) * +(process.env.SAT ?? 0.5);   // saturation
      img[(j * N + i) * 3 + k] = Math.max(0, Math.min(255, Math.round(255 * Math.pow(Math.max(0, x), 1 / 1.1))));
    }
  }
  writeFileSync(join(tmp, name + '.rgb'), img);
  execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
Image.frombytes('RGB', (int(sys.argv[3]),)*2, open(sys.argv[1],'rb').read()).save(sys.argv[2], 'JPEG', quality=92)`, join(tmp, name + '.rgb'), join(outDir, name + '.jpg'), String(N)]);
  console.log('face', name);
}
