import * as THREE from 'three';
const el = () => ({ addEventListener() {}, removeEventListener() {}, setAttribute() {}, style: {} });
globalThis.document = { createElementNS: el, createElement: el }; globalThis.self = globalThis; globalThis.window = globalThis;
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
import { readFileSync } from 'node:fs';
const b = readFileSync(process.argv[2]);
const fbx = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
const pr = (o, d) => { if (o.isBone) console.log(' '.repeat(d) + o.name); o.children.forEach((c) => pr(c, d + (o.isBone ? 1 : 0))); };
pr(fbx, 0);
