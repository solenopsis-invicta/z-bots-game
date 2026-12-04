// The KTX2 (Basis Universal) texture decoder for every model loader: the low-spec models' textures are KTX2
// (tools/ktx2_glb.mjs) and stay compressed on the GPU. three's own transcoder; it picks the compressed format the
// GPU supports (BC on desktops, ETC / ASTC on others) and transcodes in worker threads. Needs the page's renderer.
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
let R = null, L = null;
export function setKTXRenderer(renderer) { R = renderer; }
/** the shared KTX2 loader (null until a renderer is set: offline tools) */
export function ktx2() {
  if (L || !R) return L;
  L = new KTX2Loader().setTranscoderPath('/node_modules/three/examples/jsm/libs/basis/').detectSupport(R);
  return L;
}
/** give a GLTFLoader the KTX2 decoder (if there is one) */
export function withKTX2(loader) { const k = ktx2(); if (k) loader.setKTX2Loader(k); return loader; }
