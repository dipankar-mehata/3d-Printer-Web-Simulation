import * as THREE from 'three';

export type MjMode = 'mono' | 'dual' | 'multicolor';
export type MjPhase = 'jetting' | 'curing' | 'leveling' | 'dissolve';

export class MaterialJettingRig {
  public readonly root = new THREE.Group();
  private readonly carriage = new THREE.Group();
  private readonly uvLampMat: THREE.MeshBasicMaterial;
  private readonly trayGroup = new THREE.Group();
  private readonly partLayers: THREE.Mesh[] = [];
  private readonly supportLayers: THREE.Mesh[] = [];
  private readonly droplets: THREE.InstancedMesh;
  private readonly dropletGeo: THREE.SphereGeometry;
  private readonly dropletMat: THREE.MeshStandardMaterial;
  private readonly dummy = new THREE.Object3D();
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private phase: MjPhase = 'jetting';
  private mjMode: MjMode = 'dual';
  private exploded = 0;
  private t = 0;
  private dissolveT = 0;

  constructor() {
    this.root.name = 'MaterialJettingRig';

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.6 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.85 });
    const trayMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.35 });
    this.uvLampMat = new THREE.MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.45 });
    this.dropletGeo = new THREE.SphereGeometry(0.18, 6, 6);
    this.dropletMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.25 });
    this.disposables.push(frameMat, railMat, trayMat, this.uvLampMat, this.dropletGeo, this.dropletMat);

    // Base & gantry frame
    const base = new THREE.Mesh(new THREE.BoxGeometry(16, 1.2, 12), frameMat);
    base.position.set(0, -0.6, 0);
    this.root.add(base);

    const railGeo = new THREE.CylinderGeometry(0.18, 0.18, 15, 12);
    const railA = new THREE.Mesh(railGeo, railMat);
    railA.rotation.z = Math.PI / 2;
    railA.position.set(0, 6.2, -3.5);
    const railB = railA.clone();
    railB.position.set(0, 6.2, 3.5);
    this.root.add(railA, railB);

    // Build tray (Z-axis lowering)
    const tray = new THREE.Mesh(new THREE.BoxGeometry(10, 0.6, 8), trayMat);
    tray.position.set(0, 0.3, 0);
    this.trayGroup.add(tray);

    // Stacked model + soluble support layers
    const layerCount = 6;
    for (let i = 0; i < layerCount; i++) {
      const matColor = i % 2 === 0 ? 0x0ea5e9 : 0x2563eb;
      const partMat = new THREE.MeshStandardMaterial({ color: matColor, roughness: 0.3, metalness: 0.1 });
      const partMesh = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.42, 3.2), partMat);
      partMesh.position.set(-0.6 + (i >= 3 ? 1.2 : 0), 0.8 + i * 0.45, 0);
      this.partLayers.push(partMesh);
      this.trayGroup.add(partMesh);
      this.disposables.push(partMat);

      if (i >= 3) {
        const supMat = new THREE.MeshStandardMaterial({
          color: 0xfbbf24,
          transparent: true,
          opacity: 0.82,
          roughness: 0.6,
        });
        const supMesh = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.42, 2.8), supMat);
        supMesh.position.set(1.9, 0.8 + (i - 3) * 0.45, 0);
        this.supportLayers.push(supMesh);
        this.trayGroup.add(supMesh);
        this.disposables.push(supMat);
      }
    }
    this.root.add(this.trayGroup);

    // Printhead carriage + UV curing lamps + leveling roller
    const headBody = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.4, 5.4), frameMat);
    headBody.position.set(0, 6.2, 0);
    const uvLeft = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.8, 4.8), this.uvLampMat);
    uvLeft.position.set(-1.35, 5.85, 0);
    const uvRight = uvLeft.clone();
    uvRight.position.set(1.35, 5.85, 0);
    const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 5.2, 14), railMat);
    roller.rotation.x = Math.PI / 2;
    roller.position.set(0, 5.25, 0);
    this.carriage.add(headBody, uvLeft, uvRight, roller);
    this.root.add(this.carriage);

    // Instanced microscopic droplets
    this.droplets = new THREE.InstancedMesh(this.dropletGeo, this.dropletMat, 36);
    this.droplets.frustumCulled = false;
    this.root.add(this.droplets);
  }

  public setMode(mode: MjMode): void {
    this.mjMode = mode;
    const palette = [0x0ea5e9, 0x10b981, 0xf59e0b, 0xec4899, 0x6366f1, 0x14b8a6];
    this.partLayers.forEach((m, i) => {
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mode === 'mono') mat.color.setHex(0x64748b);
      else if (mode === 'dual') mat.color.setHex(i >= 3 ? 0x10b981 : 0x0ea5e9);
      else mat.color.setHex(palette[i % palette.length]!);
    });
  }

  public setPhase(phase: MjPhase): void {
    this.phase = phase;
    if (phase !== 'dissolve') this.dissolveT = 0;
  }

  public setExploded(factor: number): void {
    this.exploded = Math.max(0, Math.min(1, factor));
  }

  public step(dtSec: number, playing: boolean): void {
    if (playing) this.t += dtSec;
    const sweepX = Math.sin(this.t * 1.4) * 4.5;
    this.carriage.position.set(sweepX, this.exploded * 2.2, 0);

    // UV lamps flash during curing or sweeping
    const uvActive = this.phase === 'curing' || this.phase === 'jetting';
    this.uvLampMat.opacity = uvActive ? 0.55 + 0.4 * Math.abs(Math.sin(this.t * 8)) : 0.15;

    // Microscopic droplet shower under carriage during jetting
    if (this.phase === 'jetting') {
      for (let i = 0; i < 36; i++) {
        const dropFall = ((this.t * 5.5 + i * 0.19) % 1) * 3.8;
        this.dummy.position.set(
          sweepX + ((i % 6) - 2.5) * 0.28,
          5.3 - dropFall,
          (Math.floor(i / 6) - 2.5) * 0.72,
        );
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        this.droplets.setMatrixAt(i, this.dummy.matrix);
      }
      this.droplets.count = 36;
      this.droplets.instanceMatrix.needsUpdate = true;
    } else {
      this.droplets.count = 0;
    }

    // Dissolve soluble support animation
    if (this.phase === 'dissolve') {
      if (playing) this.dissolveT = Math.min(1, this.dissolveT + dtSec * 0.65);
      this.supportLayers.forEach((m) => {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.opacity = Math.max(0, 0.82 * (1 - this.dissolveT));
        m.visible = mat.opacity > 0.02;
      });
    } else {
      this.supportLayers.forEach((m) => {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.opacity = 0.82;
        m.visible = true;
      });
    }
    void this.mjMode;
  }

  public dispose(): void {
    this.root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.disposables.forEach((d) => d.dispose());
  }
}
