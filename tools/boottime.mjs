// offline timings of the boot's CPU work that doesn't need a GPU: the arena build, the human model + clips
import * as THREE from 'three';
import { readFileSync, readdirSync, statSync } from 'node:fs';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis;
const t = () => performance.now(), ms = (a) => (performance.now() - a).toFixed(0) + ' ms';
const { parseQ2BSP, Q2Collider } = await import('../src/q2bsp.js');
const { buildBSPMeshes } = await import('../src/bsp.js');
const { calibratePads, landClear, clearArcs } = await import('../src/warzone.js');
let a = t(); const b = readFileSync('assets/maps/longyard/longyard.bsp'); const bsp = parseQ2BSP(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), {}); console.log('arena: parse BSP', ms(a));
a = t(); const col = new Q2Collider(bsp); col.solid = col.solid.filter((x) => (x.contents & 1) !== 0 && !x.sky); col.buildGrid(); console.log('arena: collider', ms(a));
a = t(); try { buildBSPMeshes(bsp, { textureUrl: () => '', submodels: true }); } catch (e) { console.log('(build needs a browser loader:', e.message.slice(0, 60), ')'); } console.log('arena: meshes + lightmap atlas', ms(a));
const pads = []; for (const e of bsp.entities) if (e.classname === 'trigger_push' && e.model) { const md = bsp.models[Number(e.model.slice(1))]; const [p, y] = (e.angles || `0 ${e.angle || 0} 0`).split(/\s+/).map((v) => Number(v) * Math.PI / 180); const sp = Number(e.speed || 1000) * 10; const dir = e.angle === '-1' ? [0, 0, 1] : [Math.cos(p) * Math.cos(y), Math.cos(p) * Math.sin(y), -Math.sin(p)]; pads.push({ mins: md.mins, maxs: md.maxs, v: dir.map((c) => c * sp) }); }
const spots = bsp.entities.filter((e) => e.origin && /^info_player_(deathmatch|start)$/.test(e.classname)).map((e) => e.origin.split(/\s+/).map(Number));
a = t(); calibratePads(pads, col, bsp.models[0].mins[2], spots); landClear(pads, col); clearArcs(pads, col); console.log('arena: jump pad calibration', ms(a));
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
a = t(); const fb = readFileSync('assets/npcs/Fire_Male_07/Fire_Male_07.fbx'); new FBXLoader().parse(fb.buffer.slice(fb.byteOffset, fb.byteOffset + fb.byteLength), ''); console.log('human: skeleton FBX parse', ms(a));
a = t(); let n = 0, bytes = 0; for (const f of readdirSync('assets/npcs/anims').filter((x) => x.startsWith('m_'))) { const d = readFileSync('assets/npcs/anims/' + f); bytes += d.length; new FBXLoader().parse(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength), ''); n++; } console.log(`human: ${n} animation FBX files (${(bytes / 1e6).toFixed(1)} MB) parse`, ms(a));
