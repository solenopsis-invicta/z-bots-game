// offline: where the supercomputer and the spaceship go in an arena (same searches as the game)
//   node tools/arenas/propcheck.mjs longyard
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { parseQ2BSP, Q2Collider, q2t } from '../../src/q2bsp.js';
globalThis.self ??= globalThis;
const { parkShip } = await import('../../src/arenaship.js');
const id = process.argv[2] || 'longyard';
const b = readFileSync(`assets/maps/${id}/${id}.bsp`);
const bsp = parseQ2BSP(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), {});
const col = new Q2Collider(bsp); col.solid = col.solid.filter((x) => (x.contents & 1) !== 0 && !x.sky); col.buildGrid();
const spawns = bsp.entities.filter((e) => e.origin && /^info_player_(deathmatch|start)$/.test(e.classname)).map((e) => { const [x, y, z] = e.origin.split(/\s+/).map(Number); const p = q2t(x, y, z); p.y -= 24 / 32 - 0.12; return { pos: p }; });
const wz = { collider: col, spawns };
// the computer (same search as melee.placeComputer)
const floorAt = (p) => { const a = new THREE.Vector3(p.x, p.y + 1.5, p.z), bb = new THREE.Vector3(p.x, p.y - 80, p.z), tr = col.lineTrace(a, bb); return tr.fraction < 1 && !tr.startsolid ? a.lerp(bb, tr.fraction).y : null; };
const c = spawns.reduce((a, x) => a.add(x.pos), new THREE.Vector3()).divideScalar(spawns.length);
let at = null;
for (let r = 0; r <= 24 && !at; r += 2) for (let i = 0; i < (r ? 12 : 1) && !at; i++) {
  const p = c.clone().add(new THREE.Vector3(Math.cos(i / 12 * Math.PI * 2) * r, 12, Math.sin(i / 12 * Math.PI * 2) * r));
  const y = floorAt(p); if (y !== null && y > c.y - 14) at = new THREE.Vector3(p.x, y, p.z);
}
console.log('map middle', c.toArray().map((v) => v.toFixed(1)).join(','), '| supercomputer on the floor at', at ? at.toArray().map((v) => v.toFixed(1)).join(',') + ` (${at.distanceTo(new THREE.Vector3(c.x, at.y, c.z)).toFixed(1)} m from the middle)` : 'NOWHERE');
const tpl = new THREE.Group(); tpl.userData.len = 6.17;
const S = parkShip(new THREE.Scene(), wz, tpl);
console.log('spaceship:', S ? `parked at ${S.base.toArray().map((v) => v.toFixed(1)).join(',')}, ${S.base.distanceTo(c).toFixed(1)} m from the middle, ${S.room.toFixed(1)} m of open room all round -> ${S.len.toFixed(1)} m long` : 'no room found');
