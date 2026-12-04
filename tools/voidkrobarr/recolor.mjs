// Void Krobarr in Krobarr's colours (the in-game scheme): every texel of the base colour texture is traced
// back through the UVs to where it sits on the body, then repainted by its colour AND place:
//   white armour   -> black (on the head: only the scouter / headset turns yellow, the face and the rest
//                     of the head stay exactly as they were)
//   grey-violet    -> Krobarr's purple (trousers, chest frame, straps)
//   orange         -> pink on the legs (shin / knee plates), yellow elsewhere (the hand cannons)
//   elsewhere, dark detail: kept
//   node tools/voidkrobarr/recolor.mjs assets/enemies/voidkrobarr.glb assets/enemies/voidkrobarr_kr.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const [inp, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp);
const node = doc.getRoot().listNodes().find((n) => n.getMesh()), M = node.getWorldMatrix();
const prim = node.getMesh().listPrimitives()[0], pa = prim.getAttribute('POSITION'), ua = prim.getAttribute('TEXCOORD_0'), I = prim.getIndices().getArray();
const tex = doc.getRoot().listMaterials()[0].getBaseColorTexture();
// region of every texel: 0 none, 1 head, 2 legs, 3 rest
const S = 1024, region = new Uint8Array(S * S), e = [], P = [], U = [];
for (let i = 0; i < pa.getCount(); i++) { pa.getElement(i, e); const [x, y, z] = e; P.push(M[0]*x+M[4]*y+M[8]*z+M[12], M[1]*x+M[5]*y+M[9]*z+M[13], M[2]*x+M[6]*y+M[10]*z+M[14]); ua.getElement(i, e); U.push(e[0], e[1]); }
// 1 head (helmet / face), 2 legs, 3 the rest; the face box reaches down over the beard and chin
// (4: the lower face -- moustache, beard, chin -- below the helmet: all steel)
// (5: the face in the scouter's opening -- eye whites, forehead -- and the nose: never painted)
const inFace = (x, y, z) => (x > -0.048 && x < 0.118 && y > 0.56 && y < 0.705 && z > -0.02) || Math.hypot(x + 0.03, y - 0.595, Math.max(0, 0.11 - z) * 0.5) < 0.05;
const PRIO = [0, 3, 2, 1, 4, 5];        // by region code: none, head, legs, rest, lower face, face
const regionAt = (x, y, z) => (inFace(x, y, z) ? 5 : y > 0.56 ? 1 : y > 0.44 && Math.abs(x) < 0.22 && z > 0.02 ? 4 : y < -0.25 && Math.abs(x) < 0.5 ? 2 : 3);
for (let t = 0; t < I.length; t += 3) {
  const a = I[t], b = I[t + 1], c = I[t + 2];
  const rg = regionAt((P[a*3] + P[b*3] + P[c*3]) / 3, (P[a*3+1] + P[b*3+1] + P[c*3+1]) / 3, (P[a*3+2] + P[b*3+2] + P[c*3+2]) / 3);
  const xs = [U[a*2], U[b*2], U[c*2]].map((u) => (u - Math.floor(u)) * S), ys = [U[a*2+1], U[b*2+1], U[c*2+1]].map((v) => (v - Math.floor(v)) * S);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - 1), x1 = Math.min(S - 1, Math.ceil(Math.max(...xs)) + 1), y0 = Math.max(0, Math.floor(Math.min(...ys)) - 1), y1 = Math.min(S - 1, Math.ceil(Math.max(...ys)) + 1);
  if ((x1 - x0) * (y1 - y0) > 40000) continue;                       // (wrapped UVs)
  const den = (ys[1]-ys[2])*(xs[0]-xs[2]) + (xs[2]-xs[1])*(ys[0]-ys[2]);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    let inside = true;
    if (Math.abs(den) > 1e-9) { const l1 = ((ys[1]-ys[2])*(x+0.5-xs[2]) + (xs[2]-xs[1])*(y+0.5-ys[2])) / den, l2 = ((ys[2]-ys[0])*(x+0.5-xs[2]) + (xs[0]-xs[2])*(y+0.5-ys[2])) / den; inside = l1 > -0.08 && l2 > -0.08 && 1 - l1 - l2 > -0.08; }
    if (inside && PRIO[rg] > PRIO[region[y * S + x]]) region[y * S + x] = rg;   // shared texels: the face wins, then the head
  }
}
const d = mkdtempSync(tmpdir() + '/vkr-');
writeFileSync(d + '/in', tex.getImage()); writeFileSync(d + '/region', region);
execFileSync('python3', ['-I', '-c', `import sys, colorsys
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB').resize((1024, 1024)); px = im.load()
reg = bytearray(open(sys.argv[3], 'rb').read())
# grow every region a few texels into the unmapped gaps at the edges of its UV islands (where texture
# filtering reads), so island edges get their own region's paint instead of falling through
for _ in range(4):
    src = bytes(reg)
    for y in range(1024):
        row = y * 1024
        for x in range(1024):
            if src[row + x]: continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                xx, yy = x + dx, y + dy
                if 0 <= xx < 1024 and 0 <= yy < 1024 and src[yy * 1024 + xx]:
                    reg[row + x] = src[yy * 1024 + xx]; break
YELLOW, PURPLE, PINK, BLACK = (0.155, 0.97), (0.76, 0.75), (0.89, 0.33), (0.72, 0.18)
for y in range(1024):
    for x in range(1024):
        r, g, b = px[x, y]; h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255); rg = reg[y * 1024 + x]
        if rg == 5: continue                                    # the face itself: untouched (stays silver / as sculpted)
        if rg in (1, 4):                                        # the head: as it was, only the scouter goes yellow
            if rg == 1 and s < 0.18 and v > 0.62: hs, vv = YELLOW, 0.55 + 0.45 * (v - 0.62) / 0.38
            else: continue
        elif s < 0.18 and v > 0.62:                            # white armour -> black
            hs, vv = BLACK, 0.06 + 0.16 * (v - 0.62) / 0.38
        elif s < 0.3 and 0.2 < v <= 0.62 and b >= r - 8:        # grey-violet trim / trousers
            hs, vv = PURPLE, 0.35 + 0.6 * (v - 0.2) / 0.42
        elif s > 0.5 and 0.02 < h < 0.13 and v > 0.45:          # orange plates and cannons
            hs, vv = (PINK, min(1, v * 1.02)) if rg == 2 else (YELLOW, min(1, v * 1.05))
        else:
            continue
        nr, ng, nb = colorsys.hsv_to_rgb(hs[0], hs[1], vv); px[x, y] = (int(nr * 255), int(ng * 255), int(nb * 255))
im.save(sys.argv[2], 'JPEG', quality=90)`, d + '/in', d + '/out.jpg', d + '/region']);
tex.setImage(readFileSync(d + '/out.jpg')).setMimeType('image/jpeg');
await io.write(out, doc);
console.log('wrote', out);
