import * as THREE from 'three';

export type BjPowderType = 'metal' | 'sand' | 'ceramic';
export type BjPhase = 'recoat' | 'binder' | 'cure' | 'depowder' | 'sinter';

const POWDER_COLORS: Record<BjPowderType, number> = {
  metal: 0x9ca3af,
  sand: 0xd6bfa0,
  ceramic: 0xe5e7eb,
};

export class BinderJettingRig {
  public readonly root = new THREE.Group();
  private readonly powderMat: THREE.MeshStandardMaterial;
  private readonly greenPartMat: THREE.MeshStandardMaterial;
  private readonly roller = new THREE.Mesh();
  private readonly printhead = new THREE.Group();
  private readonly droplets: THREE.InstancedMesh;
  private readonly dropletGeo: THREE.SphereGeometry;
  private readonly dropletMat: THREE.MeshStandardMaterial;
  private readonly supplyBedMesh: THREE.Mesh;
  private readonly buildPowderMesh: THREE.Mesh;
  private readonly greenPartMesh: THREE.Mesh;
  private readonly dummy = new THREE.Object3D();
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private phase: BjPhase = 'recoat';
  private t = 0;
  private exploded = 0;
  private basePowderHex = POWDER_COLORS.metal;

  constructor() {
    this.root.name = 'BinderJettingRig';

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.6 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.85 });
    this.powderMat = new THREE.MeshStandardMaterial({ color: this.basePowderHex, roughness: 0.92, metalness: 0.1 });
    this.greenPartMat = new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      roughness: 0.65,
      metalness: 0.15,
      emissive: 0x000000,
      emissiveIntensity: 0,
    });
    this.dropletGeo = new THREE.SphereGeometry(0.16, 6, 6);
    this.dropletMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.2 });
    this.disposables.push(frameMat, railMat, this.powderMat, this.greenPartMat, this.dropletGeo, this.dropletMat);

    // Base housing
    const housing = new THREE.Mesh(new THREE.BoxGeometry(16, 1.4, 10), frameMat);
    housing.position.set(0, -0.7, 0);
    this.root.add(housing);

    // Left: Powder supply bed
    this.supplyBedMesh = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.4, 7.2), this.powderMat);
    this.supplyBedMesh.position.set(-4.2, 0.7, 0);
    this.root.add(this.supplyBedMesh);

    // Right: Build powder bed
    this.buildPowderMesh = new THREE.Mesh(new THREE.BoxGeometry(6.2, 1.3, 7.2), this.powderMat);
    this.buildPowderMesh.position.set(3.4, 0.65, 0);
    this.root.add(this.buildPowderMesh);

    // Bound green part inside build bed
    this.greenPartMesh = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.5, 3.4), this.greenPartMat);
    this.greenPartMesh.position.set(3.4, 0.9, 0);
    this.root.add(this.greenPartMesh);

    // Recoater roller
    this.roller = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 7.6, 16), railMat);
    this.roller.rotation.x = Math.PI / 2;
    this.roller.position.set(-1.5, 1.75, 0);
    this.root.add(this.roller);

    // Inkjet binder printhead carriage
    const headBody = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.3, 5.2), frameMat);
    headBody.position.set(3.4, 5.6, 0);
    this.printhead.add(headBody);
    this.root.add(this.printhead);

    // Binder droplets (room-temperature indicator)
    this.droplets = new THREE.InstancedMesh(this.dropletGeo, this.dropletMat, 30);
    this.droplets.frustumCulled = false;
    this.root.add(this.droplets);
  }

  public setPowderType(type: BjPowderType): void {
    this.basePowderHex = POWDER_COLORS[type];
    this.powderMat.color.setHex(this.basePowderHex);
  }

  public setPhase(phase: BjPhase): void {
    this.phase = phase;
  }

  public setExploded(factor: number): void {
    this.exploded = Math.max(0, Math.min(1, factor));
  }

  public step(dtSec: number, playing: boolean): void {
    if (playing) this.t += dtSec;

    // Recoater sweeps across from supply bed to build bed
    const recX = this.phase === 'recoat' ? -6 + ((this.t * 3.2) % 12.5) : -6.5;
    this.roller.position.set(recX, 1.75 + this.exploded * 1.4, 0);
    this.roller.rotation.y = this.phase === 'recoat' ? this.t * 6 : 0;

    // Printhead sweeps over build bed during binder jetting
    const headX = this.phase === 'binder' ? 3.4 + Math.sin(this.t * 2.0) * 2.2 : 3.4;
    this.printhead.position.set(headX - 3.4, this.exploded * 2.2, 0);

    if (this.phase === 'binder') {
      for (let i = 0; i < 30; i++) {
        const dropFall = ((this.t * 5.0 + i * 0.23) % 1) * 3.6;
        this.dummy.position.set(
          headX + ((i % 5) - 2) * 0.26,
          4.9 - dropFall,
          (Math.floor(i / 5) - 2.5) * 0.65,
        );
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        this.droplets.setMatrixAt(i, this.dummy.matrix);
      }
      this.droplets.count = 30;
      this.droplets.instanceMatrix.needsUpdate = true;
    } else {
      this.droplets.count = 0;
    }

    // Depowder hides surrounding loose powder to expose green part
    const depowdered = this.phase === 'depowder' || this.phase === 'sinter';
    this.buildPowderMesh.visible = !depowdered;
    this.supplyBedMesh.position.y = 0.7 - this.exploded * 0.6;

    // Furnace Sinter glow effect
    if (this.phase === 'sinter') {
      const glow = 0.45 + 0.35 * Math.sin(this.t * 5);
      this.greenPartMat.emissive.setHex(0xea580c);
      this.greenPartMat.emissiveIntensity = glow;
    } else {
      this.greenPartMat.emissive.setHex(0x000000);
      this.greenPartMat.emissiveIntensity = 0;
    }
  }

  public dispose(): void {
    this.root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    this.disposables.forEach((d) => d.dispose());
  }
}
