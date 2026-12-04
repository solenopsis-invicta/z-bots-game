// Wireless charging pads on the floor in several rooms. A robot standing on one recharges its
// battery (vitals show WIRELESS CHARGING); the pad brightens and sparkles while it's in use.
import * as THREE from 'three';

function padTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#071014'; g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(90,255,170,0.9)'; g.lineWidth = 6;
  g.beginPath(); g.arc(S / 2, S / 2, S * 0.44, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 2; g.setLineDash([10, 8]);
  g.beginPath(); g.arc(S / 2, S / 2, S * 0.36, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
  // lightning bolt
  g.fillStyle = 'rgba(110,255,180,1)';
  g.beginPath();
  g.moveTo(S * 0.55, S * 0.18); g.lineTo(S * 0.36, S * 0.54); g.lineTo(S * 0.5, S * 0.54);
  g.lineTo(S * 0.44, S * 0.82); g.lineTo(S * 0.66, S * 0.44); g.lineTo(S * 0.52, S * 0.44); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export class ChargePads {
  /** spots: candidate floor points (Vector3, feet level); picks up to `count` spread far apart */
  constructor(scene, collider, spots, start, count = 5) {
    this.scene = scene;
    this.pads = [];
    const ok = (p) => collider.solidAt(new THREE.Vector3(p.x, p.y - 0.15, p.z))
      && [0, 1, 2, 3, 4, 5, 6, 7].every((i) => { const a = i * Math.PI / 4; return !collider.solidAt(new THREE.Vector3(p.x + Math.cos(a) * 1.0, p.y + 0.5, p.z + Math.sin(a) * 1.0)); });
    const cands = spots.filter(ok);
    // farthest-point sampling, starting near the player's start (so one pad is easy to find)
    const chosen = [];
    if (cands.length) chosen.push(cands.slice().sort((a, b) => a.distanceTo(start) - b.distanceTo(start)).find((p) => p.distanceTo(start) > 4) || cands[0]);
    while (chosen.length < count && chosen.length < cands.length) {
      let best = null, bd = -1;
      for (const c of cands) { const d = Math.min(...chosen.map((p) => p.distanceTo(c))); if (d > bd) { bd = d; best = c; } }
      if (!best || bd < 6) break;
      chosen.push(best);
    }
    this.tex = padTexture();
    for (const p of chosen) this.addPad(scene, new THREE.Vector3(p.x, p.y + 0.005, p.z));
    console.log('charging pads:', this.pads.length);
  }

  /** a pad on any object (e.g. a pod's lift disc, so it moves with it); position is local to parent */
  addPad(parent, position, scale = 1) {
    {
      const tex = this.tex;
      const g = new THREE.Group();
      g.position.copy(position); g.scale.setScalar(scale);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.0, 0.05, 40), new THREE.MeshStandardMaterial({ color: 0x1a1f24, metalness: 0.7, roughness: 0.4 }));
      base.position.y = 0.025;
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.88, 40), new THREE.MeshBasicMaterial({ map: tex, color: 0x9a9a9a, toneMapped: false }));
      face.rotation.x = -Math.PI / 2; face.position.y = 0.052;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.93, 0.02, 6, 48), new THREE.MeshBasicMaterial({ color: 0x55ffaa, toneMapped: false }));
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.052;
      const light = new THREE.PointLight(0x55ffaa, 0.6, 4, 2); light.position.y = 0.4;
      g.add(base, face, ring, light);
      parent.add(g);
      this.pads.push({ g, face, ring, light, pos: new THREE.Vector3(), r: 0.85 * scale, use: 0, sparks: [] });
    }
  }

  /** marks robots standing on a pad as charging; returns true if the given robot is charging */
  update(dt, t, robots) {
    for (const r of robots) r.charging = false;
    for (const pad of this.pads) {
      pad.g.getWorldPosition(pad.pos);
      let on = null;
      for (const r of robots) {
        if (!r.root?.visible) continue;
        if (Math.hypot(r.pos.x - pad.pos.x, r.pos.z - pad.pos.z) < pad.r && Math.abs(r.pos.y - pad.pos.y) < 0.5) { on = r; r.charging = true; }
      }
      pad.use += ((on ? 1 : 0) - pad.use) * (1 - Math.exp(-4 * dt));
      const pulse = 0.5 + 0.5 * Math.sin(t * (2 + pad.use * 6));
      pad.face.material.color.setScalar(0.55 + pad.use * 0.45 + pulse * 0.12);
      pad.ring.material.color.setRGB(0.33 + pad.use * 0.5, 1, 0.66 + pad.use * 0.2);
      pad.light.intensity = 0.5 + pulse * 0.3 + pad.use * 2.2;
      // energy motes rising round the robot while charging
      if (on && Math.random() < dt * 18) {
        const a = Math.random() * Math.PI * 2, rad = 0.5 + Math.random() * 0.35;
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x77ffbb, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        s.scale.setScalar(0.035);
        s.position.set(pad.pos.x + Math.cos(a) * rad, pad.pos.y + 0.08, pad.pos.z + Math.sin(a) * rad);
        this.scene.add(s); pad.sparks.push({ s, life: 0 });
      }
      for (let i = pad.sparks.length - 1; i >= 0; i--) {
        const sp = pad.sparks[i]; sp.life += dt;
        sp.s.position.y += dt * 1.1;
        sp.s.material.opacity = 1 - sp.life / 1.6;
        if (sp.life > 1.6) { this.scene.remove(sp.s); sp.s.material.dispose(); pad.sparks.splice(i, 1); }
      }
    }
  }
}
