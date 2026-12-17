import {
  FeatureTypeCode,
  type GcodeTimeline,
  ProcessStageCode,
  SimLifecycleState,
  type SimLifecycleCode,
  SLS_MATERIALS,
  type SlicerParams,
  type SlsProcessConfig,
} from '@lab/protocol';

export interface SlsStepState {
  lifecycleState: SimLifecycleCode;
  processStage: number;
  laserActive: boolean;
  laserX: number;
  laserY: number;
  pistonDropMm: number;
  recoaterXMm: number;
  recoaterAngle: number;
  chamberTempActualC: number;
  bedPreheatActualC: number;
  currentLayer: number;
  currentSegmentIdx: number;
  sinteredVolumeMm3: number;
  sinteredMassGrams: number;
  feedrateMmS: number;
  completed: boolean;
}

export class SlsSimKernel {
  public stage: number = ProcessStageCode.IDLE;
  public laserActive = false;
  public laserX = 110;
  public laserY = 110;
  public pistonDropMm = 0;
  public recoaterXMm = -155;
  public recoaterAngle = 0;
  public chamberTempActualC = 24;
  public bedPreheatActualC = 24;
  public currentLayer = 0;
  public currentSegmentIdx = 0;
  public sinteredVolumeMm3 = 0;
  public sinteredMassGrams = 0;
  public feedrateMmS = 0;

  private recoaterPass = 0; // 0 = -155 -> +155, 1 = +155 -> -155
  private segTraveledDist = 0;
  private preheatSettled = false;

  public reset(): void {
    this.stage = ProcessStageCode.IDLE;
    this.laserActive = false;
    this.laserX = 110;
    this.laserY = 110;
    this.pistonDropMm = 0;
    this.recoaterXMm = -155;
    this.recoaterAngle = 0;
    this.recoaterPass = 0;
    this.currentLayer = 0;
    this.currentSegmentIdx = 0;
    this.segTraveledDist = 0;
    this.sinteredVolumeMm3 = 0;
    this.sinteredMassGrams = 0;
    this.feedrateMmS = 0;
    this.preheatSettled = false;
    this.chamberTempActualC = 24;
    this.bedPreheatActualC = 24;
  }

  public syncIdleTemps(dt: number, cfg: SlsProcessConfig, heating: boolean): void {
    const safeDt = Math.max(0, Math.min(0.25, dt));
    const targetChamber = heating ? cfg.chamberTempTargetC : 24;
    const targetBed = heating ? cfg.bedPreheatC : 24;
    const rate = heating ? 0.85 : 0.25;
    this.chamberTempActualC += (targetChamber - this.chamberTempActualC) * Math.min(1, safeDt * rate);
    this.bedPreheatActualC += (targetBed - this.bedPreheatActualC) * Math.min(1, safeDt * rate);
  }

  public scrubToLayer(
    layerIdx: number,
    timeline: GcodeTimeline | null,
    slicer: SlicerParams,
    cfg: SlsProcessConfig,
  ): void {
    this.laserActive = false;
    this.stage = ProcessStageCode.IDLE;
    this.recoaterXMm = -155;
    this.recoaterPass = 0;
    this.segTraveledDist = 0;
    this.feedrateMmS = 0;
    this.preheatSettled = true;

    if (!timeline || timeline.segments.length === 0 || layerIdx <= 0) {
      this.currentLayer = 0;
      this.currentSegmentIdx = 0;
      this.pistonDropMm = 0;
      this.laserX = 110;
      this.laserY = 110;
      this.sinteredVolumeMm3 = 0;
      this.sinteredMassGrams = 0;
      return;
    }

    const totalLayers = Math.max(1, timeline.layerEndSegment.length);
    const clampedLayer = Math.max(1, Math.min(totalLayers, layerIdx));
    const endSegIdx = timeline.layerEndSegment[clampedLayer - 1] ?? timeline.segments.length - 1;
    const seg = timeline.segments[endSegIdx]!;

    this.currentLayer = clampedLayer;
    this.currentSegmentIdx = endSegIdx + 1;
    this.pistonDropMm = clampedLayer * slicer.layerHeightMm;
    this.laserX = seg.x1;
    this.laserY = seg.y1;
    this.chamberTempActualC = cfg.chamberTempTargetC;
    this.bedPreheatActualC = cfg.bedPreheatC;

    const mat = SLS_MATERIALS[cfg.material];
    const beadArea = slicer.lineWidthMm * slicer.layerHeightMm;
    const estMm = seg.eCum * 3.8;
    this.sinteredVolumeMm3 = estMm * beadArea;
    this.sinteredMassGrams = (this.sinteredVolumeMm3 / 1000) * mat.densityGPerCm3;
  }

  public beginLayerCycle(layerIdx: number): void {
    this.currentLayer = layerIdx;
    this.stage = ProcessStageCode.SLS_PISTON_DROP;
    this.laserActive = false;
    this.recoaterPass = 0;
    this.recoaterXMm = -155;
    this.segTraveledDist = 0;
  }

  public step(
    dt: number,
    timeline: GcodeTimeline | null,
    slicer: SlicerParams,
    cfg: SlsProcessConfig,
  ): SlsStepState {
    if (!timeline || timeline.segments.length === 0) {
      this.syncIdleTemps(dt, cfg, false);
      return this.snapshot(SimLifecycleState.IDLE, false);
    }

    this.syncIdleTemps(dt, cfg, true);
    const totalLayers = Math.max(1, timeline.layerEndSegment.length);

    if (!this.preheatSettled) {
      this.chamberTempActualC += (cfg.chamberTempTargetC - this.chamberTempActualC) * Math.min(1, dt * 4.5);
      this.bedPreheatActualC += (cfg.bedPreheatC - this.bedPreheatActualC) * Math.min(1, dt * 4.5);
      if (
        Math.abs(this.chamberTempActualC - cfg.chamberTempTargetC) <= 12 &&
        Math.abs(this.bedPreheatActualC - cfg.bedPreheatC) <= 12
      ) {
        this.preheatSettled = true;
        this.beginLayerCycle(0);
      } else {
        return this.snapshot(SimLifecycleState.HEATING, false);
      }
    }

    if (this.stage === ProcessStageCode.IDLE) {
      this.beginLayerCycle(Math.min(this.currentLayer, totalLayers - 1));
    }

    // 1. Z-Piston Drops by exact 1x layerHeightMm
    if (this.stage === ProcessStageCode.SLS_PISTON_DROP) {
      this.laserActive = false;
      this.feedrateMmS = 0;
      const targetDropMm = (this.currentLayer + 1) * slicer.layerHeightMm;
      const stepZ = Math.max(slicer.layerHeightMm * 2.5, 4.0) * dt;
      if (this.pistonDropMm < targetDropMm) {
        this.pistonDropMm = Math.min(targetDropMm, this.pistonDropMm + stepZ);
      }
      if (this.pistonDropMm >= targetDropMm - 1e-4) {
        this.pistonDropMm = targetDropMm;
        this.stage = ProcessStageCode.SLS_RECOAT;
        this.recoaterPass = 0;
        this.recoaterXMm = -155;
      }
      return this.snapshot(SimLifecycleState.PRINTING, false);
    }

    // 2. Cylindrical Recoater Roller sweeps fresh powder across bed while rotating
    if (this.stage === ProcessStageCode.SLS_RECOAT) {
      this.laserActive = false;
      this.feedrateMmS = cfg.recoaterSpeedMmS;
      const sweepStep = Math.max(60, cfg.recoaterSpeedMmS) * dt * 1.65;
      if (this.recoaterPass === 0) {
        const nextX = Math.min(155, this.recoaterXMm + sweepStep);
        this.recoaterAngle -= (nextX - this.recoaterXMm) / 7.2;
        this.recoaterXMm = nextX;
        if (this.recoaterXMm >= 154.5) {
          this.recoaterPass = 1;
        }
      } else {
        const nextX = Math.max(-155, this.recoaterXMm - sweepStep * 1.25);
        this.recoaterAngle -= (nextX - this.recoaterXMm) / 7.2;
        this.recoaterXMm = nextX;
        if (this.recoaterXMm <= -154.5) {
          this.recoaterXMm = -155;
          this.stage = ProcessStageCode.SLS_SINTER;
          const layerStart = timeline.layerStartSegment[this.currentLayer] ?? this.currentSegmentIdx;
          this.currentSegmentIdx = Math.max(this.currentSegmentIdx, layerStart);
          this.segTraveledDist = 0;
        }
      }
      return this.snapshot(SimLifecycleState.PRINTING, false);
    }

    // 3. Overhead X-Y Galvo Laser Sinters active layer contours & rotated infill
    if (this.stage === ProcessStageCode.SLS_SINTER) {
      const layerEnd = timeline.layerEndSegment[this.currentLayer] ?? timeline.segments.length - 1;
      let budgetDist = Math.max(120, cfg.scanSpeedMmS * 0.22) * dt;
      this.feedrateMmS = cfg.scanSpeedMmS;
      const mat = SLS_MATERIALS[cfg.material];

      while (budgetDist > 1e-4 && this.currentSegmentIdx <= layerEnd) {
        const seg = timeline.segments[this.currentSegmentIdx];
        if (!seg) {
          this.currentSegmentIdx += 1;
          this.segTraveledDist = 0;
          continue;
        }
        const segLen = Math.hypot(seg.x1 - seg.x0, seg.y1 - seg.y0);
        if (seg.featureType === FeatureTypeCode.TRAVEL || segLen < 1e-3) {
          this.laserX = seg.x1;
          this.laserY = seg.y1;
          this.currentSegmentIdx += 1;
          this.segTraveledDist = 0;
          continue;
        }

        this.laserActive = true;
        const rem = segLen - this.segTraveledDist;
        if (budgetDist >= rem) {
          budgetDist -= rem;
          this.laserX = seg.x1;
          this.laserY = seg.y1;
          const vol = segLen * slicer.lineWidthMm * slicer.layerHeightMm;
          this.sinteredVolumeMm3 += vol;
          this.sinteredMassGrams = (this.sinteredVolumeMm3 / 1000) * mat.densityGPerCm3;
          this.currentSegmentIdx += 1;
          this.segTraveledDist = 0;
        } else {
          this.segTraveledDist += budgetDist;
          const t = this.segTraveledDist / segLen;
          this.laserX = seg.x0 + (seg.x1 - seg.x0) * t;
          this.laserY = seg.y0 + (seg.y1 - seg.y0) * t;
          budgetDist = 0;
        }
      }

      if (this.currentSegmentIdx > layerEnd) {
        this.laserActive = false;
        if (this.currentLayer + 1 >= totalLayers) {
          this.stage = ProcessStageCode.IDLE;
          return this.snapshot(SimLifecycleState.COMPLETED, true);
        }
        this.beginLayerCycle(this.currentLayer + 1);
      }
      return this.snapshot(SimLifecycleState.PRINTING, false);
    }

    return this.snapshot(SimLifecycleState.PRINTING, false);
  }

  private snapshot(lifecycleState: SimLifecycleCode, completed: boolean): SlsStepState {
    return {
      lifecycleState,
      processStage: this.stage,
      laserActive: this.laserActive,
      laserX: this.laserX,
      laserY: this.laserY,
      pistonDropMm: this.pistonDropMm,
      recoaterXMm: this.recoaterXMm,
      recoaterAngle: this.recoaterAngle,
      chamberTempActualC: this.chamberTempActualC,
      bedPreheatActualC: this.bedPreheatActualC,
      currentLayer: this.currentLayer,
      currentSegmentIdx: this.currentSegmentIdx,
      sinteredVolumeMm3: this.sinteredVolumeMm3,
      sinteredMassGrams: this.sinteredMassGrams,
      feedrateMmS: this.feedrateMmS,
      completed,
    };
  }
}
