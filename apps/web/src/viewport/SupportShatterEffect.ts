import * as THREE from 'three';
import { FeatureTypeCode, type GcodeTimeline } from '@lab/protocol';

interface ShatterShardState {
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  wx: number;
  wy: number;
  wz: number;
  sx: number;
  sy: number;
  sz: number;
  delaySec: number;
}

const MAX_SHARDS = 240;
// Visual-scale gravity derived from Earth standard -9.81 m/s² for millimeter viewport dynamics
const SHATTER_GRAVITY_MM_S2 = -9.81 * 48;

export class SupportShatterEffect {
  public readonly group = new THREE.Group();
  private readonly geometry: THREE.OctahedronGeometry;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly instancedMesh: THREE.InstancedMesh;
  private shards: ShatterShardState[] = [];
  private active = false;
  private elapsedSec = 0;
  private readonly durationSec = 1.65;
  private readonly dummy = new THREE.Object3D();

  constructor() {
    this.group.name = 'SupportShatterEffectGroup';
    this.geometry = new THREE.OctahedronGeometry(1, 0);
    this.material = new THREE.MeshStandardMaterial({
      color: 0xdce4ee,
      roughness: 0.14,
      metalness: 0.28,
      emissive: 0xffffff,
      emissiveIntensity: 0,
      transparent: true,
      opacity: 0.94,
    });
    this.instancedMesh = new THREE.InstancedMesh(this.geometry, this.material, MAX_SHARDS);
    this.instancedMesh.frustumCulled = false;
    this.instancedMesh.count = 0;
    this.instancedMesh.castShadow = false;
    this.group.add(this.instancedMesh);
  }

  public isActive(): boolean {
    return this.active;
  }

  public startFromTimeline(
    timeline: GcodeTimeline | null,
    bedSizeMm: [number, number],
    supportsEnabled = true,
  ): boolean {
    if (!supportsEnabled || !timeline || timeline.segments.length === 0) {
      return false;
    }

    const halfX = bedSizeMm[0] * 0.5;
    const halfY = bedSizeMm[1] * 0.5;
    const supportPts: [number, number, number][] = [];

    for (let i = 0; i < timeline.segments.length; i++) {
      const seg = timeline.segments[i]!;
      if (seg.featureType === FeatureTypeCode.SUPPORT) {
        supportPts.push([
          (seg.x0 + seg.x1) * 0.5 - halfX,
          Math.max(0.5, (seg.z0 + seg.z1) * 0.5),
          halfY - (seg.y0 + seg.y1) * 0.5,
        ]);
      }
    }

    if (supportPts.length === 0) {
      return false;
    }

    // Compute centroid of support points so fracture radiates cleanly outward
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const p of supportPts) {
      cx += p[0];
      cy += p[1];
      cz += p[2];
    }
    cx /= supportPts.length;
    cy /= supportPts.length;
    cz /= supportPts.length;

    const shardCount = Math.min(MAX_SHARDS, Math.max(150, Math.min(260, supportPts.length)));
    this.shards = [];

    // Deterministic PRNG for clean jitter
    let seed = 0x9e3779b9;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    for (let s = 0; s < shardCount; s++) {
      const sampleIdx = Math.floor((s / shardCount) * supportPts.length);
      const pt = supportPts[sampleIdx]!;
      const dx = pt[0] - cx + (rand() - 0.5) * 8;
      const dz = pt[2] - cz + (rand() - 0.5) * 8;
      const radialLen = Math.max(1, Math.hypot(dx, dz));
      const speed = 42 + rand() * 88;
      this.shards.push({
        px: pt[0] + (rand() - 0.5) * 2.2,
        py: pt[1] + (rand() - 0.5) * 2.0,
        pz: pt[2] + (rand() - 0.5) * 2.2,
        vx: (dx / radialLen) * speed + (rand() - 0.5) * 28,
        vy: 38 + rand() * 96,
        vz: (dz / radialLen) * speed + (rand() - 0.5) * 28,
        rx: rand() * Math.PI * 2,
        ry: rand() * Math.PI * 2,
        rz: rand() * Math.PI * 2,
        wx: (rand() - 0.5) * 14,
        wy: (rand() - 0.5) * 14,
        wz: (rand() - 0.5) * 14,
        sx: 1.0 + rand() * 2.2,
        sy: 0.7 + rand() * 2.0,
        sz: 0.8 + rand() * 2.2,
        delaySec: rand() * 0.08,
      });
    }

    this.instancedMesh.count = shardCount;
    this.elapsedSec = 0;
    this.active = true;
    this.material.opacity = 0.96;
    this.material.emissiveIntensity = 0.65;
    this.updateMatrices(0);
    return true;
  }

  public step(dtSec: number): boolean {
    if (!this.active) return false;
    const safeDt = Math.max(0.001, Math.min(0.05, dtSec));
    this.elapsedSec += safeDt;

    // Brief crystalline fracture flash (0..0.14s) before radial shatter & floor bounce
    const flashT = Math.max(0, 1 - this.elapsedSec / 0.14);
    this.material.emissiveIntensity = flashT * 0.75;

    for (let i = 0; i < this.shards.length; i++) {
      const sh = this.shards[i]!;
      if (this.elapsedSec < sh.delaySec) continue;
      sh.vy += SHATTER_GRAVITY_MM_S2 * safeDt;
      sh.px += sh.vx * safeDt;
      sh.py += sh.vy * safeDt;
      sh.pz += sh.vz * safeDt;

      // Floor bounce at inspection stage surface y = 0
      const floorY = sh.sy * 0.65;
      if (sh.py <= floorY) {
        sh.py = floorY;
        sh.vy = Math.abs(sh.vy) * 0.42;
        sh.vx *= 0.76;
        sh.vz *= 0.76;
        sh.wx *= 0.7;
        sh.wz *= 0.7;
      }

      sh.rx += sh.wx * safeDt;
      sh.ry += sh.wy * safeDt;
      sh.rz += sh.wz * safeDt;
    }

    const fadeStart = this.durationSec * 0.66;
    if (this.elapsedSec >= fadeStart) {
      const remFrac = 1 - (this.elapsedSec - fadeStart) / (this.durationSec - fadeStart);
      this.material.opacity = Math.max(0, remFrac);
    }

    this.updateMatrices(
      this.elapsedSec >= fadeStart
        ? Math.max(0.15, 1 - (this.elapsedSec - fadeStart) / (this.durationSec - fadeStart))
        : 1,
    );

    if (this.elapsedSec >= this.durationSec) {
      this.stop();
      return true;
    }
    return false;
  }

  private updateMatrices(scaleMult: number): void {
    for (let i = 0; i < this.shards.length; i++) {
      const sh = this.shards[i]!;
      this.dummy.position.set(sh.px, sh.py, sh.pz);
      this.dummy.rotation.set(sh.rx, sh.ry, sh.rz);
      this.dummy.scale.set(sh.sx * scaleMult, sh.sy * scaleMult, sh.sz * scaleMult);
      this.dummy.updateMatrix();
      this.instancedMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.instancedMesh.instanceMatrix.needsUpdate = true;
  }

  public stop(): void {
    this.active = false;
    this.shards = [];
    this.instancedMesh.count = 0;
  }

  public dispose(): void {
    this.stop();
    this.geometry.dispose();
    this.material.dispose();
  }
}
