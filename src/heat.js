// Robot vitals: a small thermal/electrical model per robot (including a cryo-cooled
// superconducting core: YBCO-style, Tc 92 K, idling at 20 K), the HUD panel that graphs it, and the
// visible heat effects (hull glow, steam, lava splashes).
//
// Lava heats the hull fast; heat soaks into the battery, processor and actuators. When the
// internals pass their limits the emergency cooling spools up (fans, pumps, power draw, voltage
// sag) and pulls everything back down to a steady plateau. Tungsten doesn't melt.
import * as THREE from 'three';

const LAVA_C = 1150;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Vitals {
  /** tech 'xeno': tungsten, superconducting core, emergency loop.  'samur': older gen, can melt. */
  constructor(seed = 0, tech = 'xeno') {
    this.tech = tech;
    this.s = { hull: 24, batt: 31, cpu: 47, act: 36, coolant: 27, cool: 0, fan: 2100, flow: 1.4, press: 142,
      charge: 94.2 - seed * 3.1, volt: 49.1, amps: 4, power: 190, load: 24, imm: 0,
      sc: 20.4, field: 12.0, margin: 71.6, cryo: 310,
      armor: 100, melt: 636, hyd: 41, hpress: 207 };
    if (tech === 'samur') Object.assign(this.s, { cpu: 52, batt: 34, fan: 3100, volt: 36.2 });
    // cyborg (Krobarr): a living body wired into void-corrupted plating
    if (tech === 'cyborg') Object.assign(this.s, { heart: 64, bp: 122, spo2: 98.4, body: 36.9, neural: 99.1, synapse: 31, adren: 0.4,
      reject: 3.2, nanite: 4.1, optic: 41, cell: 100, hull: 24, armor: 100, power: 120, load: 22 });
    // human (REDCOAT, the EDF space marine): an ordinary body in a pressure suit
    if (tech === 'human') Object.assign(this.s, { heart: 72, bp: 121, spo2: 98.6, body: 37.0, resp: 14, adren: 0.3, loss: 0,
      suit: 101.3, o2: 100, co2: 0.4, rifle: 22, armor: 100 });
    // virus (Zerot): no body at all, a program driving a chassis: threads, heap, IRQs, corrupt sectors
    if (tech?.startsWith('virus')) Object.assign(this.s, { sd: 0, integ: 255, corrupt: 0x3, thr: 0x30, tick: 0x0C80, heap: 0x1A4000, stack: 0x40, irq: 0x120,
      ptr: 0x00401A2C, replic: 0x04, payload: 255, temp: 0x2E, power: 0x0320, charge: 100, crc: 0x9E3779B9, armor: 100 });
    this.emerg = false;
    this.melted = false;
    this.hist = {};
    this.sampleT = 0;
    this.onEmergency = null;
    this.onMelt = null;
  }

  step(dt, robot) {
    if (dt <= 0) return;
    const s = this.s;
    s.imm += (Math.min(1, Math.max(0, (robot.lavaDepth || 0) / 0.8)) - s.imm) * (1 - Math.exp(-dt / 0.4));
    if (this.tech === 'samur') this.stepSamur(dt, robot);
    else if (this.tech === 'cyborg') this.stepCyborg(dt, robot);
    else if (this.tech === 'human') this.stepHuman(dt, robot);
    else if (this.tech?.startsWith('virus')) this.stepVirus(dt, robot);
    else this.stepXeno(dt, robot);
    this.charging = !!robot.charging; this.lasered = (robot.heatExt || 0) > 0.3;
    // history for the graphs (8 samples a second, ~12 s shown)
    this.sampleT += dt;
    if (this.sampleT >= 0.125) {
      this.sampleT = 0;
      for (const k of Object.keys(s)) { (this.hist[k] ||= []).push(s[k]); if (this.hist[k].length > 96) this.hist[k].shift(); }
    }
  }

  /** drain by power use; a wireless charging pad puts back ~1.2 %/s */
  battery(dt, robot, wh) {
    const s = this.s;
    s.charge -= (s.power * dt) / (wh * 3600) * 100;
    if (robot.firePower) s.charge -= 0.2 * dt;     // the laser eats the pack: ~16 %/min while firing
    if (robot.charging) s.charge += 1.2 * dt;
    s.charge = Math.min(100, Math.max(0, s.charge));
  }

  /** fresh unit (keeps the callbacks) */
  reset() {
    const cb = [this.onEmergency, this.onMelt], f = new Vitals(0, this.tech);
    Object.assign(this, f);
    [this.onEmergency, this.onMelt] = cb;
  }

  stepXeno(dt, robot) {
    const s = this.s, speed = robot.speed || 0, I = s.imm;
    s.armor = robot.hp ?? 100;
    const lag = (k, target, tau) => { s[k] += (target - s[k]) * (1 - Math.exp(-dt / tau)); };

    // emergency cooling with hysteresis
    if (!this.emerg && (s.cpu > 72 || s.batt > 45 || s.act > 70 || s.sc > 38)) { this.emerg = true; this.onEmergency?.(true, robot); }
    if (this.emerg && s.cpu < 58 && s.batt < 37 && s.hull < 70 && s.sc < 26) { this.emerg = false; this.onEmergency?.(false, robot); }
    lag('cool', this.emerg ? 1 : 0, this.emerg ? 1.3 : 3.5);
    const C = s.cool;

    // temperatures
    const L = robot.heatExt || 0;                 // being hit by a laser
    const hullTarget = 24 + I * (LAVA_C - C * 540) + L * (1300 - C * 520);
    lag('hull', hullTarget, hullTarget > s.hull ? 2.2 : 7 / (1 + C * 2));
    const soak = Math.max(0, s.hull - 24);
    lag('batt', 31 + speed * 3 + soak * 0.065 * (1 - 0.8 * C), 7);
    lag('cpu', 46 + s.load * 0.12 + soak * 0.06 * (1 - 0.74 * C), 2.6);
    lag('act', 36 + speed * 8 + soak * 0.075 * (1 - 0.72 * C), 4);
    lag('coolant', 27 + soak * 0.045 * C + soak * 0.012, 2.2);

    // superconducting core: the cryocooler holds it near 20 K; hull heat leaks in, and emergency
    // cooling diverts coolant to the cryo stage before it gets near the 92 K quench point
    lag('sc', 20 + speed * 0.5 + soak * 0.068 * (1 - 0.62 * C), 4.5);
    s.margin = 92 - s.sc;
    lag('field', 12.0 - Math.max(0, s.sc - 30) * 0.018 + (Math.random() - 0.5) * 0.01, 0.8);
    lag('cryo', 310 + Math.max(0, s.sc - 20) * 14 + C * 380, 1.2);

    // cooling hardware
    lag('fan', 1900 + s.load * 11 + Math.max(0, s.cpu - 50) * 45 + C * 9600, 0.9);
    lag('flow', 1.3 + C * 7.9 + Math.max(0, s.coolant - 30) * 0.01, 1.1);
    lag('press', 140 + C * 265 + Math.max(0, s.coolant - 30) * 0.8, 1.1);

    // electrical
    lag('load', 20 + speed * 9 + C * 31 + I * 9 + (Math.random() - 0.5) * 6, 0.6);
    lag('power', 170 + s.cryo * 0.5 + speed * 240 + (s.fan / 12000) * 160 + C * 1050 + s.load * 2 + (robot.firePower || 0), 0.4);
    const open = 46 + 4.6 * (s.charge / 100);
    s.amps = s.power / Math.max(30, s.volt);
    lag('volt', open - s.amps * 0.022 + (robot.charging ? 1.4 : 0), 0.3);
    this.battery(dt, robot, 900);
  }

  // Samur: aluminium-alloy armour (melts at 660 C), hydraulic muscles, air cooling only, 36 V pack.
  // Nothing stops the heat: in lava the hull passes its melting point and the armour gives way.
  stepSamur(dt, robot) {
    const s = this.s, speed = robot.speed || 0, I = s.imm;
    const lag = (k, target, tau) => { s[k] += (target - s[k]) * (1 - Math.exp(-dt / tau)); };
    lag('cool', Math.min(1, Math.max(0, (s.cpu - 55) / 25)), 1.5);       // fans only
    const C = s.cool;
    const hullTarget = 24 + I * LAVA_C + (robot.heatExt || 0) * 1350;   // lava or a laser on him
    lag('hull', hullTarget, hullTarget > s.hull ? 1.8 : 9 / (1 + C));
    const soak = Math.max(0, s.hull - 24);
    lag('batt', 34 + speed * 4 + soak * 0.08 * (1 - 0.15 * C), 5);
    lag('cpu', 52 + s.load * 0.14 + soak * 0.075 * (1 - 0.2 * C), 2.2);
    lag('act', 40 + speed * 11 + soak * 0.09, 3);
    lag('hyd', 41 + speed * 6 + soak * 0.13, 2.6);                     // hydraulic fluid
    lag('hpress', 207 - Math.max(0, s.hyd - 90) * 0.9 + speed * 6, 0.8);  // thins out, then boils
    s.melt = 660 - s.hull;
    if (s.hull > 430) s.armor = Math.max(0, s.armor - ((s.hull - 430) / 230) * 14 * dt);
    if (!this.melted && s.armor <= 0) { this.melted = true; this.onMelt?.(robot); }
    lag('fan', 2600 + s.load * 14 + C * 3400, 1.2);
    lag('load', 30 + speed * 12 + I * 22 + (Math.random() - 0.5) * 6, 0.6);
    lag('power', 240 + speed * 380 + (s.fan / 6000) * 120 + s.load * 2.5 + (robot.firePower || 0), 0.4);
    const open = 33 + 4.2 * (s.charge / 100);
    s.amps = s.power / Math.max(20, s.volt);
    lag('volt', open - s.amps * 0.03 + (robot.charging ? 1.2 : 0), 0.3);
    this.battery(dt, robot, 700);
  }

  // Cyborg: a human nervous system and heart inside void-corrupted plating. Exertion, laser fire and
  // damage push the heart and adrenaline up; heat soaks through the plating into the body; damage
  // knocks the neural link and blood oxygen down; the optic implant heats while VOID SIGHT runs. Nanites
  // patch him slowly, and the body keeps rejecting the machine a little more over time.
  stepCyborg(dt, robot) {
    const s = this.s, speed = robot.speed || 0, I = s.imm;
    const lag = (k, target, tau) => { s[k] += (target - s[k]) * (1 - Math.exp(-dt / tau)); };
    const firing = robot.firePower ? 1 : 0, hp = robot.mhp ?? 100, hurt = (robot.hurt || 0) > 0 ? 1 : 0, sight = robot.voidSight ? 1 : 0;
    const stress = Math.min(1, speed / 5 * 0.45 + firing * 0.35 + (1 - hp / 100) * 0.6 + hurt * 0.5 + (robot.heatExt || 0) * 0.4);
    lag('adren', 0.4 + stress * 7.5, stress > s.adren / 8 ? 0.6 : 6);
    lag('heart', 64 + s.adren * 14 + speed * 6 + (Math.random() - 0.5) * 3, 1.2);
    lag('bp', 118 + s.adren * 6 + firing * 8, 2);
    const hullTarget = 24 + I * LAVA_C + (robot.heatExt || 0) * 900;
    lag('hull', hullTarget, hullTarget > s.hull ? 2 : 6);
    lag('body', 36.9 + Math.max(0, s.hull - 24) * 0.006 + speed * 0.08 + firing * 0.25, 4);
    lag('spo2', 98.4 - (1 - hp / 100) * 12 - Math.max(0, s.body - 39) * 2.5, 2.5);
    lag('neural', 99.1 - hurt * 14 - (1 - hp / 100) * 18 + (Math.random() - 0.5) * 0.4, hurt ? 0.25 : 2);
    lag('synapse', 28 + speed * 4 + firing * 30 + sight * 35 + (Math.random() - 0.5) * 4, 0.6);
    lag('optic', 41 + sight * 34 + firing * 6, sight ? 1.5 : 5);
    s.reject = Math.min(99, s.reject + dt * 0.004 + hurt * dt * 0.08);
    lag('nanite', 4.1 + (1 - hp / 100) * 9 + hurt * 4, 1.5);
    s.armor = hp;
    lag('load', 22 + speed * 7 + firing * 40 + sight * 30, 0.6);
    lag('power', 120 + speed * 180 + firing * 1600 + sight * 420, 0.4);
    s.cell = Math.max(0, s.cell - (s.power * dt) / (1100 * 3600) * 100 - firing * 0.25 * dt - sight * 0.9 * dt);
    s.charge = s.cell; s.cool = Math.min(1, Math.max(0, (s.body - 37.5) / 3));
  }

  // ---- REDCOAT: a person. Running and firing raise the heart rate; every hit is adrenaline, blood loss and a
  // suit breach (pressure leaks, the O2 reserve bleeds); a laser on him heats the plate fast
  stepHuman(dt, robot) {
    const s = this.s, speed = robot.speed || 0;
    const lag = (k, target, tau) => { s[k] += (target - s[k]) * (1 - Math.exp(-dt / tau)); };
    const firing = robot.firePower ? 1 : 0, hp = robot.mhp ?? 100, hurt = (robot.hurt || 0) > 0 ? 1 : 0, lased = robot.heatExt || 0;
    const wound = 1 - hp / 100;
    const stress = Math.min(1, speed / 5 * 0.5 + firing * 0.3 + wound * 0.7 + hurt * 0.6 + lased * 0.3);
    lag('adren', 0.3 + stress * 9, stress > s.adren / 9 ? 0.5 : 8);
    lag('heart', 72 + s.adren * 9 + speed * 9 + wound * 30 + (Math.random() - 0.5) * 3, 1.1);
    lag('bp', 121 + s.adren * 5 + firing * 6 - wound * 38, 2);
    lag('resp', 14 + speed * 3.5 + s.adren * 1.2 + wound * 10, 1.5);
    lag('loss', wound * 1.9, 3);                              // litres
    lag('body', 37.0 + speed * 0.09 + firing * 0.12 + lased * 0.9, 5);
    lag('spo2', 98.6 - wound * 11 - Math.max(0, 101.3 - s.suit) * 0.08, 2.5);
    lag('suit', 101.3 - wound * 62 - hurt * 6, hurt ? 0.3 : 4);
    s.o2 = Math.max(0, s.o2 - dt * (0.12 + s.resp * 0.004 + wound * 0.9));
    lag('co2', 0.4 + s.resp * 0.03 + wound * 1.2, 4);
    lag('rifle', 22 + firing * 340, firing ? 1.8 : 3);
    s.armor = hp;
    s.charge = s.o2; s.cool = Math.min(1, Math.max(0, (s.body - 37.8) / 2));
  }

  // ---- Zerot: a program. Fighting spawns threads, eats heap and raises the clock; every hit corrupts
  // sectors and sets off an interrupt storm; the instruction pointer never sits still; the claw is a payload
  stepVirus(dt, robot) {
    const s = this.s, speed = robot.speed || 0;
    const lag = (k, target, tau) => { s[k] += (target - s[k]) * (1 - Math.exp(-dt / tau)); };
    const firing = robot.firePower ? 1 : 0, hp = robot.mhp ?? 100, hurt = (robot.hurt || 0) > 0 ? 1 : 0;
    const swing = (robot.slashT || 0) > 0 ? 1 : 0, drone = robot.drone ? 1 : 0, heat = robot.heatExt || 0;
    const busy = Math.min(1, speed / 5 * 0.4 + firing * 0.5 + swing * 0.4 + drone * 0.6 + hurt * 0.4);
    s.armor = hp;
    lag('integ', 255 * hp / 100, 0.4);
    if (this._lastHp !== undefined && hp < this._lastHp) s.corrupt += (this._lastHp - hp) * (18 + Math.random() * 10);
    this._lastHp = hp;
    lag('thr', 0x30 + busy * 0x5C + drone * 0x20 + (Math.random() - 0.5) * 4, 0.5);
    lag('tick', 0x0C80 + busy * 0x0900 + heat * 0x300, 0.8);
    lag('heap', 0x1A4000 + busy * 0x120000 + s.corrupt * 0x400, 1.5);
    lag('stack', 0x40 + busy * 0x90 + swing * 0x60 + (Math.random() - 0.5) * 8, 0.3);
    lag('irq', 0x120 + hurt * 0x2400 + heat * 0x900 + firing * 0x300, hurt ? 0.1 : 0.9);
    s.ptr = 0x00400000 + (s.ptr - 0x00400000 + Math.floor(0x40 + Math.random() * 0x2000 * (1 + busy * 4))) % 0x00400000;   // wanders the code segment
    lag('replic', 0x04 + busy * 0x18 + (1 - hp / 100) * 0x30, 1);
    // Zerot: the claw; Attaxor: the mortar (loaded when his head is open and the tube's reloaded)
    this.host = robot.vitalsHost || this.host;
    const ready = this.tech === 'virushost' ? ((robot.rocketCd || 0) > 0 ? 255 * (1 - robot.rocketCd / 2.4) : 255 * Math.min(1, (robot.wpn ?? 100) / 100))
      : robot.mortarTube ? (robot.mortar ? 255 * (1 - (robot.mortarCd || 0) / 1.5) : 0)
      : robot.drone ? 0 : (robot.clawCd || 0) > 0 ? 255 * (1 - robot.clawCd / 6) : 255;
    s.sd = robot.sdT ? robot.sdT * 1000 : 0;                          // self-destruct countdown (ms)
    lag('payload', ready, 0.2);
    lag('temp', 0x2E + busy * 0x1C + heat * 0x24, 2.5);
    lag('power', 0x0320 + busy * 0x0B00 + firing * 0x0600, 0.4);
    s.charge = Math.max(0, s.charge - (s.power * dt) / (1400 * 3600) * 100 - firing * 0.2 * dt);
    if (Math.random() < dt * (3 + hurt * 30)) s.crc = (Math.random() * 0xFFFFFFFF) >>> 0;
  }

  get status() {
    const s = this.s;
    if (this.tech?.startsWith('virus')) {
      if (s.armor <= 0) return 'TERMINATED';
      if (s.sd > 0) return 'DETONATING';
      if (s.integ < 0x40) return 'SEGFAULT';
      return s.integ < 0x99 || s.irq > 0x1000 ? 'ELEVATED' : 'NOMINAL';
    }
    if (this.tech === 'human') {
      if (s.armor <= 0) return 'FLATLINE';
      if (s.heart > 170 || s.spo2 < 89 || s.suit < 60 || s.loss > 1.4) return 'CRITICAL';
      return s.heart > 125 || s.adren > 4 || s.suit < 95 ? 'ELEVATED' : 'NOMINAL';
    }
    if (this.tech === 'cyborg') {
      if (s.armor <= 0) return 'FLATLINE';
      if (s.heart > 165 || s.spo2 < 88 || s.body > 40) return 'CRITICAL';
      return s.heart > 120 || s.neural < 85 ? 'ELEVATED' : 'NOMINAL';
    }
    if (this.tech === 'samur') {
      if (s.armor <= 0) return 'MELTDOWN';
      if (s.hull > 600) return 'MELTING';
      if (s.cpu > 70 || s.hull > 120) return 'OVERHEAT';
      return s.cpu > 62 ? 'ELEVATED' : 'NOMINAL';
    }
    if (this.emerg) return s.imm > 0.1 ? 'EMERGENCY' : 'RECOVERING';
    if (s.cpu > 62 || s.batt > 40) return 'ELEVATED';
    return 'NOMINAL';
  }
}

// ------------------------------------------------------------------------------------------ HUD
const ROWS_XENO = [
  // key, label, format, warn, crit
  ['sc', 'SC CORE TEMP', (v) => v.toFixed(1) + ' K', 30, 45],
  ['margin', 'QUENCH MARGIN', (v) => v.toFixed(1) + ' K', -55, -40],   // headroom below Tc 92 K
  ['field', 'CORE FIELD', (v) => v.toFixed(2) + ' T', -11.9, -11.6],
  ['cryo', 'CRYOCOOLER', (v) => Math.round(v) + ' W', 500, 900],
  ['cpu', 'PROCESSOR TEMP', (v) => v.toFixed(1) + '°C', 62, 75],
  ['batt', 'BATTERY TEMP', (v) => v.toFixed(1) + '°C', 40, 46],
  ['act', 'ACTUATOR TEMP', (v) => v.toFixed(1) + '°C', 58, 70],
  ['armor', 'ARMOR INTEGRITY', (v) => Math.round(v) + '%', -70, -35],   // tungsten: only Void rockets dent it
  ['hull', 'HULL TEMP', (v) => Math.round(v).toLocaleString() + '°C', 120, 500],
  ['coolant', 'COOLANT TEMP', (v) => v.toFixed(1) + '°C', 45, 60],
  ['cool', 'COOLING SYSTEM', null, 0.2, 0.6],
  ['fan', 'FAN SPEED', (v) => Math.round(v).toLocaleString() + ' RPM', 5000, 9000],
  ['flow', 'COOLANT FLOW', (v) => v.toFixed(1) + ' L/MIN', 4, 8],
  ['press', 'LOOP PRESSURE', (v) => Math.round(v) + ' KPA', 260, 380],
  ['volt', 'BATTERY VOLTAGE', (v) => v.toFixed(2) + ' V', -47.2, -46.4],   // negative = low is bad
  ['amps', 'CURRENT DRAW', (v) => v.toFixed(1) + ' A', 15, 26],
  ['power', 'POWER DRAW', (v) => (v / 1000).toFixed(2) + ' KW', 700, 1200],
  ['charge', 'BATTERY CHARGE', (v) => v.toFixed(1) + '%', -30, -12],
  ['load', 'CPU LOAD', (v) => Math.round(v) + '%', 60, 85],
];
const ROWS_SAMUR = [
  ['hull', 'HULL TEMP', (v) => Math.round(v).toLocaleString() + '°C', 120, 450],
  ['melt', 'MELT MARGIN', (v) => (v > 0 ? Math.round(v) + '°C' : 'MELTING'), -300, -80],   // to Al-alloy 660 C
  ['armor', 'ARMOR INTEGRITY', (v) => v.toFixed(1) + '%', -80, -40],
  ['hyd', 'HYDRAULIC TEMP', (v) => v.toFixed(1) + '°C', 80, 120],
  ['hpress', 'HYDRAULIC PRESS', (v) => Math.round(v) + ' BAR', -190, -150],
  ['cpu', 'PROCESSOR TEMP', (v) => v.toFixed(1) + '°C', 65, 80],
  ['batt', 'BATTERY TEMP', (v) => v.toFixed(1) + '°C', 42, 55],
  ['act', 'ACTUATOR TEMP', (v) => v.toFixed(1) + '°C', 60, 85],
  ['cool', 'AIR COOLING', null, 0.4, 0.8],
  ['fan', 'FAN SPEED', (v) => Math.round(v).toLocaleString() + ' RPM', 4500, 5600],
  ['volt', 'BATTERY VOLTAGE', (v) => v.toFixed(2) + ' V', -35.0, -34.0],
  ['amps', 'CURRENT DRAW', (v) => v.toFixed(1) + ' A', 20, 32],
  ['power', 'POWER DRAW', (v) => (v / 1000).toFixed(2) + ' KW', 700, 1100],
  ['charge', 'BATTERY CHARGE', (v) => v.toFixed(1) + '%', -30, -12],
  ['load', 'CPU LOAD', (v) => Math.round(v) + '%', 60, 85],
];

/** '47.3°C' -> '0x2F °C', '1,234 RPM' -> '0x04D2 RPM', '0.92 KW' -> '0x0398 W': a host's reading, the VOID's way */
function hexify(text) {
  const m = String(text).match(/^(-?[\d,]+(?:\.\d+)?)\s*(.*)$/); if (!m) return text;
  let n = Number(m[1].replace(/,/g, '')), unit = m[2];
  if (/^KW$/i.test(unit)) { n *= 1000; unit = 'W'; }
  const h = Math.round(Math.abs(n)).toString(16).toUpperCase(), w = h.length <= 2 ? 2 : 4;
  return (n < 0 ? '-' : '') + '0x' + h.padStart(w, '0') + (unit ? ' ' + unit : '');
}
const hex = (v, n = 4) => '0x' + Math.max(0, Math.round(v)).toString(16).toUpperCase().padStart(n, '0');
const NONE = Infinity;
const ROWS_VIRUS = [
  ['integ', 'HOST INTEGRITY', (v) => hex(v, 2) + ' / 0xFF', -0x99, -0x40],
  ['corrupt', 'CORRUPT SECTORS', (v) => hex(v, 4), 0x200, 0x600],
  ['thr', 'ACTIVE THREADS', (v) => hex(v, 2), 0x70, 0x90],
  ['tick', 'CLOCK', (v) => hex(v, 4) + ' MHZ', 0x1300, 0x1500],
  ['heap', 'HEAP ALLOC', (v) => hex(v, 6), 0x2C0000, 0x360000],
  ['stack', 'STACK DEPTH', (v) => hex(v, 3), 0xC0, 0x100],
  ['irq', 'IRQ RATE', (v) => hex(v, 4) + '/S', 0x0800, 0x1800],
  ['ptr', 'INSTR POINTER', (v) => hex(v, 8), NONE, NONE],
  ['replic', 'SELF-REPLICATION', (v) => hex(v, 2) + '/S', 0x20, 0x30],
  ['payload', 'CLAW PAYLOAD', (v) => (v >= 254 ? 'ARMED' : hex(v, 2) + ' / 0xFF'), NONE, NONE],
  ['temp', 'DIE TEMP', (v) => hex(v, 2) + ' °C', 0x50, 0x60],
  ['power', 'POWER DRAW', (v) => hex(v, 4) + ' W', 0x0C00, 0x1000],
  ['charge', 'CELL CHARGE', (v) => hex(v, 2) + ' / 0x64', -0x1E, -0x0C],
  ['crc', 'CHECKSUM', (v) => hex(v, 8), NONE, NONE],
];

// an infected host (Mentor, Karak, Paragon): the same monitor, the payload is the host's own weapon
const ROWS_VIRUS_HOST = ROWS_VIRUS.map((r) => (r[0] === 'payload' ? ['payload', 'WEAPON BUS', (v) => (v >= 254 ? 'ARMED' : hex(v, 2) + ' / 0xFF'), NONE, NONE] : r));
// Attaxor: the same VOID process monitor, with his mortar and the self-destruct in place of the claw
const ROWS_VIRUS_AX = ROWS_VIRUS.map((r) => (r[0] === 'payload' ? ['payload', 'MORTAR', (v) => (v >= 254 ? 'LOADED' : v < 1 ? 'STOWED' : hex(v, 2) + ' / 0xFF'), NONE, NONE] : r))
  .concat([['sd', 'SELF-DESTRUCT', (v) => (v > 0 ? 'T-' + hex(v, 4) + ' MS' : 'SAFE'), 1, 1200]]);

const ROWS_HUMAN = [
  ['heart', 'HEART RATE', (v) => Math.round(v) + ' BPM', 125, 165],
  ['bp', 'BLOOD PRESSURE', (v) => Math.round(v) + '/' + Math.round(v * 0.66) + ' MMHG', -100, -85],
  ['spo2', 'BLOOD OXYGEN', (v) => v.toFixed(1) + '%', -94, -89],
  ['resp', 'RESPIRATION', (v) => Math.round(v) + ' /MIN', 26, 36],
  ['body', 'CORE BODY TEMP', (v) => v.toFixed(1) + '°C', 38.3, 39.5],
  ['adren', 'ADRENALINE', (v) => v.toFixed(1) + ' NG/ML', 3, 6],
  ['loss', 'BLOOD LOSS', (v) => v.toFixed(2) + ' L', 0.5, 1.2],
  ['suit', 'SUIT PRESSURE', (v) => v.toFixed(1) + ' KPA', -95, -70],
  ['o2', 'O2 RESERVE', (v) => v.toFixed(1) + '%', -40, -15],
  ['co2', 'CO2 SCRUBBER', (v) => v.toFixed(2) + '%', 1.2, 2.0],
  ['armor', 'ARMOR INTEGRITY', (v) => Math.round(v) + '%', -70, -35],
  ['rifle', 'RIFLE COIL TEMP', (v) => Math.round(v) + '°C', 220, 320],
];
const ROWS_CYBORG = [
  ['heart', 'HEART RATE', (v) => Math.round(v) + ' BPM', 120, 160],
  ['bp', 'BLOOD PRESSURE', (v) => Math.round(v) + '/' + Math.round(v * 0.66) + ' MMHG', 150, 175],
  ['spo2', 'BLOOD OXYGEN', (v) => v.toFixed(1) + '%', -94, -89],
  ['body', 'CORE BODY TEMP', (v) => v.toFixed(1) + '°C', 38.3, 39.6],
  ['adren', 'ADRENALINE', (v) => v.toFixed(1) + ' NG/ML', 3, 6],
  ['neural', 'NEURAL LINK', (v) => v.toFixed(1) + '%', -92, -82],
  ['synapse', 'SYNAPTIC LOAD', (v) => Math.round(v) + '%', 65, 85],
  ['optic', 'OPTIC IMPLANT', (v) => v.toFixed(1) + '°C', 60, 72],
  ['reject', 'TISSUE REJECTION', (v) => v.toFixed(2) + '%', 8, 15],
  ['nanite', 'NANITE REPAIR', (v) => v.toFixed(1) + ' BN/ML', 9, 12],
  ['armor', 'PLATING INTEGRITY', (v) => Math.round(v) + '%', -70, -35],
  ['hull', 'PLATING TEMP', (v) => Math.round(v).toLocaleString() + '°C', 120, 400],
  ['power', 'POWER DRAW', (v) => (v / 1000).toFixed(2) + ' KW', 900, 1700],
  ['cell', 'BIO-CELL CHARGE', (v) => v.toFixed(1) + '%', -30, -12],
];

const CSS = `
#vitals { margin-top: 14px; width: 318px; }
#vitals .banner { font-size: 11px; letter-spacing: .28em; padding: 5px 8px; margin-bottom: 8px; display: none;
  color: #fff; background: rgba(255,59,82,.22); border: 1px solid rgba(255,59,82,.6); animation: vblink .7s steps(2) infinite; }
#vitals.emerg .banner { display: block; }
#vitals.recover .banner { display: block; background: rgba(255,170,60,.14); border-color: rgba(255,170,60,.5); animation: none; }
@keyframes vblink { 50% { opacity: .35; } }
#vitals .env { font-size: 10px; letter-spacing: .26em; color: rgba(216,238,243,.42); margin-bottom: 6px; }
#vitals .env b { color: var(--c); font-weight: 500; }
#vitals .env.hot b { color: #ff8a3c; }
#vitals .vrow { display: grid; grid-template-columns: 136px 100px 1fr; align-items: center; gap: 8px; height: 19px;
  font-size: 10px; letter-spacing: .16em; color: rgba(216,238,243,.45); }
#vitals .vrow b { font-weight: 500; color: var(--c); text-align: right; letter-spacing: .08em; font-size: 11px; }
#vitals .vrow.warn b { color: #ffb347; } #vitals .vrow.crit b { color: #ff3b52; }
#vitals canvas { width: 100%; height: 13px; display: block; }
@media (max-width: 860px), (max-height: 760px) { #vitals .vrow:nth-child(n+12) { display: none; } }
`;

export class VitalsHUD {
  constructor(parent) {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.el = document.createElement('div');
    this.el.id = 'vitals';
    this.el.innerHTML = `<div class="micro">VITALS</div><div class="banner">⚠ EMERGENCY COOLING ACTIVE</div><div class="env">ENVIRONMENT <b>AMBIENT 22°C</b></div>`;
    this.rows = [];
    this.tech = null;
    this.rgb = '95,243,255';
    this.banner = this.el.querySelector('.banner');
    this.env = this.el.querySelector('.env');
    parent.appendChild(this.el);
    this.t = 0;
  }

  setTheme(rgb) { this.rgb = rgb; }

  build(tech) {
    for (const r of this.rows) r.el.remove();
    this.tech = tech;
    this.rows = (tech === 'samur' ? ROWS_SAMUR : tech === 'cyborg' ? ROWS_CYBORG : tech === 'human' ? ROWS_HUMAN : tech === 'virus' ? ROWS_VIRUS : tech === 'virusax' ? ROWS_VIRUS_AX : tech === 'virushost' ? ROWS_VIRUS_HOST : ROWS_XENO).map(([key, label, fmt, warn, crit]) => {
      const r = document.createElement('div'); r.className = 'vrow';
      r.innerHTML = `<span>${label}</span><b>--</b><canvas></canvas>`;
      this.el.appendChild(r);
      return { key, fmt, warn, crit, el: r, val: r.querySelector('b'), cv: r.querySelector('canvas') };
    });
  }

  update(dt, v) {
    this.t += dt;
    if (!v || this.t < 0.15 || this.el.offsetParent === null) return;   // ~7 Hz, and not while the HUD is hidden
    this.t = 0;
    if (v.tech !== this.tech) this.build(v.tech);
    const s = v.s, status = v.status;
    this.el.classList.toggle('emerg', ['EMERGENCY', 'MELTING', 'MELTDOWN', 'CRITICAL', 'FLATLINE', 'SEGFAULT', 'TERMINATED', 'DETONATING'].includes(status));
    this.el.classList.toggle('recover', status === 'RECOVERING');
    this.banner.textContent = status === 'RECOVERING' ? '◈ COOLING DOWN — EMERGENCY LOOP ENGAGED'
      : status === 'MELTING' ? '⚠ HULL MELTING — GET OUT OF THE LAVA' : status === 'MELTDOWN' ? '☠ MELTDOWN — UNIT LOST'
      : status === 'CRITICAL' ? '⚠ BIOLOGICAL DISTRESS — ORGANIC SYSTEMS FAILING' : status === 'FLATLINE' ? '☠ FLATLINE'
      : status === 'DETONATING' ? '☠ SELF-DESTRUCT ARMED · T-' + hex(s.sd, 4) + ' MS'
      : status === 'SEGFAULT' ? '⚠ SEGMENTATION FAULT @ ' + hex(s.ptr, 8) + ' — DUMPING CORE' : status === 'TERMINATED' ? '☠ PROCESS TERMINATED · EXIT 0xDEAD'
      : '⚠ EMERGENCY COOLING ACTIVE';
    const hot = s.imm > 0.05;
    this.env.classList.toggle('hot', hot);
    this.env.querySelector('b').textContent = v.tech === 'human' ? (v.lasered ? '⚠ UNDER LASER FIRE · PLATE FAILING' : s.suit < 95 ? '⚠ SUIT BREACH · VENTING ATMOSPHERE' : 'HARD VACUUM · SUIT SEALED')
      : v.tech?.startsWith('virus') ? (v.lasered ? 'IO FAULT 0x0E · UNDER LASER FIRE' : (v.tech === 'virusax' ? 'PID 0xA77A · HOST 0xD1CE · ' : v.host || 'PID 0x7A3F · RING 0 · ') + hex(s.thr, 2) + ' THREADS')
      : hot ? `MOLTEN ROCK ${Math.round(LAVA_C * s.imm).toLocaleString()}°C`
      : v.charging ? '⚡ WIRELESS CHARGING' : v.lasered ? '⚠ UNDER LASER FIRE' : 'AMBIENT 22°C';
    for (const r of this.rows) {
      const val = s[r.key];
      let level = 0;
      if (r.key === 'cool') {
        if (v.tech === 'samur') { r.val.textContent = s.cool > 0.8 ? 'FANS MAX' : s.cool > 0.3 ? 'FANS HIGH' : 'PASSIVE'; level = s.cool > 0.8 ? 2 : s.cool > 0.3 ? 1 : 0; }
        else {
          r.val.textContent = status === 'EMERGENCY' ? 'EMERGENCY' : status === 'RECOVERING' ? 'MAX COOL' : status;
          level = status === 'EMERGENCY' ? 2 : status === 'NOMINAL' ? 0 : 1;
        }
      } else {
        r.val.textContent = v.hex ? hexify(r.fmt(val)) : r.fmt(val);   // (an infected host: its own readings, in VOID hex)
        const x = r.warn < 0 ? -val : val;      // for "low is bad" metrics
        level = x >= r.crit ? 2 : x >= r.warn ? 1 : 0;
      }
      r.el.className = 'vrow' + (level === 2 ? ' crit' : level === 1 ? ' warn' : '');
      this.spark(r.cv, v.hist[r.key] || [], level);
    }
  }

  spark(cv, h, level) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(cv.clientWidth * dpr) || 100, ht = Math.round(cv.clientHeight * dpr) || 26;
    if (cv.width !== w || cv.height !== ht) { cv.width = w; cv.height = ht; }
    const g = cv.getContext('2d');
    g.clearRect(0, 0, w, ht);
    if (h.length < 2) return;
    let lo = Infinity, hi = -Infinity;
    for (const x of h) { if (x < lo) lo = x; if (x > hi) hi = x; }
    const span = Math.max(hi - lo, Math.abs(hi) * 0.04 + 0.05);
    const mid = (hi + lo) / 2; lo = mid - span / 2; hi = mid + span / 2;
    const col = level === 2 ? '255,59,82' : level === 1 ? '255,214,90' : this.rgb;
    g.beginPath();
    h.forEach((x, i) => {
      const px = (i / 95) * w, py = ht - 1.5 * dpr - ((x - lo) / (hi - lo)) * (ht - 3 * dpr);
      i ? g.lineTo(px, py) : g.moveTo(px, py);
    });
    g.strokeStyle = `rgba(${col},.95)`; g.lineWidth = 1.2 * dpr; g.stroke();
    g.lineTo(((h.length - 1) / 95) * w, ht); g.lineTo(0, ht); g.closePath();
    g.fillStyle = `rgba(${col},.12)`; g.fill();
  }
}

// ------------------------------------------------------------------------------------------ FX
function puffTexture(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class HeatFX {
  constructor(scene) {
    this.scene = scene;
    this.steamTex = puffTexture('rgba(225,225,225,.5)', 'rgba(200,200,200,0)');
    this.blobTex = puffTexture('rgba(255,235,160,1)', 'rgba(255,90,10,0)');
    this.parts = [];
    this.hot = new THREE.Color(1.0, 0.3, 0.06);
  }

  glow(robot, k) {
    if (!robot.root) return;
    if (!robot._heatMats) {
      robot._heatMats = [];
      robot.root.traverse((o) => {
        if (!o.isMesh) return;
        for (const m of [].concat(o.material)) if (m && m.emissive && !robot._heatMats.includes(m)) {
          m.userData.baseEmissive = m.emissive.clone(); m.userData.baseEI = m.emissiveIntensity ?? 1;
          robot._heatMats.push(m);
        }
      });
    }
    if (Math.abs((robot._heatK ?? 0) - k) < 0.003) return;
    robot._heatK = k;
    for (const m of robot._heatMats) {
      m.emissive.copy(m.userData.baseEmissive).lerp(this.hot, Math.min(1, k * 1.2));
      m.emissiveIntensity = m.userData.baseEI + k * 1.4;
    }
  }

  spawn(tex, pos, vel, size, life, { additive = false, gravity = 0, grow = 0.5 } = {}) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
    m.position.copy(pos); m.scale.setScalar(size);
    this.scene.add(m);
    this.parts.push({ m, v: vel, life: 0, max: life, gravity, grow, size, additive });
  }

  update(dt, robots) {
    for (const r of robots) {
      const v = r.vitals; if (!v) continue;
      this.glow(r, clamp((v.s.hull - 180) / 700, 0, 1) ** 1.3);
      const inLava = (r.lavaDepth || 0) > 0.1;
      // steam boiling off the hot hull
      const steamRate = clamp((v.s.hull - 120) / 500, 0, 1) * 16;
      r._steamAcc = (r._steamAcc || 0) + steamRate * dt;
      while (r._steamAcc > 1) {
        r._steamAcc--;
        const a = Math.random() * Math.PI * 2, rad = 0.25 + Math.random() * 0.35;
        const y = inLava ? r.lavaTop : r.pos.y + Math.random() * r.char.height * 0.8;
        this.spawn(this.steamTex, new THREE.Vector3(r.pos.x + Math.cos(a) * rad, y, r.pos.z + Math.sin(a) * rad),
          new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.9 + Math.random() * 0.7, (Math.random() - 0.5) * 0.3), 0.35 + Math.random() * 0.3, 1.6 + Math.random(), { grow: 0.9 });
      }
      // sloshing: glowing lava blobs thrown up while wading
      if (inLava && r.speed > 0.25) {
        r._splashAcc = (r._splashAcc || 0) + r.speed * 14 * dt;
        while (r._splashAcc > 1) {
          r._splashAcc--;
          const fwd = new THREE.Vector3(Math.sin(r.facing), 0, Math.cos(r.facing));
          const a = r.facing + (Math.random() - 0.5) * 2.4, rad = 0.35 + Math.random() * 0.2;
          const p = new THREE.Vector3(r.pos.x + Math.sin(a) * rad, r.lavaTop + 0.02, r.pos.z + Math.cos(a) * rad);
          const vel = fwd.multiplyScalar(0.6 + Math.random() * 0.8).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 1.4 + Math.random() * 1.6, (Math.random() - 0.5) * 1.2));
          this.spawn(this.blobTex, p, vel, 0.07 + Math.random() * 0.09, 0.7 + Math.random() * 0.5, { additive: true, gravity: 7.5, grow: -0.05 });
        }
      }
    }
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life += dt;
      const k = p.life / p.max;
      p.v.y -= p.gravity * dt;
      p.m.position.addScaledVector(p.v, dt);
      p.size = Math.max(0.01, p.size + p.grow * dt);
      p.m.scale.setScalar(p.size);
      p.m.material.opacity = p.additive ? (1 - k) : Math.min(1, p.life * 3) * (1 - k) * 0.7;
      if (k >= 1) { this.scene.remove(p.m); p.m.material.dispose(); this.parts.splice(i, 1); }
    }
  }
}
