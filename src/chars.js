// Character roster. Each entry is built by `CHAR=<id> node tools/split.mjs` from
// assets/<id>.glb + tools/chars/<id>/*.json into assets/<id>_split.glb.
//
//   height      world units, feet to top of head ornament
//   legLength   world units, hip pivot to sole (drives the no-skate gait)
//   elbowRest   radians of elbow bend at rest (Samur's forearms are modelled already bent)
//   neck        build the procedural neck joint/base (tuned for Xeno's head only)
//   theme       HUD colour while you drive this robot
//   tech        which vitals model (src/heat.js) this robot runs
export const CHARS = {
  xeno: {
    id: 'xeno',
    name: 'XENO',
    // red paint that glows (phosphor: src/robot.js), by part; a box is in the model file's coordinates (height -1..1, +z front)
    redGlow: {
      Body: true,                                                     // just the chest: its red oval and triangles
      // (also tried, and set aside -- the face inside the visor, mirror-matched about its centre line x -0.0175:
      //  Head: { x: [-0.165, 0.13], y: [0.46, 0.70], z: [0, 1], strength: 2.5 }; the gun's red rings: ForearmR: { y: [-1, -0.15] })
    },
    unit: 'UNIT // X7-09 · HANGAR DECK',
    sub: 'CRIMSON-BLUE MECH WARRIOR',
    asset: './assets/xeno_split.glb',
    height: 1.85,                    // human-sized (people are ~1.75 m in the Quake maps)
    legLength: 1.07 * (1.85 / 2.65),
    elbowRest: 0.12,
    neck: true,
    stepPitch: 1.0,
    start: [-1.4, 0, 0.3],
    theme: { c: '#5ff3ff', rgb: '95,243,255' },   // HUD colour
    tech: 'xeno',      // tungsten hull, superconducting core, emergency cooling loop: can't melt
  },
  samur: {
    id: 'samur',
    name: 'SAMUR',
    unit: 'UNIT // S3-12 · HANGAR DECK',
    sub: 'ORANGE SAMURAI MECH',
    asset: './assets/samur_split.glb',
    height: 1.8,
    legLength: 0.72 * (1.8 / 2),    // hip pivot y -0.28 to sole y -1.0, model spans 2 units
    elbowRest: 0,
    neck: false,
    stepPitch: 0.88,   // heavier, stockier stomp
    start: [1.4, 0, 0.3],
    theme: { c: '#ff9a3c', rgb: '255,154,60' },
    tech: 'samur',     // older gen: aluminium-alloy armour (melts at 660 C), hydraulics, air cooling only
  },
};
