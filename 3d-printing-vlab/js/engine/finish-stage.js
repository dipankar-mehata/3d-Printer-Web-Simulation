import * as THREE from 'three';

const PARTICLE_COUNT = 160;

export class FinishStage {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'FinishInspectionStage';
    this.group.visible = false;

    this.plinthMat = new THREE.MeshStandardMaterial({ color: 0xe2e6ee, roughness: 0.44, metalness: 0.14 });
    this.ringMat = new THREE.MeshStandardMaterial({ color: 0x3b4252, roughness: 0.32, metalness: 0.55 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(126, 130, 8, 56), this.plinthMat);
    disc.position.y = -4.1;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(127, 1.4, 10, 56), this.ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.5;
    this.group.add(disc, ring);

    // SLS loose powder cake & dust burst
    this.powderMat = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, transparent: true, opacity: 0.48, roughness: 0.95, depthWrite: false });
    this.powderCake = new THREE.Mesh(new THREE.BoxGeometry(64, 24, 64), this.powderMat);
    this.powderCake.position.y = 12;
    this.powderCake.visible = false;
    this.group.add(this.powderCake);

    this.dustGeo = new THREE.IcosahedronGeometry(1.1, 0);
    this.dustMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, transparent: true, opacity: 0.85, roughness: 0.9 });
    this.dustMesh = new THREE.InstancedMesh(this.dustGeo, this.dustMat, PARTICLE_COUNT);
    this.dustMesh.frustumCulled = false;
    this.dustMesh.count = 0;
    this.group.add(this.dustMesh);

    // Dynamically sized SLA IPA Wash Tank
    this.washGroup = new THREE.Group();
    this.washGroup.visible = false;
    this.tankMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.22, roughness: 0.1, depthWrite: false, side: THREE.DoubleSide });
    this.ipaMat = new THREE.MeshStandardMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.22, roughness: 0.08, depthWrite: false });
    this.tankBox = new THREE.Mesh(new THREE.BoxGeometry(110, 80, 110), this.tankMat);
    this.ipaFill = new THREE.Mesh(new THREE.BoxGeometry(104, 66, 104), this.ipaMat);
    this.washGroup.add(this.tankBox, this.ipaFill);
    this.group.add(this.washGroup);

    // Dynamically sized SLA 405nm UV Cure Chamber with Top-Down UV LEDs & Beams
    this.uvGroup = new THREE.Group();
    this.uvGroup.visible = false;
    this.uvShellMat = new THREE.MeshStandardMaterial({ color: 0x1e2230, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
    this.uvBarMat = new THREE.MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.9 });
    this.uvTopMat = new THREE.MeshBasicMaterial({ color: 0xc4b5fd, transparent: true, opacity: 0.95 });
    this.uvBeamMat = new THREE.MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    this.uvDome = new THREE.Mesh(new THREE.CylinderGeometry(86, 86, 110, 32, 1, true), this.uvShellMat);
    this.uvCap = new THREE.Mesh(new THREE.CylinderGeometry(88, 88, 5, 32), this.ringMat);
    this.uvCone = new THREE.Mesh(new THREE.CylinderGeometry(36, 76, 104, 24, 1, true), this.uvBeamMat);
    this.uvGroup.add(this.uvDome, this.uvCap, this.uvCone);
    this.uvBars = [];
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(3.2, 96, 3.2), this.uvBarMat);
      this.uvBars.push(b);
      this.uvGroup.add(b);
    }
    this.topLeds = [];
    for (let i = 0; i < 7; i++) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(5, 4, 3.5, 12), this.uvTopMat);
      this.topLeds.push(l);
      this.uvGroup.add(l);
    }
    this.group.add(this.uvGroup);

    this.animMode = 'none';
    this.elapsed = 0;
    this.onDone = null;
    this.particles = [];
    this.dummy = new THREE.Object3D();
  }

  resizeForBox(box) {
    const size = new THREE.Vector3(40, 30, 40);
    if (box && !box.isEmpty()) box.getSize(size);
    const padXY = Math.max(20, Math.max(size.x, size.z) * 0.25);
    const padZ = Math.max(25, size.y * 0.25);
    const tankW = Math.max(108, size.x + 2 * padXY);
    const tankD = Math.max(108, size.z + 2 * padXY);
    const tankH = Math.max(72, size.y + 2 * padZ);
    const liqH = Math.min(tankH - 4, Math.max(58, size.y + padZ * 0.85));

    this.tankBox.geometry.dispose();
    this.tankBox.geometry = new THREE.BoxGeometry(tankW, tankH, tankD);
    this.tankBox.position.y = tankH * 0.5;
    this.ipaFill.geometry.dispose();
    this.ipaFill.geometry = new THREE.BoxGeometry(tankW - 6, liqH, tankD - 6);
    this.ipaFill.position.y = liqH * 0.5;

    const r = Math.max(172, size.x + 2 * padXY, size.z + 2 * padXY) * 0.5;
    const ch = Math.max(108, size.y + 2 * padZ);
    this.uvDome.geometry.dispose();
    this.uvDome.geometry = new THREE.CylinderGeometry(r, r, ch, 32, 1, true);
    this.uvDome.position.y = ch * 0.5;
    this.uvCap.geometry.dispose();
    this.uvCap.geometry = new THREE.CylinderGeometry(r + 2, r + 2, 5, 32);
    this.uvCap.position.y = ch + 1;
    this.uvCone.geometry.dispose();
    this.uvCone.geometry = new THREE.CylinderGeometry(r * 0.42, r * 0.85, ch - 4, 24, 1, true);
    this.uvCone.position.y = ch * 0.5;
    for (let i = 0; i < this.uvBars.length; i++) {
      const a = (i / this.uvBars.length) * Math.PI * 2;
      this.uvBars[i].scale.y = (ch - 10) / 96;
      this.uvBars[i].position.set(Math.cos(a) * (r - 6), ch * 0.5, Math.sin(a) * (r - 6));
    }
    this.topLeds[0].position.set(0, ch - 3, 0);
    for (let i = 1; i < this.topLeds.length; i++) {
      const a = ((i - 1) / (this.topLeds.length - 1)) * Math.PI * 2;
      this.topLeds[i].position.set(Math.cos(a) * r * 0.42, ch - 3, Math.sin(a) * r * 0.42);
    }
    this.powderCake.scale.set(Math.max(1, size.x / 52), Math.max(1, size.y / 22), Math.max(1, size.z / 52));
    this.powderCake.position.y = Math.max(12, size.y * 0.5);
  }

  setTheme(mode) {
    this.plinthMat.color.setHex(mode === 'dark' ? 0x222631 : 0xe2e6ee);
    this.ringMat.color.setHex(mode === 'dark' ? 0x525866 : 0x3b4252);
  }

  syncState(visible, opts = {}) {
    this.group.visible = visible;
    if (!visible) {
      this.stop();
      this.powderCake.visible = false;
      return;
    }
    this.powderCake.visible = opts.processType === 'sls' && !opts.slsPowderCleared;
    this.powderMat.opacity = 0.48;
  }

  startAnimation(mode, onDone) {
    this.stop();
    this.animMode = mode;
    this.elapsed = 0;
    this.onDone = onDone;
    if (mode === 'sls_dust') {
      this.powderCake.visible = true;
      this.particles = Array.from({ length: PARTICLE_COUNT }, () => {
        const a = Math.random() * Math.PI * 2;
        const spd = 35 + Math.random() * 68;
        return {
          px: Math.cos(a) * 18, py: 4 + Math.random() * 22, pz: Math.sin(a) * 18,
          vx: Math.cos(a) * spd, vy: 20 + Math.random() * 44, vz: Math.sin(a) * spd,
          scale: 0.8 + Math.random() * 1.4,
        };
      });
      this.dustMesh.count = PARTICLE_COUNT;
    } else if (mode === 'sla_wash') {
      this.washGroup.visible = true;
    } else if (mode === 'sla_cure') {
      this.uvGroup.visible = true;
    }
  }

  step(dt, contentGroup) {
    if (!this.group.visible || this.animMode === 'none') return;
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / 1.6);

    if (this.animMode === 'sls_dust') {
      this.powderMat.opacity = Math.max(0, 0.48 * (1 - t * 1.25));
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        p.px += p.vx * dt;
        p.py += p.vy * dt;
        p.pz += p.vz * dt;
        this.dummy.position.set(p.px, p.py, p.pz);
        this.dummy.scale.setScalar(Math.max(0.05, p.scale * (1 - t * 0.7)));
        this.dummy.updateMatrix();
        this.dustMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.dustMesh.instanceMatrix.needsUpdate = true;
      this.dustMat.opacity = Math.max(0, 0.85 * (1 - t));
      if (t >= 1) this.powderCake.visible = false;
    } else if (this.animMode === 'sla_wash') {
      contentGroup.rotation.y = t * Math.PI * 2;
      contentGroup.position.y = Math.sin(t * Math.PI) * 14;
    } else if (this.animMode === 'sla_cure') {
      contentGroup.rotation.y = t * Math.PI * 4;
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 14);
      this.uvBarMat.opacity = 0.65 + 0.35 * pulse;
      this.uvTopMat.opacity = 0.6 + 0.4 * pulse;
      this.uvBeamMat.opacity = 0.14 + 0.2 * pulse;
    }

    if (t >= 1) {
      const doneMode = this.animMode;
      const cb = this.onDone;
      this.stop();
      contentGroup.position.set(0, 0, 0);
      contentGroup.rotation.set(0, 0, 0);
      if (cb) cb(doneMode);
    }
  }

  stop() {
    this.animMode = 'none';
    this.dustMesh.count = 0;
    this.washGroup.visible = false;
    this.uvGroup.visible = false;
    this.onDone = null;
  }

  dispose() {
    this.stop();
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    this.plinthMat.dispose();
    this.ringMat.dispose();
    this.powderMat.dispose();
    this.dustGeo.dispose();
    this.dustMat.dispose();
    this.tankMat.dispose();
    this.ipaMat.dispose();
    this.uvShellMat.dispose();
    this.uvBarMat.dispose();
    this.uvTopMat.dispose();
    this.uvBeamMat.dispose();
  }
}
