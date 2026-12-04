// Lists Body-mesh components near the neck/chin in xeno_split.glb (raw model units).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2] || 'assets/xeno_split.glb');
await doc.transform(dequantize());
for (const node of doc.getRoot().listNodes()) {
  const m = node.getMesh(); if (!m) continue;
  const prim = m.listPrimitives()[0];
  const P = prim.getAttribute('POSITION').getArray(), I = prim.getIndices().getArray();
  const t = node.getTranslation();
  const nV = P.length/3, par = new Int32Array(nV).map((_, i) => i);
  const f = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let k = 0; k < I.length; k += 3) { let a=f(I[k]),b=f(I[k+1]); if(a!==b)par[b]=a; a=f(I[k+1]); b=f(I[k+2]); if(a!==b)par[b]=a; }
  const C = new Map();
  for (let i = 0; i < nV; i++) { const r=f(i); let c=C.get(r); if(!c){c={n:0,sx:0,sy:0,sz:0,b:[1e9,1e9,1e9,-1e9,-1e9,-1e9]};C.set(r,c);}
    const x=P[i*3]+t[0], y=P[i*3+1]+t[1], z=P[i*3+2]+t[2]; c.n++; c.sx+=x;c.sy+=y;c.sz+=z;
    c.b[0]=Math.min(c.b[0],x);c.b[1]=Math.min(c.b[1],y);c.b[2]=Math.min(c.b[2],z);c.b[3]=Math.max(c.b[3],x);c.b[4]=Math.max(c.b[4],y);c.b[5]=Math.max(c.b[5],z); }
  console.log(`== ${node.getName()} comps ${C.size}`);
  const rows = [...C.entries()].map(([r,c]) => ({r, ...c, cx:c.sx/c.n, cy:c.sy/c.n, cz:c.sz/c.n}))
    .filter(c => c.b[4] > 0.40 && c.b[1] < 0.75 && c.b[0] < 0.35 && c.b[3] > -0.35 && c.b[2] < 0.1)
    .sort((a,b) => b.n - a.n).slice(0, 40);
  for (const c of rows) console.log(`c${c.r} n=${c.n} cen=(${c.cx.toFixed(3)},${c.cy.toFixed(3)},${c.cz.toFixed(3)}) x[${c.b[0].toFixed(2)},${c.b[3].toFixed(2)}] y[${c.b[1].toFixed(2)},${c.b[4].toFixed(2)}] z[${c.b[2].toFixed(2)},${c.b[5].toFixed(2)}]`);
}
