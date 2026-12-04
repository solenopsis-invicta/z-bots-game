import { chromium } from 'playwright';
const url = process.argv[2] || 'http://127.0.0.1:8099/';
const out = process.argv[3] || 'shots/shot.png';
const wait = Number(process.argv[4] || 2500);
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error') console.log('PAGE ERROR:', m.text()); });
page.on('pageerror', (e) => console.log('PAGE EXCEPTION:', e.message));
await page.goto(url, { waitUntil: 'networkidle' });
try { await page.waitForFunction('window.__READY === true || window.__ERROR', { timeout: 30000 }); } catch (e) { console.log('wait timeout'); }
const err = await page.evaluate('window.__ERROR || null');
if (err) console.log('LOAD ERROR:', err);
try { await page.waitForFunction('window.__DONE === true', { timeout: 30000 }); } catch { console.log('no DONE'); }
await page.waitForTimeout(wait);
await page.screenshot({ path: out });
console.log('shot saved', out);
await browser.close();
