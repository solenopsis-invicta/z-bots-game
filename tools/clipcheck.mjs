// offline: the baked clips against the FBX originals -- the same pose at sampled times? (worst rotation error)
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis;
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { parseClipBin } = await import('../src/clipbin.js');
const b = readFileSync('assets/npcs/anims/m_clips.bin'); let t0 = performance.now();
const baked = parseClipBin(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
console.log('decode all male clips:', (performance.now() - t0).toFixed(1), 'ms');
for (const [k, name] of [['walk', 'walk_neutral_01'], ['wave', 'wave_01'], ['run', 'run_neutral_01']]) {
  const d = readFileSync(`assets/npcs/anims/m_${name}.fbx`), src = new FBXLoader().parse(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength), '').animations[0];
  let worst = 0;
  for (const tr of baked[k].tracks.filter((t) => t.name.endsWith('.quaternion'))) {
    const o = src.tracks.find((t) => t.name === tr.name); if (!o) continue;
    const ia = tr.createInterpolant(), ib = o.createInterpolant();
    for (let s = 0; s <= 20; s++) { const t = (s / 20) * src.duration; const qa = new THREE.Quaternion().fromArray(ia.evaluate(t)), qb = new THREE.Quaternion().fromArray(ib.evaluate(t)); worst = Math.max(worst, qa.angleTo(qb)); }
  }
  console.log(`${k}: worst bone rotation difference ${(worst * 180 / Math.PI).toFixed(4)} degrees over ${baked[k].tracks.length} tracks`);
}
