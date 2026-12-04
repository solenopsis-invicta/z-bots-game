import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read('assets/xeno.glb');
await doc.transform(dequantize());
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute('POSITION').getArray();
const I = prim.getIndices().getArray();
const nV = P.length / 3;
const parent = new Int32Array(nV); for (let i=0;i<nV;i++) parent[i]=i;
const find = x => { while (parent[x]!==x){parent[x]=parent[parent[x]];x=parent[x];} return x; };
for (let t=0;t<I.length;t+=3){ let a=find(I[t]),b=find(I[t+1]); if(a!==b)parent[b]=a; a=find(I[t+1]); b=find(I[t+2]); if(a!==b)parent[b]=a; }
const comps=new Map();
for(let i=0;i<nV;i++){ const r=find(i); let c=comps.get(r); if(!c){c={n:0,sx:0,sy:0,sz:0,miny:1e9,maxy:-1e9,minz:1e9,maxz:-1e9,minx:1e9,maxx:-1e9};comps.set(r,c);} const x=P[i*3],y=P[i*3+1],z=P[i*3+2]; c.n++;c.sx+=x;c.sy+=y;c.sz+=z; c.minx=Math.min(c.minx,x);c.maxx=Math.max(c.maxx,x);c.miny=Math.min(c.miny,y);c.maxy=Math.max(c.maxy,y);c.minz=Math.min(c.minz,z);c.maxz=Math.max(c.maxz,z); }
const rows=[];
for(const [r,c] of comps){ const cx=c.sx/c.n,cy=c.sy/c.n,cz=c.sz/c.n; c.cx=cx;c.cy=cy;c.cz=cz; const rad=Math.hypot(cx,cz+0.02); c.rad=rad;
  const head = cy>0.52 && rad<0.34 && c.maxy>0.62 && c.n>80;
  c.head=head;
  if (c.n>80 && cy>0.45 && cy<0.9 && Math.abs(cx)<0.4 && cz<0.05) rows.push({...c, r});
}
rows.sort((a,b)=>b.cy-a.cy);
for(const c of rows) console.log(`${c.head?'HEAD':'body'} c${c.r} n=${c.n} cent=(${c.cx.toFixed(2)},${c.cy.toFixed(2)},${c.cz.toFixed(2)}) rad=${c.rad.toFixed(2)} y[${c.miny.toFixed(2)},${c.maxy.toFixed(2)}] x[${c.minx.toFixed(2)},${c.maxx.toFixed(2)}] z[${c.minz.toFixed(2)},${c.maxz.toFixed(2)}]`);
console.log('--- mouth region all ---');
for (const [r,c] of comps) {
  const cy=c.sy/c.n, cx=c.sx/c.n, cz=c.sz/c.n;
  if (c.n>40 && cy>0.46 && cy<0.58 && cz<-0.15) {
    const rad=Math.hypot(cx,cz+0.02);
    const head = (cy>0.52&&rad<0.34&&c.maxy>0.62&&c.n>80) || (cy>0.45&&cy<0.62&&rad<0.31&&cz<-0.12&&c.maxy<0.66&&c.n>60);
    console.log(`${head?'HEAD':'body'} c${r} n=${c.n} cent=(${cx.toFixed(2)},${cy.toFixed(2)},${cz.toFixed(2)}) y[${c.miny.toFixed(2)},${c.maxy.toFixed(2)}] x[${c.minx.toFixed(2)},${c.maxx.toFixed(2)}] z[${c.minz.toFixed(2)},${c.maxz.toFixed(2)}]`);
  }
}
