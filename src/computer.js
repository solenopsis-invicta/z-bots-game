// The supercomputer as a Super Melee prop ("Sci-fi Supercomputer" by Jungle Jim, Sketchfab, CC BY 4.0 -- the model
// untouched, assets/stage/supercomputer.glb). It stands in the middle of the arena; any weapon can hit it (it sits in
// the Void squad's list as a `prop`, so lasers, bolts, rockets, claws, mortars and swords all find it); enough damage
// and it blows apart -- chunks of its own geometry fly, bounce and settle, a fireball, sparks, smoke, a scorch, a
// boom, a blast that hurts anyone close -- and 20 s later it's back.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { asset } from './tier.js';
import { withKTX2 } from './ktx.js';

const HEIGHT = 2.6, HP = 30, BACK_AFTER = 20, BLAST_R = 4.5, BLAST_DMG = 30;
let TPL = null;
/** load the model once (start it early: it's a big file) */
export function loadComputer() {
  return (TPL ||= withKTX2(new GLTFLoader()).loadAsync(asset('assets/stage/supercomputer.glb')).then((g) => {
    const m = g.scene, b = new THREE.Box3().setFromObject(m), k = HEIGHT / (b.max.y - b.min.y);
    m.scale.setScalar(k);
    m.position.set(-((b.min.x + b.max.x) / 2) * k, -b.min.y * k, -((b.min.z + b.max.z) / 2) * k);   // centred, feet at 0
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const holder = new THREE.Group(); holder.add(m);
    return holder;
  }));
}

const soft = () => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const r = g.createRadialGradient(32, 32, 2, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); };

export class ComputerProp {
  /** scene, the loaded template (loadComputer), where its base sits, which way it faces, floorAt(p) -> y | null */
  constructor(scene, tpl, pos, facing, floorAt) {
    this.scene = scene; this.floorAt = floorAt;
    this.root = tpl.clone(true); this.root.position.copy(pos); this.root.rotation.y = facing;
    scene.add(this.root); this.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.root), size = box.getSize(new THREE.Vector3());
    this.box = box;
    // what the weapons and the squad see: a tall, wide target
    this.entity = { isEnemy: true, prop: true, root: this.root, pos: pos.clone(), vel: new THREE.Vector3(), facing, dead: false, beam: 1,
      char: { id: 'prop', height: size.y }, hitR: Math.max(size.x, size.z) * 0.45, hp: HP, damage: (amt) => this.hit(amt) };
    this.chunks = this.cut();
    this.tex = soft();
    this.fx = null;
  }

  /** the model cut into chunks (its own triangles, grouped by where they sit), each a mesh about its own centre */
  cut() {
    const groups = new Map(), CELL = 0.55;
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
      for (let t = 0; t < P.count; t += 3) {
        const cx = (P.getX(t) + P.getX(t + 1) + P.getX(t + 2)) / 3, cy = (P.getY(t) + P.getY(t + 1) + P.getY(t + 2)) / 3, cz = (P.getZ(t) + P.getZ(t + 1) + P.getZ(t + 2)) / 3;
        const key = o.material.uuid + ':' + Math.floor(cx / CELL) + ',' + Math.floor(cy / CELL) + ',' + Math.floor(cz / CELL);
        const G = groups.get(key) || groups.set(key, { mat: o.material, p: [], n: [], u: [] }).get(key);
        for (let k = 0; k < 3; k++) { G.p.push(P.getX(t + k), P.getY(t + k), P.getZ(t + k)); if (N) G.n.push(N.getX(t + k), N.getY(t + k), N.getZ(t + k)); if (U) G.u.push(U.getX(t + k), U.getY(t + k)); }
      }
    });
    return [...groups.values()].map((G) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(G.p, 3));
      if (G.n.length) geo.setAttribute('normal', new THREE.Float32BufferAttribute(G.n, 3)); else geo.computeVertexNormals();
      if (G.u.length) geo.setAttribute('uv', new THREE.Float32BufferAttribute(G.u, 2));
      geo.computeBoundingBox(); const c = geo.boundingBox.getCenter(new THREE.Vector3()); geo.translate(-c.x, -c.y, -c.z);
      return { geo, mat: G.mat, center: c, h: geo.boundingBox.getSize(new THREE.Vector3()).y / 2 };
    });
  }

  /** a hit: true if that blew it up */
  hit(amt) {
    const E = this.entity; if (E.dead) return false;
    E.hp -= amt;
    if (E.hp > 0) return false;
    this.explode();
    return true;
  }

  explode() {
    const E = this.entity; E.dead = true; this.root.visible = false;
    const core = this.box.getCenter(new THREE.Vector3());
    const F = this.fx = { t: 0, parts: [], fire: [], smoke: [], core };
    for (const C of this.chunks) {
      const m = new THREE.Mesh(C.geo, C.mat); m.position.copy(C.center); m.castShadow = true; this.scene.add(m);
      const out = C.center.clone().sub(core).setY(0).normalize().multiplyScalar(2 + Math.random() * 6);
      out.y = 2.5 + Math.random() * 5 + (C.center.y - core.y) * 1.2;
      F.parts.push({ m, v: out, w: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9), rest: false, h: C.h });
    }
    for (let i = 0; i < 14; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: 0xffc060, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      sp.position.copy(core).add(new THREE.Vector3((Math.random() - 0.5) * 2.4, (Math.random() - 0.3) * 1.6, (Math.random() - 0.5) * 1.2)); sp.scale.setScalar(0.5);
      this.scene.add(sp); F.fire.push({ sp, grow: 3 + Math.random() * 3, delay: Math.random() * 0.15 });
    }
    for (let i = 0; i < 16; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: 0x2a2826, transparent: true, opacity: 0, depthWrite: false }));
      sp.position.copy(core).add(new THREE.Vector3((Math.random() - 0.5) * 2.5, Math.random(), (Math.random() - 0.5) * 1.2));
      this.scene.add(sp); F.smoke.push({ sp, v: 0.6 + Math.random() * 0.8, delay: 0.2 + Math.random() * 0.8 });
    }
    const n = 260, pos = new Float32Array(n * 3); F.sv = [];
    for (let i = 0; i < n; i++) { pos.set([core.x, core.y, core.z], i * 3); F.sv.push(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize().multiplyScalar(4 + Math.random() * 11)); }
    F.sparks = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)), new THREE.PointsMaterial({ color: 0xffd27a, size: 0.06, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.scene.add(F.sparks);
    const floorY = this.root.position.y;
    F.scorch = new THREE.Mesh(new THREE.CircleGeometry(2.6, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.tex, color: 0x000000, transparent: true, opacity: 0.75, depthWrite: false }));
    F.scorch.position.set(core.x, floorY + 0.02, core.z); this.scene.add(F.scorch);
    this.onExplode?.(core, BLAST_R, BLAST_DMG);
  }

  update(dt) {
    const F = this.fx; if (!F) return;
    F.t += dt;
    for (const P of F.parts) {
      if (P.rest) continue;
      P.v.y -= 9.8 * dt; P.m.position.addScaledVector(P.v, dt);
      P.m.rotation.x += P.w.x * dt; P.m.rotation.y += P.w.y * dt; P.m.rotation.z += P.w.z * dt;
      const fy = this.floorAt?.(P.m.position);
      if (fy !== null && fy !== undefined && P.m.position.y < fy + P.h * 0.5 && P.m.position.y > fy - 1.5) {
        P.m.position.y = fy + P.h * 0.5;
        if (Math.abs(P.v.y) > 1.2) { P.v.y *= -0.32; P.v.x *= 0.6; P.v.z *= 0.6; P.w.multiplyScalar(0.5); }
        else { P.v.set(0, 0, 0); P.rest = true; }
      }
      if (P.m.position.y < this.root.position.y - 60) { P.rest = true; P.m.visible = false; }   // (off the edge, into space)
    }
    for (const Q of F.fire) {
      const t = Math.max(0, F.t - Q.delay), k = Math.min(1, t / 1.1);
      Q.sp.scale.setScalar(0.5 + Q.grow * Math.sqrt(k)); Q.sp.position.y += dt * 0.8;
      Q.sp.material.color.setHSL(0.09 - 0.07 * k, 1, 0.6 - 0.45 * k); Q.sp.material.opacity = (1 - k) * 0.9;
    }
    for (const S of F.smoke) { const t = Math.max(0, F.t - S.delay); S.sp.position.y += S.v * dt; S.sp.scale.setScalar(1 + t * 1.6); S.sp.material.opacity = Math.min(0.55, t * 0.8) * Math.max(0, 1 - F.t / 9); }
    const pa = F.sparks.geometry.attributes.position;
    for (let i = 0; i < pa.count; i++) { const v = F.sv[i]; v.y -= 9.8 * dt; pa.setXYZ(i, pa.getX(i) + v.x * dt, pa.getY(i) + v.y * dt, pa.getZ(i) + v.z * dt); }
    pa.needsUpdate = true; F.sparks.material.opacity = Math.max(0, 1 - F.t / 1.4);
    if (F.t > BACK_AFTER) this.restore();
  }

  /** back again (flickering on) */
  restore() {
    this.clearFx();
    const E = this.entity; E.dead = false; E.hp = HP;
    let n = 0; const fl = setInterval(() => { this.root.visible = n % 2 === 1 || n > 7; if (++n > 8) clearInterval(fl); }, 70);
  }
  clearFx() {
    const F = this.fx; if (!F) return;
    for (const P of F.parts) this.scene.remove(P.m);
    for (const X of [...F.fire.map((f) => f.sp), ...F.smoke.map((s) => s.sp), F.sparks, F.scorch]) { this.scene.remove(X); X.material?.dispose?.(); }
    F.sparks.geometry.dispose(); F.scorch.geometry.dispose();
    this.fx = null;
  }
  dispose() { this.clearFx(); this.scene.remove(this.root); }

  /** keep fighters out of it (a box round its footprint) */
  pushOut(f) {
    if (this.entity.dead || !f?.pos) return;
    const b = this.box, m = 0.45;
    if (f.pos.y > b.max.y || f.pos.y + 1.5 < b.min.y) return;
    const x0 = b.min.x - m, x1 = b.max.x + m, z0 = b.min.z - m, z1 = b.max.z + m, p = f.pos;
    if (p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1) return;
    const dx = Math.min(p.x - x0, x1 - p.x), dz = Math.min(p.z - z0, z1 - p.z);
    if (dx < dz) p.x = p.x - x0 < x1 - p.x ? x0 : x1; else p.z = p.z - z0 < z1 - p.z ? z0 : z1;
  }
}
