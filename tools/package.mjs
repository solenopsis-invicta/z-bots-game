// Package Z-BOTS as a windowed desktop game for Windows and Linux (x64), with Electron (desktop/main.js).
//   1. stage exactly what the game loads at run time into build/desktop-app/game (no dev tools, no raw sources,
//      no fallbacks the bakes replaced, no unused maps)
//   2. @electron/packager -> dist/Z-BOTS-linux-x64 and dist/Z-BOTS-win32-x64
//   3. archives: dist/Z-BOTS-linux-x64.tar.gz, dist/Z-BOTS-win32-x64.zip
//   node tools/package.mjs            (re-run after changing the game; bakes and low-spec files first if needed)
import { cpSync, rmSync, mkdirSync, writeFileSync, readFileSync, statSync, readdirSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { packager } from '@electron/packager';

const ROOT = process.cwd(), STAGE = join(ROOT, 'build/desktop-app'), GAME = join(STAGE, 'game'), OUT = join(ROOT, 'dist');
// what's left out of assets/ (dev-only, or replaced by a bake / baked copy)
const SKIP = [
  /^assets\/npcs\/anims\/.*\.fbx$/,                    // the baked clips (anims/*_clips.bin) replace them
  /^assets\/npcs\/Military_Male_01\//,                 // the old trooper (stage-only)
  /^assets\/npcs\/Fire_Male_07\/(?!.*\.fbx$)/,         // its skeleton is used, its old textures aren't
  /^assets\/maps\/(longyard\/longyard|gehenna\/gehenna)\.bsp$/,   // the lean maps (+ bakes) replace the full ones
  /^assets\/maps\/(tokays|rounding)\//, /^assets\/maps\/city\.(bsp|lit)$/, /^assets\/textures\/city\//,   // unused maps
  /^assets\/(xeno|samur)\.glb$/,                       // raw sources (the game loads the split models)
];
const keep = (rel) => !SKIP.some((r) => r.test(rel.split(sep).join('/')));

rmSync(STAGE, { recursive: true, force: true }); mkdirSync(GAME, { recursive: true });
let files = 0, bytes = 0;
const copyTree = (from, to, test = () => true) => cpSync(from, to, { recursive: true, filter: (src) => {
  const rel = relative(ROOT, src); if (!test(rel)) return false;
  const st = statSync(src); if (st.isFile()) { files++; bytes += st.size; } return true; } });
cpSync(join(ROOT, 'index.html'), join(GAME, 'index.html')); files++;
copyTree(join(ROOT, 'src'), join(GAME, 'src'));
copyTree(join(ROOT, 'assets'), join(GAME, 'assets'), keep);
for (const d of ['build', 'examples/jsm']) copyTree(join(ROOT, 'node_modules/three', d), join(GAME, 'node_modules/three', d));
cpSync(join(ROOT, 'node_modules/three/LICENSE'), join(GAME, 'node_modules/three/LICENSE'));
cpSync(join(ROOT, 'desktop/main.js'), join(STAGE, 'main.js'));
cpSync(join(ROOT, 'desktop/README.txt'), join(STAGE, 'README.txt'));
cpSync(join(ROOT, 'LICENSE'), join(STAGE, 'LICENSE.GPL-3.0.txt'));                    // (the game's own licence)
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
writeFileSync(join(STAGE, 'package.json'), JSON.stringify({ name: 'z-bots', productName: 'Z-BOTS', version: pkg.version, description: 'Z-BOTS', author: 'Z-BOTS', main: 'main.js' }, null, 2));
console.log(`staged ${files} files, ${(bytes / 1e6).toFixed(0)} MB of game`);

mkdirSync(OUT, { recursive: true });
const ev = JSON.parse(readFileSync(join(ROOT, 'node_modules/electron/package.json'), 'utf8')).version;
const paths = await packager({ dir: STAGE, out: OUT, name: 'Z-BOTS', executableName: 'zbots', platform: ['linux', 'win32'], arch: 'x64',
  electronVersion: ev, overwrite: true, asar: false, prune: false, appVersion: pkg.version, appCopyright: 'Z-BOTS' });
for (const p of paths) {
  cpSync(join(STAGE, 'README.txt'), join(p, 'README.txt'));
  cpSync(join(STAGE, 'LICENSE.GPL-3.0.txt'), join(p, 'LICENSE.GPL-3.0.txt'));
  const name = p.split(sep).pop();
  if (name.includes('win32')) {
    rmSync(`${p}.zip`, { force: true });
    execFileSync('python3', ['-I', '-c', `import shutil,sys; shutil.make_archive(sys.argv[1], 'zip', sys.argv[2], sys.argv[3])`, p, OUT, name]);
    console.log(`${name}.zip  ${(statSync(`${p}.zip`).size / 1e6).toFixed(0)} MB`);
  } else {
    execFileSync('tar', ['-czf', `${p}.tar.gz`, '-C', OUT, name]);
    console.log(`${name}.tar.gz  ${(statSync(`${p}.tar.gz`).size / 1e6).toFixed(0)} MB`);
  }
}
