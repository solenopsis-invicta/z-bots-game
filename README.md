# Z-BOTS

**Radical robot machines.** A 3D robot action game for the browser and desktop, built with three.js:
a story campaign in a Quake 2-style research complex, and **Super Melee**, four-on-four team battles
between robots, Void units and EDF space troopers on an arena floating in deep space.

<img src="docs/screenshots/title.jpg" alt="Z-BOTS title screen" width="100%">

## Screenshots

<table>
<tr><td width="50%"><img src="docs/screenshots/select.jpg" alt="Robot select, with character bios" width="100%"><br><sub>Robot select, with character bios</sub></td><td width="50%"><img src="docs/screenshots/xeno-lab.jpg" alt="Xeno, the Zedd Dynamics fighting robot" width="100%"><br><sub>Xeno, the Zedd Dynamics fighting robot</sub></td></tr>
<tr><td width="50%"><img src="docs/screenshots/campaign-lab.jpg" alt="Campaign: the lab, scientists at work" width="100%"><br><sub>Campaign: the lab, scientists at work</sub></td><td width="50%"><img src="docs/screenshots/campaign-intro.jpg" alt="Campaign: the opening scene" width="100%"><br><sub>Campaign: the opening scene</sub></td></tr>
<tr><td width="50%"><img src="docs/screenshots/krobarr-laser.jpg" alt="Super Melee: Krobarr fires his laser" width="100%"><br><sub>Super Melee: Krobarr fires his laser</sub></td><td width="50%"><img src="docs/screenshots/krobarr-eyes.jpg" alt="Krobarr's crossing eye beams" width="100%"><br><sub>Krobarr's crossing eye beams</sub></td></tr>
<tr><td width="50%"><img src="docs/screenshots/zerot-laser.jpg" alt="Zerot cuts loose" width="100%"><br><sub>Zerot cuts loose</sub></td><td width="50%"><img src="docs/screenshots/zerot-burning.jpg" alt="A robot overheating under fire" width="100%"><br><sub>A robot overheating under fire</sub></td></tr>
<tr><td width="50%"><img src="docs/screenshots/ko.jpg" alt="K.O." width="100%"><br><sub>K.O.</sub></td><td width="50%"><img src="docs/screenshots/hot-tub.jpg" alt="Xeno!! That is NOT a hot tub!" width="100%"><br><sub>Xeno!! That is NOT a hot tub!</sub></td></tr>
<tr><td width="50%"><img src="docs/screenshots/mentor-space.jpg" alt="Mentor in the deep-space arena" width="100%"><br><sub>Mentor in the deep-space arena</sub></td><td width="50%"><img src="docs/screenshots/edf-squad.jpg" alt="The EDF squad's full-auto blasters" width="100%"><br><sub>The EDF squad's full-auto blasters</sub></td></tr>
<tr><td width="50%"><img src="docs/screenshots/edf-spaceship.jpg" alt="EDF troopers by the parked spaceship" width="100%"><br><sub>EDF troopers by the parked spaceship</sub></td><td width="50%"><img src="docs/screenshots/edf-bio.jpg" alt="The EDF Redcoats' bio" width="100%"><br><sub>The EDF Redcoats' bio</sub></td></tr>
</table>

## Play

- **Desktop (Windows / Linux):** `npm install`, then `node tools/package.mjs` builds
  `dist/Z-BOTS-win32-x64.zip` and `dist/Z-BOTS-linux-x64.tar.gz`. Unpack and run `zbots.exe` or `./zbots`.
  It opens in a window; F11 toggles fullscreen.
- **Browser:** `npm install`, then `python3 tools/serve.py 8099` and open <http://127.0.0.1:8099/>.
  Weak GPUs get the low-spec models and textures automatically (`?assets=lo` forces them).

Key hints are on screen. In Super Melee: `Tab` switches between your teammates, `C` crouches (EDF),
`B` tapped unsticks you and held resets the battle, and `Esc` opens the pause menu.

## Credits

- **[solenopsis-invicta](https://github.com/solenopsis-invicta)**: creator, game design, characters and story
- **Claude** (Anthropic), via [Claude Code](https://claude.com/claude-code): programming contributor

Third-party artists are credited in the `CREDITS.md` files under `assets/`.

## Licence

The game's code is free software: you can redistribute it and/or modify it under the terms of the
**GNU General Public License, version 3 or (at your option) any later version**. See [LICENSE](LICENSE).

Third-party assets keep their own licences and are not covered by the GPL. The maps, textures, models,
animations and sounds are under CC BY, CC BY-SA, MIT and similar terms, listed in the `CREDITS.md` and
licence files beside them under `assets/`. No id Software assets are included.

---

## Developer notes

### Origins: the Xeno robotics lab

A small Three.js hangar built to test **Xeno**, the crimson/blue mech warrior from
`~/Documents/3D Models`. Dark floating platform, overhead spot rigs, idle performance
and a two-axis head rig you can drive from the Animation Lab.

### Run

```bash
cd robot-game
npm run start        # python3 -m http.server 8099 --bind 127.0.0.1
```

Open <http://127.0.0.1:8099/> (already serving on this machine).

### Controls

| Input | Action |
| --- | --- |
| `W A S D` / arrow keys | orbit the camera |
| mouse drag | orbit, `wheel` zoom |
| `Shift` + `W A S D` | walk Xeno around the deck |
| `1`…`6` or the lab buttons | animation tests |
| `R` | reset Xeno + camera |
| `H` | hide the HUD |

**Animation tests** — `1` Idle · `2` Optic Scan · `3` Affirmative (nod) ·
`4` Negative (shake) · `5` Core Surge (crouch, rise, shockwave) · `6` Track Camera.

Idle has slow optic wander, servo jitter, breathing bob, and a glance at the camera
every 8–15 s.

### Asset pipeline

The source `xeno.glb` is 66 MB / 1.97 M triangles with no rig and no
animations. The head is 22.8k tris of the final 158k. `tools/` contains the reproducible pipeline:

1. `@gltf-transform/cli optimize` → 158 k tris, 1024 px WebP textures, meshopt
   compression (66 MB → 1.4 MB).
2. `tools/split.mjs` — finds the 860 connected parts and takes everything inside a
   sphere around the neck disc plus the lower chin plate: helmet shell, face mask,
   jaw, cheek guards, ear pods and the thin paint/panel layers. That becomes a `Head`
   node on a neck pivot. The sphere is pinched at the lower outer edge so the tips of
   the pauldrons stay on the body. The shoulder armour rises above the neck line, so a
   single horizontal cut would drag the pauldrons; the pinched disc region is the cut
   that works on this model.
3. Runtime adds a solid skull core (fills the hollow shell), a bottom neck-disc cap,
   and a fixed neck column the head turns on, so no angle shows a translucent skull.

Re-run after changing the thresholds:

```bash
node tools/split.mjs
```

`tools/shot.mjs` takes headless Chromium screenshots (still frames at a chosen
animation time), e.g.:

```bash
PLAYWRIGHT_BROWSERS_PATH=../.pw-browsers node tools/shot.mjs \
  "http://127.0.0.1:8099/?still=1&frames=60&anim=scan" shots/scan.png
```

### Files

- `src/world.js` — platform, procedural deck textures, light rigs, beams, dust, stars,
  contact shadow, shockwaves.
- `src/robot.js` — GLB loading, head rig, idle/turn states, body bob, walking.
- `src/controls.js` — orbit rig with damping, mouse/wheel input.
- `src/ui.js` — HUD bindings, loading progress.
- `src/main.js` — renderer, bloom composer, loop, input.
- `assets/xeno_split.glb` — final 1.4 MB character (body + head).

### Rig (head + arms)

`node tools/split.mjs` splits `assets/xeno.glb` into `Body`, `Head`, `ArmR` (gun, +x) and
`ArmL` (blade, -x), each with its true pivot stored in node extras (the runtime rotates a
pivot group, because meshopt quantization moves the node origin).

- Head: `tools/head_slice.json` (shape drawn in `?slice=1`) + `tools/head_parts.json` overrides.
- Arms: `tools/limbs.json`. The shoulder drum axis runs along x at (y 0.31, z -0.07); the drum
  is clipped exactly on the plane x = ±0.40, so the seam is a circle and stays closed at any
  swing angle. Shoulder blades stay on the body.
- Elbows: plane y = 0.13 through the black rubber ring (`arms.elbow`): forearm twist about the ring axis + bend.
- Legs (`legs`): hip drum axis along x at (y -0.19, z -0.075), clipped at x = ±0.13; knee plane y = -0.40
  through the red ribbed band. Gait phase is tied to stride length (1 / (L·A)) so planted feet don't skate.
- Controls: `7` arm demo, `8` walk demo (circles the deck), `Shift+WASD` walk, `P` pose panel (all joints + head).
- URL (degrees): `armr arml elbowr elbowl twistr twistl hipr hipl kneer kneel`; `debug=split|headonly|bodyonly`.
- Check renders: `tools/render_check.sh out.png`; headless part picking: `tools/pick.mjs`.

### Roster (multiple robots)

Characters live in `src/chars.js`; each has a config folder `tools/chars/<id>/`
(`head_slice.json`, `head_parts.json`, `limbs.json`) and builds to `assets/<id>_split.glb`:

```bash
node tools/prep.mjs "<raw>.glb" assets/<id>.glb 1024   # compress + downscale texture
CHAR=<id> node tools/split.mjs                          # head / arms / forearms / legs / shins
```

- **Xeno**: crimson-blue mech (see above).
- **Samur** (`samur.glb`): orange samurai mech. Head = cone around helmet + horns;
  shoulder drum axis y 0.17 z -0.34 cut x ±0.355; forearms point forward, so the elbow plane is
  z = -0.15 and the forearm twists about z; hip drum y -0.28 z -0.325 cut x ±0.12; knee plane y -0.56.
- Both share the deck. `Tab` switches which robot you drive; the other wanders and plays
  animations on its own. `?char=samur&solo=1` loads one robot for inspection.
- Inspection tools: `tools/slices.mjs <glb> <dir> [limbs]` (density projections),
  `tools/axisfit.mjs` (joint drum axis fit), `tools/pick2.mjs` (pick any mesh -> model coords),
  `?unlit=1` with `debug=split` for flat part colours.

### Sound

- Servo: `assets/sfx/servo.wav` (mono copy of `~/Music/zbot_effects/705136__artninja__servo_sound_02.wav`,
  Freesound #705136 by artninja). One seamless loop (5.0–7.8 s) per robot, **arms only**: volume and
  pitch follow arm joint speed (swing, elbow, forearm twist). The gentle walking counter-swing is
  scaled to 25% (`src/robot.js`, `armV * 0.25`) so deliberate arm moves dominate.
- Steps: `assets/sfx/steps.mp3` (copy of `bannythecoolio-large-mech-robot-steps-432560.mp3`), sliced
  into three stomps (0.04–1.0, 1.04–2.0, 2.04–2.77 s). The gait fires `robot.onStep(side)` when a foot
  plants (end of its swing); the stomp plays from that foot, round-robin with pitch jitter.
  `stepPitch` per character (Samur 0.88, heavier).
- Check both files' licences before distributing the game.
- Audio starts on the first click/key (browser autoplay rule). `M` mutes; `?mute=1` disables it.

### City level (default)

The game opens in **gehenna**, a futuristic Quake 2-style map by Steve "Jester" Veihl & Panjoo
made for Quetoo (**CC BY 3.0**; Quetoo textures **CC BY-SA 4.0**) — `assets/maps/gehenna/`
(see `CREDITS.md` and the license files there). `tools/gehenna/build.py` compiles Quetoo's source
map (kept in `tools/gehenna/source/`) to a Quake 2 BSP with baked lighting using ericw-tools:
translates Quetoo lights, generates .wal header stubs with surface flags, seals the map, swaps
Quetoo's `quake2/*` textures for our own lava and Quetoo's grid, splits the sky cross.

- `src/q2bsp.js` — Quake 2 BSP reader + brush/box collision (how Quake 2 collides players).
- `src/bsp.js` — shared mesh builder (texinfo UVs, lightmap atlas on uv1) and a Quake 1 BSP
  reader with hull collision; `walk()` = slide along walls, step up ledges, ground snap, gravity.
- `src/city.js` — level definitions (`LEVELS`), sky, lights for the robots, spawns, contact
  shadows, panel glow layers, glass, animated lava.
- URL: `?map=gehenna|downtown`, `?level=lab` for the old hangar, `?noclip=1` disables the
  camera-vs-wall pull-in. Rebuild: `python3 -I tools/gehenna/build.py tools/gehenna/source`
  (`--fast` for quick lighting).

### People (NPCs)

Realistic human NPCs from the **Microsoft Rocketbox Avatar Library** (MIT — `assets/npcs/LICENSE.md`,
https://github.com/microsoft/Microsoft-Rocketbox): `Medical_Male_03` and `Medical_Female_02` as
scientists, `Business_Male_01` as the businessman, with Rocketbox animations (idle, walk, run, talk,
listen, look around, wave, documents, phone). Textures converted from 2048 TGA to 1024 JPG/PNG.

- `src/npcs.js` — loads the FBX avatars/animations (one shared skeleton, so any clip plays on any
  avatar), scales them to real heights (1.78 / 1.67 / 1.80 m), and runs a small behaviour loop:
  idle in role (documents / phone call), stroll between map spots, meet + chat (turn-taking
  talk/listen), watch a robot that comes within ~4 m (sometimes wave), flee from a charging robot.
  They walk with the same map collision as the robots.
- Robots are human-sized now (Xeno 1.85 m, Samur 1.8 m) and collide with Quake 2's player box.
- `?npcs=0` disables them. More avatars/animations: add to `NPC_TYPES` / `CLIPS` and drop the files
  into `assets/npcs/` (the repo has 115 avatars and 471 animations).
