import * as THREE from 'three';

export type FinishAnimMode = 'none' | 'sls_dust' | 'sla_wash' | 'sla_cure';

interface ParticleState {
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
}

const PARTICLE_COUNT = 180;

export class FinishPostProcessStage {
  public readonly group = new THREE.Group();
  public readonly plinthGroup = new THREE.Group();

  private readonly plinthBaseMat: THREE.MeshStandardMaterial;
  private readonly plinthRingMat: THREE.MeshStandardMaterial;

  // SLS Unsintered Powder Cake & Flying Dust Particles
  private readonly powderCakeMesh: THREE.Mesh;
  private readonly powderCakeMat: THREE.MeshStandardMaterial;
  private readonly dustGeo: THREE.IcosahedronGeometry;
  private readonly dustMat: THREE.MeshStandardMaterial;
  private readonly dustInstanced: THREE.InstancedMesh;

  // SLA IPA Wash Tank + Rinsing Bubbles
  private readonly washTankGroup = new THREE.Group();
  private readonly tankWallMat: THREE.MeshStandardMaterial;
  private readonly ipaLiquidMat: THREE.MeshStandardMaterial;
  private readonly bubbleGeo: THREE.SphereGeometry;
  private readonly bubbleMat: THREE.MeshStandardMaterial;
  private readonly bubbleInstanced: THREE.InstancedMesh;

  // SLA 405nm UV Curing Chamber + Rotating Turntable + Top-Down UV Lights
  private readonly uvChamberGroup = new THREE.Group();
  private readonly uvBarMat: THREE.MeshBasicMaterial;
  private readonly uvTopLedMat: THREE.MeshBasicMaterial;
  private readonly uvTopBeamMat: THREE.MeshBasicMaterial;
  private readonly uvChamberShellMat: THREE.MeshStandardMaterial;

  private animMode: FinishAnimMode = 'none';
  private animElapsedSec = 0;
  private readonly animDurationSec = 1.65;
  private particles: ParticleState[] = [];
  private readonly dummy = new THREE.Object3D();
  private onAnimDone: ((mode: FinishAnimMode) => void) | null = null;

  constructor() {
    this.group.name = 'FinishInspectionStageRoot';

    // 1. Sleek Studio Inspection Turntable Plinth (top surface flush at y = 0)
    this.plinthBaseMat = new THREE.MeshStandardMaterial({
      color: 0xe4e6eb,
      roughness: 0.42,
      metalness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    });
    this.plinthRingMat = new THREE.MeshStandardMaterial({
      color: 0x3b3f4a,
      roughness: 0.35,
      metalness: 0.55,
    });

    const deckDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(122, 126, 8, 64),
      this.plinthBaseMat,
    );
    deckDisc.position.set(0, -4.1, 0);
    deckDisc.receiveShadow = true;

    const bevelRing = new THREE.Mesh(
      new THREE.TorusGeometry(123, 1.4, 12, 64),
      this.plinthRingMat,
    );
    bevelRing.rotation.x = Math.PI / 2;
    bevelRing.position.set(0, -0.4, 0);

    const lowerShadowBase = new THREE.Mesh(
      new THREE.CylinderGeometry(108, 114, 6, 48),
      this.plinthRingMat,
    );
    lowerShadowBase.position.set(0, -11, 0);

    this.plinthGroup.add(deckDisc, bevelRing, lowerShadowBase);
    this.group.add(this.plinthGroup);

    // 2. SLS Loose Powder Residue Coat & Dust InstancedMesh
    this.powderCakeMat = new THREE.MeshStandardMaterial({
      color: 0xdfe3e8,
      transparent: true,
      opacity: 0.52,
      roughness: 0.94,
      metalness: 0.0,
      depthWrite: false,
    });
    this.powderCakeMesh = new THREE.Mesh(new THREE.BoxGeometry(58, 14, 58), this.powderCakeMat);
    this.powderCakeMesh.position.set(0, 7, 0);
    this.powderCakeMesh.visible = false;
    this.group.add(this.powderCakeMesh);

    this.dustGeo = new THREE.IcosahedronGeometry(1.1, 0);
    this.dustMat = new THREE.MeshStandardMaterial({
      color: 0xe5e7eb,
      transparent: true,
      opacity: 0.85,
      roughness: 0.9,
    });
    this.dustInstanced = new THREE.InstancedMesh(this.dustGeo, this.dustMat, PARTICLE_COUNT);
    this.dustInstanced.frustumCulled = false;
    this.dustInstanced.count = 0;
    this.group.add(this.dustInstanced);

    // 3. SLA IPA Wash Tank (Translucent acrylic tank + crystal liquid + bubbles)
    this.tankWallMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.24,
      roughness: 0.08,
      metalness: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ipaLiquidMat = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.22,
      roughness: 0.08,
      metalness: 0.05,
      depthWrite: false,
    });
    const tankBox = new THREE.Mesh(new THREE.BoxGeometry(108, 72, 108), this.tankWallMat);
    tankBox.position.set(0, 36, 0);
    const liquidFill = new THREE.Mesh(new THREE.BoxGeometry(102, 58, 102), this.ipaLiquidMat);
    liquidFill.position.set(0, 29, 0);
    const rimMesh = new THREE.Mesh(new THREE.BoxGeometry(112, 4, 112), this.plinthRingMat);
    rimMesh.position.set(0, 72, 0);
    this.washTankGroup.add(tankBox, liquidFill, rimMesh);
    this.washTankGroup.visible = false;
    this.group.add(this.washTankGroup);

    this.bubbleGeo = new THREE.SphereGeometry(0.95, 8, 8);
    this.bubbleMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.78,
      roughness: 0.1,
    });
    this.bubbleInstanced = new THREE.InstancedMesh(this.bubbleGeo, this.bubbleMat, PARTICLE_COUNT);
    this.bubbleInstanced.frustumCulled = false;
    this.bubbleInstanced.count = 0;
    this.group.add(this.bubbleInstanced);

    // 4. SLA 405nm UV Curing Enclosure Chamber
    this.uvChamberShellMat = new THREE.MeshStandardMaterial({
      color: 0x1e2230,
      transparent: true,
      opacity: 0.2,
      roughness: 0.15,
      metalness: 0.3,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.uvBarMat = new THREE.MeshBasicMaterial({
      color: 0x8b5cf6,
      transparent: true,
      opacity: 0.9,
    });
    this.uvTopLedMat = new THREE.MeshBasicMaterial({
      color: 0xc4b5fd,
      transparent: true,
      opacity: 0.95,
    });
    this.uvTopBeamMat = new THREE.MeshBasicMaterial({
      color: 0x8b5cf6,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const cylinderDome = new THREE.Mesh(
      new THREE.CylinderGeometry(86, 86, 108, 32, 1, true),
      this.uvChamberShellMat,
    );
    cylinderDome.position.set(0, 54, 0);
    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(88, 88, 5, 32), this.plinthRingMat);
    topCap.position.set(0, 109, 0);
    const topLedPcb = new THREE.Mesh(new THREE.CylinderGeometry(74, 74, 2.5, 32), this.plinthRingMat);
    topLedPcb.position.set(0, 105.5, 0);
    this.uvChamberGroup.add(cylinderDome, topCap, topLedPcb);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(3.5, 92, 3.5), this.uvBarMat);
      bar.position.set(Math.cos(a) * 80, 52, Math.sin(a) * 80);
      this.uvChamberGroup.add(bar);
    }

    // Top-down 405nm UV LED array lenses projecting downward onto the object
    const topLedGeo = new THREE.CylinderGeometry(5.5, 4.5, 3.5, 14);
    const centerLed = new THREE.Mesh(topLedGeo, this.uvTopLedMat);
    centerLed.position.set(0, 103.5, 0);
    this.uvChamberGroup.add(centerLed);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const innerLed = new THREE.Mesh(topLedGeo, this.uvTopLedMat);
      innerLed.position.set(Math.cos(a) * 26, 103.5, Math.sin(a) * 26);
      this.uvChamberGroup.add(innerLed);
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const outerLed = new THREE.Mesh(topLedGeo, this.uvTopLedMat);
      outerLed.position.set(Math.cos(a) * 52, 103.5, Math.sin(a) * 52);
      this.uvChamberGroup.add(outerLed);
    }

    // Downward-projecting collimated UV light cone + vertical ray beams shining on the part
    const topUvCone = new THREE.Mesh(
      new THREE.CylinderGeometry(38, 76, 102, 24, 1, true),
      this.uvTopBeamMat,
    );
    topUvCone.position.set(0, 52, 0);
    this.uvChamberGroup.add(topUvCone);

    const topRayGeo = new THREE.CylinderGeometry(3.2, 7.5, 102, 10);
    const centerRay = new THREE.Mesh(topRayGeo, this.uvTopBeamMat);
    centerRay.position.set(0, 52, 0);
    this.uvChamberGroup.add(centerRay);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const ray = new THREE.Mesh(topRayGeo, this.uvTopBeamMat);
      ray.position.set(Math.cos(a) * 28, 52, Math.sin(a) * 28);
      this.uvChamberGroup.add(ray);
    }
    this.uvChamberGroup.visible = false;
    this.group.add(this.uvChamberGroup);

    this.group.visible = false;
  }

  public setThemeMode(mode: 'light' | 'dark'): void {
    this.plinthBaseMat.color.setHex(mode === 'dark' ? 0x222631 : 0xe4e6eb);
    this.plinthRingMat.color.setHex(mode === 'dark' ? 0x525866 : 0x3b3f4a);
  }

  public syncState(
    finishVisible: boolean,
    opts: { printerProcess: 'fdm' | 'sls' | 'sla'; slsPowderCleared: boolean },
  ): void {
    this.group.visible = finishVisible;
    if (!finishVisible) {
      this.stopAnimation();
      this.powderCakeMesh.visible = false;
      this.washTankGroup.visible = false;
      this.uvChamberGroup.visible = false;
      return;
    }

    if (this.animMode !== 'sls_dust') {
      this.powderCakeMesh.visible = opts.printerProcess === 'sls' && !opts.slsPowderCleared;
      this.powderCakeMat.opacity = 0.52;
    }
  }

  public startAnimation(
    mode: Exclude<FinishAnimMode, 'none'>,
    onComplete: (doneMode: FinishAnimMode) => void,
  ): void {
    this.stopAnimation();
    this.animMode = mode;
    this.animElapsedSec = 0;
    this.onAnimDone = onComplete;
    this.particles = [];

    let seed = mode === 'sls_dust' ? 1234567 : 7654321;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    if (mode === 'sls_dust') {
      this.powderCakeMesh.visible = true;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const angle = rand() * Math.PI * 2;
        const r = 6 + rand() * 34;
        const speed = 38 + rand() * 72;
        this.particles.push({
          px: Math.cos(angle) * r,
          py: 1 + rand() * 24,
          pz: Math.sin(angle) * r,
          vx: Math.cos(angle) * speed,
          vy: 18 + rand() * 48,
          vz: Math.sin(angle) * speed,
          scale: 0.9 + rand() * 1.6,
        });
      }
      this.dustInstanced.count = PARTICLE_COUNT;
      this.dustMat.opacity = 0.88;
    } else if (mode === 'sla_wash') {
      this.washTankGroup.visible = true;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const angle = rand() * Math.PI * 2;
        const r = 10 + rand() * 38;
        this.particles.push({
          px: Math.cos(angle) * r,
          py: 2 + rand() * 52,
          pz: Math.sin(angle) * r,
          vx: (rand() - 0.5) * 14,
          vy: 24 + rand() * 32,
          vz: (rand() - 0.5) * 14,
          scale: 0.7 + rand() * 1.1,
        });
      }
      this.bubbleInstanced.count = PARTICLE_COUNT;
      this.bubbleMat.opacity = 0.78;
    } else if (mode === 'sla_cure') {
      this.uvChamberGroup.visible = true;
      this.uvBarMat.opacity = 0.92;
      this.uvTopLedMat.opacity = 0.96;
      this.uvTopBeamMat.opacity = 0.24;
    }
  }

  public step(
    dtSec: number,
    clippingGroup: THREE.Object3D,
  ): void {
    if (!this.group.visible || this.animMode === 'none') return;
    const safeDt = Math.max(0.001, Math.min(0.05, dtSec));
    this.animElapsedSec += safeDt;
    const t = Math.min(1, this.animElapsedSec / this.animDurationSec);

    if (this.animMode === 'sls_dust') {
      this.powderCakeMat.opacity = Math.max(0, 0.52 * (1 - t * 1.25));
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i]!;
        p.px += p.vx * safeDt;
        p.py += p.vy * safeDt;
        p.pz += p.vz * safeDt;
        p.vx *= 0.985;
        p.vz *= 0.985;
        const sc = p.scale * (1 - t * 0.75);
        this.dummy.position.set(p.px, p.py, p.pz);
        this.dummy.scale.setScalar(Math.max(0.05, sc));
        this.dummy.updateMatrix();
        this.dustInstanced.setMatrixAt(i, this.dummy.matrix);
      }
      this.dustInstanced.instanceMatrix.needsUpdate = true;
      this.dustMat.opacity = Math.max(0, 0.88 * (1 - t));
      if (t >= 1) {
        this.powderCakeMesh.visible = false;
      }
    } else if (this.animMode === 'sla_wash') {
      // Submerge into translucent IPA bath, agitate/swirl cleanly, then lift above tank
      const sinkCurve = Math.sin(t * Math.PI);
      clippingGroup.position.set(0, 42 - sinkCurve * 28, 0);
      clippingGroup.rotation.set(0, t * Math.PI * 2, 0);
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i]!;
        p.py += p.vy * safeDt;
        if (p.py > 56) p.py = 3;
        this.dummy.position.set(
          p.px + Math.sin(this.animElapsedSec * 5 + i) * 1.8,
          p.py,
          p.pz + Math.cos(this.animElapsedSec * 5 + i) * 1.8,
        );
        this.dummy.scale.setScalar(p.scale);
        this.dummy.updateMatrix();
        this.bubbleInstanced.setMatrixAt(i, this.dummy.matrix);
      }
      this.bubbleInstanced.instanceMatrix.needsUpdate = true;
      this.bubbleMat.opacity = Math.max(0, 0.8 * Math.sin(t * Math.PI));
    } else if (this.animMode === 'sla_cure') {
      // Rotate part steadily inside 405nm UV chamber while side bars & top-down UV lights cure resin
      clippingGroup.position.set(0, 0, 0);
      clippingGroup.rotation.set(0, t * Math.PI * 4, 0);
      const pulse = 0.5 + 0.5 * Math.sin(this.animElapsedSec * 14);
      this.uvBarMat.opacity = 0.65 + 0.35 * pulse;
      this.uvTopLedMat.opacity = 0.6 + 0.4 * pulse;
      this.uvTopBeamMat.opacity = 0.14 + 0.2 * pulse;
    }

    if (t >= 1) {
      const doneMode = this.animMode;
      const cb = this.onAnimDone;
      this.stopAnimation();
      clippingGroup.position.set(0, 0, 0);
      clippingGroup.rotation.set(0, 0, 0);
      cb?.(doneMode);
    }
  }

  public isAnimating(): boolean {
    return this.animMode !== 'none';
  }

  public stopAnimation(): void {
    this.animMode = 'none';
    this.particles = [];
    this.dustInstanced.count = 0;
    this.bubbleInstanced.count = 0;
    this.washTankGroup.visible = false;
    this.uvChamberGroup.visible = false;
    this.onAnimDone = null;
  }

  public dispose(): void {
    this.stopAnimation();
    this.group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.plinthBaseMat.dispose();
    this.plinthRingMat.dispose();
    this.powderCakeMat.dispose();
    this.dustGeo.dispose();
    this.dustMat.dispose();
    this.tankWallMat.dispose();
    this.ipaLiquidMat.dispose();
    this.bubbleGeo.dispose();
    this.bubbleMat.dispose();
    this.uvChamberShellMat.dispose();
    this.uvBarMat.dispose();
    this.uvTopLedMat.dispose();
    this.uvTopBeamMat.dispose();
  }
}
