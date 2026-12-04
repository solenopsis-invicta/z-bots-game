// Headless part picker: node tools/pick.mjs "<url with edit=1>" x,y [x,y ...]  [--hidehead] [--shot out.png]
import { chromium } from 'playwright';
const args = process.argv.slice(2);
const url = args.shift();
const hideHead = args.includes('--hidehead');
const shotIdx = args.indexOf('--shot');
const shot = shotIdx >= 0 ? args[shotIdx + 1] : null;
const pts = args.filter((a) => /^\d+,\d+$/.test(a)).map((a) => a.split(',').map(Number));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log('PAGE EXCEPTION:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('PAGE ERROR:', m.text()); });
await page.goto(url);
await page.waitForFunction('window.__READY === true || window.__ERROR', { timeout: 60000 });
await page.waitForTimeout(1500);
if (hideHead) await page.evaluate(() => { window.__parts.robot.head.visible = false; });
if (args.includes('--hidebody')) await page.evaluate(() => { window.__parts.robot.model.getObjectByName('Body').visible = false; });
for (const [x, y] of pts) {
  const r = await page.evaluate(([x, y]) => { const h = window.__parts.pickAt(x, y); return h ? `${h.entry.owner} ${h.part.sig} at ${h.point.toArray().map(v => v.toFixed(3))}` : 'miss'; }, [x, y]);
  console.log(`${x},${y} -> ${r}`);
}
if (shot) { await page.waitForTimeout(300); await page.screenshot({ path: shot }); }
await browser.close();
