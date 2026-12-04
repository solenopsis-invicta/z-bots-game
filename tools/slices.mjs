// Geometry inspection: density projections (PPM) + loose-part stats for a character GLB.
// node tools/slices.mjs <asset.glb> <outdir>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import { writeFileSync } from 'node:fs';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const [inp, out, mode] = process.argv.slice(2);
const doc = await io.read(inp); await doc.transform(dequantize());
const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute('POSITION').getArray(), I = prim.getIndices().getArray();
let b=[1e9,1e9,1e9,-1e9,-1e9,-1e9]; for(let i=0;i<P.length;i+=3)for(let q=0;q<3;q++){b[q]=Math.min(b[q],P[i+q]);b[q+3]=Math.max(b[q+3],P[i+q]);}
console.log('bounds', b.map(v=>v.toFixed(3)).join(' '), 'verts', P.length/3, 'tris', I.length/3);
const nV=P.length/3, par=new Int32Array(nV).map((_,i)=>i); const f=x=>{while(par[x]!==x){par[x]=par[par[x]];x=par[x];}return x;};
for(let t=0;t<I.length;t+=3){let a=f(I[t]),c=f(I[t+1]);if(a!==c)par[c]=a;a=f(I[t+1]);c=f(I[t+2]);if(a!==c)par[c]=a;}
const sz=new Map(); for(let i=0;i<nV;i++){const r=f(i); sz.set(r,(sz.get(r)||0)+1);} const arr=[...sz.values()].sort((a,b)=>b-a);
console.log('loose parts', arr.length, 'largest', arr.slice(0,10).join(','));
const pts=[]; for(let t=0;t<I.length;t+=3){const a=I[t]*3,bb=I[t+1]*3,c=I[t+2]*3; for(let u=0;u<=5;u++)for(let v=0;v<=5-u;v++){const w=5-u-v; pts.push((P[a]*u+P[bb]*v+P[c]*w)/5,(P[a+1]*u+P[bb+1]*v+P[c+1]*w)/5,(P[a+2]*u+P[bb+2]*v+P[c+2]*w)/5);}}
function img(name, fx, fy, lo, hi, W, H, filt, step=0.05) {
  const g=new Float32Array(W*H);
  for(let i=0;i<pts.length;i+=3){const x=pts[i],y=pts[i+1],z=pts[i+2]; if(!filt(x,y,z))continue; const u=Math.floor((fx(x,y,z)-lo[0])/(hi[0]-lo[0])*W), v=Math.floor((1-(fy(x,y,z)-lo[1])/(hi[1]-lo[1]))*H); if(u>=0&&v>=0&&u<W&&v<H)g[v*W+u]++;}
  let mx=0; for(const v of g)mx=Math.max(mx,v);
  const buf=Buffer.alloc(W*H*3); for(let i=0;i<W*H;i++){const s=Math.min(255,Math.round(255*Math.sqrt(g[i]/mx)*1.8)); buf[i*3]=s;buf[i*3+1]=s;buf[i*3+2]=s;}
  for(let gx=Math.ceil(lo[0]/step)*step; gx<hi[0]; gx+=step){const u=Math.floor((gx-lo[0])/(hi[0]-lo[0])*W); for(let v=0;v<H;v+=2){buf[(v*W+u)*3+2]=Math.max(buf[(v*W+u)*3+2],Math.abs(gx)<1e-6?255:(Math.abs(Math.round(gx/0.1)*0.1-gx)<1e-6?140:70));}}
  for(let gy=Math.ceil(lo[1]/step)*step; gy<hi[1]; gy+=step){const v=Math.floor((1-(gy-lo[1])/(hi[1]-lo[1]))*H); for(let u=0;u<W;u+=2){buf[(v*W+u)*3]=Math.max(buf[(v*W+u)*3],Math.abs(gy)<1e-6?255:(Math.abs(Math.round(gy/0.1)*0.1-gy)<1e-6?140:70));}}
  writeFileSync(`${out}/${name}.ppm`, Buffer.concat([Buffer.from(`P6 ${W} ${H} 255\n`), buf]));
}
const X=Math.max(-b[0],b[3])+0.02, Y0=b[1]-0.02, Y1=b[4]+0.02, Z0=b[2]-0.02, Z1=b[5]+0.02;
img('front', (x)=>x, (x,y)=>y, [-X,Y0],[X,Y1], 500, Math.round(500*(Y1-Y0)/(2*X)), ()=>true);
img('side', (x,y,z)=>z, (x,y)=>y, [Z0,Y0],[Z1,Y1], Math.round(500*(Z1-Z0)/(2*X)), Math.round(500*(Y1-Y0)/(2*X)), ()=>true);
img('top', (x)=>x, (x,y,z)=>-z, [-X,-Z1],[X,-Z0], 500, Math.round(500*(Z1-Z0)/(2*X)), ()=>true);
if (mode === 'limbs') {
  // arm-only side view (x > 0.36), arm top view (y > -0.35), leg side view (|x| in 0.08..0.5, y < -0.2), leg front
  img('arm_side', (x,y,z)=>z, (x,y)=>y, [Z0,-0.5],[Z1,0.5], 500, 400, (x,y)=>x>0.36);
  img('arm_top', (x)=>x, (x,y,z)=>-z, [0.2,-Z1],[X,-Z0], 400, 400, (x,y)=>y>-0.35&&y<0.3&&x>0.2);
  img('arm_front', (x)=>x, (x,y)=>y, [0.2,-0.5],[X,0.5], 400, 400, (x,y,z)=>z<0.1);
  img('leg_side', (x,y,z)=>z, (x,y)=>y, [Z0,Y0],[Z1,-0.1], 500, 400, (x,y)=>x>0.08&&x<0.5);
  img('leg_front', (x)=>x, (x,y)=>y, [-0.05,Y0],[0.6,-0.1], 360, 500, ()=>true);
  process.exit(0);
}
const slabs=[]; for(let a=0;a<X;a+=0.06) slabs.push([a,a+0.06]);
slabs.forEach(([a,c],i)=>img(`slab${i}`, (x,y,z)=>z, (x,y)=>y, [Z0,Y0],[Z1,Y1], 220, Math.round(220*(Y1-Y0)/(Z1-Z0)), (x)=>x>a&&x<c));
console.log('slabs', slabs.map(s=>s[0].toFixed(2)).join(' '), 'grid: 0.05 faint, 0.1 brighter, 0 = axis');
