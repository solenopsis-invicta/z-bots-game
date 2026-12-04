// offline: the arena's deathmatch spawns and the pair Super Melee starts the two fighters on
//   node tools/arenas/spawncheck.mjs longyard
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { parseQ2BSP } from '../../src/q2bsp.js';
import { pickOpposite } from '../../src/warzone.js';
const id = process.argv[2] || 'longyard';
const b = readFileSync(`assets/maps/${id}/${id}.bsp`);
const bsp = parseQ2BSP(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), {});
const sp = bsp.entities.filter((e) => e.origin && /^info_player_(deathmatch|start)$/.test(e.classname)).map((e) => { const [x, y, z] = e.origin.split(/\s+/).map(Number); return { pos: new THREE.Vector3(x / 32, z / 32, -y / 32) }; });
console.log(sp.length, 'spawns (metres):', sp.map((s) => s.pos.toArray().map((v) => v.toFixed(0)).join(',')).join('  '));
const [a, c] = pickOpposite(sp);
let far = 0; for (const x of sp) for (const y of sp) far = Math.max(far, Math.hypot(x.pos.x - y.pos.x, x.pos.z - y.pos.z));
console.log('start points:', a.pos.toArray().map((v) => v.toFixed(0)).join(','), 'and', c.pos.toArray().map((v) => v.toFixed(0)).join(','), '->', Math.hypot(a.pos.x - c.pos.x, a.pos.z - c.pos.z).toFixed(0), 'm apart (the widest pair is', far.toFixed(0), 'm)');
