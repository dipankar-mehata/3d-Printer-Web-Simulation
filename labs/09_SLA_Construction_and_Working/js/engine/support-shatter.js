import * as THREE from 'three';
import { FEATURE_CODE, PRINT_BOUNDS } from '../core/constants.js';

const MAX_SHARDS = 220;

export class SupportShatterEffect {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'SupportShatterEffect';
    this.geo = new THREE.TetrahedronGeometry(1.6, 0);
    this.mat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.9,
      roughness: 0.22,
      metalness: 0.2,
    });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, MAX_SHARDS);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.group.add(this.mesh);
    this.shards = [];
    this.active = false;
    this.elapsed = 0;
    this.dummy = new THREE.Object3D();
  }

  trigger(plan, processType = 'fdm') {
    if (!plan || !plan.segments || (plan.totalActualSupportBeads || 0) <= 0) {
      return false;
    }
    const supSegs = plan.segments.filter((s) => s.featureType === FEATURE_CODE.SUPPORT);
    if (supSegs.length === 0) return false;

    const lim = PRINT_BOUNDS[processType] || PRINT_BOUNDS.fdm;
    const hw = lim.widthMm * 0.5;
    const hd = lim.depthMm * 0.5;
    this.shards = [];
    const step = Math.max(1, Math.floor(supSegs.length / MAX_SHARDS));
    for (let i = 0; i < supSegs.length && this.shards.length < MAX_SHARDS; i += step) {
      const s = supSegs[i];
      const px = s.x0 - hw;
      const py = s.z0 + 1;
      const pz = hd - s.y0;
      const ang = Math.atan2(pz, px) + (Math.random() - 0.5) * 0.8;
      const spd = 32 + Math.random() * 68;
      this.shards.push({
        px, py, pz,
        vx: Math.cos(ang) * spd,
        vy: 30 + Math.random() * 58,
        vz: Math.sin(ang) * spd,
        rx: Math.random() * Math.PI,
        ry: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 12,
        scale: 0.7 + Math.random() * 1.1,
      });
    }
    this.mesh.count = this.shards.length;
    this.mesh.visible = true;
    this.mat.opacity = 0.92;
    this.elapsed = 0;
    this.active = true;
    return true;
  }

  reset() {
    this.active = false;
    this.elapsed = 0;
    this.shards = [];
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mat.opacity = 0;
    this.dummy.position.set(0, -9999, 0);
    this.dummy.scale.setScalar(0.001);
    this.dummy.updateMatrix();
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  step(dt) {
    if (!this.active) return;
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / 1.4);
    for (let i = 0; i < this.shards.length; i++) {
      const sh = this.shards[i];
      sh.vy -= 140 * dt;
      sh.px += sh.vx * dt;
      sh.py = Math.max(0.5, sh.py + sh.vy * dt);
      sh.pz += sh.vz * dt;
      sh.rx += sh.vr * dt;
      sh.ry += sh.vr * 0.8 * dt;
      this.dummy.position.set(sh.px, sh.py, sh.pz);
      this.dummy.rotation.set(sh.rx, sh.ry, 0);
      this.dummy.scale.setScalar(sh.scale * (1 - t * 0.6));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mat.opacity = Math.max(0, 0.92 * (1 - t));
    if (t >= 1) {
      this.reset();
    }
  }

  dispose() {
    this.reset();
    this.group.remove(this.mesh);
    this.geo.dispose();
    this.mat.dispose();
  }
}
