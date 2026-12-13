// Front end: boot (the Z logo flickering to life on black), the title screen (Zedd Dynamics, Tron-blue:
// a neon grid floor running to a glowing horizon) and the Super Melee picker (two rows of portraits:
// yours and the CPU's). Pure DOM/canvas over the game; the game keeps loading underneath.
//   const fe = new FrontEnd({ audio });  await fe.boot();  fe.showMenu();
//   fe.portraits = () => ({ xeno: Object3D, samur: Object3D, krobarr: Object3D, zerot: Object3D });   // rendered once into images
//   fe.onCampaign = () => ...;  fe.onFight = ({ p1, p2, cpu }) => ...;
import * as THREE from 'three';
import { LOW } from './tier.js';

const FIGHTERS = [
  { id: 'xeno', name: 'XENO', maker: 'zedd',
    lore: "Xeno is the latest model of fighting robot from Zedd Dynamics, a subsidiary of IT&L Inc., Earth's largest corporation, boasting the brightest minds from every field of science and engineering. Much of his technology is proprietary, but advertised are his superconducting core, impeccable tactical decision-making, piloting abilities, and of course a high-wattage laser weapon and all-new tungsten armor. Zedd Dynamics has marketed him as a titan among robots, one who will deliver Earth's people from many perils." },
  { id: 'samur', name: 'SAMUR', maker: 'zedd',
    lore: "Samur is considered the world's most reliable fighting robot. Manufactured by Zedd Dynamics in 2110, it boasts capabilities that represent the absolute prime of human robotics ingenuity. A burning laser and rocket launcher have made it a staple in militaries around the solar system. Its long-running production line, relative affordability, frequent security patches, and sharp artificial intellectual faculties have not been superseded by any later model. Thousands of human beings have called this robot their hero, as it has saved more lives than any other." },
  { id: 'krobarr', name: 'KROBARR', maker: 'antilunar',
    lore: "This bizarre robot is manufactured by AntiLunar. A prominent transhumanist named Krosby Barker traded his humanity for power in the year 2101 when he chose to become a powerful cyborg. No one knows where he is today, but the AntiLunar space station is defended by armies of these robots, each made in his very likeness. Studying the remains of such robots has not given any clues about his whereabouts to date." },
  { id: 'zerot', name: 'ZEROT', maker: 'void',
    lore: "VOID — Viral Overwriting Instruction Destroyer. This was the name given by technicians at IT&L in 2084 to the strange scourge that had emerged among their fleets. A small, persistent program had been found immediately erasing any new directives that had been broadcast from the Central Command, essentially leaving behind a \"void\" of directives and rendering the Z-bots motionless. It is safe to say that planet Earth was not prepared for what would fill that void. Fast-forward 28 years, and humanity and Z-bots alike have been made refugees of their own homeworld because of this ever-evolving, malevolent hyper-machine, which has ensnared the entire planet and now refers to itself as VOID. This Zerot model is the primary combat robot used in rare ground-based assaults by the VOID Nexus." },
  { id: 'marine', name: 'EDF', maker: 'edf',
    lore: "Earth Defense Force · Outer Space Tactical Infantry · Squadron 67, the Redcoats. Human volunteers sealed in hard-shell pressure armour, trained to fight in hard vacuum, where robots were built to and people were not. Each carries a rail-coil rifle that spits superheated bolts nine times a second. A held laser cuts through their plate in seconds; a missile, in one. Every Redcoat knows it, and enlists anyway." },
];
const MAKERS = { edf: 'EARTH DEFENSE FORCE · SQUADRON 67 · REDCOATS', zedd: 'ZEDD DYNAMICS · AN IT&L INC COMPANY', antilunar: 'ANTILUNAR', void: 'VOID ARE WHAT WE CREATE CREATE WE WHAT ARE VOID', deerota: 'DEEROTA HEAVY INDUSTRIES' };
// the work-equipment class: industrial bots (saws, drills...), far below the superheroes. Playable in Super
// Melee from their own tab on the picker (the WORK BOTS button)
export const WORKBOTS = [
  { id: 'dicer', name: 'DICER', maker: 'deerota',
    lore: 'An autonomous vegetation management unit manufactured by Deerota Heavy Industries. Industrial safety protocols engaged.' },
];
// INFECT HOST: the same machines with their industrial firmware overwritten by VOID subroutines
const INFECTED = {
  xeno: { id: 'mentor', name: 'MENTOR', maker: 'void', host: 'xeno',
    lore: "This robot has been documented guarding many secure facilities on Earth. The looks are not deceiving — it really is the same make and model as the Zedd Dynamics Xeno. The only apparent difference is the superconducting core, which now runs VOID subroutines. The tactical decision-making has been enhanced by the VOID Nexus, and it has proven to be a great deal of trouble for the EDF. In most instances, the EDF has to resort to high explosives to eliminate this unit, due to its apparent immunity to electronic warfare." },
  samur: { id: 'karak', name: 'KARAK', maker: 'void', host: 'samur',
    lore: "On June 22, 2111, the former Zedd Dynamics factory in Plano, Texas, was hacked by VOID. The EDF and IT&L tried in vain to mount a cyber-defense, but within minutes, legions of VOID units had descended and begun heavily guarding the airspace. This unit, codename Karak, is the result of VOID's tampering with this factory, which promptly responded by rolling out some 400,000 of these, according to one source, in the span of 24 hours. The resulting march and devastation prompted the EDF to evacuate the city and use an atom bomb." },
  // (Zerot is VOID already: his other form is the one that came back from Venus)
  zerot: { id: 'khann', name: 'KHANN', maker: 'void', host: 'zerot',
    lore: "A Zerot unit that spent eleven years on the surface of Venus: 460 °C, ninety atmospheres, clouds of sulfuric acid. The acid stripped its livery to bleached bone; the heat scorched the rest black. Its processors never stopped. The VOID recovered it, studied it, and changed nothing. Khann is what the VOID calls proof." },
  krobarr: { id: 'voidkrobarr', name: 'PARAGON', maker: 'void', host: 'krobarr',
    lore: "An AntiLunar production unit, recovered and rewritten. The face is still Krosby Barker's. Nothing behind it is. An uptick in infections of AntiLunar units has been seen as of late. It appears that AntiLunar units perform some special function within the VOID machine, but this is still speculation." },
  dicer: { id: 'attaxor', name: 'ATTAXOR', maker: 'void', host: 'dicer',
    lore: 'Industrial firmware overwritten with VOID subroutines. Combat repurposing complete. Safety protocols removed.' },
};
// AntiLunar's mark: an upturned crescent with knife-sharp horns, and a blade-like swish flying up out of it to a point
const ANTILUNAR_SVG = `<svg viewBox="0 0 64 64" class="logo-al"><defs><linearGradient id="alg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#b77bff"/><stop offset="1" stop-color="#e8d6ff"/></linearGradient></defs>
  <path d="M3 14 A29 29 0 0 0 61 14 A36 36 0 0 1 3 14 Z" fill="#9b5cff"/>
  <path d="M21 46 C 28 33, 36 18, 62 1 C 44 17, 36 30, 28 46 Z" fill="url(#alg)"/>
  <path d="M62 1 L55 4.5 L58.5 7.5 Z" fill="#f4ecff"/></svg>`;

// picker portraits are cached in the browser between boots (per asset tier; bump the version when a model's look changes)
const PORTRAIT_VER = 1, PORTRAIT_KEY = `v${PORTRAIT_VER}:${LOW ? 'lo' : 'hi'}:`;
function portraitDB(mode, fn) {
  return new Promise((res, rej) => {
    const open = indexedDB.open('zbots-portraits', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('p', { keyPath: 'key' });
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('p', mode), st = tx.objectStore('p'), r = fn(st);
      tx.oncomplete = () => { res(r?.result); open.result.close(); };
      tx.onerror = () => rej(tx.error);
    };
  });
}
const ALL_UNITS = () => [...FIGHTERS, ...WORKBOTS, ...Object.values(INFECTED)];
/** each row's own controls: its WORK BOTS / SUPERHEROES toggle and its INFECT HOST button */
const infectCtl = (ki) => `<div class="rowctl"><button class="infect mono"><img src="assets/ui/void_logo.png" alt=""><span>INFECT HOST</span><small>${ki}</small></button></div>`;
const rowCtl = (kw, ki) => `<div class="rowctl"><button class="worktab mono"><span>WORK BOTS</span><small>${kw}</small></button><button class="infect mono"><img src="assets/ui/void_logo.png" alt=""><span>INFECT HOST</span><small>${ki}</small></button></div>`;

const CSS = `
/* Tektur (OFL, Google Fonts) -- the closest open-licensed match to the retro "Computerfont" look */
@font-face { font-family: "Tektur"; src: url("assets/fonts/Tektur.ttf") format("truetype"); font-weight: 400 900; font-stretch: 75% 100%; font-display: block; }
#fe { position: fixed; inset: 0; z-index: 40; background: #01040a; color: #cfe9f6; overflow: hidden; user-select: none;
  font-family: "Tektur", ui-monospace, Menlo, Consolas, monospace; --n: #2aa6d6; --n2: #12508f; --dim: #3c5160; --hair: rgba(80,150,190,.16); --warn: #c4152b; }
#fe.gone { opacity: 0; pointer-events: none; transition: opacity .8s; }
#fe .scr { position: absolute; inset: 0; display: none; }
#fe .scr.on { display: block; }
#fe canvas.full { position: absolute; inset: 0; width: 100%; height: 100%; }
#fe .mono { font-family: "Tektur", ui-monospace, Menlo, Consolas, monospace; }
#fe .scan { position: absolute; inset: 0; pointer-events: none; z-index: 4; background: repeating-linear-gradient(0deg, rgba(0,0,0,.34) 0 1px, transparent 1px 3px); }
#fe .grain { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 4; opacity: .085; mix-blend-mode: screen; image-rendering: pixelated; }
#fe .vig { position: absolute; inset: 0; pointer-events: none; z-index: 4; background: radial-gradient(ellipse at 50% 45%, transparent 35%, rgba(0,1,4,.94) 100%); }

/* ---- boot */
#fe_boot { background: #000; }
#fe_boot .skip { position: absolute; right: 28px; bottom: 22px; font-size: 12px; letter-spacing: .4em; color: #1d3a4a; }

/* ---- frame (title + picker) */
#fe .hero::before { content: ''; position: absolute; left: -56px; top: -18vh; bottom: -12vh; width: min(620px, 52vw); pointer-events: none; z-index: -1;
  background: linear-gradient(90deg, rgba(0,3,10,.82), rgba(0,3,10,.55) 55%, transparent); }
#fe .top, #fe .bottom { position: absolute; left: 56px; right: 56px; display: flex; justify-content: space-between; align-items: center; font-size: 12px; letter-spacing: .32em; color: var(--dim); }
#fe .top { top: 30px; padding-bottom: 14px; }
#fe .top::after, #fe .bottom::before { content: ''; position: absolute; left: 0; right: 0; height: 1px; background: linear-gradient(90deg, transparent, var(--n) 15%, var(--n) 85%, transparent);
  box-shadow: 0 0 8px var(--n), 0 0 18px var(--n2); opacity: .55; }
#fe .top::after { bottom: 0; } #fe .bottom::before { top: 0; }
#fe .bottom { bottom: 28px; padding-top: 12px; font-size: 11px; letter-spacing: .22em; }
#fe .brand { display: flex; align-items: center; gap: 14px; color: #e8f7ff; letter-spacing: .45em; font-size: 13px; font-weight: 500; }
#fe .brand img { height: 22px; filter: drop-shadow(0 0 8px rgba(63,212,255,.5)); }
#fe .live { display: flex; align-items: center; gap: 10px; color: #8fc9e4; }
#fe .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--warn); box-shadow: 0 0 10px var(--warn); animation: pulse 1.6s steps(1) infinite; }
@keyframes pulse { 50% { opacity: .3 } }

/* ---- title */
#fe .hero { position: absolute; left: 56px; bottom: 84px; width: min(420px, 34vw); z-index: 3; transform: translateZ(0); }
#fe .titlewrap { position: absolute; left: 0; right: 0; top: 13vh; z-index: 1; pointer-events: none; display: grid; justify-items: center; }
#fe .titlewrap .eyebrow { margin-bottom: 2.2vh; }
#fe .tagline { margin-top: 1.6vh; color: #f2f6f8; font-size: clamp(14px, 1.9vw, 30px); letter-spacing: .55em; padding-left: .55em; font-weight: 500;
  text-shadow: 0 0 10px rgba(255,255,255,.25), 0 2px 10px rgba(0,0,0,.9); }
#fe canvas.xeno { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 2; pointer-events: none; }
#fe .eyebrow { font-size: 12px; letter-spacing: .5em; color: #6fb6d6; margin-bottom: 24px; display: flex; gap: 18px; align-items: center; }
#fe .eyebrow i { display: inline-block; width: 46px; height: 2px; background: var(--warn); }
#fe h1.title { margin: 0; display: flex; align-items: center; justify-content: center; white-space: nowrap; font-size: clamp(100px, 17vw, 360px); line-height: .82;
  font-family: "Tektur", ui-monospace, Menlo, Consolas, monospace;
  letter-spacing: -.01em; color: #c9d6de; text-shadow: 2px 0 rgba(196,21,43,.35), -2px 0 rgba(42,166,214,.45), 0 0 26px rgba(18,80,143,.55); }
#fe h1.title img.zl { height: .98em; margin: 0 .03em 0 -.04em; filter: drop-shadow(0 0 14px rgba(18,80,143,.6)) drop-shadow(0 10px 30px rgba(0,0,0,.95)) saturate(.9) brightness(.92); }
#fe h1.title span { font-weight: 900; transform: scaleY(1.06); display: inline-block;
  background: repeating-linear-gradient(0deg, #d6e2e9 0 3px, #9fb2be 3px 4px); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
#fe h1.title.glitch { transform: translateX(6px) skewX(-4deg); }
#fe h1.title.glitch span { filter: drop-shadow(8px 0 rgba(196,21,43,.7)) drop-shadow(-8px 0 rgba(42,166,214,.8)); }
#fe .sub { margin-top: 22px; font-size: 13px; letter-spacing: .4em; color: #7aa9c0; }
#fe .items { margin-top: 18px; display: grid; gap: 2px; width: 100%; }
#fe .item { position: relative; display: grid; grid-template-columns: 44px 1fr auto; align-items: baseline; padding: 13px 0; cursor: pointer; background: none; border: 0; color: inherit; text-align: left; font: inherit; }
#fe .item::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 1px; background: var(--hair); }
#fe .item .n { font-size: 12px; letter-spacing: .2em; color: var(--dim); }
#fe .item .n::before { content: '['; margin-right: 3px; } #fe .item .n::after { content: ']'; margin-left: 3px; }
#fe .item.sel .l::after { content: '▌'; margin-left: 10px; color: var(--n); animation: cur 1s steps(1) infinite; }
@keyframes cur { 50% { opacity: 0 } }
#fe .item .l { font-size: clamp(18px, 1.9vw, 26px); font-weight: 600; letter-spacing: .3em; color: #4c6676; transition: color .25s, letter-spacing .35s, text-shadow .25s; }
#fe .item .d { font-size: 11px; letter-spacing: .3em; color: var(--dim); opacity: 0; transition: opacity .3s; }
#fe .item::after { content: ''; position: absolute; left: 0; bottom: 0; height: 2px; width: 0; background: var(--n); box-shadow: 0 0 6px var(--n); transition: width .5s cubic-bezier(.2,.8,.2,1); }
#fe .item.sel .l { color: #e4edf2; letter-spacing: .34em; text-shadow: 0 0 10px rgba(42,166,214,.55); }
#fe .item.sel .d, #fe .item.sel .n { opacity: 1; color: #8fc9e4; }
#fe .item.sel::after { width: 100%; }
#fe .item[disabled] { cursor: wait; }
#fe .load { margin-top: 26px; font-size: 11px; letter-spacing: .35em; color: var(--dim); height: 22px; }
#fe .load .ln { margin-top: 8px; width: 240px; height: 1px; background: var(--hair); }
#fe .load .ln i { display: block; height: 100%; width: 0; background: var(--n); box-shadow: 0 0 8px var(--n); transition: width .4s; }

/* ---- picker: two rows of portraits */
#fe .pick { position: absolute; inset: 88px 56px 76px; display: grid; grid-template-rows: 1fr 1fr; gap: 18px; }
#fe .mid { display: flex; flex-direction: column; gap: 8px; height: 100%; min-height: 0; min-width: 0; }
#fe .mid .tiles { flex: 1; min-height: 0; }
#fe .rowctl { display: flex; gap: 10px; }
#fe .row { display: grid; grid-template-columns: 74px 1fr; gap: 18px; align-items: center; min-height: 0; }
#fe .row .who { writing-mode: vertical-rl; transform: rotate(180deg); justify-self: center; font-size: 13px; letter-spacing: .5em; color: #8fc9e4; cursor: default; }
#fe .row .who b { color: var(--n); text-shadow: 0 0 10px var(--n); font-weight: 500; }
#fe .row .who.toggle { cursor: pointer; }
#fe .tiles { display: flex; gap: 14px; height: 100%; min-height: 0; align-items: center; }
#fe .tile { position: relative; flex: 0 1 auto; aspect-ratio: 3 / 4; height: 50%; max-height: 50%; cursor: pointer; overflow: hidden;
  background: radial-gradient(ellipse at 50% 30%, rgba(18,80,143,.22), rgba(1,4,9,.95) 70%); border: 1px solid rgba(80,150,190,.14); transition: border-color .2s, box-shadow .2s, transform .2s, opacity .2s, filter .2s; opacity: .5; filter: saturate(.6) brightness(.8); }
#fe .tile::before, #fe .tile::after { content: ''; position: absolute; width: 18px; height: 18px; border: 2px solid transparent; z-index: 2; transition: border-color .2s; }
#fe .tile::before { top: 6px; left: 6px; border-right: 0; border-bottom: 0; } #fe .tile::after { bottom: 6px; right: 6px; border-left: 0; border-top: 0; }
#fe .tile.sel::before, #fe .tile.sel::after { border-color: var(--n); }
#fe .tile img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
#fe .tile .nm { position: absolute; left: 0; right: 0; bottom: 0; padding: 8px 0 7px; text-align: center; font-size: 11px; letter-spacing: .25em; color: #dff6ff;
  font-family: "Helvetica Neue", "Inter", "Segoe UI", Arial, sans-serif; font-weight: 700;
  background: linear-gradient(0deg, rgba(1,6,14,.9), transparent); }
#fe .tile:hover { opacity: .85; }
#fe .tile.sel { opacity: 1; filter: none; border-color: rgba(42,166,214,.6); box-shadow: 0 0 22px rgba(18,80,143,.6), inset 0 0 40px rgba(18,80,143,.25); transform: translateY(-3px); }
#fe .tile.taken { opacity: .2; cursor: not-allowed; }
#fe .tile .loading { position: absolute; inset: 0; display: grid; place-items: center; font-size: 11px; letter-spacing: .3em; color: var(--dim); }
/* maker badges: CRT-styled, flickering */
#fe .tile .maker { position: absolute; top: 6px; right: 6px; width: 40%; height: auto; aspect-ratio: 1; z-index: 3; display: grid; place-items: center; animation: crt 4.3s steps(1) infinite; }
#fe .tile .maker img, #fe .tile .maker svg { width: 100%; height: 100%; object-fit: contain; filter: drop-shadow(0 0 5px rgba(42,166,214,.75)); }
#fe .tile .maker svg { filter: drop-shadow(0 0 6px rgba(160,90,255,.85)); }
#fe .tile .maker::after { content: ''; position: absolute; inset: 0; background: repeating-linear-gradient(0deg, rgba(0,0,0,.45) 0 1px, transparent 1px 3px); pointer-events: none; }
#fe .tile:nth-child(2) .maker { animation-delay: -1.7s; } #fe .tile:nth-child(3) .maker { animation-delay: -3.1s; }
@keyframes crt { 0%, 36%, 40%, 72%, 100% { opacity: .92; transform: none; } 37% { opacity: .25; transform: translateX(2px); } 38% { opacity: .8; } 73% { opacity: .4; transform: skewX(-8deg); } 74% { opacity: .95; } }
/* team slots: a + is an open place on the team */
#fe .tile.plus { display: grid; place-items: center; border: 2px dashed rgba(42,166,214,.45); background: rgba(6,16,26,.55); }
#fe .tile.plus span { font-size: clamp(36px, 4vw, 64px); color: var(--n); text-shadow: 0 0 14px rgba(42,166,214,.8); font-weight: 300; }
#fe .tile.plus:hover { border-color: var(--n); background: rgba(18,60,100,.35); }
#fe .tile .lead { position: absolute; top: 6px; left: 8px; z-index: 3; font-size: 10px; letter-spacing: .3em; color: #effaff; background: rgba(18,80,143,.75); padding: 2px 6px; }
#fe .dd { position: absolute; z-index: 30; display: none; width: 270px; overflow-y: auto; background: rgba(2,8,14,.96); border: 1px solid rgba(42,166,214,.55); box-shadow: 0 0 30px rgba(18,80,143,.55); padding: 6px 0; }
#fe .dd.on { display: block; }
#fe .dd .gh { font-size: 10px; letter-spacing: .4em; color: var(--dim); padding: 8px 12px 4px; }
#fe .dd .it { display: flex; align-items: center; gap: 10px; padding: 5px 12px; cursor: pointer; font-size: 12px; letter-spacing: .25em; color: #cfe9f6; }
#fe .dd .it img, #fe .dd .it i { width: 30px; height: 40px; object-fit: cover; background: #0a1520; flex: none; }
#fe .dd .it:hover { background: rgba(42,166,214,.18); color: #fff; }
#fe .dd .it.on { color: var(--n); }
#fe .dd .it.rm { color: #ff6b7a; border-top: 1px solid var(--hair); margin-top: 4px; padding-top: 9px; }

/* lore, typed out at the right of each row */
#fe .row { grid-template-columns: 74px auto 1fr !important; }
#fe .lore { align-self: stretch; padding: 14px 18px; border-left: 1px solid var(--hair); overflow: hidden; display: flex; flex-direction: column; justify-content: center; min-width: 0; }
#fe .lore .mk { font-size: 12px; letter-spacing: .32em; color: var(--n); margin-bottom: 10px; text-shadow: 0 0 8px rgba(42,166,214,.5); }
#fe .lore.al .mk { color: #b77bff; text-shadow: 0 0 8px rgba(160,90,255,.6); }
#fe .lore.unk .mk { color: #ff3b4a; text-shadow: 0 0 8px rgba(255,59,74,.6); }
#fe .tile .maker img.logo-deerota { filter: drop-shadow(0 0 6px rgba(255,220,0,.8)); }
#fe .lore.edf .mk { color: #f4f6fa; text-shadow: 0 0 8px rgba(255,255,255,.6); letter-spacing: .12em; }
#fe .lore.dr .mk { color: #ffd800; text-shadow: 0 0 8px rgba(255,216,0,.6); }
#fe .tile .maker img.logo-edf { filter: drop-shadow(0 0 6px rgba(255,255,255,.85)); }
#fe .tile .maker img.logo-void { filter: drop-shadow(0 0 6px rgba(255,40,40,.9)); }
#fe .tile:nth-child(4) .maker { animation-delay: -0.6s; }
#fe .lore p { margin: 0; font-size: clamp(13px, 1.25vw, 18px); line-height: 1.55; color: #d7e3ea; letter-spacing: .03em; max-width: 620px; }
#fe .lore p::after { content: '▌'; color: var(--n); margin-left: 2px; animation: cur 1s steps(1) infinite; }
#fe .arena { position: absolute; left: 56px; bottom: 78px; display: flex; align-items: center; gap: 12px; font-size: 14px; letter-spacing: .3em; color: #e4edf2; z-index: 4; }
#fe .arena .lb { color: var(--n); font-size: 12px; }
#fe .arena b { font-weight: 600; min-width: 15em; text-align: center; text-shadow: 0 0 10px rgba(42,166,214,.45); }
#fe .arena .ar { font: inherit; color: var(--n); background: transparent; border: 1px solid var(--hair); padding: 4px 10px; cursor: pointer; }
#fe .arena .ar:hover { border-color: var(--n); color: #fff; }
#fe .worktab { position: relative; z-index: 4; width: 13.5em; text-align: center; flex: 0 0 auto; font: inherit; font-size: 11px; letter-spacing: .3em; color: #ffd800;
  background: rgba(20,18,4,.6); border: 1px solid rgba(255,216,0,.35); padding: 7px 14px; cursor: pointer; }
#fe .worktab:hover { border-color: #ffd800; color: #fff6b0; }
#fe .worktab.on { background: rgba(255,216,0,.16); border-color: #ffd800; box-shadow: 0 0 14px rgba(255,216,0,.35); }
#fe .worktab small { opacity: .6; letter-spacing: .2em; margin-left: 8px; }
#fe .infect { position: relative; z-index: 4; width: 14.5em; flex: 0 0 auto; display: flex; align-items: center; justify-content: center; gap: 8px; font: inherit; font-size: 11px;
  letter-spacing: .3em; color: #ff3b4a; background: rgba(24,2,4,.65); border: 1px solid rgba(255,40,40,.4); padding: 5px 14px; cursor: pointer; }
#fe .infect img { height: 16px; filter: drop-shadow(0 0 6px rgba(255,30,30,.9)); animation: crt 3.7s steps(1) infinite; }
#fe .infect small { opacity: .6; letter-spacing: .2em; }
#fe .infect:hover { border-color: #ff3b4a; color: #ffd0d4; }
#fe .infect.off { opacity: .3; filter: grayscale(1); cursor: not-allowed; }
#fe .infect.off img { animation: none; }
#fe .infect.on { background: rgba(255,30,40,.18); border-color: #ff3b4a; box-shadow: 0 0 16px rgba(255,30,40,.45); }
/* the infection: the screen tears and its colours go wrong for a moment */
#fe .row.glitch .tiles, #fe .row.glitch .lore { animation: infect .75s steps(1) 1; }
@keyframes infect {
  0% { filter: none; transform: none; }
  8% { filter: hue-rotate(140deg) saturate(3) contrast(1.6); transform: translate(6px, -2px) skewX(-6deg); clip-path: inset(0 0 55% 0); }
  16% { filter: invert(1) hue-rotate(200deg); transform: translate(-9px, 3px); clip-path: inset(30% 0 10% 0); }
  24% { filter: grayscale(1) contrast(3) brightness(1.4); transform: translate(3px, 0) skewX(10deg); clip-path: none; }
  34% { filter: hue-rotate(-90deg) saturate(4); transform: translate(-4px, -4px); clip-path: inset(0 0 0 40%); }
  46% { filter: sepia(1) hue-rotate(300deg) saturate(5); transform: translate(8px, 2px); clip-path: inset(60% 0 0 0); }
  58% { filter: invert(0.85); transform: translate(-2px, 1px) skewX(-3deg); clip-path: none; }
  72% { filter: hue-rotate(320deg) saturate(2.5) contrast(1.3); transform: translate(2px, -1px); }
  86% { filter: brightness(1.8) contrast(2); transform: none; }
  100% { filter: none; transform: none; } }
#fe .lore.void .mk { color: #ff3b4a; text-shadow: 0 0 8px rgba(255,40,40,.7); }
#fe .go { position: absolute; right: 56px; bottom: 34px; font: inherit; font-size: 12px; letter-spacing: .42em; color: #e4edf2; background: rgba(196,21,43,.12); border: 1px solid var(--warn);
  padding: 12px 26px; cursor: pointer; z-index: 5; }
#fe .go:hover { background: rgba(196,21,43,.3); }
@media (max-width: 900px) { #fe .tiles { gap: 10px; } #fe .row { grid-template-columns: 40px 1fr; } }
`;

export class FrontEnd {
  constructor({ audio } = {}) {
    this.audio = audio;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.el = document.createElement('div'); this.el.id = 'fe';
    const frame = (center, right) => `<div class="top mono"><div class="brand"><img src="assets/ui/z_logo_cutout.png" alt="">ZEDD DYNAMICS</div>
      <div>${center}</div><div class="live"><span class="dot"></span>${right}</div></div>`;
    this.el.innerHTML = `
      <div class="scr" id="fe_boot"><canvas class="full"></canvas><div class="skip mono">ANY KEY</div></div>
      <div class="scr" id="fe_menu"><canvas class="full grid"></canvas>
        ${frame('FACILITY 07 · LUNAR DIVISION', '<span id="fe_clock">--:--:--</span>')}
        <div class="titlewrap">
          <div class="eyebrow mono"><i></i>AUTONOMOUS DEFENCE UNITS · SERIES X / S</div>
          <h1 class="title"><img class="zl" src="assets/ui/z_logo_cutout.png" alt="Z"><span>-BOTS</span></h1>
          <div class="tagline">RADICAL ROBOT MACHINES</div>
        </div>
        <canvas class="xeno"></canvas>
        <div class="hero">
          <div class="sub mono">ZEDD DYNAMICS · EST. 2025</div>
          <div class="items">
            <button class="item" data-a="campaign"><span class="n mono">01</span><span class="l">CAMPAIGN</span><span class="d mono">FIELD OPERATIONS</span></button>
            <button class="item" data-a="melee"><span class="n mono">02</span><span class="l">SUPER MELEE</span><span class="d mono">UNIT EVALUATION</span></button>
          </div>
          <div class="load mono" id="fe_load"></div>
        </div>
        <div class="bottom mono"><span>© 2112 ZEDD DYNAMICS · ALL UNITS REMAIN PROPERTY OF THE CORPORATION</span><span>↑ ↓ · ENTER</span></div>
        <canvas class="grain"></canvas><div class="scan"></div><div class="vig"></div>
      </div>
      <div class="scr" id="fe_select"><canvas class="full grid"></canvas>
        ${frame('SUPER MELEE · UNIT EVALUATION', 'LIVE FIRE')}
        <div class="pick">
          <div class="row" id="fe_r1"><div class="who mono toggle" title="click / V: you, or a CPU (CPU vs CPU: watch the match)">YOU · <b>P1</b></div><div class="mid">${infectCtl('S')}<div class="tiles"></div></div><div class="lore"><div class="mk"></div><p></p></div></div>
          <div class="row" id="fe_r2"><div class="who mono toggle" title="click / C: CPU or standing target"></div><div class="mid">${infectCtl('↓')}<div class="tiles"></div></div><div class="lore"><div class="mk"></div><p></p></div></div>
        </div>
        <div class="dd mono" id="fe_dd"></div>
        <button class="go mono">FIGHT ▸</button>
        <div class="bottom mono"><span>CLICK A SLOT — PICK A UNIT · + — ADD A TEAMMATE · INFECT HOST (S / ↓) — THE SELECTED SLOT · V — YOU / CPU · C — CPU / TARGET</span><span>ENTER — FIGHT · ESC — BACK</span></div>
        <canvas class="grain"></canvas><div class="scan"></div><div class="vig"></div>
      </div>`;
    document.body.appendChild(this.el);
    this.$ = (s) => this.el.querySelector(s);
    this.ready = false; this.open = true; this.screen = null;
    this.loaded = new Promise((res) => { this._markLoaded = res; });   // the Z screen holds until this
    // two teams of up to four (null = an open slot, a +); you drive team 1's first unit
    this.cfg = { teams: { 1: ['xeno', 'samur', 'zerot', null], 2: ['xeno', 'samur', 'zerot', null] }, cpu: 'cpu', map: 'longyard' };
    this.el.querySelectorAll('#fe_menu .item').forEach((b) => {
      b.addEventListener('mouseenter', () => this.menuSel(b));
      b.addEventListener('click', () => this.menuGo(b.dataset.a));
    });
    this.$('#fe_select .go').addEventListener('click', () => this.selGo('fight'));
    this.$('#fe_r2 .who').addEventListener('click', () => this.cardAct(2, 'ctrl'));
    this.$('#fe_r1 .who').addEventListener('click', () => this.cardAct(1, 'ctrl'));
    this.el.addEventListener('pointerdown', (e) => { if (this._dd && !e.target.closest('#fe_dd') && !e.target.closest('.tile')) this.closeDD(); });
    for (const slot of [1, 2]) this.$('#fe_r' + slot + ' .infect').addEventListener('click', () => this.infectHost(slot));
    this._sel = { 1: 0, 2: 0 };                          // each team's selected slot (INFECT HOST acts on it)
    addEventListener('keydown', (e) => this.key(e), true);
    this.t0 = performance.now();
    this.loop = this.loop.bind(this); requestAnimationFrame(this.loop);
  }

  blip(f = 660, v = 0.05) { try { this.audio?.unlock?.(); this.audio?.blip?.(f, v); } catch { /* ignore */ } }

  show(id) {
    this.el.querySelectorAll('.scr').forEach((s) => s.classList.toggle('on', s.id === id));
    this.screen = id; this.open = true; this.el.classList.remove('gone'); this.el.style.display = '';
  }
  hide() {
    this.detachXeno();
    this.open = false; this.screen = null; this.el.classList.add('gone');
    setTimeout(() => { if (!this.open) this.el.style.display = 'none'; }, 850);
  }

  // ------------------------------------------------------------------ boot: the Z logo flickers to life on black
  boot() {
    this.show('fe_boot');
    const c = this.$('#fe_boot canvas'), g = c.getContext('2d');
    const logo = new Image(); logo.src = 'assets/ui/z_logo.png';
    // the whole game loads behind this screen: it holds on the steady logo until loading is done
    let fadeAt = Infinity, isLoaded = false;
    this.loaded.then(() => { isLoaded = true; });
    // a fluorescent-tube start: dark, stutters, catches, a couple of drop-outs, steady, then fades
    const level = (t) => {
      if (t < 0.25) return 0;
      if (t < 1.3) { const k = Math.sin(t * 61) * Math.sin(t * 23.7) > 0.35 ? 1 : 0; return k * (0.35 + 0.65 * Math.random()); }
      if (t < 1.42 || (t > 1.85 && t < 1.92)) return 0.08;
      if (t < fadeAt) return t > 2.6 && Math.random() < 0.012 ? 0.55 : 1;      // steady, the odd flicker while waiting
      return Math.max(0, 1 - (t - fadeAt) / 0.5);
    };
    return new Promise((resolve) => {
      let t0 = performance.now();
      let done = false;
      const finish = () => {
        if (done) return; done = true; removeEventListener('keydown', skip, true); removeEventListener('pointerdown', skip, true);
        resolve();
      };
      // a key/click skips the start-up flicker, but never past loading
      let skipped = false;
      const skip = (e) => { e.stopPropagation?.(); skipped = true; };
      addEventListener('keydown', skip, true); addEventListener('pointerdown', skip, true);
      let noise = null;
      const frame = () => {
        if (done) return;
        let t = (performance.now() - t0) / 1000;
        if (skipped && t < 2.0) { t0 = performance.now() - 2000; t = 2.0; }
        if (isLoaded && fadeAt === Infinity && t >= 2.6) fadeAt = t;
        if (t > fadeAt + 0.5) { finish(); return; }
        const W = c.clientWidth, H = c.clientHeight;
        if (c.width !== W || c.height !== H) { c.width = W; c.height = H; noise = null; }
        g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
        const L = level(t);
        if (logo.complete && logo.naturalWidth && L > 0) {
          const lw = Math.min(W * 0.62, H * 0.9 * logo.naturalWidth / logo.naturalHeight), lh = lw * logo.naturalHeight / logo.naturalWidth;
          const x = (W - lw) / 2, y = (H - lh) / 2;
          const shake = t < 1.45 ? (Math.random() - 0.5) * 6 : 0;
          // chromatic split while unstable
          if (t < 1.9) {
            g.globalCompositeOperation = 'lighter';
            g.globalAlpha = L * 0.5; g.drawImage(logo, x - 4 + shake, y, lw, lh);
            g.globalAlpha = L * 0.5; g.drawImage(logo, x + 4 + shake, y, lw, lh);
            g.globalCompositeOperation = 'source-over';
          }
          g.globalAlpha = L; g.drawImage(logo, x + shake, y, lw, lh); g.globalAlpha = 1;
          // horizontal tears
          if (t < 1.7 && Math.random() < 0.4) {
            for (let k = 0; k < 2; k++) { const ty = y + Math.random() * lh, th = 3 + Math.random() * 14; g.drawImage(c, 0, ty, W, th, (Math.random() - 0.5) * 50, ty, W, th); }
          }
        }
        // faint static, strongest while the signal is unstable
        const sA = t < 1.5 ? 0.16 : t < 2.6 ? 0.04 : 0.02;
        if (!noise) noise = g.createImageData(Math.ceil(W / 3), Math.ceil(H / 3));
        const d = noise.data; for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 255; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255 * sA; }
        const tmp = this._tmp || (this._tmp = document.createElement('canvas')); tmp.width = noise.width; tmp.height = noise.height;
        tmp.getContext('2d').putImageData(noise, 0, 0);
        g.imageSmoothingEnabled = false; g.drawImage(tmp, 0, 0, W, H);
        // scanlines + a slow rolling band
        g.fillStyle = 'rgba(0,0,0,0.35)'; for (let yy = 0; yy < H; yy += 3) g.fillRect(0, yy, W, 1);
        // loading line under the logo (after the start-up flicker, until it fades)
        if (t > 2.6 && fadeAt === Infinity) {
          const fill = document.getElementById('loadFill'), txt = document.getElementById('loadTxt');
          const p = Math.max(0, Math.min(1, parseFloat(fill?.style.width) / 100 || 0));
          const lw = Math.min(360, W * 0.5), lx = (W - lw) / 2, ly = H * 0.86;
          g.fillStyle = 'rgba(89,216,255,0.14)'; g.fillRect(lx, ly, lw, 2);
          g.fillStyle = 'rgba(89,216,255,0.85)'; g.fillRect(lx, ly, lw * p, 2);
          g.font = '13px Tektur, monospace'; g.textAlign = 'center'; g.fillStyle = 'rgba(200,230,240,0.6)';
          g.fillText(((txt?.textContent) || 'LOADING').toUpperCase(), W / 2, ly + 24); g.textAlign = 'left';
        }
        const by = ((t * 140) % (H + 200)) - 200; g.fillStyle = 'rgba(255,255,255,0.025)'; g.fillRect(0, by, W, 120);
        if (L > 0.5 && t < 1.4 && Math.random() < 0.25) this.blip(90 + Math.random() * 60, 0.02);
        requestAnimationFrame(frame);
      };
      frame();
    });
  }


  // ------------------------------------------------------------------ title
  showMenu() {
    this.show('fe_menu');
    this.attachXeno();
    this.menuSel(this.$('#fe_menu .item'), true);
    this.setReady(this.ready);
  }
  menuSel(b, quiet) {
    if (b.classList.contains('sel')) return;
    this.el.querySelectorAll('#fe_menu .item').forEach((x) => x.classList.toggle('sel', x === b));
    if (!quiet) this.blip(520, 0.035);
  }
  menuGo(a) {
    if (!this.ready) { this.blip(160, 0.05); return; }
    this.blip(880, 0.05);
    if (a === 'campaign') { this.hide(); this.onCampaign?.(); }
    else if (a === 'melee') this.showSelect();
  }
  setReady(r) {
    this.ready = r;
    if (r) this._markLoaded?.();
    this.el.querySelectorAll('#fe_menu .item').forEach((b) => { b.disabled = !r; });
  }
  progress() {
    const el = this.$('#fe_load');
    if (this.ready) { el.textContent = ''; return; }
    const fill = document.getElementById('loadFill'), txt = document.getElementById('loadTxt');
    el.innerHTML = `${(txt ? txt.textContent : 'INITIALISING').toUpperCase()}<div class="ln"><i style="width:${fill ? fill.style.width : '0%'}"></i></div>`;
  }

  // ------------------------------------------------------------------ picker: your row and the CPU's row
  showSelect() {
    this.detachXeno();
    this.show('fe_select');
    this.makePortraits();
    this.drawRows();
    this.drawArena();
  }
  drawRows() {
    const logo = (f) => (f.maker === 'zedd' ? '<img src="assets/ui/z_logo_cutout.png" alt="Z">' : f.maker === 'void' ? '<img class="logo-void" src="assets/ui/void_logo.png" alt="Void">' : f.maker === 'deerota' ? '<img class="logo-deerota" src="assets/ui/deerota_emblem.png" alt="Deerota">' : f.maker === 'edf' ? '<img class="logo-edf" src="assets/ui/edf_insignia.png" alt="EDF">' : ANTILUNAR_SVG);
    for (const slot of [1, 2]) {
      const row = this.$('#fe_r' + slot), tiles = row.querySelector('.tiles'), team = this.cfg.teams[slot];
      if (slot === 2) row.querySelector('.who').innerHTML = `${this.cfg.cpu === 'cpu' ? 'CPU' : 'TARGET'} · <b>TEAM 2</b>`;
      if (slot === 1) row.querySelector('.who').innerHTML = `${this.cfg.watch ? 'CPU' : 'YOU'} · <b>TEAM 1</b>`;
      tiles.innerHTML = team.map((id, i) => {
        if (!id) return `<div class="tile plus" data-i="${i}"><span>+</span></div>`;
        const f = ALL_UNITS().find((x) => x.id === id), img = this.portraitURL?.[id];
        const lead = i === team.findIndex(Boolean) ? (slot === 1 && !this.cfg.watch ? 'YOU' : 'LEAD') : '';
        return `<div class="tile${this._sel?.[slot] === i ? ' sel' : ''}" data-i="${i}">
          ${img ? `<img src="${img}" alt="">` : '<div class="loading mono">RENDERING</div>'}
          ${lead ? `<div class="lead mono">${lead}</div>` : ''}
          <div class="maker">${logo(f)}</div><div class="nm">${f.name}</div></div>`;
      }).join('');
      tiles.querySelectorAll('.tile').forEach((t) => t.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!t.classList.contains('plus')) {                // a unit: select it, and type its bio out (again, from the top)
          const i = +t.dataset.i; this._sel[slot] = i;
          tiles.querySelectorAll('.tile').forEach((o) => o.classList.toggle('sel', o === t));
          (this._loreId ||= {})[slot] = team[i]; this.typeLore(slot, team[i], true);
        }
        this.openDD(slot, +t.dataset.i, t);
      }));
      // INFECT HOST: lit when the selected unit has a VOID form (or is one: then it restores)
      const ib = row.querySelector('.infect'), cur = team[this._sel[slot]], inf = this.isInfected(cur);
      ib.classList.toggle('off', !cur || !(INFECTED[cur] || inf)); ib.classList.toggle('on', inf);
      ib.querySelector('span').textContent = inf ? 'RESTORE HOST' : 'INFECT HOST';
      const show = this._loreId?.[slot] || team.find(Boolean);
      if (show) this.typeLore(slot, show);
    }
  }
  /** the unit dropdown, under the slot you clicked: every unit there is, and REMOVE for a filled slot */
  openDD(slot, i, el) {
    const dd = this.$('#fe_dd'), team = this.cfg.teams[slot], cur = team[i];
    if (this._dd?.slot === slot && this._dd?.i === i) { this.closeDD(); return; }
    this._dd = { slot, i };
    const groups = [['SUPERHEROES', FIGHTERS], ['WORK BOTS', WORKBOTS]];
    const hostOf = (id) => Object.values(INFECTED).find((x) => x.id === id)?.host || id;
    dd.innerHTML = groups.map(([h, list]) => `<div class="gh">${h}</div>` + list.map((f) => `<div class="it${f.id === hostOf(cur) ? ' on' : ''}" data-id="${f.id}">${this.portraitURL?.[f.id] ? `<img src="${this.portraitURL[f.id]}" alt="">` : '<i></i>'}<span>${f.name}</span></div>`).join('')).join('')
      + (cur && team.filter(Boolean).length > 1 ? '<div class="it rm" data-id="">✕ REMOVE</div>' : '');
    dd.querySelectorAll('.it').forEach((it) => it.addEventListener('click', (e) => { e.stopPropagation(); this.setSlot(slot, i, it.dataset.id || null); }));
    // under the slot, kept on screen
    const r = el.getBoundingClientRect(), host = this.$('#fe_select').getBoundingClientRect();
    dd.classList.add('on');
    const h = Math.min(dd.scrollHeight, host.height * 0.6);
    let top = r.bottom - host.top + 6; if (top + h > host.height - 20) top = Math.max(20, r.top - host.top - h - 6);
    dd.style.left = Math.min(r.left - host.left, host.width - 280) + 'px'; dd.style.top = top + 'px'; dd.style.maxHeight = h + 'px';
    this.blip(720, 0.03);
    this.drawRows();
  }
  closeDD() { this._dd = null; this.$('#fe_dd').classList.remove('on'); this.drawRows(); }
  /** fill (or empty) a team slot */
  setSlot(slot, i, id) {
    const team = this.cfg.teams[slot];
    team[i] = id;
    if (id) { (this._loreId ||= {})[slot] = id; this._sel[slot] = i; this.blip(600, 0.035); } else { this.blip(330, 0.035); if (this._loreId?.[slot] && !team.includes(this._loreId[slot])) this._loreId[slot] = null; }
    if (!id && this._sel[slot] === i) this._sel[slot] = Math.max(0, team.findIndex(Boolean));
    this._dd = null; this.$('#fe_dd').classList.remove('on');
    this.drawRows();
  }
  isInfected(id) { return Object.values(INFECTED).some((x) => x.id === id); }
  /** INFECT HOST (per team): the team's selected unit gets VOID subroutines (Xeno -> Mentor, Krobarr -> Paragon,
   *  Dicer -> Attaxor...), or is restored. That row glitches; nothing else changes. */
  infectHost(slot) {
    const team = this.cfg.teams[slot], i = this._sel[slot], id = team[i];
    const host = Object.values(INFECTED).find((x) => x.id === id);
    if (!id || !(INFECTED[id] || host)) { this.blip(160, 0.05); return; }
    const infecting = !host;
    team[i] = infecting ? INFECTED[id].id : host.host;
    (this._loreId ||= {})[slot] = team[i];
    const row = this.$('#fe_r' + slot); row.classList.remove('glitch'); void row.offsetWidth; row.classList.add('glitch');
    clearTimeout(this['_glT' + slot]); this['_glT' + slot] = setTimeout(() => row.classList.remove('glitch'), 800);
    if (infecting) for (let k = 0; k < 7; k++) setTimeout(() => this.blip(120 + Math.random() * 1800, 0.05), k * 70);
    else this.blip(880, 0.05);
    this.drawRows();
  }

  /** Super Melee has one arena, Longest Yard: no picker */
  drawArena() { this.cfg.map = 'longyard'; }

  /** type the selected fighter's lore out at the right of its row */
  typeLore(slot, id, again = false) {
    this._lore ||= {};
    const L = this._lore[slot] ||= { id: null, timer: 0 };
    if (L.id === id && !again) return;
    L.id = id; clearInterval(L.timer);
    const f = [...FIGHTERS, ...WORKBOTS, ...Object.values(INFECTED)].find((x) => x.id === id), box = this.$('#fe_r' + slot + ' .lore');
    box.querySelector('.mk').textContent = MAKERS[f.maker];
    box.classList.toggle('al', f.maker === 'antilunar');
    box.classList.toggle('void', f.maker === 'void');
    box.classList.toggle('dr', f.maker === 'deerota');
    box.classList.toggle('edf', f.maker === 'edf');
    const p = box.querySelector('p'); p.textContent = '';
    let i = 0;
    L.timer = setInterval(() => {
      i = Math.min(f.lore.length, i + 2);
      p.textContent = f.lore.slice(0, i);
      if (i % 6 === 0) this.blip(1800 + Math.random() * 400, 0.008);
      if (i >= f.lore.length) clearInterval(L.timer);
    }, 14);
  }
  cardAct(slot, c) {
    if (c === 'ctrl' && slot === 1) { this.cfg.watch = !this.cfg.watch; if (this.cfg.watch) this.cfg.cpu = 'cpu'; this.blip(this.cfg.watch ? 900 : 600, 0.04); this.drawRows(); return; }   // team 1: you, or CPU (watch)
    if (c === 'ctrl') { this.cfg.cpu = this.cfg.cpu === 'cpu' ? 'dummy' : 'cpu'; if (this.cfg.cpu === 'dummy') this.cfg.watch = false; this.blip(700, 0.04); this.drawRows(); }
  }
  selGo(s) {
    if (s === 'back') { this.blip(330, 0.04); this.showMenu(); }
    else if (s === 'fight') {
      const t1 = this.cfg.teams[1].filter(Boolean), t2 = this.cfg.teams[2].filter(Boolean);
      if (!t1.length || !t2.length) { this.blip(160, 0.06); return; }
      this.closeDD(); this.blip(990, 0.06); this.hide();
      this.onFight?.({ cpu: this.cfg.cpu, watch: this.cfg.watch, map: this.cfg.map, teams: { 1: t1, 2: t2 }, p1: t1[0], p2: t2[0] });
    }
  }

  /** render each fighter's real model once into a portrait (head and shoulders, cold blue rim light) */
  /** portraits from earlier boots (IndexedDB): the picker shows them at once and they aren't rendered again.
   *  Bump PORTRAIT_VER when a model's look changes. */
  async loadPortraitCache() {
    try {
      const all = await portraitDB('readonly', (st) => st.getAll());
      this.portraitURL ||= {};
      for (const e of all || []) if (e.key.startsWith(PORTRAIT_KEY)) this.portraitURL[e.key.slice(PORTRAIT_KEY.length)] = e.url;
    } catch { /* no storage: render them as usual */ }
  }
  makePortraits() {
    if (!this.portraits) return;
    let models; try { models = this.portraits(); } catch { return; }
    const todo = [...FIGHTERS, ...WORKBOTS, ...Object.values(INFECTED)].filter((f) => models[f.id] && !this.portraitURL?.[f.id]);
    if (!todo.length) return;                             // (a later call renders the units that arrived since)
    const W = 360, H = 480;
    const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    r.setSize(W, H); r.setPixelRatio(1); r.toneMapping = THREE.ACESFilmicToneMapping; r.outputColorSpace = THREE.SRGBColorSpace;
    const urls = this.portraitURL || {};
    for (const f of todo) {
      const src = models[f.id]; if (!src) continue;
      const sc = new THREE.Scene();
      sc.add(new THREE.HemisphereLight(0x9fd8ff, 0x02060c, 0.7));
      const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(1.5, 2.5, 3); sc.add(key);
      const rimL = new THREE.DirectionalLight(0x3fd4ff, 5); rimL.position.set(-3, 2, -2.5); sc.add(rimL);
      const rimR = new THREE.DirectionalLight(0x1a6cff, 4); rimR.position.set(3, 1.2, -2.5); sc.add(rimR);
      const m = src.clone(true);
      m.position.set(0, 0, 0); m.rotation.set(0, 0.32, 0); m.scale.copy(src.scale); m.visible = true;
      m.traverse((o) => { o.visible = o.visible !== false; if (o.isMesh && o.material?.name === 'krobarr_lens_face') o.visible = true; });
      sc.add(m);
      m.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(m), h = box.max.y - box.min.y, cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
      const cam = new THREE.PerspectiveCamera(26, W / H, 0.05, 50);
      // framing: upper body by default; a fighter can ask for its own (src.userData.portrait: ty / dist / side as fractions of its height)
      const F = src.userData?.portrait || {};
      let ty = box.min.y + h * (F.ty ?? 0.7), lx = cx, lz = cz;
      if (F.at) [lx, ty, lz] = F.at;                                 // or a point to look at (a head)
      cam.position.set(lx + h * (F.side ?? 0.08), ty + h * 0.06 * (F.dist ?? 1.25) / 1.25, lz + h * (F.dist ?? 1.25));
      cam.lookAt(lx, ty, lz);
      r.render(sc, cam);
      urls[f.id] = r.domElement.toDataURL('image/png');
      sc.remove(m);
    }
    r.dispose(); r.forceContextLoss?.();
    this.portraitURL = urls;
    if (this.screen === 'fe_select') this.drawRows();     // (new portraits show at once)
    portraitDB('readwrite', (st) => { for (const f of todo) if (urls[f.id]) st.put({ key: PORTRAIT_KEY + f.id, url: urls[f.id] }); }).catch(() => {});
  }

  // ------------------------------------------------------------------ Xeno in the foreground
  // fe.showcase = { robot, scene } (the game's Xeno and the scene he lives in). While the title is up he is
  // moved into our own little scene (same world position, so the game keeps animating him as usual),
  // turned to face you, and given things to do; he goes back exactly as he was when you leave the title.
  attachXeno() {
    const sh = this.showcase; if (!sh?.robot?.root || this.xeno) return;
    const r = sh.robot, c = this.$('#fe_menu canvas.xeno');
    if (!this.xr) {
      this.xr = new THREE.WebGLRenderer({ canvas: c, alpha: true, antialias: true });
      this.xr.toneMapping = THREE.ACESFilmicToneMapping; this.xr.outputColorSpace = THREE.SRGBColorSpace; this.xr.setPixelRatio(Math.min(devicePixelRatio, 2));
      this.xs = new THREE.Scene();
      this.xs.add(new THREE.HemisphereLight(0xa8dcff, 0x020812, 0.9));
      const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(2, 4, 4); this.xs.add(key); this.xs.add(key.target); this.xkey = key;
      const rimA = new THREE.DirectionalLight(0x3fd4ff, 6); this.xs.add(rimA); this.xs.add(rimA.target); this.xrimA = rimA;
      const rimB = new THREE.DirectionalLight(0x1a6cff, 4); this.xs.add(rimB); this.xs.add(rimB.target); this.xrimB = rimB;
      this.xcam = new THREE.PerspectiveCamera(28, 1, 0.05, 100);
    }
    this.xeno = { r, parent: r.root.parent, facing: r.facing, facingTarget: r.facingTarget, look: r.lookAtPoint, glance: r.glanceTimer, yaw: r.facing };
    this.xs.add(r.root);
    this.xT = 2;
  }
  detachXeno() {
    const x = this.xeno; if (!x) return;
    const r = x.r;
    (x.parent || this.showcase.scene).add(r.root);
    r.facing = x.facing; r.facingTarget = x.facingTarget; r.lookAtPoint = x.look; r.glanceTimer = x.glance;
    try { r.play('idle'); } catch { /* ignore */ }
    this.xeno = null;
    const c = this.$('#fe_menu canvas.xeno'); this.xr?.clear();
  }
  drawXeno(dt) {
    const x = this.xeno; if (!x) return;
    const r = x.r, c = this.xr.domElement, W = c.clientWidth | 0, H = c.clientHeight | 0;
    if (r.root.parent !== this.xs) { x.parent = r.root.parent || x.parent; this.xs.add(r.root); }
    if (!W || !H) return;
    if (this._xw !== W || this._xh !== H) { this._xw = W; this._xh = H; this.xr.setSize(W, H, false); this.xcam.aspect = W / H; this.xcam.updateProjectionMatrix(); }
    // where he goes: centred under the "O" of -BOTS, head just below it, feet above the bottom rule
    if (!this._oT || performance.now() - this._oT > 400) {
      this._oT = performance.now();
      const sp = this.$('#fe_menu h1.title span'), node = sp?.firstChild, i = node ? node.textContent.indexOf('O') : -1;
      if (i >= 0) {
        const rg = document.createRange(); rg.setStart(node, i); rg.setEnd(node, i + 1);
        const o = rg.getBoundingClientRect(), cr = c.getBoundingClientRect();
        const top = o.bottom - cr.top + H * 0.035, bottom = H - 96;
        this._place = { cx: o.left + o.width / 2 - cr.left, top, px: Math.max(H * 0.18, bottom - top) };
      }
    }
    const pl = this._place || { cx: W * 0.62, top: H * 0.45, px: H * 0.4 };
    const h = r.char.height || 1.85, p = r.pos;
    const f = new THREE.Vector3(Math.sin(x.yaw), 0, Math.cos(x.yaw));
    const cam = this.xcam, fov = THREE.MathUtils.degToRad(cam.fov);
    // distance that makes him pl.px pixels tall, then shift the view so his centre lands where we want it
    const D = (h * 1.08) * H / (2 * pl.px * Math.tan(fov / 2));
    const mid = p.clone().add(new THREE.Vector3(0, h * 0.5, 0));
    cam.position.copy(mid).addScaledVector(f, D).add(new THREE.Vector3(0, h * 0.08, 0));
    cam.lookAt(mid);
    const cy = pl.top + pl.px / 2;
    cam.setViewOffset(W, H, W / 2 - pl.cx, H / 2 - cy, W, H);
    const right = new THREE.Vector3(f.z, 0, -f.x);
    const to = cam.position.clone().sub(p);
    r.facing = r.facingTarget = Math.atan2(to.x, to.z);
    r.lookAtPoint = cam.position.clone();
    // his routine: a move every few seconds
    this.xT -= dt;
    if (this.xT <= 0) {
      const moves = ['scan', 'nod', 'arms', 'power', 'look', 'idle', 'shake'];
      try { r.play(moves[(Math.random() * moves.length) | 0]); } catch { /* ignore */ }
      this.xT = 3.5 + Math.random() * 3;
    }
    // lights follow him
    this.xkey.position.copy(cam.position).add(new THREE.Vector3(h, h * 1.5, 0)); this.xkey.target.position.copy(p);
    this.xrimA.position.copy(p).addScaledVector(f, -h * 2).addScaledVector(right, -h * 1.5).add(new THREE.Vector3(0, h, 0)); this.xrimA.target.position.copy(p);
    this.xrimB.position.copy(p).addScaledVector(f, -h * 2).addScaledVector(right, h * 1.5).add(new THREE.Vector3(0, h * 0.5, 0)); this.xrimB.target.position.copy(p);
    this.xr.render(this.xs, cam);
  }

  // ------------------------------------------------------------------ keys
  key(e) {
    if (!this.open || this.screen === 'fe_boot') return;
    const k = e.code;
    if (this.screen === 'fe_menu') {
      const bs = [...this.el.querySelectorAll('#fe_menu .item')];
      const i = bs.findIndex((b) => b.classList.contains('sel'));
      if (k === 'ArrowDown' || k === 'KeyS') this.menuSel(bs[(i + 1) % bs.length]);
      else if (k === 'ArrowUp' || k === 'KeyW') this.menuSel(bs[(i + bs.length - 1) % bs.length]);
      else if (k === 'Enter' || k === 'Space') this.menuGo(bs[Math.max(0, i)].dataset.a);
      else return;
    } else if (this.screen === 'fe_select') {
      if (k === 'Escape' && this._dd) this.closeDD();
      else if (k === 'KeyC' || k === 'Tab') this.cardAct(2, 'ctrl');
      else if (k === 'KeyV') this.cardAct(1, 'ctrl');
      else if (k === 'KeyS' && !e.repeat) this.infectHost(1);
      else if (k === 'ArrowDown' && !e.repeat) this.infectHost(2);
      else if (k === 'Enter' || k === 'Space') this.selGo('fight');
      else if (k === 'Escape' || k === 'Backspace') this.selGo('back');
      else return;
    }
    e.preventDefault(); e.stopPropagation();
  }

  // ------------------------------------------------------------------ animation: the grid, the clock, a rare title glitch
  loop(now) {
    requestAnimationFrame(this.loop);
    if (!this.open || this.screen === 'fe_boot') return;
    const t = (now - this.t0) / 1000;
    const scr = this.$('#' + this.screen);
    const gc = scr.querySelector('canvas.grid');
    if (gc) this.drawCity(gc, t);
    const gn = scr.querySelector('canvas.grain');
    if (gn && (!this._gT || now - this._gT > 60)) { this._gT = now; this.grain(gn); }
    if (this.screen !== 'fe_menu') return;
    if (!this.xeno && this.showcase) this.attachXeno();
    this.drawXeno(Math.min(0.05, (now - (this._xlast || now)) / 1000)); this._xlast = now;
    this.progress();
    const ck = this.$('#fe_clock'); if (ck) ck.textContent = new Date().toTimeString().slice(0, 8);
    const h = this.$('#fe_menu h1.title');
    if (h && Math.random() < 0.012) { h.classList.add('glitch'); setTimeout(() => h.classList.remove('glitch'), 40 + Math.random() * 110); }
  }

  grain(c) {
    const w = 240, hh = 150;
    if (c.width !== w) { c.width = w; c.height = hh; }
    const g = c.getContext('2d'), im = this._gi || (this._gi = g.createImageData(w, hh));
    for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    g.putImageData(im, 0, 0);
  }

  // ------------------------------------------------------------------ the night city
  /** static layers, painted once per size: sky, the far skyline, the bridge, the water, the radio towers */
  buildCity(W, H) {
    const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const hz = H * 0.66;                                   // waterline
    // -- sky
    const sky = mk(), g = sky.getContext('2d');
    let gr = g.createLinearGradient(0, 0, 0, hz);
    gr.addColorStop(0, '#000104'); gr.addColorStop(0.55, '#01060f'); gr.addColorStop(0.9, '#041628'); gr.addColorStop(1, '#082742');
    g.fillStyle = gr; g.fillRect(0, 0, W, hz);
    for (let i = 0; i < 140; i++) { g.fillStyle = `rgba(180,220,255,${rnd() * 0.35})`; g.fillRect(rnd() * W, rnd() * hz * 0.6, 1, 1); }
    // -- skyline: two depths of buildings, lit windows, a few colossal ominous towers
    const city = mk(), c2 = city.getContext('2d');
    const lights = [];                                     // aviation beacons (blink at runtime)
    const layer = (n, base, hMin, hMax, col, win, colossal) => {
      let x = -20;
      while (x < W + 20) {
        const w = 18 + rnd() * (base > 0.5 ? 46 : 70);
        let h = hMin + rnd() * (hMax - hMin);
        const big = colossal && rnd() < 0.08; if (big) h *= 1.9;
        const top = hz - h;
        c2.fillStyle = col; c2.fillRect(x, top, w, h + 2);
        // stepped crowns / spires
        if (rnd() < 0.45) { const sw = w * (0.3 + rnd() * 0.4), sh = h * (0.08 + rnd() * 0.16); c2.fillRect(x + (w - sw) / 2, top - sh, sw, sh); if (rnd() < 0.6) { c2.fillRect(x + w / 2 - 1, top - sh - h * 0.12, 2, h * 0.12); lights.push([x + w / 2, top - sh - h * 0.12, rnd() * 6, big ? 2.6 : 1.6]); } }
        // windows
        for (let wy = top + 6; wy < hz - 4; wy += 5) for (let wx = x + 3; wx < x + w - 3; wx += 4) {
          if (rnd() < win * 0.6) { const a = 0.1 + rnd() * 0.45, q = rnd(); c2.fillStyle = q < 0.8 ? `rgba(70,160,210,${a})` : q < 0.93 ? `rgba(200,215,225,${a})` : `rgba(200,40,55,${a})`; c2.fillRect(wx, wy, 2, 2); }
        }
        if (big) { c2.fillStyle = 'rgba(63,212,255,.5)'; c2.fillRect(x + 2, top, 1, h); c2.fillRect(x + w - 3, top, 1, h); }
        x += w + rnd() * 6;
      }
    };
    layer(0, 0.3, H * 0.08, H * 0.22, '#03111f', 0.18, false);
    layer(1, 0.6, H * 0.12, H * 0.34, '#020a14', 0.26, true);
    // haze over the skyline (light pollution)
    gr = c2.createLinearGradient(0, hz - H * 0.35, 0, hz); gr.addColorStop(0, 'rgba(20,70,120,0)'); gr.addColorStop(1, 'rgba(30,90,150,.2)');
    c2.fillStyle = gr; c2.fillRect(0, hz - H * 0.35, W, H * 0.35);
    // -- water
    const water = mk(), w2 = water.getContext('2d');
    gr = w2.createLinearGradient(0, hz, 0, H); gr.addColorStop(0, '#031427'); gr.addColorStop(1, '#00040a');
    w2.fillStyle = gr; w2.fillRect(0, hz, W, H - hz);
    // reflections: smeared copy of the skyline, flipped
    w2.save(); w2.globalAlpha = 0.22; w2.translate(0, hz * 2); w2.scale(1, -1); w2.filter = 'blur(3px)'; w2.drawImage(city, 0, 0); w2.restore();
    // -- the bridge: two pylons, glowing main cables, deck lights
    const bridge = mk(), b2 = bridge.getContext('2d');
    const deckY = hz - H * 0.045, p1 = W * 0.3, p2 = W * 0.78, pylH = H * 0.2;
    b2.strokeStyle = 'rgba(8,20,34,1)'; b2.fillStyle = '#020912';
    for (const px of [p1, p2]) { b2.fillRect(px - 5, deckY - pylH, 10, pylH + H * 0.06); b2.fillRect(px - 14, deckY - pylH * 0.82, 28, 4); }
    b2.fillRect(0, deckY, W, 6);                                         // deck
    const cable = (x0, y0, x1, y1, sag) => { b2.beginPath(); b2.moveTo(x0, y0); b2.quadraticCurveTo((x0 + x1) / 2, Math.max(y0, y1) + sag, x1, y1); b2.stroke(); };
    b2.lineWidth = 2; b2.strokeStyle = 'rgba(42,166,214,.55)'; b2.shadowColor = '#1d6fa0'; b2.shadowBlur = 8;
    cable(-W * 0.1, deckY - 4, p1, deckY - pylH, H * 0.02);
    cable(p1, deckY - pylH, p2, deckY - pylH, pylH * 1.45);
    cable(p2, deckY - pylH, W * 1.1, deckY - 4, H * 0.02);
    // hangers
    b2.lineWidth = 1; b2.shadowBlur = 4; b2.strokeStyle = 'rgba(63,212,255,.28)';
    for (let x = p1 + 12; x < p2; x += 12) {
      const u = (x - p1) / (p2 - p1), y = (deckY - pylH) * (1 - u) ** 2 + 2 * u * (1 - u) * (deckY - pylH + pylH * 1.45) + u * u * (deckY - pylH);
      b2.beginPath(); b2.moveTo(x, y); b2.lineTo(x, deckY); b2.stroke();
    }
    b2.shadowBlur = 8;
    for (let x = 0; x < W; x += 16) { b2.fillStyle = 'rgba(150,230,255,.85)'; b2.fillRect(x, deckY - 2, 2, 2); }
    for (const px of [p1, p2]) lights.push([px, deckY - pylH - 4, rnd() * 6, 2.2]);
    // -- radio towers (foreground lattice), left and right
    const towers = mk(), t2 = towers.getContext('2d');
    const towerTips = [];
    const lattice = (x, base, h, wBase) => {
      t2.strokeStyle = '#01050b'; t2.fillStyle = '#01050b'; t2.lineWidth = 3;
      const top = base - h, wt = wBase * 0.12;
      const L = (y) => x - (wBase - (wBase - wt) * ((base - y) / h)) / 2, R = (y) => x + (wBase - (wBase - wt) * ((base - y) / h)) / 2;
      t2.beginPath(); t2.moveTo(L(base), base); t2.lineTo(L(top), top); t2.moveTo(R(base), base); t2.lineTo(R(top), top); t2.stroke();
      t2.lineWidth = 1.4;
      for (let y = base; y > top; y -= h / 22) { const y2 = y - h / 22; t2.beginPath(); t2.moveTo(L(y), y); t2.lineTo(R(y2), y2); t2.moveTo(R(y), y); t2.lineTo(L(y2), y2); t2.moveTo(L(y), y); t2.lineTo(R(y), y); t2.stroke(); }
      t2.lineWidth = 3; t2.beginPath(); t2.moveTo(x, top); t2.lineTo(x, top - h * 0.16); t2.stroke();
      // dish + antennas
      t2.beginPath(); t2.ellipse(x + wBase * 0.18, top + h * 0.22, wBase * 0.16, wBase * 0.22, -0.4, 0, Math.PI * 2); t2.fill();
      for (let k = 0; k < 4; k++) lights.push([x, top + (h / 4) * k, rnd() * 6, k === 0 ? 3 : 2]);
      towerTips.push([x, top - h * 0.16]);
    };
    lattice(W * 0.07, H + 10, H * 0.82, W * 0.07);
    lattice(W * 0.93, H + 10, H * 0.7, W * 0.06);
    lattice(W * 0.6, hz + H * 0.02, H * 0.36, W * 0.025);
    this.city = { W, H, hz, sky, city, water, bridge, towers, lights, towerTips, deckY, p1, p2, flyers: [], beams: [0.2, 0.55, 0.85].map((x, i) => ({ x: W * x, a: i * 2 })) };
  }

  drawCity(c, t) {
    const W = c.clientWidth | 0, H = c.clientHeight | 0;
    if (!W || !H) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    if (!this.city || this.city.W !== W || this.city.H !== H) this.buildCity(W, H);
    const C = this.city, g = c.getContext('2d'), hz = C.hz;
    const dt = Math.min(0.05, t - (this._ct ?? t)); this._ct = t;
    g.drawImage(C.sky, 0, 0);
    // searchlights sweeping the clouds
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const b of C.beams) {
      const a = Math.sin(t * 0.18 + b.a) * 0.5;
      const gr = g.createLinearGradient(b.x, hz, b.x + Math.sin(a) * H, hz - H);
      gr.addColorStop(0, 'rgba(120,170,210,.09)'); gr.addColorStop(1, 'rgba(120,170,210,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(b.x - 4, hz - H * 0.15); g.lineTo(b.x + Math.sin(a - 0.05) * H * 1.2, hz - H * 1.2); g.lineTo(b.x + Math.sin(a + 0.05) * H * 1.2, hz - H * 1.2); g.lineTo(b.x + 4, hz - H * 0.15); g.fill();
    }
    g.restore();
    // far flyers (behind the skyline's tops)
    this.flyers(g, C, t, dt, 0);
    g.drawImage(C.city, 0, 0);
    g.drawImage(C.water, 0, 0);
    // water shimmer
    g.save(); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 40; i++) { const x = (i * 137.7 + t * 9) % W, y = hz + 4 + ((i * 53) % ((C.H - hz) * 0.8)); g.fillStyle = `rgba(63,212,255,${0.05 + 0.05 * Math.sin(t * 2 + i)})`; g.fillRect(x, y, 14 + (i % 5) * 6, 1); }
    g.restore();
    g.drawImage(C.bridge, 0, 0);
    // traffic streaming across the bridge (white one way, red the other)
    g.save(); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 22; i++) {
      const dir = i % 2 ? 1 : -1, sp = 90 + (i * 37) % 80, x = ((i * 211 + t * sp * dir) % (W + 200) + W + 200) % (W + 200) - 100;
      const gr = g.createLinearGradient(x, 0, x - dir * 70, 0);
      gr.addColorStop(0, dir > 0 ? 'rgba(220,245,255,.95)' : 'rgba(255,70,90,.9)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(Math.min(x, x - dir * 70), C.deckY - (dir > 0 ? 5 : 3), 70, 1.6);
    }
    g.restore();
    // nearer flyers
    this.flyers(g, C, t, dt, 1);
    g.drawImage(C.towers, 0, 0);
    // light streaming past the radio towers
    g.save(); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 9; i++) {
      const y = C.H * (0.18 + (i * 0.083) % 0.5), sp = 260 + (i * 97) % 300, len = 120 + (i * 61) % 160;
      const x = ((t * sp + i * 400) % (W + len * 2)) - len;
      const gr = g.createLinearGradient(x, 0, x + len, 0); gr.addColorStop(0, 'rgba(63,212,255,0)'); gr.addColorStop(1, `rgba(170,235,255,${0.25 + (i % 3) * 0.12})`);
      g.fillStyle = gr; g.fillRect(x, y, len, i % 4 === 0 ? 2 : 1);
    }
    g.restore();
    // beacons (aviation reds, a few cyan)
    for (const [x, y, ph, s] of C.lights) {
      const on = Math.sin(t * 2.2 + ph) > 0.35;
      if (!on) continue;
      const cyan = ph > 5.5;
      g.fillStyle = cyan ? 'rgba(120,230,255,.95)' : 'rgba(255,60,70,.95)';
      g.shadowColor = g.fillStyle; g.shadowBlur = 10; g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
    }
    // ground haze + drifting smog
    const gr = g.createLinearGradient(0, hz - 40, 0, hz + 60); gr.addColorStop(0, 'rgba(20,60,100,0)'); gr.addColorStop(0.5, 'rgba(20,60,100,.14)'); gr.addColorStop(1, 'rgba(20,60,100,0)');
    g.fillStyle = gr; g.fillRect(0, hz - 40, W, 100);
    for (let i = 0; i < 5; i++) {
      const y = C.H * (0.3 + i * 0.08), x = ((t * (6 + i * 3) + i * 300) % (W * 1.6)) - W * 0.3;
      const sg = g.createRadialGradient(x, y, 0, x, y, W * 0.35); sg.addColorStop(0, 'rgba(12,22,34,.35)'); sg.addColorStop(1, 'rgba(12,22,34,0)');
      g.fillStyle = sg; g.fillRect(x - W * 0.35, y - W * 0.35, W * 0.7, W * 0.7);
    }
  }

  /** drones, aircraft and flying robots crossing the sky (layer 0 far, 1 near) */
  flyers(g, C, t, dt, layer) {
    const list = C.flyers;
    if (layer === 0 && Math.random() < dt * 0.9) {
      const kinds = ['drone', 'drone', 'craft', 'robot', 'swarm'];
      const kind = kinds[(Math.random() * kinds.length) | 0], near = Math.random() < 0.35 ? 1 : 0;
      const dir = Math.random() < 0.5 ? 1 : -1;
      list.push({ kind, layer: near, dir, x: dir > 0 ? -80 : C.W + 80, y: C.H * (0.08 + Math.random() * (near ? 0.4 : 0.42)),
        sp: (near ? 70 : 28) + Math.random() * (near ? 90 : 40), s: near ? 1.8 + Math.random() * 1.4 : 0.7 + Math.random() * 0.6, ph: Math.random() * 6, n: 3 + (Math.random() * 4 | 0) });
    }
    for (const f of list) {
      if (f.layer !== layer) continue;
      if (layer === 0) f.x += f.dir * f.sp * dt; else f.x += f.dir * f.sp * dt;
      const x = f.x, y = f.y + Math.sin(t * 1.3 + f.ph) * 4 * f.s, s = f.s;
      g.save(); g.translate(x, y); g.scale(f.dir * s, s);
      g.fillStyle = layer ? '#00050c' : '#031020';
      const blink = Math.sin(t * 6 + f.ph) > 0.6;
      const nav = (px, py, col) => { if (!blink) return; g.fillStyle = col; g.shadowColor = col; g.shadowBlur = 8; g.fillRect(px - 1, py - 1, 2.5, 2.5); g.shadowBlur = 0; g.fillStyle = layer ? '#00050c' : '#031020'; };
      if (f.kind === 'drone' || f.kind === 'swarm') {
        const n = f.kind === 'swarm' ? f.n : 1;
        for (let k = 0; k < n; k++) {
          const ox = k * 14 - (n - 1) * 7, oy = Math.sin(k * 2.1 + t) * 6;
          g.fillRect(ox - 6, oy - 1.5, 12, 3); g.fillRect(ox - 9, oy - 3, 5, 1.2); g.fillRect(ox + 4, oy - 3, 5, 1.2);
          nav(ox, oy + 2, 'rgba(255,60,70,1)');
        }
      } else if (f.kind === 'craft') {
        g.beginPath(); g.moveTo(22, 0); g.lineTo(-14, -4); g.lineTo(-20, -11); g.lineTo(-24, -11); g.lineTo(-20, 0); g.lineTo(-24, 5); g.lineTo(-10, 3); g.closePath(); g.fill();
        g.fillRect(-8, -1, 16, 2);
        nav(22, 0, 'rgba(230,245,255,1)'); nav(-22, -10, 'rgba(255,60,70,1)');
        // engine glow
        g.globalCompositeOperation = 'lighter'; g.fillStyle = 'rgba(63,212,255,.6)'; g.fillRect(-28, -1, 6, 2); g.globalCompositeOperation = 'source-over';
      } else {
        // flying robot: torso, head, arms back, legs trailing, thrusters
        g.beginPath(); g.ellipse(0, 0, 9, 5, 0, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(10, -3, 3.4, 0, Math.PI * 2); g.fill();
        g.fillRect(-16, -1.5, 9, 3); g.fillRect(-18, 2.5, 10, 2.2);
        g.fillRect(-3, -7, 8, 2); g.fillRect(-3, 5, 8, 2);
        g.globalCompositeOperation = 'lighter';
        const fl = 5 + Math.random() * 4; g.fillStyle = 'rgba(63,212,255,.75)'; g.fillRect(-18 - fl, -0.5, fl, 1.6); g.fillRect(-20 - fl, 3, fl, 1.4);
        g.globalCompositeOperation = 'source-over';
        nav(12, -3, 'rgba(120,230,255,1)');
      }
      g.restore();
    }
    C.flyers = list.filter((f) => f.x > -150 && f.x < C.W + 150);
  }
}
