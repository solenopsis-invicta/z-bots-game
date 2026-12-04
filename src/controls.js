import * as THREE from 'three';

export class OrbitRig {
  constructor(camera, dom) {
    this.camera = camera;
    this.dom = dom;
    this.yaw = 0.42;
    this.pitch = 0.2;
    this.dist = 8.6;
    this.tYaw = this.yaw;
    this.tPitch = this.pitch;
    this.tDist = this.dist;
    this.target = new THREE.Vector3(0, 1.5, 0);
    this.targetY = 1.5;
    this.smoothTarget = this.target.clone();
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;
    this._v = new THREE.Vector3();
    this.minDist = 4.2;
    this.minPitch = -0.06;

    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      dom.setPointerCapture(e.pointerId);
      dom.style.cursor = 'grabbing';
    });
    dom.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.tYaw -= dx * 0.0042;
      this.tPitch = THREE.MathUtils.clamp(this.tPitch + dy * 0.0042, this.minPitch, this.maxPitch ?? 1.12);
    });
    const end = (e) => {
      if (!this.dragging) return;
      this.dragging = false;
      dom.style.cursor = 'grab';
      try { dom.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.tDist = THREE.MathUtils.clamp(this.tDist * Math.exp(e.deltaY * 0.0011), this.minDist, this.maxDist ?? 15);
    }, { passive: false });
    dom.style.cursor = 'grab';
  }

  update(dt, keys, robotPos) {
    const orbitSpeed = 1.45;
    // arrow keys orbit the camera (WASD drives the robot)
    if (keys.has('ArrowLeft')) this.tYaw += orbitSpeed * dt;
    if (keys.has('ArrowRight')) this.tYaw -= orbitSpeed * dt;
    if (keys.has('ArrowUp')) this.tPitch = Math.min(this.maxPitch ?? 1.15, this.tPitch + orbitSpeed * 0.55 * dt);
    if (keys.has('ArrowDown')) this.tPitch = Math.max(this.lookFree ? this.minPitch : Math.max(-0.02, this.minPitch), this.tPitch - orbitSpeed * 0.55 * dt);

    const k = 1 - Math.exp(-9 * dt);
    this.yaw += (this.tYaw - this.yaw) * k;
    this.pitch += (this.tPitch - this.pitch) * k;
    this.dist += (this.tDist - this.dist) * k;

    const follow = 1 - Math.exp(-5 * dt);
    this.smoothTarget.lerp(this._v.set(robotPos.x, this.targetY + (robotPos.y || 0), robotPos.z), follow);

    const cp = Math.cos(this.pitch);
    this.camera.position.set(
      this.smoothTarget.x + Math.sin(this.yaw) * cp * this.dist,
      this.smoothTarget.y + Math.sin(this.pitch) * this.dist,
      this.smoothTarget.z + Math.cos(this.yaw) * cp * this.dist
    );
    this.camera.lookAt(this.smoothTarget);
  }

  reset() {
    this.tYaw = 0.42;
    this.tPitch = 0.2;
    this.tDist = 8.6;
    this.targetY = 1.5;
  }
}
