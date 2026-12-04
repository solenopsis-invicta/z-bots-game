import * as THREE from 'three';

const CYAN = 0x5ff3ff;
const RED = 0xff334e;

function makeCanvasTexture(size, draw, { srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function deckTextures() {
  const map = makeCanvasTexture(1024, (g, S) => {
    const c = S / 2;
    const grad = g.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, '#3a4a58');
    grad.addColorStop(0.55, '#1e2a34');
    grad.addColorStop(1, '#0d141b');
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);

    // brushed metal grain
    for (let i = 0; i < 9000; i++) {
      const x = Math.random() * S, y = Math.random() * S;
      g.fillStyle = `rgba(${120 + Math.random() * 60},${160 + Math.random() * 50},170,${Math.random() * 0.035})`;
      g.fillRect(x, y, 1 + Math.random() * 2, 1);
    }

    g.save();
    g.translate(c, c);
    // panel seams
    g.strokeStyle = 'rgba(150,205,220,0.10)';
    g.lineWidth = 2;
    for (const r of [0.11, 0.2, 0.31, 0.405, 0.47]) {
      g.beginPath(); g.arc(0, 0, r * S, 0, Math.PI * 2); g.stroke();
    }
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      g.beginPath();
      g.moveTo(Math.cos(a) * 0.11 * S, Math.sin(a) * 0.11 * S);
      g.lineTo(Math.cos(a) * 0.47 * S, Math.sin(a) * 0.47 * S);
      g.stroke();
    }
    // heavy bolt blocks
    for (let i = 0; i < 12; i++) {
      const a = ((i + 0.5) / 12) * Math.PI * 2;
      g.save();
      g.rotate(a);
      g.fillStyle = 'rgba(30,44,54,0.9)';
      g.fillRect(0.43 * S, -9, 0.035 * S, 18);
      g.restore();
    }
    // hazard ticks
    g.strokeStyle = 'rgba(140,30,44,0.55)';
    g.lineWidth = 5;
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * Math.PI * 2;
      g.beginPath(); g.arc(0, 0, 0.445 * S, a0, a0 + 0.055); g.stroke();
    }
    // center pad
    g.fillStyle = 'rgba(20,32,40,0.85)';
    g.beginPath(); g.arc(0, 0, 0.105 * S, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(95,243,255,0.18)';
    g.lineWidth = 3;
    g.beginPath(); g.arc(0, 0, 0.105 * S, 0, Math.PI * 2); g.stroke();
    g.restore();
  });

  const emissive = makeCanvasTexture(1024, (g, S) => {
    const c = S / 2;
    g.fillStyle = '#000';
    g.fillRect(0, 0, S, S);
    g.save();
    g.translate(c, c);
    g.strokeStyle = 'rgba(95,243,255,0.85)';
    g.lineWidth = 3;
    for (const r of [0.2, 0.31, 0.405]) {
      g.beginPath(); g.arc(0, 0, r * S, 0, Math.PI * 2); g.stroke();
    }
    g.lineWidth = 6;
    g.strokeStyle = 'rgba(95,243,255,0.35)';
    g.beginPath(); g.arc(0, 0, 0.47 * S, 0, Math.PI * 2); g.stroke();
    // radial light channels
    g.strokeStyle = 'rgba(95,243,255,0.55)';
    g.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.12;
      g.beginPath();
      g.moveTo(Math.cos(a) * 0.31 * S, Math.sin(a) * 0.31 * S);
      g.lineTo(Math.cos(a) * 0.405 * S, Math.sin(a) * 0.405 * S);
      g.stroke();
    }
    g.restore();
  });

  return { map, emissive };
}

function beamTexture() {
  const c = document.createElement('canvas');
  c.width = 8; c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 8, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

export function createWorld(scene, renderer) {
  const root = new THREE.Group();
  scene.add(root);

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const { map, emissive } = deckTextures();
  map.anisotropy = maxAniso;
  emissive.anisotropy = maxAniso;

  scene.background = new THREE.Color(0x04070d);
  scene.fog = new THREE.FogExp2(0x04070d, 0.021);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironmentProxy(), 0.04).texture;
  scene.environmentIntensity = 0.16;

  // ---- platform -----------------------------------------------------------
  const deckRadius = 6;
  const deckTop = new THREE.MeshStandardMaterial({
    map, emissiveMap: emissive, emissive: CYAN, emissiveIntensity: 0.22,
    metalness: 0.3, roughness: 0.68, envMapIntensity: 0.4,
  });
  const deckSide = new THREE.MeshStandardMaterial({ color: 0x0b1118, metalness: 0.9, roughness: 0.35, envMapIntensity: 0.7 });
  const deckBottom = new THREE.MeshStandardMaterial({ color: 0x05080c, metalness: 0.6, roughness: 0.7 });
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(deckRadius, deckRadius + 0.16, 0.56, 160), [deckSide, deckTop, deckBottom]);
  deck.position.y = -0.28;
  deck.receiveShadow = true;
  root.add(deck);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(deckRadius + 0.015, 0.042, 12, 256),
    new THREE.MeshStandardMaterial({ color: 0x04161b, emissive: CYAN, emissiveIntensity: 2.4, metalness: 0.4, roughness: 0.3 })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.005;
  root.add(rim);

  const rim2 = new THREE.Mesh(
    new THREE.TorusGeometry(deckRadius + 0.02, 0.012, 8, 256),
    new THREE.MeshStandardMaterial({ color: 0x180407, emissive: RED, emissiveIntensity: 1.2, metalness: 0.5, roughness: 0.35 })
  );
  rim2.rotation.x = Math.PI / 2;
  rim2.position.y = -0.05;
  root.add(rim2);

  // tapered understructure
  const under = new THREE.Mesh(
    new THREE.CylinderGeometry(deckRadius + 0.12, 2.4, 2.6, 128, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x080c11, metalness: 0.85, roughness: 0.55, side: THREE.DoubleSide })
  );
  under.position.y = -1.85;
  root.add(under);

  const underRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.42, 0.03, 10, 128),
    new THREE.MeshStandardMaterial({ color: 0x1a0509, emissive: RED, emissiveIntensity: 1.4, metalness: 0.4, roughness: 0.4 })
  );
  underRing.rotation.x = Math.PI / 2;
  underRing.position.y = -3.15;
  root.add(underRing);

  // deck clamps
  const clampGeo = new THREE.BoxGeometry(0.62, 0.16, 0.34);
  const clampMat = new THREE.MeshStandardMaterial({ color: 0x151c24, metalness: 0.95, roughness: 0.3 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const m = new THREE.Mesh(clampGeo, clampMat);
    m.position.set(Math.cos(a) * (deckRadius - 0.18), 0.03, Math.sin(a) * (deckRadius - 0.18));
    m.rotation.y = -a;
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  }

  // ---- stars --------------------------------------------------------------
  const starCount = 1400;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const r = 42 + Math.random() * 70;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(THREE.MathUtils.randFloat(-0.15, 1));
    starPos[i * 3] = Math.sin(ph) * Math.cos(th) * r;
    starPos[i * 3 + 1] = Math.cos(ph) * r * 0.7 + 4;
    starPos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
    color: 0x9fc9dd, size: 0.42, sizeAttenuation: true, transparent: true, opacity: 0.65,
    depthWrite: false, fog: false, map: dotTexture(),
  }));
  root.add(stars);

  // ---- lights -------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(0x1d2f3d, 0x04070d, 0.09);
  scene.add(hemi);

  const lightRigs = [
    { pos: [3.6, 9.4, 2.4], color: 0xdff4ff, intensity: 900, angle: 0.5, beam: 0.03 },
    { pos: [-4.7, 7.9, -1.6], color: RED, intensity: 300, angle: 0.55, beam: 0.02 },
    { pos: [0.9, 8.9, -4.7], color: CYAN, intensity: 470, angle: 0.5, beam: 0.02 },
  ];

  const beamTex = beamTexture();
  const fixtures = [];
  let keyLight;
  lightRigs.forEach((rig, i) => {
    const spot = new THREE.SpotLight(rig.color, rig.intensity, 34, rig.angle, 0.65, 1.8);
    spot.position.set(...rig.pos);
    spot.target.position.set(0, 1.1, 0);
    scene.add(spot, spot.target);
    if (i === 0) {
      spot.castShadow = true;
      spot.shadow.mapSize.set(2048, 2048);
      spot.shadow.camera.near = 2;
      spot.shadow.camera.far = 26;
      spot.shadow.bias = -0.0004;
      spot.shadow.normalBias = 0.025;
      spot.shadow.radius = 3;
      keyLight = spot;
    }

    // fixture body + cable
    const fix = new THREE.Group();
    fix.position.set(...rig.pos);
    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.52, 0.14, 6),
      new THREE.MeshStandardMaterial({ color: 0x11171e, metalness: 0.95, roughness: 0.32 })
    );
    plate.castShadow = true;
    fix.add(plate);
    const glow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.37, 0.37, 0.02, 32),
      new THREE.MeshStandardMaterial({ color: 0x020a0c, emissive: rig.color, emissiveIntensity: 2.4 })
    );
    glow.position.y = -0.08;
    fix.add(glow);
    const cable = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 12, 6),
      new THREE.MeshStandardMaterial({ color: 0x0a0e13, metalness: 0.7, roughness: 0.6 })
    );
    cable.position.y = 6.07;
    fix.add(cable);
    root.add(fix);
    fixtures.push(fix);

    // volumetric-ish beam
    const h = rig.pos[1];
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(Math.tan(rig.angle) * h * 0.92, h, 48, 1, true),
      new THREE.MeshBasicMaterial({
        map: beamTex, color: rig.color, transparent: true, opacity: rig.beam,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
      })
    );
    cone.position.set(rig.pos[0] * 0.55, h / 2, rig.pos[2] * 0.55);
    cone.rotation.z = -Math.atan2(rig.pos[0] * 0.45, h) * 0.6;
    cone.rotation.x = Math.atan2(rig.pos[2] * 0.45, h) * 0.6;
    root.add(cone);
  });

  // ---- dust ---------------------------------------------------------------
  const dustCount = 320;
  const dustPos = new Float32Array(dustCount * 3);
  const dustSeed = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * 8.5;
    dustPos[i * 3] = Math.cos(a) * r;
    dustPos[i * 3 + 1] = Math.random() * 7;
    dustPos[i * 3 + 2] = Math.sin(a) * r;
    dustSeed[i] = Math.random() * Math.PI * 2;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    color: 0x9fe9ff, size: 0.035, map: dotTexture(), transparent: true, opacity: 0.55,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  root.add(dust);

  // ---- contact shadow -----------------------------------------------------
  const shadowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(128, 128, 10, 128, 128, 124);
    grad.addColorStop(0, 'rgba(0,0,0,0.85)');
    grad.addColorStop(0.5, 'rgba(0,0,0,0.35)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  })();
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 3.4),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.75, depthWrite: false })
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.012;
  contact.renderOrder = 1;
  root.add(contact);

  // ---- shockwaves ---------------------------------------------------------
  const waves = [];
  function shockwave(pos) {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(1.0, 1.09, 96),
      new THREE.MeshBasicMaterial({
        color: CYAN, transparent: true, opacity: 0.8, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(pos ? pos.x : 0, 0.03, pos ? pos.z : 0);
    root.add(m);
    waves.push({ mesh: m, t: 0 });
  }

  let flash = 0;
  function surge(pos) {
    flash = 1;
    shockwave(pos);
  }

  function update(dt, t, robotPos) {
    stars.rotation.y = t * 0.004;
    stars.rotation.x = Math.sin(t * 0.02) * 0.02;

    const p = dust.geometry.attributes.position;
    for (let i = 0; i < dustCount; i++) {
      p.array[i * 3 + 1] += dt * (0.06 + 0.05 * Math.sin(t * 0.5 + dustSeed[i]));
      if (p.array[i * 3 + 1] > 7.2) p.array[i * 3 + 1] = 0;
    }
    p.needsUpdate = true;
    dust.rotation.y = t * 0.01;

    if (robotPos) contact.position.set(robotPos.x, 0.012, robotPos.z);

    flash = Math.max(0, flash - dt * 1.6);
    const flicker = 1 + flash * 0.85;
    keyLight.intensity = 900 * flicker;
    rim.material.emissiveIntensity = 2.4 + flash * 3;

    for (let i = waves.length - 1; i >= 0; i--) {
      const w = waves[i];
      w.t += dt;
      const k = w.t / 1.15;
      w.mesh.scale.setScalar(0.6 + k * 5.2);
      w.mesh.material.opacity = Math.max(0, 0.9 * (1 - k));
      if (k >= 1) { root.remove(w.mesh); w.mesh.geometry.dispose(); w.mesh.material.dispose(); waves.splice(i, 1); }
    }
  }

  return { update, shockwave, surge, keyLight, deckRadius, contact, fixtures, deck, rim, rim2 };
}

// Minimal proxy to avoid importing RoomEnvironment in this module scope
function RoomEnvironmentProxy() {
  const scene = new THREE.Scene();
  const geo = new THREE.BoxGeometry();
  const mat = new THREE.MeshStandardMaterial({ color: 0x1b2a33, side: THREE.BackSide, emissive: 0x0a141a });
  const room = new THREE.Mesh(geo, mat);
  room.scale.set(30, 20, 30);
  scene.add(room);
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 4),
    new THREE.MeshBasicMaterial({ color: 0xcfefff })
  );
  panel.position.set(0, 9, 0);
  panel.rotation.x = Math.PI / 2;
  scene.add(panel);
  const red = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({ color: 0x551018 }));
  red.position.set(-12, 2, 0);
  red.rotation.y = Math.PI / 2;
  scene.add(red);
  const cyan = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({ color: 0x0a4a55 }));
  cyan.position.set(12, 3, 0);
  cyan.rotation.y = -Math.PI / 2;
  scene.add(cyan);
  return scene;
}
