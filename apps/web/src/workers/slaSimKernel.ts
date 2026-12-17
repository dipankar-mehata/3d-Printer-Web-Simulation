import {
  type GcodeTimeline,
  ProcessStageCode,
  SimLifecycleState,
  type SimLifecycleCode,
  SLA_MATERIALS,
  type SlaProcessConfig,
  type SlicerParams,
} from '@lab/protocol';

export interface SlaStepState {
  lifecycleState: SimLifecycleCode;
  processStage: number;
  uvActive: boolean;
  plateBottomYMm: number;
  uvExposureRemS: number;
  vatTempActualC: number;
  currentLayer: number;
  currentSegmentIdx: number;
  activeMaskLayer: number;
  curedVolumeMm3: number;
  curedMassGrams: number;
  feedrateMmS: number;
  completed: boolean;
}

export class SlaSimKernel {
  public stage: number = ProcessStageCode.IDLE;
  public uvActive = false;
  public plateBottomYMm = 45;
  public uvExposureRemS = 0;
  public vatTempActualC = 24;
  public currentLayer = 0;
  public currentSegmentIdx = 0;
  public activeMaskLayer = -1;
  public curedVolumeMm3 = 0;
  public curedMassGrams = 0;
  public feedrateMmS = 0;

  private exposeDurationS = 2.4;

  public reset(): void {
    this.stage = ProcessStageCode.IDLE;
    this.uvActive = false;
    this.plateBottomYMm = 45;
    this.uvExposureRemS = 0;
    this.vatTempActualC = 24;
    this.currentLayer = 0;
    this.currentSegmentIdx = 0;
    this.activeMaskLayer = -1;
    this.curedVolumeMm3 = 0;
    this.curedMassGrams = 0;
    this.feedrateMmS = 0;
  }

  public syncIdleState(dt: number, cfg: SlaProcessConfig): void {
    const safeDt = Math.max(0, Math.min(0.25, dt));
    this.vatTempActualC += (cfg.vatTempTargetC - this.vatTempActualC) * Math.min(1, safeDt * 0.6);
    if (this.stage === ProcessStageCode.IDLE) {
      this.uvActive = cfg.uvTestActive;
    }
  }

  public scrubToLayer(
    layerIdx: number,
    timeline: GcodeTimeline | null,
    slicer: SlicerParams,
    cfg: SlaProcessConfig,
  ): void {
    this.uvActive = false;
    this.uvExposureRemS = 0;
    this.stage = ProcessStageCode.IDLE;
    this.feedrateMmS = 0;
    this.vatTempActualC = cfg.vatTempTargetC;

    if (!timeline || timeline.segments.length === 0 || layerIdx <= 0) {
      this.currentLayer = 0;
      this.currentSegmentIdx = 0;
      this.plateBottomYMm = 45;
      this.activeMaskLayer = -1;
      this.curedVolumeMm3 = 0;
      this.curedMassGrams = 0;
      return;
    }

    const totalLayers = Math.max(1, timeline.layerEndSegment.length);
    const clampedLayer = Math.max(1, Math.min(totalLayers, layerIdx));
    const endSegIdx = timeline.layerEndSegment[clampedLayer - 1] ?? timeline.segments.length - 1;
    const seg = timeline.segments[endSegIdx]!;

    this.currentLayer = clampedLayer;
    this.currentSegmentIdx = endSegIdx + 1;
    this.activeMaskLayer = clampedLayer - 1;
    this.plateBottomYMm = Math.min(210, 0.5 + clampedLayer * slicer.layerHeightMm + 10);

    const mat = SLA_MATERIALS[cfg.material];
    const beadArea = slicer.lineWidthMm * slicer.layerHeightMm;
    const estMm = seg.eCum * 3.8;
    this.curedVolumeMm3 = estMm * beadArea;
    this.curedMassGrams = (this.curedVolumeMm3 / 1000) * mat.densityGPerCm3;
  }

  public beginLayerCycle(layerIdx: number, cfg: SlaProcessConfig): void {
    this.currentLayer = layerIdx;
    this.activeMaskLayer = layerIdx;
    this.stage = ProcessStageCode.SLA_SUBMERGE;
    this.uvActive = false;
    this.exposeDurationS = layerIdx < 3 ? Math.max(1.2, cfg.bottomExposureS * 0.14) : Math.max(0.5, cfg.exposureTimeS * 0.55);
    this.uvExposureRemS = layerIdx < 3 ? cfg.bottomExposureS : cfg.exposureTimeS;
  }

  public step(
    dt: number,
    timeline: GcodeTimeline | null,
    slicer: SlicerParams,
    cfg: SlaProcessConfig,
  ): SlaStepState {
    if (!timeline || timeline.segments.length === 0) {
      this.syncIdleState(dt, cfg);
      return this.snapshot(SimLifecycleState.IDLE, false);
    }

    this.vatTempActualC += (cfg.vatTempTargetC - this.vatTempActualC) * Math.min(1, dt * 1.2);
    const totalLayers = Math.max(1, timeline.layerEndSegment.length);

    if (this.stage === ProcessStageCode.IDLE) {
      this.beginLayerCycle(Math.min(this.currentLayer, totalLayers - 1), cfg);
    }

    const targetCureZMm = 0.5 + (this.currentLayer + 1) * slicer.layerHeightMm;

    // 1. Submerge inverted build plate down to exact 1x layerHeight gap above FEP screen
    if (this.stage === ProcessStageCode.SLA_SUBMERGE) {
      this.uvActive = false;
      this.feedrateMmS = cfg.liftSpeedMmS;
      const moveStep = Math.max(20, cfg.liftSpeedMmS * 1.35) * dt;
      if (this.plateBottomYMm > targetCureZMm) {
        this.plateBottomYMm = Math.max(targetCureZMm, this.plateBottomYMm - moveStep);
      } else {
        this.plateBottomYMm = Math.min(targetCureZMm, this.plateBottomYMm + moveStep);
      }
      if (Math.abs(this.plateBottomYMm - targetCureZMm) <= 0.05) {
        this.plateBottomYMm = targetCureZMm;
        this.stage = ProcessStageCode.SLA_EXPOSE_UV;
        this.uvActive = true;
      }
      return this.snapshot(SimLifecycleState.PRINTING, false);
    }

    // 2. Project exact 2D slice cross-section mask onto bottom LCD & flash 405nm UV LED array
    if (this.stage === ProcessStageCode.SLA_EXPOSE_UV) {
      this.uvActive = true;
      this.plateBottomYMm = targetCureZMm;
      this.feedrateMmS = 0;
      const nominalTotal = this.currentLayer < 3 ? cfg.bottomExposureS : cfg.exposureTimeS;
      const decayRate = nominalTotal / Math.max(0.25, this.exposeDurationS);
      this.uvExposureRemS = Math.max(0, this.uvExposureRemS - dt * decayRate);

      if (this.uvExposureRemS <= 0) {
        this.uvActive = false;
        const startIdx = timeline.layerStartSegment[this.currentLayer] ?? 0;
        const endIdx = timeline.layerEndSegment[this.currentLayer] ?? timeline.segments.length - 1;
        this.currentSegmentIdx = endIdx + 1;

        const mat = SLA_MATERIALS[cfg.material];
        let layerLen = 0;
        for (let i = startIdx; i <= endIdx; i++) {
          const s = timeline.segments[i];
          if (s) layerLen += Math.hypot(s.x1 - s.x0, s.y1 - s.y0);
        }
        const vol = Math.max(0.4, layerLen * slicer.lineWidthMm * slicer.layerHeightMm);
        this.curedVolumeMm3 += vol;
        this.curedMassGrams = (this.curedVolumeMm3 / 1000) * mat.densityGPerCm3;
        this.stage = ProcessStageCode.SLA_PEEL_LIFT;
      }
      return this.snapshot(SimLifecycleState.PRINTING, false);
    }

    // 3. Turn UV off & perform peel lift for resin re-flow
    if (this.stage === ProcessStageCode.SLA_PEEL_LIFT) {
      this.uvActive = false;
      this.feedrateMmS = cfg.liftSpeedMmS;
      const isFinalLayer = this.currentLayer + 1 >= totalLayers;
      const liftTarget = isFinalLayer
        ? Math.min(215, Math.max(68, 42 + totalLayers * slicer.layerHeightMm))
        : Math.min(205, targetCureZMm + cfg.liftHeightMm);
      const liftStep = Math.max(20, cfg.liftSpeedMmS * 1.35) * dt;
      this.plateBottomYMm = Math.min(liftTarget, this.plateBottomYMm + liftStep);

      if (this.plateBottomYMm >= liftTarget - 0.05) {
        this.plateBottomYMm = liftTarget;
        if (isFinalLayer) {
          this.stage = ProcessStageCode.IDLE;
          this.activeMaskLayer = -1;
          return this.snapshot(SimLifecycleState.COMPLETED, true);
        }
        this.beginLayerCycle(this.currentLayer + 1, cfg);
      }
      return this.snapshot(SimLifecycleState.PRINTING, false);
    }

    return this.snapshot(SimLifecycleState.PRINTING, false);
  }

  private snapshot(lifecycleState: SimLifecycleCode, completed: boolean): SlaStepState {
    return {
      lifecycleState,
      processStage: this.stage,
      uvActive: this.uvActive,
      plateBottomYMm: this.plateBottomYMm,
      uvExposureRemS: this.uvExposureRemS,
      vatTempActualC: this.vatTempActualC,
      currentLayer: this.currentLayer,
      currentSegmentIdx: this.currentSegmentIdx,
      activeMaskLayer: this.activeMaskLayer,
      curedVolumeMm3: this.curedVolumeMm3,
      curedMassGrams: this.curedMassGrams,
      feedrateMmS: this.feedrateMmS,
      completed,
    };
  }
}
