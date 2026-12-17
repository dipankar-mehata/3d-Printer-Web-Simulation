import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';

const INITIAL_BRANCH_CAPACITY = 1024;
const MAX_BRANCH_SEGMENTS = 32768;
const RADIAL_SIDES = 8;

/**
 * Progressive 3D organic tree support branch mesh builder.
 * Starts compact (1,024 segments) and dynamically doubles capacity up to 32,768
 * as 10-layer batches stream from slicer.worker.ts, updating via drawRange.
 */
export class SupportTreeMesh {
  public readonly group = new THREE.Group();
  private mesh: THREE.Mesh;
  private geometry!: THREE.BufferGeometry;
  private material: MeshStandardNodeMaterial;

  private capacity = INITIAL_BRANCH_CAPACITY;
  private positions!: Float32Array;
  private normals!: Float32Array;
  private indices!: Uint32Array;

  private posAttr!: THREE.BufferAttribute;
  private normAttr!: THREE.BufferAttribute;
  private idxAttr!: THREE.BufferAttribute;
  private segmentCount = 0;
  private bedSizeMm: [number, number] = [220, 220];

  constructor(bedSizeMm: [number, number] = [220, 220]) {
    this.bedSizeMm = bedSizeMm;
    this.group.name = 'OrganicTreeSupports';

    this.material = new MeshStandardNodeMaterial({
      color: 0x71717a,
      roughness: 0.52,
      metalness: 0.06,
      transparent: true,
      opacity: 0.78,
    });

    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
    this.allocateBuffers(INITIAL_BRANCH_CAPACITY);
  }

  private allocateBuffers(cap: number): void {
    const prevGeom = this.geometry;
    this.capacity = cap;
    this.positions = new Float32Array(cap * RADIAL_SIDES * 2 * 3);
    this.normals = new Float32Array(cap * RADIAL_SIDES * 2 * 3);
    this.indices = new Uint32Array(cap * RADIAL_SIDES * 6);

    const geom = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.normAttr = new THREE.BufferAttribute(this.normals, 3);
    this.idxAttr = new THREE.BufferAttribute(this.indices, 1);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.normAttr.setUsage(THREE.DynamicDrawUsage);

    geom.setAttribute('position', this.posAttr);
    geom.setAttribute('normal', this.normAttr);
    geom.setIndex(this.idxAttr);
    geom.setDrawRange(0, 0);

    this.geometry = geom;
    this.mesh.geometry = geom;
    prevGeom?.dispose();
  }

  private ensureCapacity(requiredSegments: number): void {
    if (requiredSegments <= this.capacity || this.capacity >= MAX_BRANCH_SEGMENTS) return;
    let nextCap = this.capacity;
    while (nextCap < requiredSegments && nextCap < MAX_BRANCH_SEGMENTS) {
      nextCap = Math.min(MAX_BRANCH_SEGMENTS, nextCap * 2);
    }
    const oldPos = this.positions;
    const oldNorm = this.normals;
    const oldIdx = this.indices;
    const existing = this.segmentCount;
    const vertsPerSeg = RADIAL_SIDES * 2;
    const indicesPerSeg = RADIAL_SIDES * 6;

    this.allocateBuffers(nextCap);
    if (existing > 0) {
      this.positions.set(oldPos.subarray(0, existing * vertsPerSeg * 3));
      this.normals.set(oldNorm.subarray(0, existing * vertsPerSeg * 3));
      this.indices.set(oldIdx.subarray(0, existing * indicesPerSeg));
      this.posAttr.needsUpdate = true;
      this.normAttr.needsUpdate = true;
      this.idxAttr.needsUpdate = true;
      this.geometry.setDrawRange(0, existing * indicesPerSeg);
    }
  }

  public appendSegments(packed: Float32Array): void {
    const count = Math.floor(packed.length / 8);
    if (count === 0) return;

    this.ensureCapacity(Math.min(MAX_BRANCH_SEGMENTS, this.segmentCount + count));

    const halfX = this.bedSizeMm[0] * 0.5;
    const halfY = this.bedSizeMm[1] * 0.5;
    const startSeg = this.segmentCount;
    const vertsPerSeg = RADIAL_SIDES * 2;
    const indicesPerSeg = RADIAL_SIDES * 6;

    for (let i = 0; i < count; i++) {
      if (this.segmentCount >= MAX_BRANCH_SEGMENTS) break;
      const base = i * 8;
      // Convert printer Z-up (x,y,z) -> Three.js Y-up
      let x0 = packed[base]! - halfX;
      let y0 = packed[base + 2]!;
      let z0 = halfY - packed[base + 1]!;
      let r0 = Math.max(0.25, packed[base + 3]!);

      let x1 = packed[base + 4]! - halfX;
      let y1 = packed[base + 6]!;
      let z1 = halfY - packed[base + 5]!;
      let r1 = Math.max(0.25, packed[base + 7]!);

      if (
        !Number.isFinite(x0) ||
        !Number.isFinite(y0) ||
        !Number.isFinite(z0) ||
        !Number.isFinite(r0) ||
        !Number.isFinite(x1) ||
        !Number.isFinite(y1) ||
        !Number.isFinite(z1) ||
        !Number.isFinite(r1)
      ) {
        continue;
      }

      // Canonicalize bottom-to-top (y0 <= y1) so face winding is ALWAYS outward (never inverted)
      if (y0 > y1) {
        [x0, x1] = [x1, x0];
        [y0, y1] = [y1, y0];
        [z0, z1] = [z1, z0];
        [r0, r1] = [r1, r0];
      }

      const dx = x1 - x0;
      const dy = y1 - y0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-3) continue;

      // Orthonormal frame (u, v) perpendicular to branch axis t for tilt-accurate cylindrical rings
      const tx = dx / len;
      const ty = dy / len;
      const tz = dz / len;
      const refX = Math.abs(tx) < 0.85 ? 1 : 0;
      const refZ = Math.abs(tx) < 0.85 ? 0 : 1;
      // u = normalize(ref x t)
      let ux = -refZ * ty;
      let uy = refZ * tx - refX * tz;
      let uz = refX * ty;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen;
      uy /= uLen;
      uz /= uLen;
      // v = t x u
      const vx = ty * uz - tz * uy;
      const vy = tz * ux - tx * uz;
      const vz = tx * uy - ty * ux;

      const segIdx = this.segmentCount;
      const vBase = segIdx * vertsPerSeg;

      for (let s = 0; s < RADIAL_SIDES; s++) {
        const theta = (s / RADIAL_SIDES) * Math.PI * 2;
        const ct = Math.cos(theta);
        const st = Math.sin(theta);

        const nx = ux * ct + vx * st;
        const ny = uy * ct + vy * st;
        const nz = uz * ct + vz * st;

        const v0 = vBase + s;
        const v1 = vBase + RADIAL_SIDES + s;

        this.positions[v0 * 3] = x0 + nx * r0;
        this.positions[v0 * 3 + 1] = y0 + ny * r0;
        this.positions[v0 * 3 + 2] = z0 + nz * r0;

        this.positions[v1 * 3] = x1 + nx * r1;
        this.positions[v1 * 3 + 1] = y1 + ny * r1;
        this.positions[v1 * 3 + 2] = z1 + nz * r1;

        this.normals[v0 * 3] = nx;
        this.normals[v0 * 3 + 1] = ny;
        this.normals[v0 * 3 + 2] = nz;

        this.normals[v1 * 3] = nx;
        this.normals[v1 * 3 + 1] = ny;
        this.normals[v1 * 3 + 2] = nz;
      }

      const iBase = segIdx * indicesPerSeg;
      for (let s = 0; s < RADIAL_SIDES; s++) {
        const next = (s + 1) % RADIAL_SIDES;
        const a = vBase + s;
        const b = vBase + next;
        const c = vBase + RADIAL_SIDES + next;
        const d = vBase + RADIAL_SIDES + s;
        const idxOff = iBase + s * 6;
        this.indices[idxOff] = a;
        this.indices[idxOff + 1] = c;
        this.indices[idxOff + 2] = b;
        this.indices[idxOff + 3] = a;
        this.indices[idxOff + 4] = d;
        this.indices[idxOff + 5] = c;
      }

      this.segmentCount += 1;
    }

    const added = this.segmentCount - startSeg;
    if (added > 0) {
      const vStart = startSeg * vertsPerSeg;
      const vCount = added * vertsPerSeg;
      this.posAttr.clearUpdateRanges();
      this.posAttr.addUpdateRange(vStart * 3, vCount * 3);
      this.posAttr.needsUpdate = true;

      this.normAttr.clearUpdateRanges();
      this.normAttr.addUpdateRange(vStart * 3, vCount * 3);
      this.normAttr.needsUpdate = true;

      this.idxAttr.clearUpdateRanges();
      this.idxAttr.addUpdateRange(startSeg * indicesPerSeg, added * indicesPerSeg);
      this.idxAttr.needsUpdate = true;

      this.geometry.setDrawRange(0, this.segmentCount * indicesPerSeg);
    }
  }

  public getSegmentCount(): number {
    return this.segmentCount;
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public setThemeMode(mode: 'light' | 'dark'): void {
    if (mode === 'dark') {
      this.material.color.setHex(0x94a3b8);
      this.material.opacity = 0.88;
    } else {
      this.material.color.setHex(0x52525b);
      this.material.opacity = 0.84;
    }
    this.material.needsUpdate = true;
  }

  public clear(): void {
    this.segmentCount = 0;
    if (this.capacity > INITIAL_BRANCH_CAPACITY) {
      this.allocateBuffers(INITIAL_BRANCH_CAPACITY);
    } else {
      this.geometry.setDrawRange(0, 0);
    }
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
