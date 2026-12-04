// offline: for a baked map -- the lean map parses to the same collision / entities / vis as the full one, and the
// bake's geometry is exactly what a live build from the full map makes
//   node tools/arenas/bakecheck.mjs longyard | gehenna
import { readFileSync } from 'node:fs';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis;
globalThis.fetch = async (u) => { try { const d = readFileSync(u); return { ok: true, arrayBuffer: async () => d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) }; } catch { return { ok: false }; } };
const { parseQ2BSP } = await import('../../src/q2bsp.js');
const { bakeBSPGroups } = await import('../../src/bsp.js');
const { loadMapBake } = await import('../../src/mapbake.js');
const W = await import('../../src/warzone.js'), C = await import('../../src/city.js');
const id = process.argv[2] || 'longyard', arena = W.ARENAS.find((a) => a.id === id), LV = !arena && C.LEVELS[id];
const base = arena ? `assets/maps/${id}` : LV.base.replace(/^\.\//, ''), stem = arena ? id : LV.bsp.replace(/\.bsp$/, '');
let tj = {}; try { tj = JSON.parse(readFileSync(`${base}/textures.json`, 'utf8')); } catch { /* */ }
const dims = (arena || LV.texJson === 'v2' ? tj.dims : tj) || {};
const ab = (f) => { const d = readFileSync(f); return d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength); };
const full = parseQ2BSP(ab(`${base}/${stem}.bsp`), dims), leanBuf = ab(`${base}/${stem}.lean.bsp`), lean = parseQ2BSP(leanBuf, dims);
const same = (k) => JSON.stringify(full[k]) === JSON.stringify(lean[k]);
console.log(`${id}: lean map -- entities ${same('entities')}, brushes ${same('brushes')}, models ${same('models')}, planes ${same('planes')}, vis ${(full.vis?.n ?? 0) === (lean.vis?.n ?? 0)}`);
let t = performance.now(); const B = await loadMapBake(`${base}/${stem}.arena`, leanBuf, null); const tb = performance.now() - t;
t = performance.now(); const L = bakeBSPGroups(full, arena ? W.arenaGeoOptions(!!arena.space) : C.cityGeoOptions(LV)); const tl = performance.now() - t;
let diff = 0; L.groups.forEach((g, i) => { const h = B.groups[i]; if (g.name !== h.name || g.pos.length !== h.pos.length) diff++; else for (let k = 0; k < g.pos.length; k += 7) if (g.pos[k] !== h.pos[k] || g.uv1[k % g.uv1.length] !== h.uv1[k % h.uv1.length]) { diff++; break; } });
console.log(`${id}: bake loads in ${tb.toFixed(0)} ms vs a live build's ${tl.toFixed(0)} ms | chunks ${B.groups.length} vs ${L.groups.length}, differing ${diff}${B.pads ? ' | pads ' + B.pads.length : ''}`);
