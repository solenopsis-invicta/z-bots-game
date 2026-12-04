// Pick any mesh at screen pixels; prints mesh name + hit point in splitter space.
// node tools/pick2.mjs "<url with still=1>" x,y [x,y ...]
import { chromium } from 'playwright';
const [url, ...pts] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(url);
await page.waitForFunction('window.__DONE === true || window.__ERROR', { timeout: 60000 });
for (const p of pts) {
  const [x, y] = p.split(',').map(Number);
  console.log(p, '->', await page.evaluate(([x, y]) => {
    const T = window.__THREE, r = window.__robot, cam = window.__camera;
    const ray = new T.Raycaster(); ray.setFromCamera(new T.Vector2(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1), cam);
    const meshes = []; window.__APP.scene.traverse((o) => { if (o.isMesh && o.visible && !o.isInstancedMesh) meshes.push(o); });
    const h = ray.intersectObjects(meshes, false)[0];
    if (!h) return 'miss';
    const xeno = r.model.getObjectByName('Xeno') || r.model.children[0];
    const loc = xeno.worldToLocal(h.point.clone());
    return `${h.object.name} split=(${loc.x.toFixed(3)},${loc.y.toFixed(3)},${loc.z.toFixed(3)})`;
  }, [x, y]));
}
await browser.close();
