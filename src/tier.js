// Which asset set to load: 'lo' for weak or no GPUs (integrated graphics, software rendering, small machines), 'hi'
// otherwise. ?assets=lo / ?assets=hi forces it. The low set: robots drawn from a ~4x lighter triangle list (same
// rigs), textures at 1024 instead of 2048 -- see tools/lowspec.mjs.
const inBrowser = typeof location !== 'undefined' && typeof document !== 'undefined' && typeof document.createElement === 'function' && typeof navigator !== 'undefined';
const params = new URLSearchParams(inBrowser ? location.search : '');
function detect() {
  if (!inBrowser) return globalThis.process?.env?.ASSETS === 'lo' ? 'lo' : 'hi';   // (offline tools: the full set unless asked)
  const forced = params.get('assets'); if (forced === 'lo' || forced === 'hi') return forced;
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return 'lo';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const r = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    globalThis.__gpu = r;
    if (/swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic|mesa offscreen/i.test(r)) return 'lo';   // no GPU at all
    if (/intel|mali|adreno|powervr|videocore|vivante|uhd graphics|iris|hd graphics/i.test(r)) return 'lo';            // integrated / mobile
  } catch { return 'lo'; }
  if ((navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4) return 'lo';
  return 'hi';
}
export const TIER = detect();
export const LOW = TIER === 'lo';
globalThis.__LOW_TIER = LOW;
// the files that have a low-spec version (tools/lowspec.mjs writes them; keep this list in step)
const LO_FILES = new Set([
  './assets/xeno_split.glb',
  './assets/enemies/zerot.glb', './assets/enemies/krobarr.glb', './assets/enemies/dicer.glb', './assets/enemies/attaxor.glb',
  'assets/npcs/edf_trooper/trooper.glb', 'assets/stage/supercomputer.glb',
]);
/** the url to load for an asset in this tier */
export function asset(url) { return LOW && LO_FILES.has(url) ? url.replace(/\.glb$/, '.lo.glb') : url; }
if (inBrowser) console.log(`asset tier: ${TIER}${globalThis.__gpu ? ' (' + globalThis.__gpu + ')' : ''} -- ?assets=hi / ?assets=lo to force`);
