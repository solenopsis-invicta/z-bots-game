// offline: fly every jump pad of an arena through its map (as src/warzone.js does at load) and report where
// each lands, before and after the calibration.   node tools/arenas/padcheck.mjs longyard [space=1]
import { readFileSync } from 'node:fs';
import { parseQ2BSP, Q2Collider } from '../../src/q2bsp.js';
import { simulatePad, calibratePads, clearArcs, landClear } from '../../src/warzone.js';
const [id = 'longyard', space = '1'] = process.argv.slice(2);
const b = readFileSync(`assets/maps/${id}/${id}.bsp`);
const bsp = parseQ2BSP(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), {});
const col = new Q2Collider(bsp);
col.solid = col.solid.filter((x) => (x.contents & 1) !== 0 && !(space === '1' && x.sky));
col.buildGrid();
const pads = [];
for (const e of bsp.entities) if (e.classname === 'trigger_push' && e.model) {
  const md = bsp.models[Number(e.model.slice(1))];
  const [p, y] = (e.angles || `0 ${e.angle || 0} 0`).split(/\s+/).map((v) => Number(v) * Math.PI / 180);
  const sp = Number(e.speed || 1000) * 10;
  const dir = e.angle === '-1' ? [0, 0, 1] : [Math.cos(p) * Math.cos(y), Math.cos(p) * Math.sin(y), -Math.sin(p)];
  pads.push({ mins: md.mins, maxs: md.maxs, v: dir.map((c) => c * sp), speed: e.speed, angles: e.angles || e.angle });
}
const lowZ = bsp.models[0].mins[2];
console.log('sky brushes removed:', bsp.brushes.filter((x) => x.sky).length, ' lowest z', lowZ);
const before = pads.map((P) => { const s = [(P.mins[0] + P.maxs[0]) / 2, (P.mins[1] + P.maxs[1]) / 2, P.mins[2] + 2]; return simulatePad(col, s, P.v, lowZ); });
const spots = bsp.entities.filter((e) => e.origin && /^info_player_(deathmatch|start)$/.test(e.classname)).map((e) => e.origin.split(/\s+/).map(Number));
const rep = calibratePads(pads, col, lowZ, spots);
console.log('landings moved off pad triggers:', landClear(pads, col));
const T0 = pads.map((P) => P.flightT), raised = clearArcs(pads, col);
console.log('arcs raised to clear walls:', raised, pads.map((P, i) => (P.flightT !== T0[i] ? `pad ${i}: ${T0[i].toFixed(2)}s -> ${P.flightT.toFixed(2)}s` : '')).filter(Boolean).join(', '));
pads.forEach((P, i) => {
  const b0 = before[i], r = rep[i];
  const d = (l) => (l ? Math.round(Math.hypot(l[0] - r.from[0], l[1] - r.from[1]) / 32) + 'm, ' + Math.round((l[2] - r.from[2]) / 32) + 'm up' : '');
  console.log(`pad ${String(i).padStart(2)} speed ${P.speed} angles ${P.angles}`.padEnd(42),
    'as built:', (b0.land ? 'lands ' + d(b0.land) : b0.wall ? 'HITS A WALL' : 'LOST IN SPACE').padEnd(22),
    '-> ', r.vertical ? (r.land ? 'straight up, lifted onto the ledge ' + d(r.land) : 'straight up: NO LEDGE FOUND') : r.retarget ? `RE-AIMED (guided) at a platform: lands ${d(r.land)}` : r.k === 1 ? 'kept' : r.k ? `x${r.k}: lands ${d(r.land)}` : 'NO LANDING FOUND');
});
// does any pad set you down inside a pad's trigger (an endless relaunch)?
const inside = [];
pads.forEach((P, i) => { const L = P.landing; if (!L) return; pads.forEach((Q, j) => { if (L[0] + 16 >= Q.mins[0] && L[0] - 16 <= Q.maxs[0] && L[1] + 16 >= Q.mins[1] && L[1] - 16 <= Q.maxs[1] && L[2] + 56 >= Q.mins[2] && L[2] <= Q.maxs[2]) inside.push(`pad ${i} lands in pad ${j}'s trigger`); }); });
console.log('landings inside a pad trigger:', inside.length ? inside.join(', ') : 'none');
