// Fit a joint drum whose axis runs along x: circle fit in (z,y) over an x slab, then a
// radial profile along x to find where the limb meets the torso.
// node tools/axisfit.mjs <asset.glb> <x0> <x1> <yGuess> <zGuess> <rMin> <rMax> [profileX0 profileX1]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const [inp, ...a] = process.argv.slice(2);
const [x0, x1, yg, zg, rmin, rmax, px0 = 0, px1 = 0.9] = a.map(Number);
const doc = await io.read(inp); await doc.transform(dequantize());
const P = doc.getRoot().listMeshes()[0].listPrimitives()[0].getAttribute('POSITION').getArray();
for (const side of [1, -1]) {
  const fit = (yc, zc) => {
    let n=0,Sz=0,Sy=0,Szz=0,Syy=0,Szy=0,Szzz=0,Syyy=0,Szyy=0,Syzz=0;
    for (let i=0;i<P.length;i+=3){ const x=P[i]*side, y=P[i+1], z=P[i+2]; if(x<x0||x>x1)continue; const r=Math.hypot(y-yc,z-zc); if(r>rmax||r<rmin)continue;
      n++;Sz+=z;Sy+=y;Szz+=z*z;Syy+=y*y;Szy+=z*y;Szzz+=z*z*z;Syyy+=y*y*y;Szyy+=z*y*y;Syzz+=y*z*z; }
    const A=[[Szz-Sz*Sz/n, Szy-Sz*Sy/n],[Szy-Sz*Sy/n, Syy-Sy*Sy/n]];
    const b=[0.5*(Szzz+Szyy-Sz*(Szz+Syy)/n), 0.5*(Syyy+Syzz-Sy*(Szz+Syy)/n)];
    const det=A[0][0]*A[1][1]-A[0][1]*A[1][0];
    return [(A[0][0]*b[1]-A[1][0]*b[0])/det, (b[0]*A[1][1]-b[1]*A[0][1])/det, n];
  };
  let c = [yg, zg], n = 0;
  for (let k = 0; k < 6; k++) { const r = fit(c[0], c[1]); c = [r[0], r[1]]; n = r[2]; }
  const rs = []; for (let i=0;i<P.length;i+=3){ const x=P[i]*side; if(x<x0||x>x1)continue; const r=Math.hypot(P[i+1]-c[0],P[i+2]-c[1]); if(r>rmin&&r<rmax) rs.push(r); } rs.sort((p,q)=>p-q);
  console.log(`side ${side>0?'+x':'-x'}: axis y=${c[0].toFixed(3)} z=${c[1].toFixed(3)}  radius~${(rs[rs.length>>1]||0).toFixed(3)} (n=${n})`);
  let line = '';
  for (let x = px0; x < px1; x += 0.02) {
    const r2 = []; for (let i=0;i<P.length;i+=3){ const X=P[i]*side; if(X<x||X>=x+0.02)continue; const r=Math.hypot(P[i+1]-c[0],P[i+2]-c[1]); if(r<rmax*1.4) r2.push(r); }
    r2.sort((p,q)=>p-q); const q = (p) => r2.length ? r2[Math.min(r2.length-1, Math.floor(p*r2.length))].toFixed(3) : '  -  ';
    line += `  x ${x.toFixed(2)} n=${String(r2.length).padStart(4)} r50=${q(.5)} r90=${q(.9)}\n`;
  }
  process.stdout.write(line);
}
