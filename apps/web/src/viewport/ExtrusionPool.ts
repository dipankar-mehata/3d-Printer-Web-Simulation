import * as THREE from 'three';
import { LineBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import {
  attribute,
  color,
  float,
  length,
  mix,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';
import {
  type BeadSegment,
  FeatureTypeCode,
  type FilamentFinish,
  type GcodeTimeline,
} from '@lab/protocol';
import { FILAMENT_FINISH_HEX } from './PrinterRig';

export const BEADS_PER_SLAB = 16384;
export const MAX_SLABS_PER_POOL = 64; // Supports >1M beads for 100% infill without truncating layers

export type BeadCategory = 'walls' | 'infill' | 'supports';

// Monochromatic luminance modulation factors multiplied against selected filament finish
const FEATURE_LUMA: Record<number, number> = {
  [FeatureTypeCode.WALL_OUTER]: 1.0,
  [FeatureTypeCode.WALL_INNER]: 0.92,
  [FeatureTypeCode.INFILL]: 0.74,
  [FeatureTypeCode.SUPPORT]: 0.82,
  [FeatureTypeCode.SKIRT]: 0.92,
  [FeatureTypeCode.BRIM]: 0.94,
  [FeatureTypeCode.PRIME]: 0.96,
  [FeatureTypeCode.UNKNOWN]: 0.95,
};

interface Slab {
  capacity: number;
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  defects: Float32Array;
  printTimes: Float32Array;
  seams: Float32Array;
  indices: Uint32Array;
  posAttr: THREE.BufferAttribute;
  normAttr: THREE.BufferAttribute;
  colAttr: THREE.BufferAttribute;
  defAttr: THREE.BufferAttribute;
  timeAttr: THREE.BufferAttribute;
  seamAttr: THREE.BufferAttribute;
  idxAttr: THREE.BufferAttribute;
  beadCount: number;
}

export class ExtrusionPool {
  public readonly root = new THREE.Group();
  public readonly wallsGroup = new THREE.Group();
  public readonly infillGroup = new THREE.Group();
  public readonly supportsGroup = new THREE.Group();
  public readonly travelGroup = new THREE.Group();
  public readonly defectGroup = new THREE.Group();

  private material: MeshStandardNodeMaterial;
  private uFilamentBase = uniform(new THREE.Color(FILAMENT_FINISH_HEX['off-white']));
  private uHotPos = uniform(new THREE.Vector3(0, 15, 0));
  private uSimTime = uniform(0.0);
  private uCoolingSheen = uniform(0.0);
  private uBaseRoughness = uniform(0.46);
  private uWarpFactor = uniform(0.0);
  private uSagFactor = uniform(0.0);
  private uMeltFactor = uniform(0.0);

  private slabs: Record<BeadCategory, Slab[]> = {
    walls: [],
    infill: [],
    supports: [],
  };
  private totalBeadsByCategory: Record<BeadCategory, number> = {
    walls: 0,
    infill: 0,
    supports: 0,
  };
  private layerWatermarks: {
    layerIdx: number;
    walls: number;
    infill: number;
    supports: number;
    travel: number;
  }[] = [];

  private nGon: 8 | 4 = 8;
  private bedSizeMm: [number, number] = [220, 220];
  private poolRole: 'part' | 'support' = 'part';

  // Monotonic segment timeline maps for O(1) non-duplicating forward/backward scrubbing
  private timelineWallCountAtSeg = new Uint32Array(0);
  private timelineInfillCountAtSeg = new Uint32Array(0);
  private timelineSupportCountAtSeg = new Uint32Array(0);
  private timelineTravelCountAtSeg = new Uint32Array(0);
  private timelineSegLen = 0;
  private lastRevealedSegIdx = -1;
  private lastWallBeadRevealed = 0;
  private lastInfillBeadRevealed = 0;
  private lastSupportBeadRevealed = 0;

  // Live stretching bead segment immediately underneath the nozzle tip (zero allocation)
  private activeBeadSlab!: Slab;

  // Travel dashed-segment pool (only allocated on 'part' role)
  private travelMaxSegs = 24576;
  private travelPositions = new Float32Array(0);
  private travelPosAttr: THREE.BufferAttribute | null = null;
  private travelGeometry: THREE.BufferGeometry | null = null;
  private travelCount = 0;

  // Stringing wisps pool (fine hairlines across oozing travel moves)
  private stringMaxSegs = 8192;
  private stringPositions = new Float32Array(0);
  private stringPosAttr: THREE.BufferAttribute | null = null;
  private stringGeometry: THREE.BufferGeometry | null = null;
  private stringCount = 0;

  // Spaghetti detached filament loops
  private spaghettiMaxSegs = 4096;
  private spaghettiPositions = new Float32Array(0);
  private spaghettiPosAttr: THREE.BufferAttribute | null = null;
  private spaghettiGeometry: THREE.BufferGeometry | null = null;
  private spaghettiCount = 0;
  private spaghettiSeed = 1;

  constructor(
    nGon: 8 | 4 = 8,
    bedSizeMm: [number, number] = [220, 220],
    poolRole: 'part' | 'support' = 'part',
  ) {
    this.nGon = nGon;
    this.bedSizeMm = bedSizeMm;
    this.poolRole = poolRole;
    if (poolRole === 'support') {
      this.uFilamentBase.value.setHex(0xc7cdd6);
    }
    this.root.name = poolRole === 'support' ? 'SupportExtrusionPoolRoot' : 'ExtrusionPoolRoot';
    this.wallsGroup.name = 'ExtrusionWalls';
    this.infillGroup.name = 'ExtrusionInfill';
    this.supportsGroup.name = 'ExtrusionSupports';
    this.travelGroup.name = 'TravelMoves';
    this.defectGroup.name = 'DefectArtifacts';

    this.root.add(
      this.wallsGroup,
      this.infillGroup,
      this.supportsGroup,
      this.travelGroup,
      this.defectGroup,
    );

    // TSL Monochromatic Layer-Crisp Bead Shader with Molten Cooling Sheen
    const aDefect = attribute('aDefect', 'float');
    const aColor = attribute('color', 'vec3');
    const aPrintTime = attribute('aPrintTime', 'float');
    const aSeam = attribute('aSeam', 'float');

    const baseShade = this.uFilamentBase.mul(aColor.x);
    const seamShade = baseShade.mul(mix(float(0.76), float(1.04), aSeam));

    // Molten cooling glow: active within 13mm trailing nozzle AND <= 2.0s sim age
    const hotDist = length(positionWorld.sub(this.uHotPos));
    const spatialHot = smoothstep(float(13.5), float(0.0), hotDist);
    const ageDelta = this.uSimTime.sub(aPrintTime).max(float(0.0));
    const ageHot = smoothstep(float(2.0), float(0.0), ageDelta);
    const moltenMask = spatialHot.mul(ageHot).mul(this.uCoolingSheen);

    const moltenWarmTint = color(0xf59e0b);
    const faultTint = color(0xdc2626);
    const heatedShade = mix(seamShade, moltenWarmTint, moltenMask.mul(0.24));
    const finalColor = mix(heatedShade, faultTint, aDefect.mul(0.32));

    const cornerDist = positionLocal.x
      .mul(positionLocal.x)
      .add(positionLocal.z.mul(positionLocal.z))
      .sqrt();
    const bottomDecay = smoothstep(float(10.0), float(0.0), positionWorld.y);
    const warpCurl = cornerDist.mul(float(0.065)).mul(this.uWarpFactor).mul(bottomDecay);
    const sagDroop = sin(positionLocal.x.mul(0.45))
      .abs()
      .mul(float(0.6))
      .mul(aDefect)
      .mul(this.uSagFactor);
    // High bed/head temp melting slump: outward elephant-foot bulge near bed & wavy droop
    const meltWave = sin(positionLocal.x.mul(0.7).add(positionLocal.z.mul(0.7)))
      .mul(float(0.85))
      .mul(this.uMeltFactor);
    const meltSlumpY = float(-0.95).mul(this.uMeltFactor).mul(smoothstep(float(0.0), float(12.0), positionWorld.y));
    const meltBulgeX = sin(positionLocal.x.mul(0.35)).mul(float(1.1)).mul(this.uMeltFactor).mul(bottomDecay);

    this.material = new MeshStandardNodeMaterial({
      roughness: 0.44,
      metalness: 0.05,
    });
    this.material.colorNode = finalColor;
    this.material.roughnessNode = mix(
      this.uBaseRoughness,
      float(0.12),
      moltenMask.max(this.uMeltFactor.mul(0.65)),
    );
    this.material.positionNode = positionLocal.add(
      vec3(meltBulgeX, warpCurl.sub(sagDroop).add(meltSlumpY).add(meltWave.mul(0.35)), meltBulgeX.mul(0.5)),
    );

    this.activeBeadSlab = this.allocateSlabBuffers(1);
    this.activeBeadSlab.mesh.name = 'ActiveNozzleBead';
    this.root.add(this.activeBeadSlab.mesh);

    if (this.poolRole === 'part') {
      this.initAuxLinePools();
    }
  }

  private allocateSlabBuffers(capacityBeads: number): Slab {
    const vertsPerBead = this.nGon * 2;
    const indicesPerBead = this.nGon * 6;

    const positions = new Float32Array(capacityBeads * vertsPerBead * 3);
    const normals = new Float32Array(capacityBeads * vertsPerBead * 3);
    const colors = new Float32Array(capacityBeads * vertsPerBead * 3);
    const defects = new Float32Array(capacityBeads * vertsPerBead);
    const printTimes = new Float32Array(capacityBeads * vertsPerBead);
    const seams = new Float32Array(capacityBeads * vertsPerBead);
    const indices = new Uint32Array(capacityBeads * indicesPerBead);

    const geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    const normAttr = new THREE.BufferAttribute(normals, 3);
    const colAttr = new THREE.BufferAttribute(colors, 3);
    const defAttr = new THREE.BufferAttribute(defects, 1);
    const timeAttr = new THREE.BufferAttribute(printTimes, 1);
    const seamAttr = new THREE.BufferAttribute(seams, 1);
    const idxAttr = new THREE.BufferAttribute(indices, 1);

    posAttr.setUsage(THREE.DynamicDrawUsage);
    normAttr.setUsage(THREE.DynamicDrawUsage);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    defAttr.setUsage(THREE.DynamicDrawUsage);
    timeAttr.setUsage(THREE.DynamicDrawUsage);
    seamAttr.setUsage(THREE.DynamicDrawUsage);

    geometry.setAttribute('position', posAttr);
    geometry.setAttribute('normal', normAttr);
    geometry.setAttribute('color', colAttr);
    geometry.setAttribute('aDefect', defAttr);
    geometry.setAttribute('aPrintTime', timeAttr);
    geometry.setAttribute('aSeam', seamAttr);
    geometry.setIndex(idxAttr);
    geometry.setDrawRange(0, 0);

    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;

    return {
      capacity: capacityBeads,
      mesh,
      geometry,
      positions,
      normals,
      colors,
      defects,
      printTimes,
      seams,
      indices,
      posAttr,
      normAttr,
      colAttr,
      defAttr,
      timeAttr,
      seamAttr,
      idxAttr,
      beadCount: 0,
    };
  }

  private initAuxLinePools(): void {
    this.travelPositions = new Float32Array(this.travelMaxSegs * 6);
    this.stringPositions = new Float32Array(this.stringMaxSegs * 6);
    this.spaghettiPositions = new Float32Array(this.spaghettiMaxSegs * 6);

    // G0 Travel restrained cool-gray dashed hairlines
    this.travelGeometry = new THREE.BufferGeometry();
    this.travelPosAttr = new THREE.BufferAttribute(this.travelPositions, 3);
    this.travelPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.travelGeometry.setAttribute('position', this.travelPosAttr);
    this.travelGeometry.setDrawRange(0, 0);
    const travelMat = new LineBasicNodeMaterial({
      color: 0x71717a,
      transparent: true,
      opacity: 0.28,
    });
    const travelLines = new THREE.LineSegments(this.travelGeometry, travelMat);
    travelLines.frustumCulled = false;
    this.travelGroup.add(travelLines);

    // Stringing wisps across oozing travels
    this.stringGeometry = new THREE.BufferGeometry();
    this.stringPosAttr = new THREE.BufferAttribute(this.stringPositions, 3);
    this.stringPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.stringGeometry.setAttribute('position', this.stringPosAttr);
    this.stringGeometry.setDrawRange(0, 0);
    const stringMat = new LineBasicNodeMaterial({
      color: 0xd4d4d8,
      transparent: true,
      opacity: 0.72,
    });
    const stringLines = new THREE.LineSegments(this.stringGeometry, stringMat);
    stringLines.frustumCulled = false;
    this.defectGroup.add(stringLines);

    // Detached spaghetti fault loops
    this.spaghettiGeometry = new THREE.BufferGeometry();
    this.spaghettiPosAttr = new THREE.BufferAttribute(this.spaghettiPositions, 3);
    this.spaghettiPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.spaghettiGeometry.setAttribute('position', this.spaghettiPosAttr);
    this.spaghettiGeometry.setDrawRange(0, 0);
    const spagMat = new LineBasicNodeMaterial({
      color: 0xdc2626,
      transparent: true,
      opacity: 0.72,
    });
    const spagLines = new THREE.LineSegments(this.spaghettiGeometry, spagMat);
    spagLines.frustumCulled = false;
    this.defectGroup.add(spagLines);
  }

  private createSlab(category: BeadCategory, desiredCap?: number): Slab {
    const existingCount = this.slabs[category].length;
    const defaultCap = existingCount === 0 ? 2048 : existingCount === 1 ? 8192 : BEADS_PER_SLAB;
    const cap = Math.max(16, Math.min(BEADS_PER_SLAB, desiredCap ?? defaultCap));
    const slab = this.allocateSlabBuffers(cap);
    const targetGroup =
      category === 'walls'
        ? this.wallsGroup
        : category === 'infill'
          ? this.infillGroup
          : this.supportsGroup;
    targetGroup.add(slab.mesh);
    this.slabs[category].push(slab);
    return slab;
  }

  public getSlabCount(): number {
    return (
      this.slabs.walls.length + this.slabs.infill.length + this.slabs.supports.length
    );
  }

  public getTotalBeadCount(): number {
    return (
      this.totalBeadsByCategory.walls +
      this.totalBeadsByCategory.infill +
      this.totalBeadsByCategory.supports
    );
  }

  public setLodSegments(nGon: 8 | 4): void {
    if (this.nGon === nGon) return;
    this.clear();
    this.nGon = nGon;
    this.activeBeadSlab.mesh.parent?.remove(this.activeBeadSlab.mesh);
    this.activeBeadSlab.geometry.dispose();
    this.activeBeadSlab = this.allocateSlabBuffers(1);
    this.activeBeadSlab.mesh.name = 'ActiveNozzleBead';
    this.root.add(this.activeBeadSlab.mesh);
  }

  public resetDefectArtifacts(): void {
    this.stringCount = 0;
    this.spaghettiCount = 0;
    this.stringGeometry?.setDrawRange(0, 0);
    this.spaghettiGeometry?.setDrawRange(0, 0);
    this.uWarpFactor.value = 0;
    this.uSagFactor.value = 0;
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
  }

  public appendDefectArtifacts(
    beads: BeadSegment[],
    stringingSeverity: number,
    adhesionDetached: boolean,
  ): void {
    if (beads.length === 0) return;
    const halfX = this.bedSizeMm[0] * 0.5;
    const halfY = this.bedSizeMm[1] * 0.5;
    const stringStart = this.stringCount;
    const spagStart = this.spaghettiCount;

    for (let i = 0; i < beads.length; i++) {
      const b = beads[i]!;
      const wx0 = b.x0 - halfX;
      const wy0 = b.z0;
      const wz0 = halfY - b.y0;
      const wx1 = b.x1 - halfX;
      const wy1 = b.z1;
      const wz1 = halfY - b.y1;
      if (b.featureType === FeatureTypeCode.TRAVEL) {
        const dist = Math.hypot(wx1 - wx0, wy1 - wy0, wz1 - wz0);
        if (stringingSeverity >= 0.45 && dist > 6) {
          this.pushStringWisp(wx0, wy0, wz0, wx1, wy1, wz1, dist, stringingSeverity);
        }
      } else if (adhesionDetached) {
        this.pushSpaghettiCluster(wx1, wy1, wz1);
      }
    }
    this.flushDefectBuffers(stringStart, spagStart);
  }

  private pushStringWisp(
    wx0: number,
    wy0: number,
    wz0: number,
    wx1: number,
    wy1: number,
    wz1: number,
    dist: number,
    stringingSeverity: number,
  ): void {
    if (this.stringCount >= this.stringMaxSegs - 2) return;
    const sagMid = Math.min(1.8, dist * 0.04 * stringingSeverity);
    const midX = (wx0 + wx1) * 0.5;
    const midY = (wy0 + wy1) * 0.5 - sagMid;
    const midZ = (wz0 + wz1) * 0.5;
    const sIdx = this.stringCount * 6;
    this.stringPositions[sIdx] = wx0;
    this.stringPositions[sIdx + 1] = wy0;
    this.stringPositions[sIdx + 2] = wz0;
    this.stringPositions[sIdx + 3] = midX;
    this.stringPositions[sIdx + 4] = midY;
    this.stringPositions[sIdx + 5] = midZ;
    this.stringPositions[sIdx + 6] = midX;
    this.stringPositions[sIdx + 7] = midY;
    this.stringPositions[sIdx + 8] = midZ;
    this.stringPositions[sIdx + 9] = wx1;
    this.stringPositions[sIdx + 10] = wy1;
    this.stringPositions[sIdx + 11] = wz1;
    this.stringCount += 2;
  }

  private pushSpaghettiCluster(wx1: number, wy1: number, wz1: number): void {
    if (this.spaghettiCount >= this.spaghettiMaxSegs - 4) return;
    for (let k = 0; k < 3; k++) {
      this.spaghettiSeed = (this.spaghettiSeed * 1664525 + 1013904223) >>> 0;
      const a1 = ((this.spaghettiSeed % 360) * Math.PI) / 180;
      const r1 = 4 + ((this.spaghettiSeed >>> 8) % 18);
      const h1 = 1 + ((this.spaghettiSeed >>> 16) % 14);
      const idx = this.spaghettiCount * 6;
      this.spaghettiPositions[idx] = wx1 + Math.cos(a1) * r1 * 0.4;
      this.spaghettiPositions[idx + 1] = Math.max(0.5, wy1 + h1 * 0.4);
      this.spaghettiPositions[idx + 2] = wz1 + Math.sin(a1) * r1 * 0.4;
      this.spaghettiPositions[idx + 3] = wx1 + Math.cos(a1 + 1.1) * r1;
      this.spaghettiPositions[idx + 4] = Math.max(0.5, wy1 + h1);
      this.spaghettiPositions[idx + 5] = wz1 + Math.sin(a1 + 1.1) * r1;
      this.spaghettiCount += 1;
    }
  }

  private flushDefectBuffers(stringStart: number, spagStart: number): void {
    if (this.stringCount > stringStart && this.stringPosAttr && this.stringGeometry) {
      this.stringPosAttr.clearUpdateRanges();
      this.stringPosAttr.addUpdateRange(stringStart * 6, (this.stringCount - stringStart) * 6);
      this.stringPosAttr.needsUpdate = true;
      this.stringGeometry.setDrawRange(0, this.stringCount * 2);
    }
    if (this.spaghettiCount > spagStart && this.spaghettiPosAttr && this.spaghettiGeometry) {
      this.spaghettiPosAttr.clearUpdateRanges();
      this.spaghettiPosAttr.addUpdateRange(spagStart * 6, (this.spaghettiCount - spagStart) * 6);
      this.spaghettiPosAttr.needsUpdate = true;
      this.spaghettiGeometry.setDrawRange(0, this.spaghettiCount * 2);
    }
  }

  public setSurfaceProfile(
    process: 'fdm' | 'sls' | 'sla',
    opts?: { layerHeightMm?: number; cured?: boolean; finish?: FilamentFinish },
  ): void {
    if (process === 'sls') {
      this.uFilamentBase.value.setHex(0xc8cfd8);
      this.material.metalness = 0.72;
      this.uBaseRoughness.value = 0.34;
    } else if (process === 'sla') {
      this.uFilamentBase.value.setHex(
        opts?.cured ? FILAMENT_FINISH_HEX['off-white'] : FILAMENT_FINISH_HEX['cool-gray'],
      );
      this.material.metalness = 0.08;
      this.uBaseRoughness.value = opts?.cured ? 0.16 : 0.28;
    } else {
      if (opts?.finish) {
        this.uFilamentBase.value.setHex(FILAMENT_FINISH_HEX[opts.finish]);
      }
      this.material.metalness = 0.05;
      const lh = opts?.layerHeightMm ?? 0.2;
      this.uBaseRoughness.value = THREE.MathUtils.clamp(0.32 + lh * 0.72, 0.34, 0.6);
    }
  }

  public setFilamentFinish(finish: FilamentFinish): void {
    if (this.poolRole === 'support') {
      // Complementary monochromatic matte stone contrast against main filament
      const supHex = finish === 'cool-gray' ? 0xe4e4e7 : finish === 'charcoal' ? 0xa1a1aa : 0xc7cdd6;
      this.uFilamentBase.value.setHex(supHex);
      return;
    }
    this.uFilamentBase.value.setHex(FILAMENT_FINISH_HEX[finish] ?? FILAMENT_FINISH_HEX['off-white']);
  }

  public setDetachAnimation(liftY: number, scale: number, opacity: number): void {
    this.root.position.y = liftY;
    this.root.scale.setScalar(Math.max(0.01, scale));
    const wantTransparent = opacity < 0.99;
    if (this.material.transparent !== wantTransparent) {
      this.material.transparent = wantTransparent;
      this.material.needsUpdate = true;
    }
    this.material.opacity = Math.max(0, Math.min(1, opacity));
    this.root.visible = opacity > 0.02;
  }

  /**
   * Monotonically pre-packs all timeline segments belonging to this pool's role ONCE,
   * sizing exact slabs up front so zero excess TypedArray heap is allocated.
   */
  public loadTimeline(timeline: GcodeTimeline, defectFlags: { stringingSeverity: number; adhesionDetached: boolean }): void {
    this.clear();
    const n = timeline.segments.length;
    this.timelineSegLen = n;
    if (this.poolRole === 'part') {
      this.timelineWallCountAtSeg = new Uint32Array(n);
      this.timelineInfillCountAtSeg = new Uint32Array(n);
      this.timelineSupportCountAtSeg = new Uint32Array(0);
      this.timelineTravelCountAtSeg = new Uint32Array(n);
    } else {
      this.timelineWallCountAtSeg = new Uint32Array(0);
      this.timelineInfillCountAtSeg = new Uint32Array(0);
      this.timelineSupportCountAtSeg = new Uint32Array(n);
      this.timelineTravelCountAtSeg = new Uint32Array(0);
    }

    let wallsNeed = 0;
    let infillNeed = 0;
    let supNeed = 0;
    let wallsC = 0;
    let infillC = 0;
    let supC = 0;

    for (let i = 0; i < n; i++) {
      const s = timeline.segments[i]!;
      const isTravel = s.featureType === FeatureTypeCode.TRAVEL;
      if (isTravel) {
        // Counted on part pass below
      } else if (this.poolRole === 'support' && s.isSupportOrAdhesion) {
        supNeed += 1;
        supC += 1;
      } else if (this.poolRole === 'part' && !s.isSupportOrAdhesion) {
        if (s.featureType === FeatureTypeCode.INFILL) {
          infillNeed += 1;
          infillC += 1;
        } else {
          wallsNeed += 1;
          wallsC += 1;
        }
      }
      if (this.poolRole === 'part') {
        this.timelineWallCountAtSeg[i] = wallsC;
        this.timelineInfillCountAtSeg[i] = infillC;
      } else {
        this.timelineSupportCountAtSeg[i] = supC;
      }
    }

    const allocateExactSlabs = (category: BeadCategory, count: number) => {
      let rem = count;
      while (rem > 0 && this.getSlabCount() < MAX_SLABS_PER_POOL) {
        const cap = Math.min(BEADS_PER_SLAB, rem);
        this.createSlab(category, cap);
        rem -= cap;
      }
    };
    if (this.poolRole === 'part') {
      allocateExactSlabs('walls', wallsNeed);
      allocateExactSlabs('infill', infillNeed);
    } else {
      allocateExactSlabs('supports', supNeed);
    }

    const halfX = this.bedSizeMm[0] * 0.5;
    const halfY = this.bedSizeMm[1] * 0.5;
    const touchedSlabs = new Map<Slab, { startBead: number; endBead: number }>();
    const travelStart = this.travelCount;
    const stringStart = this.stringCount;
    const spagStart = this.spaghettiCount;

    const pushSegToCat = (
      category: BeadCategory,
      s: GcodeTimeline['segments'][number],
      featureOverride: BeadSegment['featureType'],
    ) => {
      const poolSlabs = this.slabs[category];
      let slab = poolSlabs[poolSlabs.length - 1];
      for (let k = 0; k < poolSlabs.length; k++) {
        if (poolSlabs[k]!.beadCount < poolSlabs[k]!.capacity) {
          slab = poolSlabs[k]!;
          break;
        }
      }
      if (!slab || slab.beadCount >= slab.capacity) {
        if (this.getSlabCount() >= MAX_SLABS_PER_POOL) {
          slab = poolSlabs[0]!;
          slab.beadCount = 0;
        } else {
          slab = this.createSlab(category);
        }
      }
      const wx0 = s.x0 - halfX;
      const wy0 = s.z0;
      const wz0 = halfY - s.y0;
      const wx1 = s.x1 - halfX;
      const wy1 = s.z1;
      const wz1 = halfY - s.y1;
      const localIdx = slab.beadCount;
      this.writeSweptBeadToSlab(
        slab,
        localIdx,
        wx0,
        wy0,
        wz0,
        wx1,
        wy1,
        wz1,
        {
          x0: s.x0,
          y0: s.y0,
          z0: s.z0,
          x1: s.x1,
          y1: s.y1,
          z1: s.z1,
          widthMm: s.widthMm,
          heightMm: s.heightMm,
          featureType: featureOverride,
          layerIdx: s.layerIdx,
          defectMetric: 0,
        },
        -100,
      );
      slab.beadCount += 1;
      this.totalBeadsByCategory[category] += 1;
      const prevRange = touchedSlabs.get(slab);
      if (prevRange) prevRange.endBead = slab.beadCount;
      else touchedSlabs.set(slab, { startBead: localIdx, endBead: slab.beadCount });
    };

    for (let i = 0; i < n; i++) {
      const s = timeline.segments[i]!;
      if (s.featureType === FeatureTypeCode.TRAVEL) {
        if (this.poolRole === 'part') {
          const wx0 = s.x0 - halfX;
          const wy0 = s.z0;
          const wz0 = halfY - s.y0;
          const wx1 = s.x1 - halfX;
          const wy1 = s.z1;
          const wz1 = halfY - s.y1;
          const dx = wx1 - wx0;
          const dy = wy1 - wy0;
          const dz = wz1 - wz0;
          const dist = Math.hypot(dx, dy, dz);
          if (dist > 1.5 && this.travelCount < this.travelMaxSegs - 16) {
            const dashCount = Math.min(12, Math.max(1, Math.floor(dist / 3)));
            for (let d = 0; d < dashCount; d += 2) {
              if (this.travelCount >= this.travelMaxSegs) break;
              const t0 = d / dashCount;
              const t1 = Math.min(1, (d + 1) / dashCount);
              const tIdx = this.travelCount * 6;
              this.travelPositions[tIdx] = wx0 + dx * t0;
              this.travelPositions[tIdx + 1] = wy0 + dy * t0 + 0.15;
              this.travelPositions[tIdx + 2] = wz0 + dz * t0;
              this.travelPositions[tIdx + 3] = wx0 + dx * t1;
              this.travelPositions[tIdx + 4] = wy0 + dy * t1 + 0.15;
              this.travelPositions[tIdx + 5] = wz0 + dz * t1;
              this.travelCount += 1;
            }
            if (defectFlags.stringingSeverity >= 0.45 && dist > 6) {
              this.pushStringWisp(wx0, wy0, wz0, wx1, wy1, wz1, dist, defectFlags.stringingSeverity);
            }
          }
          this.timelineTravelCountAtSeg[i] = this.travelCount * 2;
        }
      } else if (this.poolRole === 'support' && s.isSupportOrAdhesion) {
        pushSegToCat('supports', s, FeatureTypeCode.SUPPORT);
      } else if (this.poolRole === 'part' && !s.isSupportOrAdhesion) {
        this.timelineTravelCountAtSeg[i] = this.travelCount * 2;
        const cat: BeadCategory = s.featureType === FeatureTypeCode.INFILL ? 'infill' : 'walls';
        pushSegToCat(cat, s, s.featureType);
      } else if (this.poolRole === 'part') {
        this.timelineTravelCountAtSeg[i] = this.travelCount * 2;
      }
    }

    const vertsPerBead = this.nGon * 2;
    const indicesPerBead = this.nGon * 6;
    for (const [slab, range] of touchedSlabs.entries()) {
      const count = range.endBead - range.startBead;
      const vOffset = range.startBead * vertsPerBead;
      const vCount = count * vertsPerBead;
      slab.posAttr.clearUpdateRanges();
      slab.posAttr.addUpdateRange(vOffset * 3, vCount * 3);
      slab.posAttr.needsUpdate = true;
      slab.normAttr.clearUpdateRanges();
      slab.normAttr.addUpdateRange(vOffset * 3, vCount * 3);
      slab.normAttr.needsUpdate = true;
      slab.colAttr.clearUpdateRanges();
      slab.colAttr.addUpdateRange(vOffset * 3, vCount * 3);
      slab.colAttr.needsUpdate = true;
      slab.defAttr.clearUpdateRanges();
      slab.defAttr.addUpdateRange(vOffset, vCount);
      slab.defAttr.needsUpdate = true;
      slab.timeAttr.clearUpdateRanges();
      slab.timeAttr.addUpdateRange(vOffset, vCount);
      slab.timeAttr.needsUpdate = true;
      slab.seamAttr.clearUpdateRanges();
      slab.seamAttr.addUpdateRange(vOffset, vCount);
      slab.seamAttr.needsUpdate = true;
      slab.idxAttr.clearUpdateRanges();
      slab.idxAttr.addUpdateRange(range.startBead * indicesPerBead, count * indicesPerBead);
      slab.idxAttr.needsUpdate = true;
      slab.geometry.setDrawRange(0, slab.beadCount * indicesPerBead);
    }

    if (this.poolRole === 'part' && this.travelCount > travelStart && this.travelPosAttr && this.travelGeometry) {
      this.travelPosAttr.clearUpdateRanges();
      this.travelPosAttr.addUpdateRange(travelStart * 6, (this.travelCount - travelStart) * 6);
      this.travelPosAttr.needsUpdate = true;
      this.travelGeometry.setDrawRange(0, this.travelCount * 2);
    }
    this.flushDefectBuffers(stringStart, spagStart);

    this.lastRevealedSegIdx = n - 1;
    this.lastWallBeadRevealed = this.totalBeadsByCategory.walls;
    this.lastInfillBeadRevealed = this.totalBeadsByCategory.infill;
    this.lastSupportBeadRevealed = this.totalBeadsByCategory.supports;
  }

  private stampBeadRangeTime(
    cat: BeadCategory,
    startBead: number,
    endBead: number,
    simTimeSec: number,
    defectMetric: number,
  ): void {
    if (endBead <= startBead) return;
    const vertsPerBead = this.nGon * 2;
    let globalIdx = 0;
    for (const slab of this.slabs[cat]) {
      const slabEnd = globalIdx + slab.beadCount;
      if (slabEnd > startBead && globalIdx < endBead) {
        const localStart = Math.max(0, startBead - globalIdx);
        const localEnd = Math.min(slab.beadCount, endBead - globalIdx);
        const vStart = localStart * vertsPerBead;
        const vEnd = localEnd * vertsPerBead;
        for (let v = vStart; v < vEnd; v++) {
          slab.printTimes[v] = simTimeSec;
          if (defectMetric > 0) slab.defects[v] = Math.max(slab.defects[v]!, defectMetric);
        }
        slab.timeAttr.clearUpdateRanges();
        slab.timeAttr.addUpdateRange(vStart, vEnd - vStart);
        slab.timeAttr.needsUpdate = true;
        if (defectMetric > 0) {
          slab.defAttr.clearUpdateRanges();
          slab.defAttr.addUpdateRange(vStart, vEnd - vStart);
          slab.defAttr.needsUpdate = true;
        }
      }
      globalIdx = slabEnd;
    }
  }

  /**
   * Deterministically reveals segments [0 .. segCount-1] via O(1) drawRange clamping.
   * Forward scrubbing builds every intermediate layer; backward scrubbing truncates cleanly.
   */
  public revealUpToSegmentCount(
    segCount: number,
    simTimeSec?: number,
    defectMetric = 0,
  ): void {
    if (this.timelineSegLen === 0) return;
    const indicesPerBead = this.nGon * 6;
    const clampedCount = Math.max(0, Math.min(this.timelineSegLen, Math.floor(segCount)));
    const idx = clampedCount - 1;

    const targetWalls = idx >= 0 ? (this.timelineWallCountAtSeg[idx] ?? 0) : 0;
    const targetInfill = idx >= 0 ? (this.timelineInfillCountAtSeg[idx] ?? 0) : 0;
    const targetSupports = idx >= 0 ? (this.timelineSupportCountAtSeg[idx] ?? 0) : 0;
    const targetTravelVerts = idx >= 0 ? (this.timelineTravelCountAtSeg[idx] ?? 0) : 0;

    if (simTimeSec !== undefined && idx > this.lastRevealedSegIdx) {
      this.stampBeadRangeTime('walls', this.lastWallBeadRevealed, targetWalls, simTimeSec, defectMetric);
      this.stampBeadRangeTime('infill', this.lastInfillBeadRevealed, targetInfill, simTimeSec, defectMetric);
      this.stampBeadRangeTime('supports', this.lastSupportBeadRevealed, targetSupports, simTimeSec, defectMetric);
    }

    const applyRange = (slabs: Slab[], targetBeads: number) => {
      let rem = targetBeads;
      for (const slab of slabs) {
        const show = Math.max(0, Math.min(slab.beadCount, rem));
        slab.geometry.setDrawRange(0, show * indicesPerBead);
        rem -= show;
      }
    };
    applyRange(this.slabs.walls, targetWalls);
    applyRange(this.slabs.infill, targetInfill);
    applyRange(this.slabs.supports, targetSupports);
    this.travelGeometry?.setDrawRange(0, targetTravelVerts);

    this.lastRevealedSegIdx = idx;
    this.lastWallBeadRevealed = targetWalls;
    this.lastInfillBeadRevealed = targetInfill;
    this.lastSupportBeadRevealed = targetSupports;
  }

  public setHotNozzleState(
    nozzlePoseMm: [number, number, number],
    simTimeSec: number,
    isPrinting: boolean,
  ): void {
    const halfX = this.bedSizeMm[0] * 0.5;
    const halfY = this.bedSizeMm[1] * 0.5;
    this.uHotPos.value.set(nozzlePoseMm[0] - halfX, Math.max(0, nozzlePoseMm[2]), halfY - nozzlePoseMm[1]);
    this.uSimTime.value = simTimeSec;
    this.uCoolingSheen.value = isPrinting ? 1.0 : 0.0;
  }

  public setHotNozzleStateWorld(
    nozzleWorldPos: THREE.Vector3,
    simTimeSec: number,
    isPrinting: boolean,
  ): void {
    this.uHotPos.value.copy(nozzleWorldPos);
    this.uSimTime.value = simTimeSec;
    this.uCoolingSheen.value = isPrinting ? 1.0 : 0.0;
  }

  public updateActiveBead(
    activeBead: {
      active: boolean;
      startX: number;
      startY: number;
      startZ: number;
      widthMm: number;
      heightMm: number;
      featureType: number;
      layerIdx: number;
    },
    nozzlePoseMm: [number, number, number],
    simTimeSec: number,
    isPrinting: boolean,
  ): void {
    if (!isPrinting || !activeBead.active) {
      this.activeBeadSlab.geometry.setDrawRange(0, 0);
      return;
    }

    const halfX = this.bedSizeMm[0] * 0.5;
    const halfY = this.bedSizeMm[1] * 0.5;

    const wx0 = activeBead.startX - halfX;
    const wy0 = activeBead.startZ;
    const wz0 = halfY - activeBead.startY;
    const wx1 = nozzlePoseMm[0] - halfX;
    const wy1 = nozzlePoseMm[2];
    const wz1 = halfY - nozzlePoseMm[1];

    if (Math.hypot(wx1 - wx0, wy1 - wy0, wz1 - wz0) < 0.03) {
      this.activeBeadSlab.geometry.setDrawRange(0, 0);
      return;
    }

    this.writeSweptBeadToSlab(
      this.activeBeadSlab,
      0,
      wx0,
      wy0,
      wz0,
      wx1,
      wy1,
      wz1,
      {
        x0: activeBead.startX,
        y0: activeBead.startY,
        z0: activeBead.startZ,
        x1: nozzlePoseMm[0],
        y1: nozzlePoseMm[1],
        z1: nozzlePoseMm[2],
        widthMm: activeBead.widthMm,
        heightMm: activeBead.heightMm,
        featureType: activeBead.featureType as BeadSegment['featureType'],
        layerIdx: activeBead.layerIdx,
        defectMetric: 0,
      },
      simTimeSec,
    );

    const slab = this.activeBeadSlab;
    slab.posAttr.needsUpdate = true;
    slab.normAttr.needsUpdate = true;
    slab.colAttr.needsUpdate = true;
    slab.defAttr.needsUpdate = true;
    slab.timeAttr.needsUpdate = true;
    slab.seamAttr.needsUpdate = true;
    slab.idxAttr.needsUpdate = true;
    slab.geometry.setDrawRange(0, this.nGon * 6);
  }

  public setDefectUniforms(
    warpSeverity: number,
    sagSeverity: number,
    adhesionDetached: boolean,
    meltSeverity = 0,
  ): void {
    this.uWarpFactor.value = warpSeverity;
    this.uSagFactor.value = sagSeverity;
    this.uMeltFactor.value = meltSeverity;
    if (adhesionDetached) {
      this.root.rotation.z = Math.sin(performance.now() * 0.002) * 0.06;
      this.root.position.y = 2.5;
    } else {
      this.root.rotation.z = 0;
      this.root.position.y = 0;
    }
  }

  public setVisibility(filters: {
    perimeters: boolean;
    infill: boolean;
    supports: boolean;
    travel: boolean;
  }): void {
    this.wallsGroup.visible = filters.perimeters;
    this.infillGroup.visible = filters.infill;
    this.supportsGroup.visible = filters.supports;
    this.travelGroup.visible = filters.travel;
  }

  public setCooldownLift(liftMm: number, slideZMm: number): void {
    this.root.position.y = liftMm;
    this.root.position.z = slideZMm;
  }

  public appendBeads(
    beads: BeadSegment[],
    defectFlags: { stringingSeverity: number; adhesionDetached: boolean },
    printTimeSec = 0,
  ): void {
    if (beads.length === 0) return;

    const halfX = this.bedSizeMm[0] * 0.5;
    const halfY = this.bedSizeMm[1] * 0.5;
    const touchedSlabs = new Map<
      Slab,
      { startBead: number; endBead: number }
    >();
    const travelStart = this.travelCount;
    const stringStart = this.stringCount;
    const spagStart = this.spaghettiCount;

    for (let i = 0; i < beads.length; i++) {
      const b = beads[i]!;
      const wx0 = b.x0 - halfX;
      const wy0 = b.z0;
      const wz0 = halfY - b.y0;
      const wx1 = b.x1 - halfX;
      const wy1 = b.z1;
      const wz1 = halfY - b.y1;

      while (this.layerWatermarks.length <= b.layerIdx) {
        this.layerWatermarks.push({
          layerIdx: this.layerWatermarks.length,
          walls: this.totalBeadsByCategory.walls,
          infill: this.totalBeadsByCategory.infill,
          supports: this.totalBeadsByCategory.supports,
          travel: this.travelCount,
        });
      }

      if (b.featureType === FeatureTypeCode.TRAVEL) {
        const dx = wx1 - wx0;
        const dy = wy1 - wy0;
        const dz = wz1 - wz0;
        const dist = Math.hypot(dx, dy, dz);
        if (dist > 1.5 && this.travelCount < this.travelMaxSegs - 16) {
          const dashCount = Math.min(12, Math.max(1, Math.floor(dist / 3)));
          for (let d = 0; d < dashCount; d += 2) {
            if (this.travelCount >= this.travelMaxSegs) break;
            const t0 = d / dashCount;
            const t1 = Math.min(1, (d + 1) / dashCount);
            const idx = this.travelCount * 6;
            this.travelPositions[idx] = wx0 + dx * t0;
            this.travelPositions[idx + 1] = wy0 + dy * t0 + 0.15;
            this.travelPositions[idx + 2] = wz0 + dz * t0;
            this.travelPositions[idx + 3] = wx0 + dx * t1;
            this.travelPositions[idx + 4] = wy0 + dy * t1 + 0.15;
            this.travelPositions[idx + 5] = wz0 + dz * t1;
            this.travelCount += 1;
          }

          if (defectFlags.stringingSeverity >= 0.45 && dist > 6) {
            this.pushStringWisp(wx0, wy0, wz0, wx1, wy1, wz1, dist, defectFlags.stringingSeverity);
          }
        }
        this.updateWatermark(b.layerIdx);
        continue;
      }

      if (defectFlags.adhesionDetached) {
        this.pushSpaghettiCluster(wx1, wy1, wz1);
      }

      const category: BeadCategory =
        b.featureType === FeatureTypeCode.INFILL
          ? 'infill'
          : b.featureType === FeatureTypeCode.SUPPORT
            ? 'supports'
            : 'walls';

      const poolSlabs = this.slabs[category];
      let slab = poolSlabs[poolSlabs.length - 1];
      if (!slab || slab.beadCount >= slab.capacity) {
        if (this.getSlabCount() >= MAX_SLABS_PER_POOL) {
          slab = poolSlabs[0]!;
          slab.beadCount = 0;
        } else {
          slab = this.createSlab(category);
        }
      }

      const localIdx = slab.beadCount;
      this.writeSweptBeadToSlab(slab, localIdx, wx0, wy0, wz0, wx1, wy1, wz1, b, printTimeSec);
      slab.beadCount += 1;
      this.totalBeadsByCategory[category] += 1;

      const prevRange = touchedSlabs.get(slab);
      if (prevRange) {
        prevRange.endBead = slab.beadCount;
      } else {
        touchedSlabs.set(slab, { startBead: localIdx, endBead: slab.beadCount });
      }
      this.updateWatermark(b.layerIdx);
    }

    const vertsPerBead = this.nGon * 2;
    const indicesPerBead = this.nGon * 6;
    for (const [slab, range] of touchedSlabs.entries()) {
      const count = range.endBead - range.startBead;
      const vOffset = range.startBead * vertsPerBead;
      const vCount = count * vertsPerBead;

      slab.posAttr.clearUpdateRanges();
      slab.posAttr.addUpdateRange(vOffset * 3, vCount * 3);
      slab.posAttr.needsUpdate = true;

      slab.normAttr.clearUpdateRanges();
      slab.normAttr.addUpdateRange(vOffset * 3, vCount * 3);
      slab.normAttr.needsUpdate = true;

      slab.colAttr.clearUpdateRanges();
      slab.colAttr.addUpdateRange(vOffset * 3, vCount * 3);
      slab.colAttr.needsUpdate = true;

      slab.defAttr.clearUpdateRanges();
      slab.defAttr.addUpdateRange(vOffset, vCount);
      slab.defAttr.needsUpdate = true;

      slab.timeAttr.clearUpdateRanges();
      slab.timeAttr.addUpdateRange(vOffset, vCount);
      slab.timeAttr.needsUpdate = true;

      slab.seamAttr.clearUpdateRanges();
      slab.seamAttr.addUpdateRange(vOffset, vCount);
      slab.seamAttr.needsUpdate = true;

      slab.idxAttr.clearUpdateRanges();
      slab.idxAttr.addUpdateRange(range.startBead * indicesPerBead, count * indicesPerBead);
      slab.idxAttr.needsUpdate = true;

      slab.geometry.setDrawRange(0, slab.beadCount * indicesPerBead);
    }

    if (this.travelCount > travelStart && this.travelPosAttr && this.travelGeometry) {
      this.travelPosAttr.clearUpdateRanges();
      this.travelPosAttr.addUpdateRange(travelStart * 6, (this.travelCount - travelStart) * 6);
      this.travelPosAttr.needsUpdate = true;
      this.travelGeometry.setDrawRange(0, this.travelCount * 2);
    }

    this.flushDefectBuffers(stringStart, spagStart);
  }

  private updateWatermark(layerIdx: number): void {
    const wm = this.layerWatermarks[layerIdx];
    if (!wm) return;
    wm.walls = this.totalBeadsByCategory.walls;
    wm.infill = this.totalBeadsByCategory.infill;
    wm.supports = this.totalBeadsByCategory.supports;
    wm.travel = this.travelCount;
  }

  private writeSweptBeadToSlab(
    slab: Slab,
    beadSlot: number,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    bead: BeadSegment,
    printTimeSec: number,
  ): void {
    const nGon = this.nGon;
    const vertsPerBead = nGon * 2;
    const indicesPerBead = nGon * 6;

    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const tz = dz / len;

    let rx = -tz;
    let rz = tx;
    const rLen = Math.hypot(rx, rz);
    if (rLen < 1e-4) {
      rx = 1;
      rz = 0;
    } else {
      rx /= rLen;
      rz /= rLen;
    }
    const ux = -rz * ty;
    const uy = rz * tx - rx * tz;
    const uz = rx * ty;

    // Layer squish: bottom stays +0.02mm clear of PEI plate to eliminate depth z-fighting
    const baseHalfH = Math.max(0.06, bead.heightMm * 0.5);
    const isFirstLayer = bead.layerIdx === 0 || Math.max(y0, y1) <= bead.heightMm * 1.6;
    const halfW = Math.max(0.12, bead.widthMm * 0.5) * (isFirstLayer ? 1.15 : 1.0);
    const halfH = baseHalfH * (isFirstLayer ? 0.96 : 1.0);

    const zBias = isFirstLayer ? 0.02 : 0;
    const cy0 = Math.max(halfH + 0.02, y0 - halfH + zBias);
    const cy1 = Math.max(halfH + 0.02, y1 - halfH + zBias);

    const luma = FEATURE_LUMA[bead.featureType] ?? 0.95;

    const vBase = beadSlot * vertsPerBead;
    for (let s = 0; s < nGon; s++) {
      const theta = (s / nGon) * Math.PI * 2;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);

      // Flattened stadium cross-section shape for crisp stackable layer lines
      const flatCos = Math.sign(ct) * Math.pow(Math.abs(ct), 0.78);
      const ox = rx * flatCos * halfW + ux * st * halfH;
      const oy = uy * st * halfH;
      const oz = rz * flatCos * halfW + uz * st * halfH;

      const nx = rx * ct + ux * st;
      const ny = uy * st;
      const nz = rz * ct + uz * st;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      const seamVal = Math.abs(st);

      const v0 = vBase + s;
      const v1 = vBase + nGon + s;

      slab.positions[v0 * 3] = x0 + ox;
      slab.positions[v0 * 3 + 1] = cy0 + oy;
      slab.positions[v0 * 3 + 2] = z0 + oz;

      slab.positions[v1 * 3] = x1 + ox;
      slab.positions[v1 * 3 + 1] = cy1 + oy;
      slab.positions[v1 * 3 + 2] = z1 + oz;

      for (const v of [v0, v1]) {
        slab.normals[v * 3] = nx / nLen;
        slab.normals[v * 3 + 1] = ny / nLen;
        slab.normals[v * 3 + 2] = nz / nLen;
        slab.colors[v * 3] = luma;
        slab.colors[v * 3 + 1] = luma;
        slab.colors[v * 3 + 2] = luma;
        slab.defects[v] = bead.defectMetric;
        slab.printTimes[v] = printTimeSec;
        slab.seams[v] = seamVal;
      }
    }

    const iBase = beadSlot * indicesPerBead;
    for (let s = 0; s < nGon; s++) {
      const next = (s + 1) % nGon;
      const a = vBase + s;
      const b = vBase + next;
      const c = vBase + nGon + next;
      const d = vBase + nGon + s;

      const idxOff = iBase + s * 6;
      slab.indices[idxOff] = a;
      slab.indices[idxOff + 1] = b;
      slab.indices[idxOff + 2] = c;
      slab.indices[idxOff + 3] = a;
      slab.indices[idxOff + 4] = c;
      slab.indices[idxOff + 5] = d;
    }
  }

  /**
   * Adjusts drawRange across all category slabs in O(1) for instant layer scrubbing.
   * Passing layerIdx < 0 hides all deposited beads cleanly without clearing buffers.
   */
  public scrubToLayer(layerIdx: number): void {
    if (layerIdx < 0) {
      for (const cat of ['walls', 'infill', 'supports'] as BeadCategory[]) {
        for (const slab of this.slabs[cat]) {
          slab.geometry.setDrawRange(0, 0);
        }
      }
      this.travelGeometry?.setDrawRange(0, 0);
      return;
    }
    const wm = this.layerWatermarks[layerIdx];
    if (!wm) return;
    const indicesPerBead = this.nGon * 6;

    const applyRange = (slabs: Slab[], targetBeads: number) => {
      let rem = targetBeads;
      for (const slab of slabs) {
        const show = Math.max(0, Math.min(slab.beadCount, rem));
        slab.geometry.setDrawRange(0, show * indicesPerBead);
        rem -= show;
      }
    };
    applyRange(this.slabs.walls, wm.walls);
    applyRange(this.slabs.infill, wm.infill);
    applyRange(this.slabs.supports, wm.supports);
    this.travelGeometry?.setDrawRange(0, wm.travel * 2);
  }

  public clear(): void {
    for (const cat of ['walls', 'infill', 'supports'] as BeadCategory[]) {
      for (const slab of this.slabs[cat]) {
        slab.mesh.parent?.remove(slab.mesh);
        slab.geometry.dispose();
      }
      this.slabs[cat] = [];
      this.totalBeadsByCategory[cat] = 0;
    }
    this.layerWatermarks = [];
    this.travelCount = 0;
    this.stringCount = 0;
    this.spaghettiCount = 0;
    this.activeBeadSlab.geometry.setDrawRange(0, 0);
    this.travelGeometry?.setDrawRange(0, 0);
    this.stringGeometry?.setDrawRange(0, 0);
    this.spaghettiGeometry?.setDrawRange(0, 0);
    this.uWarpFactor.value = 0;
    this.uSagFactor.value = 0;
    this.uMeltFactor.value = 0;
    this.uCoolingSheen.value = 0;
    this.material.transparent = false;
    this.material.opacity = 1;
    this.root.visible = true;
    this.root.scale.setScalar(1);
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.timelineSegLen = 0;
    this.lastRevealedSegIdx = -1;
    this.lastWallBeadRevealed = 0;
    this.lastInfillBeadRevealed = 0;
    this.lastSupportBeadRevealed = 0;
  }

  public dispose(): void {
    this.clear();
    this.activeBeadSlab.geometry.dispose();
    this.travelGeometry?.dispose();
    this.stringGeometry?.dispose();
    this.spaghettiGeometry?.dispose();
    this.material.dispose();
  }
}

export class SupportExtrusionPool extends ExtrusionPool {
  constructor(nGon: 8 | 4 = 8, bedSizeMm: [number, number] = [220, 220]) {
    super(nGon, bedSizeMm, 'support');
  }
}
