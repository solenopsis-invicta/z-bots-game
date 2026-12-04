// Bake a map (no browser): its built geometry (src/bsp.js bakeBSPGroups, with the game's own rules for that map),
// its lighting as an image, a lean copy of the map without its lighting lump (the image replaces it), and -- for a
// Super Melee arena -- the jump-pad calibration. Loading then skips the mesh build, the lightmap atlas and the
// calibration, and downloads far less. The game uses a bake only while the lean map is the one it was made from.
//   node tools/arenas/bake.mjs longyard        (a Super Melee arena)
//   node tools/arenas/bake.mjs gehenna         (a campaign level)
// Re-run after rebuilding a map.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis;
const { parseQ2BSP, Q2Collider } = await import('../../src/q2bsp.js');
const { bakeBSPGroups } = await import('../../src/bsp.js');
const { mapPrint } = await import('../../src/mapbake.js');
const W = await import('../../src/warzone.js');
const C = await import('../../src/city.js');
const id = process.argv[2] || 'longyard';
const arena = W.ARENAS.find((a) => a.id === id), LV = !arena && C.LEVELS[id];
if (!arena && !LV) throw new Error(`no arena or level called ${id}`);
if (LV && LV.format !== 'q2') throw new Error(`${id} isn't a Quake 2 map`);
const base = arena ? `assets/maps/${id}` : LV.base.replace(/^\.\//, ''), stem = arena ? id : LV.bsp.replace(/\.bsp$/, '');
const full = readFileSync(`${base}/${stem}.bsp`), fab = full.buffer.slice(full.byteOffset, full.byteOffset + full.byteLength);
let tj = {}; try { tj = JSON.parse(readFileSync(`${base}/textures.json`, 'utf8')); } catch { /* */ }
const dims = arena || LV.texJson === 'v2' ? tj.dims : tj;
const bsp = parseQ2BSP(fab, dims || {});
let t = performance.now();
const G = bakeBSPGroups(bsp, arena ? W.arenaGeoOptions(!!arena.space) : C.cityGeoOptions(LV));
console.log(`${id}: ${G.groups.length} chunks, ${G.faces} faces, lightmap ${G.AW}x${G.AH} (${(performance.now() - t).toFixed(0)} ms to build)`);

// the lean map: every lump but the lighting (Quake 2 IBSP: 19 lumps; lighting is lump 7)
const hd = new DataView(fab), LUMPS = 19, LIGHTING = 7, parts = []; let at = 8 + LUMPS * 8;
for (let i = 0; i < LUMPS; i++) {
  const off = hd.getInt32(8 + i * 8, true), len = i === LIGHTING ? 0 : hd.getInt32(12 + i * 8, true);
  parts.push({ off, len, at }); at += (len + 3) & ~3;
}
const lean = new Uint8Array(at), lv = new DataView(lean.buffer);
lean.set(new Uint8Array(fab, 0, 8));
parts.forEach((p, i) => { lv.setInt32(8 + i * 8, p.at, true); lv.setInt32(12 + i * 8, p.len, true); if (p.len) lean.set(new Uint8Array(fab, p.off, p.len), p.at); });
writeFileSync(`${base}/${stem}.lean.bsp`, lean);

// an arena's jump pads, exactly as Warzone.load does them
let pads = null;
if (arena) {
  const fake = { id, pads: [], teleports: [] }; W.Warzone.prototype.buildPads.call(fake, bsp);
  const inner = new Q2Collider(bsp); inner.solid = inner.solid.filter((b) => (b.contents & 1) !== 0 && !(arena.space && b.sky)); inner.buildGrid();
  const spotsQ = bsp.entities.filter((e) => e.origin && /^info_player_(deathmatch|start)$/.test(e.classname)).map((e) => e.origin.split(/\s+/).map(Number));
  const rep = W.calibratePads(fake.pads, inner, bsp.models[0]?.mins?.[2] ?? -4096, spotsQ);
  W.landClear(fake.pads, inner); W.clearArcs(fake.pads, inner);
  pads = fake.pads.map((P, i) => ({ v: P.v, landing: P.landing, flightT: P.flightT, k: rep[i]?.k ?? null }));
}

// the bake (fingerprinted to the lean map) and the lighting image
const chunks = []; let off = 0; const put = (a) => { const r = [off, a.length]; chunks.push(a); off += a.length; return r; };
const H = { v: 2, print: mapPrint(lean.buffer), AW: G.AW, AH: G.AH, faces: G.faces, pads,
  groups: G.groups.map((g) => ({ name: g.name, model: g.model, faces: g.faces, pos: put(g.pos), uv: put(g.uv), uv1: put(g.uv1) })) };   // (normals: flat faces, rebuilt on load)
const head = new TextEncoder().encode(JSON.stringify(H)), pre = 8 + head.length, pad = (4 - (pre % 4)) % 4;
const out = new Uint8Array(pre + pad + off * 4), dv = new DataView(out.buffer);
dv.setUint32(0, 0x31425241, true); dv.setUint32(4, head.length + pad, true); out.set(head, 8); out.fill(0x20, pre, pre + pad);
let p = pre + pad; for (const c of chunks) { out.set(new Uint8Array(c.buffer, c.byteOffset, c.byteLength), p); p += c.byteLength; }
writeFileSync(`${base}/${stem}.arena`, out);
const tmp = mkdtempSync(join(tmpdir(), 'mapbake-')); writeFileSync(join(tmp, 'a.rgba'), G.atlas);
execFileSync('python3', ['-I', '-c', `import sys
from PIL import Image
Image.frombytes('RGBA', (int(sys.argv[2]), int(sys.argv[3])), open(sys.argv[1],'rb').read()).convert('RGB').save(sys.argv[4], optimize=True)`, join(tmp, 'a.rgba'), String(G.AW), String(G.AH), `${base}/${stem}.lightmap.png`]);
console.log(`${id}: map ${(full.length / 1e6).toFixed(1)} MB -> lean ${(lean.length / 1e6).toFixed(1)} MB; bake ${(out.length / 1e6).toFixed(1)} MB${pads ? `, ${pads.length} pads` : ''}; lightmap image written`);
