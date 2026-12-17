import {
  type BeadSegment,
  CommandOpcode,
  type CompiledCommandBuffer,
  DEFAULT_SLA_CONFIG,
  DEFAULT_SLS_CONFIG,
  type DiagnosticEvent,
  EndstopBit,
  FaultMask,
  FeatureTypeCode,
  type GcodeTimeline,
  type MachineConfig,
  POLYMER_PROFILES,
  type PrinterProcessType,
  ProcessStageCode,
  readCommand,
  SimLifecycleState,
  type SimLifecycleCode,
  type SlaProcessConfig,
  type SlicerParams,
  type SlsProcessConfig,
} from '@lab/protocol';
import { buildGcodeTimeline } from './gcodeCompiler';
import { SlaSimKernel } from './slaSimKernel';
import { SlsSimKernel } from './slsSimKernel';

const FIXED_DT = 1 / 120;
const AMBIENT_TEMP_C = 24.0;

export interface SimTickResult {
  newBeads: BeadSegment[];
  newDiagnostics: DiagnosticEvent[];
  bedMeshUpdated: boolean;
}

/**
 * Deterministic fixed-timestep FDM simulation engine executing:
 * - G28 homing with 2-stage bounce and endstop LED flashes
 * - G29 5x5 bed mesh probing with bilinear Z-compensation
 * - Lumped-capacitance thermal RC ODEs for hotend and heated bed
 * - Trapezoidal velocity/acceleration motion kinematics and volumetric flow
 * - Failure physics detection (bed adhesion, warping, stringing, overhang sag)
 */
export class FdmSimulationEngine {
  private program: CompiledCommandBuffer | null = null;
  private cursor = 0;
  private slicerParams!: SlicerParams;
  private machine!: MachineConfig;
  private overhangRatio = 0;
  private contactAreaMm2 = 400;

  public lifecycleState: SimLifecycleCode = SimLifecycleState.IDLE;
  public currentLayer = 0;
  public totalLayers = 0;
  public nozzleX = 110;
  public nozzleY = 110;
  public nozzleZ = 15;
  public ePos = 0;
  public feedrateMmS = 0;
  public volumetricFlowMm3S = 0;
  public nozzleTempActual = AMBIENT_TEMP_C;
  public nozzleTempTarget = 0;
  public bedTempActual = AMBIENT_TEMP_C;
  public bedTempTarget = 0;
  public partTempC = AMBIENT_TEMP_C;
  public fanDuty = 0;
  public fanRpm = 0;
  public simTimeSec = 0;
  public filamentUsedMm = 0;
  public filamentUsedGrams = 0;
  public endstopFlags = 0;
  public bedMeshReady = false;
  public bedMeshOffsets = new Float32Array(25);
  public activeFaultMask = 0;
  public warpSeverity = 0;
  public stringingSeverity = 0;
  public sagSeverity = 0;
  public adhesionRisk = 0;
  public meltSeverity = 0;
  public heatBuildupSeverity = 0;
  public flowRatePercent = 100;
  public filamentLoaded = true;
  public lastDeltaE = 0;
  public currentSegmentIdx = 0;
  public totalSegments = 0;
  public scrubEpoch = 0;

  public processType: PrinterProcessType = 'fdm';
  public processStage: number = ProcessStageCode.IDLE;
  public processActiveFlag = 0;
  public recoaterXMm = -155;
  public recoaterAngle = 0;
  public uvExposureRemS = 0;
  public processZMm = 0;
  public activeMaskLayer = -1;
  public slsConfig: SlsProcessConfig = { ...DEFAULT_SLS_CONFIG };
  public slaConfig: SlaProcessConfig = { ...DEFAULT_SLA_CONFIG };
  private slsKernel = new SlsSimKernel();
  private slaKernel = new SlaSimKernel();

  private nozzlePidIntegral = 0;
  private bedPidIntegral = 0;
  private overTgHoldSec = 0;

  private timeline: GcodeTimeline | null = null;
  private cmdToSegIdx = new Int32Array(0);
  private playing = false;
  private speedMultiplier = 10;
  private timeAccumulator = 0;

  // Sub-state for multi-step G28 / G29 / MOVE / WAIT / FINISHING / COOLDOWN
  private stageTimerSec = 0;
  private homingStage = 0;
  private homingTargetSafeZ = 10;
  private standaloneHoming = false;
  private finishingElapsedSec = 0;
  private finishingStartZ = 0;
  private finishingStartX = 0;
  private finishingStartY = 0;
  private probeIndex = 0;
  private waitForNozzle = false;
  private waitForBed = false;

  // Active linear motion interpolation
  private activeMove: {
    startX: number;
    startY: number;
    startZ: number;
    endX: number;
    endY: number;
    endZ: number;
    totalDist: number;
    traveled: number;
    targetSpeed: number;
    currentSpeed: number;
    deltaE: number;
    eApplied: number;
    segIdx: number;
    featureType: (typeof FeatureTypeCode)[keyof typeof FeatureTypeCode];
    layerIdx: number;
    isExtrusion: boolean;
  } | null = null;

  public getActiveBeadState(): {
    active: boolean;
    startX: number;
    startY: number;
    startZ: number;
    widthMm: number;
    heightMm: number;
    featureType: number;
    layerIdx: number;
  } {
    const m = this.activeMove;
    if (!m || !m.isExtrusion || m.deltaE <= 0) {
      return {
        active: false,
        startX: this.nozzleX,
        startY: this.nozzleY,
        startZ: this.nozzleZ,
        widthMm: this.slicerParams.lineWidthMm,
        heightMm: this.slicerParams.layerHeightMm,
        featureType: FeatureTypeCode.WALL_OUTER,
        layerIdx: this.currentLayer,
      };
    }
    return {
      active: true,
      startX: m.startX,
      startY: m.startY,
      startZ: Math.max(0, m.startZ),
      widthMm: this.slicerParams.lineWidthMm,
      heightMm: this.slicerParams.layerHeightMm,
      featureType: m.featureType,
      layerIdx: m.layerIdx,
    };
  }

  private emittedDiagKeys = new Set<string>();
  private lastRetractionMm = 0;
  private layerStartIndex = new Map<number, number>();
  private prebuiltBeadsByCmd = new Map<number, BeadSegment>();

  constructor(machine: MachineConfig, slicerParams: SlicerParams) {
    this.machine = { ...machine, bedCornerOffsets: { ...machine.bedCornerOffsets } };
    this.slicerParams = { ...slicerParams };
    this.populatePhysicalBedErrorField();
  }

  public updateMachineAndParams(machine: MachineConfig, params?: SlicerParams): void {
    this.machine = { ...machine, bedCornerOffsets: { ...machine.bedCornerOffsets } };
    if (params) {
      this.slicerParams = { ...params };
      if (Number.isFinite(params.fanPercent)) {
        this.fanDuty = Math.max(0, Math.min(1, params.fanPercent / 100));
      }
      if (this.lifecycleState === SimLifecycleState.IDLE) {
        if (this.nozzleTempTarget > 0 && Number.isFinite(params.nozzleTempC)) {
          this.nozzleTempTarget = params.nozzleTempC;
        }
        if (this.bedTempTarget > 0 && Number.isFinite(params.bedTempC)) {
          this.bedTempTarget = params.bedTempC;
        }
      }
    }
  }

  private populatePhysicalBedErrorField(): void {
    // Physical bed profile combining user's 4-corner screws + subtle center saddle bow
    const c = this.machine.bedCornerOffsets;
    for (let gy = 0; gy < 5; gy++) {
      const v = gy / 4;
      for (let gx = 0; gx < 5; gx++) {
        const u = gx / 4;
        const cornerTilt =
          (1 - u) * (1 - v) * c.frontLeftMm +
          u * (1 - v) * c.frontRightMm +
          (1 - u) * v * c.backLeftMm +
          u * v * c.backRightMm;
        const plateBow = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.06;
        this.bedMeshOffsets[gy * 5 + gx] = cornerTilt + plateBow;
      }
    }
  }

  public samplePhysicalBedHeight(xMm: number, yMm: number): number {
    const u = Math.max(0, Math.min(1, xMm / this.machine.buildVolumeXMm)) * 4;
    const v = Math.max(0, Math.min(1, yMm / this.machine.buildVolumeYMm)) * 4;
    const gx = Math.min(3, Math.floor(u));
    const gy = Math.min(3, Math.floor(v));
    const fx = u - gx;
    const fy = v - gy;
    const m = this.bedMeshOffsets;
    const z00 = m[gy * 5 + gx] ?? 0;
    const z10 = m[gy * 5 + gx + 1] ?? 0;
    const z01 = m[(gy + 1) * 5 + gx] ?? 0;
    const z11 = m[(gy + 1) * 5 + gx + 1] ?? 0;
    return (1 - fx) * (1 - fy) * z00 + fx * (1 - fy) * z10 + (1 - fx) * fy * z01 + fx * fy * z11;
  }

  public getBedTiltNorm(): number {
    const c = this.machine.bedCornerOffsets;
    return Math.max(
      Math.abs(c.frontLeftMm),
      Math.abs(c.frontRightMm),
      Math.abs(c.backLeftMm),
      Math.abs(c.backRightMm),
    );
  }

  public loadProgram(
    program: CompiledCommandBuffer,
    params: SlicerParams,
    machine: MachineConfig,
    overhangRatio: number,
    contactAreaMm2: number,
  ): void {
    this.program = program;
    this.slicerParams = { ...params };
    this.machine = { ...machine, bedCornerOffsets: { ...machine.bedCornerOffsets } };
    this.overhangRatio = overhangRatio;
    this.contactAreaMm2 = contactAreaMm2;

    this.cursor = 0;
    this.currentLayer = 0;
    this.totalLayers = program.totalLayers;
    this.simTimeSec = 0;
    this.filamentUsedMm = 0;
    this.filamentUsedGrams = 0;
    this.ePos = 0;
    this.activeMove = null;
    this.waitForNozzle = false;
    this.waitForBed = false;
    this.activeFaultMask = 0;
    this.warpSeverity = 0;
    this.stringingSeverity = 0;
    this.sagSeverity = 0;
    this.adhesionRisk = 0;
    this.meltSeverity = 0;
    this.heatBuildupSeverity = 0;
    this.partTempC = AMBIENT_TEMP_C;
    this.overTgHoldSec = 0;
    this.nozzlePidIntegral = 0;
    this.bedPidIntegral = 0;
    this.fanDuty = Number.isFinite(params.fanPercent)
      ? Math.max(0, Math.min(1, params.fanPercent / 100))
      : 1;
    this.flowRatePercent = machine.extrusionFlowPercent ?? 100;
    this.emittedDiagKeys.clear();
    this.layerStartIndex.clear();
    this.prebuiltBeadsByCmd.clear();
    this.lastDeltaE = 0;
    this.currentSegmentIdx = 0;
    this.timeline = buildGcodeTimeline(program, params.lineWidthMm, params.layerHeightMm);
    this.totalSegments = this.timeline.segments.length;
    this.cmdToSegIdx = new Int32Array(program.count).fill(-1);
    for (const seg of this.timeline.segments) {
      if (seg.cmdIdx >= 0 && seg.cmdIdx < this.cmdToSegIdx.length) {
        this.cmdToSegIdx[seg.cmdIdx] = seg.segIdx;
      }
    }
    this.populatePhysicalBedErrorField();

    // Index layer start cursors for O(1) scrubbing
    for (let i = 0; i < program.count; i++) {
      const cmd = readCommand(program.opcodes, program.payloads, i);
      if (cmd.opcode === CommandOpcode.SET_LAYER && !this.layerStartIndex.has(cmd.layerIdx)) {
        this.layerStartIndex.set(cmd.layerIdx, i);
      }
    }
    this.lifecycleState = SimLifecycleState.IDLE;
  }

  public setProcessConfig(
    processType: PrinterProcessType,
    slsConfig?: SlsProcessConfig,
    slaConfig?: SlaProcessConfig,
  ): void {
    const processChanged = this.processType !== processType;
    this.processType = processType;
    if (slsConfig) this.slsConfig = { ...slsConfig };
    if (slaConfig) this.slaConfig = { ...slaConfig };
    if (processChanged) {
      this.reset();
    } else if (this.processType === 'sls' && !this.playing) {
      this.slsKernel.syncIdleTemps(0.1, this.slsConfig, this.lifecycleState !== SimLifecycleState.IDLE);
      this.nozzleTempTarget = this.slsConfig.chamberTempTargetC;
      this.bedTempTarget = this.slsConfig.bedPreheatC;
    } else if (this.processType === 'sla' && !this.playing) {
      this.slaKernel.syncIdleState(0.1, this.slaConfig);
      this.processActiveFlag = this.slaConfig.uvTestActive ? 1 : 0;
      this.bedTempTarget = this.slaConfig.vatTempTargetC;
    }
  }

  public setPlayback(playing: boolean, speedMultiplier?: number): void {
    if (speedMultiplier !== undefined) {
      this.speedMultiplier = Math.max(1, Math.min(100, speedMultiplier));
    }
    if (playing && this.processType === 'fdm') {
      const poly = POLYMER_PROFILES[this.slicerParams.polymer];
      if (this.slicerParams.nozzleTempC < poly.minMeltNozzleTemp) {
        this.playing = false;
        this.activeFaultMask |= FaultMask.UNDER_MELT;
        return;
      }
      this.activeFaultMask &= ~FaultMask.UNDER_MELT;
    } else if (playing) {
      this.activeFaultMask &= ~FaultMask.UNDER_MELT;
    }
    this.playing = playing;
    if (playing && this.lifecycleState === SimLifecycleState.IDLE && this.program) {
      this.lifecycleState = SimLifecycleState.PRINTING;
    }
  }

  public runCalibration(mode: 'home' | 'g29_probe' | 'manual_level'): SimTickResult {
    const newDiagnostics: DiagnosticEvent[] = [];
    let bedMeshUpdated = false;
    if (mode === 'home') {
      if (this.processType === 'sls') {
        this.slsKernel.scrubToLayer(0, this.timeline, this.slicerParams, this.slsConfig);
        this.processZMm = 0;
        this.recoaterXMm = -155;
        this.processStage = ProcessStageCode.IDLE;
        this.processActiveFlag = 0;
        this.lifecycleState = SimLifecycleState.IDLE;
        this.playing = false;
        return { newBeads: [], newDiagnostics, bedMeshUpdated: false };
      }
      if (this.processType === 'sla') {
        this.slaKernel.scrubToLayer(0, this.timeline, this.slicerParams, this.slaConfig);
        this.processZMm = this.slaKernel.plateBottomYMm;
        this.processStage = ProcessStageCode.IDLE;
        this.processActiveFlag = 0;
        this.activeMaskLayer = -1;
        this.lifecycleState = SimLifecycleState.IDLE;
        this.playing = false;
        return { newBeads: [], newDiagnostics, bedMeshUpdated: false };
      }
      this.standaloneHoming = true;
      this.activeMove = null;
      this.endstopFlags = 0;
      this.homingStage = 0;
      this.stageTimerSec = 0;
      this.homingTargetSafeZ = Math.min(this.machine.buildVolumeZMm, Math.max(8, this.nozzleZ + 8));
      this.lifecycleState = SimLifecycleState.HOMING;
      this.playing = true;
    } else if (mode === 'g29_probe') {
      this.populatePhysicalBedErrorField();
      this.bedMeshReady = true;
      this.machine.autoBedLevelingEnabled = true;
      this.endstopFlags = EndstopBit.BLTOUCH_DEPLOYED;
      this.lifecycleState = SimLifecycleState.LEVELING;
      bedMeshUpdated = true;
    } else if (mode === 'manual_level') {
      this.machine.manualLevelingCompleted = true;
      this.machine.bedCornerOffsets = {
        frontLeftMm: 0,
        frontRightMm: 0,
        backLeftMm: 0,
        backRightMm: 0,
      };
      this.populatePhysicalBedErrorField();
      bedMeshUpdated = true;
    }
    return { newBeads: [], newDiagnostics, bedMeshUpdated };
  }

  public jogAxis(axis: 'X' | 'Y' | 'Z' | 'E', deltaMm: number): void {
    if (axis === 'X') {
      this.nozzleX = Math.max(0, Math.min(this.machine.buildVolumeXMm, this.nozzleX + deltaMm));
    } else if (axis === 'Y') {
      this.nozzleY = Math.max(0, Math.min(this.machine.buildVolumeYMm, this.nozzleY + deltaMm));
    } else if (axis === 'Z') {
      this.nozzleZ = Math.max(0, Math.min(this.machine.buildVolumeZMm, this.nozzleZ + deltaMm));
    } else if (axis === 'E') {
      const clamped = deltaEClamp(deltaMm);
      this.ePos += clamped;
      this.lastDeltaE = clamped;
    }
  }

  public applyLiveControls(ctrl: {
    nozzleTempTarget?: number;
    bedTempTarget?: number;
    fanPercent?: number;
    flowRatePercent?: number;
  }): SimTickResult {
    const newDiagnostics: DiagnosticEvent[] = [];
    if (typeof ctrl.nozzleTempTarget === 'number' && Number.isFinite(ctrl.nozzleTempTarget)) {
      this.nozzleTempTarget = Math.max(0, Math.min(310, ctrl.nozzleTempTarget));
      this.slicerParams.nozzleTempC = this.nozzleTempTarget;
      if (this.nozzleTempTarget <= AMBIENT_TEMP_C) this.nozzlePidIntegral = 0;
      const poly = POLYMER_PROFILES[this.slicerParams.polymer];
      if (this.nozzleTempTarget > 0 && this.nozzleTempTarget < poly.minMeltNozzleTemp) {
        this.activeFaultMask |= FaultMask.UNDER_MELT;
        this.emitDiagnosticOnce(
          newDiagnostics,
          `fault-undermelt-${poly.id}`,
          'under_melt',
          'critical',
          `Sub-Melt Nozzle Temp (${poly.id})`,
          `Temperature too low to melt ${poly.id} — increase head temperature above ${poly.minMeltNozzleTemp}°C.`,
          `Increase Nozzle Temperature to >= ${poly.recommendedNozzleTemp}°C.`,
        );
      } else {
        this.activeFaultMask &= ~FaultMask.UNDER_MELT;
      }
    }
    if (typeof ctrl.bedTempTarget === 'number' && Number.isFinite(ctrl.bedTempTarget)) {
      this.bedTempTarget = Math.max(0, Math.min(145, ctrl.bedTempTarget));
      this.slicerParams.bedTempC = this.bedTempTarget;
      if (this.bedTempTarget <= AMBIENT_TEMP_C) this.bedPidIntegral = 0;
    }
    if (typeof ctrl.fanPercent === 'number' && Number.isFinite(ctrl.fanPercent)) {
      this.fanDuty = Math.max(0, Math.min(1, ctrl.fanPercent / 100));
      this.slicerParams.fanPercent = ctrl.fanPercent;
    }
    if (typeof ctrl.flowRatePercent === 'number' && Number.isFinite(ctrl.flowRatePercent)) {
      this.flowRatePercent = Math.max(50, Math.min(150, ctrl.flowRatePercent));
      this.machine.extrusionFlowPercent = this.flowRatePercent;
    }
    this.stepThermalOde(1 / 30, newDiagnostics);
    this.evaluateOverheatPhysics(newDiagnostics);
    return { newBeads: [], newDiagnostics, bedMeshUpdated: false };
  }

  public runExtrudeAction(
    action: 'load' | 'unload' | 'extrude' | 'retract',
    amountMm = 10,
  ): SimTickResult {
    const newBeads: BeadSegment[] = [];
    const newDiagnostics: DiagnosticEvent[] = [];
    const poly = POLYMER_PROFILES[this.slicerParams.polymer];
    const safeMinTemp = poly.minMeltNozzleTemp;

    if (action === 'load') {
      this.filamentLoaded = true;
      this.ePos += 40;
      this.lastDeltaE = 40;
      return { newBeads, newDiagnostics, bedMeshUpdated: false };
    }
    if (action === 'unload') {
      this.filamentLoaded = false;
      this.ePos -= 40;
      this.lastDeltaE = -40;
      return { newBeads, newDiagnostics, bedMeshUpdated: false };
    }

    if (Math.max(this.nozzleTempActual, this.nozzleTempTarget) < safeMinTemp) {
      this.activeFaultMask |= FaultMask.UNDER_MELT;
      newDiagnostics.push({
        id: `cold-extrude-${Math.round(this.simTimeSec * 10)}`,
        timestampSec: Math.round(this.simTimeSec * 10) / 10,
        layerIdx: this.currentLayer,
        faultType: 'under_melt',
        severity: 'warning',
        title: `Cold Extrusion Prevented (< ${safeMinTemp}°C)`,
        message: `Temperature too low to melt ${poly.id} — increase head temperature above ${poly.minMeltNozzleTemp}°C.`,
        rootCauseHint: `Raise Nozzle Temperature to ${poly.minNozzleTemp}–${poly.maxNozzleTemp}°C before ${action}ing.`,
      });
      return { newBeads, newDiagnostics, bedMeshUpdated: false };
    }
    this.activeFaultMask &= ~FaultMask.UNDER_MELT;

    const delta = action === 'extrude' ? Math.abs(amountMm) : -Math.abs(amountMm);
    const scaled = delta * (this.flowRatePercent / 100);
    this.ePos += scaled;
    this.lastDeltaE = scaled;
    if (action === 'extrude' && scaled > 0) {
      this.filamentUsedMm += scaled;
      const areaMm2 = Math.PI * (this.machine.filamentDiameterMm * 0.5) ** 2;
      const poly = POLYMER_PROFILES[this.slicerParams.polymer];
      this.filamentUsedGrams = ((this.filamentUsedMm * areaMm2) / 1000) * poly.densityGPerCm3;
      if (this.nozzleZ <= 40) {
        newBeads.push({
          x0: this.nozzleX,
          y0: this.nozzleY,
          z0: Math.max(0.2, this.nozzleZ),
          x1: Math.min(this.machine.buildVolumeXMm - 5, this.nozzleX + 4),
          y1: this.nozzleY,
          z1: Math.max(0.2, this.nozzleZ),
          widthMm: this.slicerParams.lineWidthMm * (this.flowRatePercent / 100),
          heightMm: this.slicerParams.layerHeightMm,
          featureType: FeatureTypeCode.PRIME,
          layerIdx: Math.max(0, this.currentLayer),
          defectMetric: this.meltSeverity,
        });
      }
    }
    return { newBeads, newDiagnostics, bedMeshUpdated: false };
  }

  private evaluateOverheatPhysics(newDiagnostics: DiagnosticEvent[]): number {
    const isActivelyPrinting =
      this.lifecycleState === SimLifecycleState.PRINTING ||
      this.lifecycleState === SimLifecycleState.PRIMING;

    // Strictly evaluate overheat alarms ONLY while actively printing with non-zero target temp
    if (!isActivelyPrinting) {
      this.activeFaultMask &= ~(FaultMask.OVERHEAT_NOZZLE | FaultMask.OVERHEAT_BED);
      this.meltSeverity = this.heatBuildupSeverity * 0.4;
      return this.meltSeverity;
    }

    const poly = POLYMER_PROFILES[this.slicerParams.polymer];
    let nozMelt = 0;
    if (this.nozzleTempTarget > 0 && this.nozzleTempActual > poly.overheatNozzleTemp) {
      nozMelt = Math.min(1, (this.nozzleTempActual - poly.overheatNozzleTemp) / 35 + 0.35);
      this.activeFaultMask |= FaultMask.OVERHEAT_NOZZLE;
      this.emitDiagnosticOnce(
        newDiagnostics,
        `fault-overheat-noz-${poly.id}`,
        'overheat_nozzle',
        'critical',
        `Nozzle Overheating (${poly.id})`,
        `Nozzle (${this.nozzleTempActual.toFixed(0)}°C) exceeds ${poly.overheatNozzleTemp}°C safe limit — active layers are melting/drooping.`,
        `Reduce Nozzle Temperature to ${poly.minNozzleTemp}–${poly.maxNozzleTemp}°C.`,
      );
    } else {
      this.activeFaultMask &= ~FaultMask.OVERHEAT_NOZZLE;
    }

    let bedMelt = 0;
    if (this.bedTempTarget > 0 && this.bedTempActual > poly.overheatBedTemp) {
      bedMelt = Math.min(1, (this.bedTempActual - poly.overheatBedTemp) / 30 + 0.35);
      this.activeFaultMask |= FaultMask.OVERHEAT_BED;
      this.emitDiagnosticOnce(
        newDiagnostics,
        `fault-overheat-bed-${poly.id}`,
        'overheat_bed',
        'critical',
        `Bed Overheating & Base Melting (${poly.id})`,
        `Bed (${this.bedTempActual.toFixed(0)}°C) exceeds ${poly.overheatBedTemp}°C limit — bottom layers softening/slumping.`,
        `Reduce Bed Temperature to ${poly.minBedTemp}–${poly.maxBedTemp}°C.`,
      );
    } else {
      this.activeFaultMask &= ~FaultMask.OVERHEAT_BED;
    }

    this.meltSeverity = Math.max(nozMelt, bedMelt, this.heatBuildupSeverity * 0.65);
    return this.meltSeverity;
  }

  public reset(): void {
    this.cursor = 0;
    this.playing = false;
    this.lifecycleState = SimLifecycleState.IDLE;
    this.currentLayer = 0;
    this.nozzleX = 110;
    this.nozzleY = 110;
    this.nozzleZ = 15;
    this.ePos = 0;
    this.feedrateMmS = 0;
    this.volumetricFlowMm3S = 0;
    this.nozzleTempActual = AMBIENT_TEMP_C;
    this.nozzleTempTarget = 0;
    this.bedTempActual = AMBIENT_TEMP_C;
    this.bedTempTarget = 0;
    this.fanDuty = 0;
    this.fanRpm = 0;
    this.simTimeSec = 0;
    this.filamentUsedMm = 0;
    this.filamentUsedGrams = 0;
    this.endstopFlags = 0;
    this.bedMeshReady = false;
    this.activeFaultMask = 0;
    this.warpSeverity = 0;
    this.stringingSeverity = 0;
    this.sagSeverity = 0;
    this.adhesionRisk = 0;
    this.meltSeverity = 0;
    this.heatBuildupSeverity = 0;
    this.partTempC = AMBIENT_TEMP_C;
    this.overTgHoldSec = 0;
    this.nozzlePidIntegral = 0;
    this.bedPidIntegral = 0;
    this.lastDeltaE = 0;
    this.currentSegmentIdx = 0;
    this.activeMove = null;
    this.processStage = ProcessStageCode.IDLE;
    this.processActiveFlag = 0;
    this.recoaterXMm = -155;
    this.recoaterAngle = 0;
    this.uvExposureRemS = 0;
    this.processZMm = 0;
    this.activeMaskLayer = -1;
    this.slsKernel.reset();
    this.slaKernel.reset();
    this.emittedDiagKeys.clear();
  }

  public scrubToLayer(layerIdx: number, epoch?: number): { targetBeadCount: number } {
    if (typeof epoch === 'number') {
      this.scrubEpoch = epoch;
    } else {
      this.scrubEpoch += 1;
    }
    if (!this.program || !this.timeline || this.timeline.segments.length === 0) {
      this.currentSegmentIdx = 0;
      return { targetBeadCount: 0 };
    }

    if (this.processType === 'sls') {
      this.slsKernel.scrubToLayer(layerIdx, this.timeline, this.slicerParams, this.slsConfig);
      this.currentLayer = this.slsKernel.currentLayer;
      this.currentSegmentIdx = this.slsKernel.currentSegmentIdx;
      this.processZMm = this.slsKernel.pistonDropMm;
      this.recoaterXMm = this.slsKernel.recoaterXMm;
      this.recoaterAngle = this.slsKernel.recoaterAngle;
      this.processStage = ProcessStageCode.IDLE;
      this.processActiveFlag = 0;
      this.nozzleX = this.slsKernel.laserX;
      this.nozzleY = this.slsKernel.laserY;
      this.nozzleZ = this.slsKernel.pistonDropMm;
      this.nozzleTempActual = this.slsKernel.chamberTempActualC;
      this.nozzleTempTarget = this.slsConfig.chamberTempTargetC;
      this.bedTempActual = this.slsKernel.bedPreheatActualC;
      this.bedTempTarget = this.slsConfig.bedPreheatC;
      this.filamentUsedGrams = this.slsKernel.sinteredMassGrams;
      this.lifecycleState =
        layerIdx === 0
          ? SimLifecycleState.IDLE
          : this.playing
            ? SimLifecycleState.PRINTING
            : SimLifecycleState.PAUSED;
      const segIdx = Math.max(0, Math.min(this.timeline.segments.length - 1, this.currentSegmentIdx - 1));
      const pCount = layerIdx === 0 ? 0 : (this.timeline.partCountAtSeg[segIdx] ?? 0);
      const sCount = layerIdx === 0 ? 0 : (this.timeline.supportCountAtSeg[segIdx] ?? 0);
      return { targetBeadCount: pCount + sCount };
    }

    if (this.processType === 'sla') {
      this.slaKernel.scrubToLayer(layerIdx, this.timeline, this.slicerParams, this.slaConfig);
      this.currentLayer = this.slaKernel.currentLayer;
      this.currentSegmentIdx = this.slaKernel.currentSegmentIdx;
      this.processZMm = this.slaKernel.plateBottomYMm;
      this.activeMaskLayer = this.slaKernel.activeMaskLayer;
      this.uvExposureRemS = this.slaKernel.uvExposureRemS;
      this.processStage = ProcessStageCode.IDLE;
      this.processActiveFlag = 0;
      this.bedTempActual = this.slaKernel.vatTempActualC;
      this.bedTempTarget = this.slaConfig.vatTempTargetC;
      this.filamentUsedGrams = this.slaKernel.curedMassGrams;
      this.nozzleZ = this.slaKernel.plateBottomYMm;
      this.lifecycleState =
        layerIdx === 0
          ? SimLifecycleState.IDLE
          : this.playing
            ? SimLifecycleState.PRINTING
            : SimLifecycleState.PAUSED;
      const segIdx = Math.max(0, Math.min(this.timeline.segments.length - 1, this.currentSegmentIdx - 1));
      const pCount = layerIdx === 0 ? 0 : (this.timeline.partCountAtSeg[segIdx] ?? 0);
      const sCount = layerIdx === 0 ? 0 : (this.timeline.supportCountAtSeg[segIdx] ?? 0);
      return { targetBeadCount: pCount + sCount };
    }

    const clampedLayer = Math.max(0, Math.min(this.totalLayers, layerIdx));
    if (clampedLayer === 0) {
      this.cursor = 0;
      this.currentSegmentIdx = 0;
      this.currentLayer = 0;
      this.lifecycleState = SimLifecycleState.IDLE;
      const firstSeg = this.timeline.segments[0]!;
      this.nozzleX = firstSeg.x0;
      this.nozzleY = firstSeg.y0;
      this.nozzleZ = firstSeg.z0;
      this.ePos = 0;
      this.filamentUsedMm = 0;
      this.filamentUsedGrams = 0;
      this.activeMove = null;
      return { targetBeadCount: 0 };
    }

    const layerLookup = Math.min(this.timeline.layerEndSegment.length - 1, clampedLayer - 1);
    const targetSegIdx = this.timeline.layerEndSegment[layerLookup] ?? 0;
    const targetSeg = this.timeline.segments[targetSegIdx]!;

    this.cursor = targetSeg.cmdIdx + 1;
    this.currentSegmentIdx = targetSegIdx + 1;
    this.currentLayer = clampedLayer;
    this.lifecycleState = this.playing ? SimLifecycleState.PRINTING : SimLifecycleState.PAUSED;
    this.nozzleX = targetSeg.x1;
    this.nozzleY = targetSeg.y1;
    this.nozzleZ = targetSeg.z1;
    this.ePos = targetSeg.eCum;
    this.filamentUsedMm = targetSeg.eCum;
    const areaMm2 = Math.PI * (this.machine.filamentDiameterMm * 0.5) ** 2;
    const poly = POLYMER_PROFILES[this.slicerParams.polymer];
    this.filamentUsedGrams = ((this.filamentUsedMm * areaMm2) / 1000) * poly.densityGPerCm3;

    if (targetSeg.nozzleTempC > 0) {
      this.nozzleTempTarget = targetSeg.nozzleTempC;
      this.nozzleTempActual = targetSeg.nozzleTempC;
    }
    if (targetSeg.bedTempC > 0) {
      this.bedTempTarget = targetSeg.bedTempC;
      this.bedTempActual = targetSeg.bedTempC;
    }
    this.activeMove = null;
    this.waitForNozzle = false;
    this.waitForBed = false;

    const partCount = this.timeline.partCountAtSeg[targetSegIdx] ?? 0;
    const supportCount = this.timeline.supportCountAtSeg[targetSegIdx] ?? 0;
    return { targetBeadCount: partCount + supportCount };
  }

  public stepFrame(realDtSec: number): SimTickResult {
    const newBeads: BeadSegment[] = [];
    const newDiagnostics: DiagnosticEvent[] = [];
    let bedMeshUpdated = false;
    this.lastDeltaE = 0;

    if (!this.playing || (!this.program && !this.standaloneHoming)) {
      if (this.processType === 'sls') {
        this.slsKernel.syncIdleTemps(realDtSec, this.slsConfig, false);
        this.nozzleTempActual = this.slsKernel.chamberTempActualC;
        this.nozzleTempTarget = this.slsConfig.chamberTempTargetC;
        this.bedTempActual = this.slsKernel.bedPreheatActualC;
        this.bedTempTarget = this.slsConfig.bedPreheatC;
        this.processActiveFlag = 0;
        this.activeFaultMask &= ~(FaultMask.OVERHEAT_NOZZLE | FaultMask.OVERHEAT_BED);
      } else if (this.processType === 'sla') {
        this.slaKernel.syncIdleState(realDtSec, this.slaConfig);
        this.bedTempActual = this.slaKernel.vatTempActualC;
        this.bedTempTarget = this.slaConfig.vatTempTargetC;
        this.processActiveFlag = this.slaConfig.uvTestActive ? 1 : 0;
        this.processZMm = this.slaKernel.plateBottomYMm;
        this.activeFaultMask &= ~(FaultMask.OVERHEAT_NOZZLE | FaultMask.OVERHEAT_BED);
      } else {
        // Run continuous natural + forced convection ODE even while idle/paused/fan-off
        this.stepThermalOde(realDtSec, newDiagnostics);
        this.evaluateOverheatPhysics(newDiagnostics);
      }
      return { newBeads, newDiagnostics, bedMeshUpdated };
    }

    const maxSimWindowSec = Math.max(0.5, this.speedMultiplier * 0.12);
    const scaledDt = Math.min(maxSimWindowSec, realDtSec * this.speedMultiplier);
    this.timeAccumulator += scaledDt;

    // Scale substep budget dynamically with speedMultiplier so 100x runs at true 100x
    let steps = 0;
    const maxSteps = Math.min(1600, Math.max(240, Math.ceil(maxSimWindowSec / FIXED_DT) + 16));
    while (this.timeAccumulator >= FIXED_DT && steps < maxSteps) {
      this.timeAccumulator -= FIXED_DT;
      steps += 1;
      this.simTimeSec += FIXED_DT;
      this.stepFixed(FIXED_DT, newBeads, newDiagnostics, () => {
        bedMeshUpdated = true;
      });
      if (!this.playing) break;
    }

    return { newBeads, newDiagnostics, bedMeshUpdated };
  }

  private stepThermalOde(rawDt: number, newDiagnostics?: DiagnosticEvent[]): void {
    const dt = Number.isFinite(rawDt) ? Math.max(0, Math.min(0.25, rawDt)) : 0;
    if (dt <= 0) return;

    const fFan = Number.isFinite(this.fanDuty) ? Math.max(0, Math.min(1, this.fanDuty)) : 0;
    if (!Number.isFinite(this.nozzleTempActual)) this.nozzleTempActual = AMBIENT_TEMP_C;
    if (!Number.isFinite(this.bedTempActual)) this.bedTempActual = AMBIENT_TEMP_C;
    if (!Number.isFinite(this.partTempC)) this.partTempC = AMBIENT_TEMP_C;

    // 1. Hotend lumped-capacitance ODE: dT/dt = (P_PID - (h_nat + h_fan * f_fan) * (T - T_amb)) / C_n
    const hNatNoz = 0.026;
    const hFanNoz = 0.022;
    const cNoz = 1.0;
    let pNoz = 0;
    if (this.nozzleTempTarget > AMBIENT_TEMP_C) {
      const errN = this.nozzleTempTarget - this.nozzleTempActual;
      this.nozzlePidIntegral = Math.max(-40, Math.min(120, this.nozzlePidIntegral + errN * dt * 0.14));
      const ff = (hNatNoz + hFanNoz * fFan) * (this.nozzleTempTarget - AMBIENT_TEMP_C);
      pNoz = Math.max(0, Math.min(16.0, errN * 0.22 + this.nozzlePidIntegral * 0.08 + ff));
    } else {
      this.nozzlePidIntegral = 0;
    }
    const lossNoz = (hNatNoz + hFanNoz * fFan) * (this.nozzleTempActual - AMBIENT_TEMP_C);
    const dNoz = ((pNoz - lossNoz) / cNoz) * dt;
    this.nozzleTempActual = Math.max(AMBIENT_TEMP_C, Math.min(320, this.nozzleTempActual + dNoz));

    // 2. Heated bed lumped-capacitance ODE (natural convection always active even at 0% fan)
    const hNatBed = 0.018;
    const hFanBed = 0.009;
    const cBed = 1.0;
    let pBed = 0;
    if (this.bedTempTarget > AMBIENT_TEMP_C) {
      const errB = this.bedTempTarget - this.bedTempActual;
      this.bedPidIntegral = Math.max(-30, Math.min(90, this.bedPidIntegral + errB * dt * 0.1));
      const ff = (hNatBed + hFanBed * fFan) * (this.bedTempTarget - AMBIENT_TEMP_C);
      pBed = Math.max(0, Math.min(6.0, errB * 0.14 + this.bedPidIntegral * 0.06 + ff));
    } else {
      this.bedPidIntegral = 0;
    }
    const lossBed = (hNatBed + hFanBed * fFan) * (this.bedTempActual - AMBIENT_TEMP_C);
    const dBed = ((pBed - lossBed) / cBed) * dt;
    this.bedTempActual = Math.max(AMBIENT_TEMP_C, Math.min(150, this.bedTempActual + dBed));

    // 3. Deposited active layer thermal balance: extrusion heat load vs natural + forced fan convection
    const isDepositing =
      this.playing &&
      (this.lifecycleState === SimLifecycleState.PRINTING ||
        this.lifecycleState === SimLifecycleState.PRIMING) &&
      this.feedrateMmS > 0.1;
    const heatInjection = isDepositing
      ? 0.28 * Math.max(0, this.nozzleTempActual - this.partTempC)
      : 0;
    const bedConduction =
      this.bedTempActual > AMBIENT_TEMP_C + 2
        ? 0.03 * Math.max(0, this.bedTempActual - this.partTempC)
        : 0;
    const hNatPart = 0.14;
    const hFanPart = 1.45;
    const partCooling = (hNatPart + hFanPart * fFan) * (this.partTempC - AMBIENT_TEMP_C);
    this.partTempC = Math.max(
      AMBIENT_TEMP_C,
      Math.min(260, this.partTempC + (heatInjection + bedConduction - partCooling) * dt),
    );

    // Track real-time heat accumulation when part fan is off/low during active printing above Layer 0
    const poly = POLYMER_PROFILES[this.slicerParams.polymer];
    const tgMargin = poly.id === 'PLA' ? 4 : 12;
    const lowCoolingActive = isDepositing && this.currentLayer >= 1 && fFan <= 0.15;
    if (lowCoolingActive && this.partTempC > poly.tgCelsius + tgMargin) {
      this.overTgHoldSec += dt;
      const buildup = Math.min(
        1,
        ((this.partTempC - poly.tgCelsius) / 48) * Math.min(1, this.overTgHoldSec / 2.2 + 0.45),
      );
      this.heatBuildupSeverity = Math.max(this.heatBuildupSeverity, buildup);
      this.sagSeverity = Math.max(this.sagSeverity, buildup * 0.55);
      if (buildup >= 0.28) {
        this.activeFaultMask |= FaultMask.HEAT_BUILDUP;
        if (newDiagnostics) {
          this.emitDiagnosticOnce(
            newDiagnostics,
            `fault-heat-buildup-${poly.id}`,
            'heat_buildup',
            'warning',
            'Cooling fan is OFF — heat buildup may cause drooping/melting',
            `Active ${poly.id} layers reached ${this.partTempC.toFixed(0)}°C (> Tg ${poly.tgCelsius}°C) with fan at ${Math.round(fFan * 100)}%.`,
            `Turn Part Cooling Fan up toward ${poly.recommendedFanPercent}% in the Cooling tab.`,
          );
        }
      }
    } else if (fFan >= 0.4 && this.partTempC <= poly.tgCelsius) {
      this.activeFaultMask &= ~FaultMask.HEAT_BUILDUP;
      this.overTgHoldSec = Math.max(0, this.overTgHoldSec - dt * 0.5);
    }

    // 4. Fan RPM smoothing
    const targetRpm = fFan * 4800;
    this.fanRpm += (targetRpm - this.fanRpm) * Math.min(1, dt * 8);
  }

  private stepFixed(
    dt: number,
    newBeads: BeadSegment[],
    newDiagnostics: DiagnosticEvent[],
    onMeshReady: () => void,
  ): void {
    if (this.processType === 'sls') {
      const s = this.slsKernel.step(dt, this.timeline, this.slicerParams, this.slsConfig);
      this.lifecycleState = s.lifecycleState;
      this.processStage = s.processStage;
      this.processActiveFlag = s.laserActive ? 1 : 0;
      this.nozzleX = s.laserX;
      this.nozzleY = s.laserY;
      this.nozzleZ = s.pistonDropMm;
      this.processZMm = s.pistonDropMm;
      this.recoaterXMm = s.recoaterXMm;
      this.recoaterAngle = s.recoaterAngle;
      this.nozzleTempActual = s.chamberTempActualC;
      this.nozzleTempTarget = this.slsConfig.chamberTempTargetC;
      this.bedTempActual = s.bedPreheatActualC;
      this.bedTempTarget = this.slsConfig.bedPreheatC;
      this.currentLayer = s.currentLayer;
      this.currentSegmentIdx = s.currentSegmentIdx;
      this.filamentUsedGrams = s.sinteredMassGrams;
      this.filamentUsedMm = s.sinteredVolumeMm3 * 0.4;
      this.feedrateMmS = s.feedrateMmS;
      this.volumetricFlowMm3S = s.laserActive ? this.slsConfig.laserPowerW * 0.35 : 0;
      this.activeFaultMask = FaultMask.NONE;
      this.meltSeverity = 0;
      this.heatBuildupSeverity = 0;
      if (s.completed) {
        this.currentSegmentIdx = this.totalSegments;
        this.lifecycleState = SimLifecycleState.COMPLETED;
        this.playing = false;
      }
      return;
    }

    if (this.processType === 'sla') {
      const s = this.slaKernel.step(dt, this.timeline, this.slicerParams, this.slaConfig);
      this.lifecycleState = s.lifecycleState;
      this.processStage = s.processStage;
      this.processActiveFlag = s.uvActive ? 1 : 0;
      this.processZMm = s.plateBottomYMm;
      this.nozzleZ = s.plateBottomYMm;
      this.uvExposureRemS = s.uvExposureRemS;
      this.activeMaskLayer = s.activeMaskLayer;
      this.bedTempActual = s.vatTempActualC;
      this.bedTempTarget = this.slaConfig.vatTempTargetC;
      this.nozzleTempActual = s.vatTempActualC;
      this.nozzleTempTarget = this.slaConfig.vatTempTargetC;
      this.currentLayer = s.currentLayer;
      this.currentSegmentIdx = s.currentSegmentIdx;
      this.filamentUsedGrams = s.curedMassGrams;
      this.filamentUsedMm = s.curedVolumeMm3 * 0.4;
      this.feedrateMmS = s.feedrateMmS;
      this.volumetricFlowMm3S = s.uvActive ? 4.2 : 0;
      this.activeFaultMask = FaultMask.NONE;
      this.meltSeverity = 0;
      this.heatBuildupSeverity = 0;
      if (s.completed) {
        this.currentSegmentIdx = this.totalSegments;
        this.lifecycleState = SimLifecycleState.COMPLETED;
        this.playing = false;
      }
      return;
    }

    this.stepThermalOde(dt, newDiagnostics);

    if (this.lifecycleState === SimLifecycleState.FINISHING) {
      this.finishingElapsedSec += dt;
      this.feedrateMmS = 24;
      this.volumetricFlowMm3S = 0;
      const t = Math.min(1, this.finishingElapsedSec / 0.85);
      const targetZ = Math.min(this.machine.buildVolumeZMm, Math.max(15, this.finishingStartZ + 15));
      this.nozzleZ = this.finishingStartZ + (targetZ - this.finishingStartZ) * t;
      this.nozzleX = this.finishingStartX + (12 - this.finishingStartX) * t;
      this.nozzleY = this.finishingStartY + (200 - this.finishingStartY) * t;
      this.activeFaultMask &= ~(FaultMask.OVERHEAT_NOZZLE | FaultMask.OVERHEAT_BED);
      if (t >= 1) {
        this.nozzleX = 12;
        this.nozzleY = 200;
        this.nozzleZ = targetZ;
        this.feedrateMmS = 0;
        this.currentSegmentIdx = this.totalSegments;
        this.lifecycleState = SimLifecycleState.COMPLETED;
        this.playing = false;
      }
      return;
    }

    if (this.lifecycleState === SimLifecycleState.COOLDOWN) {
      this.nozzleTempTarget = 0;
      this.bedTempTarget = 0;
      this.feedrateMmS = 0;
      this.volumetricFlowMm3S = 0;
      this.activeFaultMask &= ~(FaultMask.OVERHEAT_NOZZLE | FaultMask.OVERHEAT_BED);
      this.lifecycleState = SimLifecycleState.COMPLETED;
      this.playing = false;
      return;
    }

    // Continuous 4-stage velocity-limited G28 Homing track (safe Z lift -> X seek/bounce -> Y seek/bounce -> Z seek/bounce)
    if (this.lifecycleState === SimLifecycleState.HOMING) {
      this.stageTimerSec += dt;
      this.volumetricFlowMm3S = 0;
      if (this.homingStage === 0) {
        this.feedrateMmS = 45;
        if (this.nozzleZ < this.homingTargetSafeZ) {
          this.nozzleZ = Math.min(this.homingTargetSafeZ, this.nozzleZ + 45 * dt);
        }
        if (this.nozzleZ >= this.homingTargetSafeZ - 0.1) {
          this.homingStage = 1;
          this.stageTimerSec = 0;
        }
      } else if (this.homingStage === 1) {
        this.feedrateMmS = 110;
        this.nozzleX = Math.max(0, this.nozzleX - 110 * dt);
        if (this.nozzleX <= 0.1) {
          this.nozzleX = 0;
          this.endstopFlags |= EndstopBit.X;
          this.homingStage = 2;
          this.stageTimerSec = 0;
        }
      } else if (this.homingStage === 2) {
        this.feedrateMmS = 40;
        if (this.stageTimerSec < 0.16) {
          this.endstopFlags &= ~EndstopBit.X;
          this.nozzleX = Math.min(6, this.nozzleX + 42 * dt);
        } else {
          this.nozzleX = Math.max(0, this.nozzleX - 24 * dt);
          if (this.nozzleX <= 0.05) {
            this.nozzleX = 0;
            this.endstopFlags |= EndstopBit.X;
            this.homingStage = 3;
            this.stageTimerSec = 0;
          }
        }
      } else if (this.homingStage === 3) {
        this.feedrateMmS = 110;
        this.nozzleY = Math.max(0, this.nozzleY - 110 * dt);
        if (this.nozzleY <= 0.1) {
          this.nozzleY = 0;
          this.endstopFlags |= EndstopBit.Y;
          this.homingStage = 4;
          this.stageTimerSec = 0;
        }
      } else if (this.homingStage === 4) {
        this.feedrateMmS = 40;
        if (this.stageTimerSec < 0.16) {
          this.endstopFlags &= ~EndstopBit.Y;
          this.nozzleY = Math.min(6, this.nozzleY + 42 * dt);
        } else {
          this.nozzleY = Math.max(0, this.nozzleY - 24 * dt);
          if (this.nozzleY <= 0.05) {
            this.nozzleY = 0;
            this.endstopFlags |= EndstopBit.Y;
            this.homingStage = 5;
            this.stageTimerSec = 0;
          }
        }
      } else if (this.homingStage === 5) {
        this.feedrateMmS = 45;
        this.nozzleZ = Math.max(0, this.nozzleZ - 45 * dt);
        if (this.nozzleZ <= 0.1) {
          this.nozzleZ = 0;
          this.endstopFlags |= EndstopBit.Z;
          this.homingStage = 6;
          this.stageTimerSec = 0;
        }
      } else {
        this.feedrateMmS = 18;
        if (this.stageTimerSec < 0.15) {
          this.endstopFlags &= ~EndstopBit.Z;
          this.nozzleZ = Math.min(4, this.nozzleZ + 22 * dt);
        } else {
          this.nozzleZ = Math.max(0, this.nozzleZ - 14 * dt);
          if (this.nozzleZ <= 0.05) {
            this.nozzleX = 0;
            this.nozzleY = 0;
            this.nozzleZ = 0;
            this.feedrateMmS = 0;
            this.endstopFlags = EndstopBit.X | EndstopBit.Y | EndstopBit.Z;
            if (this.standaloneHoming) {
              this.standaloneHoming = false;
              this.lifecycleState = SimLifecycleState.IDLE;
              this.playing = false;
            } else {
              this.lifecycleState = SimLifecycleState.PRINTING;
            }
          }
        }
      }
      return;
    }

    // Handle active G29 5x5 probe animation
    if (this.lifecycleState === SimLifecycleState.LEVELING) {
      this.endstopFlags = EndstopBit.BLTOUCH_DEPLOYED;
      const gx = this.probeIndex % 5;
      const gy = Math.floor(this.probeIndex / 5);
      const px = 20 + gx * 45;
      const py = 20 + gy * 45;
      const dx = px - this.nozzleX;
      const dy = py - this.nozzleY;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.5) {
        const step = Math.min(dist, 140 * dt);
        this.nozzleX += (dx / dist) * step;
        this.nozzleY += (dy / dist) * step;
        this.nozzleZ = 8;
      } else {
        this.stageTimerSec += dt;
        this.nozzleZ = this.stageTimerSec < 0.15 ? 1.5 : 8;
        if (this.stageTimerSec >= 0.25) {
          this.stageTimerSec = 0;
          this.probeIndex += 1;
          if (this.probeIndex >= 25) {
            this.populatePhysicalBedErrorField();
            this.bedMeshReady = true;
            this.endstopFlags = 0;
            onMeshReady();
            this.lifecycleState = SimLifecycleState.PRINTING;
          }
        }
      }
      return;
    }

    // Handle M109 / M190 thermal wait gates
    if (this.waitForNozzle || this.waitForBed) {
      this.lifecycleState = SimLifecycleState.HEATING;
      this.feedrateMmS = 0;
      this.volumetricFlowMm3S = 0;
      if (this.waitForNozzle && Math.abs(this.nozzleTempActual - this.nozzleTempTarget) <= 1.5) {
        this.waitForNozzle = false;
      }
      if (this.waitForBed && Math.abs(this.bedTempActual - this.bedTempTarget) <= 1.0) {
        this.waitForBed = false;
      }
      if (!this.waitForNozzle && !this.waitForBed) {
        this.lifecycleState = SimLifecycleState.PRINTING;
      }
      return;
    }

    // Continuous intra-step motion & instruction fetch so tiny tree-support segments don't stall 100x speed
    let remDt = dt;
    let moveIter = 0;
    while (remDt > 1e-6 && moveIter < 48) {
      moveIter += 1;

      if (this.activeMove) {
        const m = this.activeMove;
        const remaining = m.totalDist - m.traveled;
        const maxAccel = this.machine.maxAccelMmS2;
        const decelDist = (m.currentSpeed * m.currentSpeed) / (2 * maxAccel);

        if (remaining <= decelDist) {
          m.currentSpeed = Math.max(this.machine.maxJerkMmS, m.currentSpeed - maxAccel * remDt);
        } else if (m.currentSpeed < m.targetSpeed) {
          m.currentSpeed = Math.min(m.targetSpeed, m.currentSpeed + maxAccel * remDt);
        } else {
          m.currentSpeed = m.targetSpeed;
        }

        const speedNow = Math.max(this.machine.maxJerkMmS, m.currentSpeed);
        const possibleDist = speedNow * remDt;
        const advance = Math.min(remaining, possibleDist);
        const usedDt = remaining <= possibleDist ? remaining / speedNow : remDt;
        remDt = Math.max(0, remDt - usedDt);
        m.traveled += advance;
        const t = m.totalDist > 0 ? Math.min(1, m.traveled / m.totalDist) : 1;

        this.nozzleX = m.startX + (m.endX - m.startX) * t;
        this.nozzleY = m.startY + (m.endY - m.startY) * t;
        const compZ = this.bedMeshReady
          ? this.samplePhysicalBedHeight(this.nozzleX, this.nozzleY)
          : 0;
        this.nozzleZ = Math.max(
          0,
          m.startZ + (m.endZ - m.startZ) * t + compZ + this.machine.zOffsetMm,
        );
        this.feedrateMmS = m.currentSpeed;

        const targetE = m.deltaE * t;
        const incE = targetE - m.eApplied;
        if (Math.abs(incE) > 1e-7) {
          m.eApplied = targetE;
          this.ePos += incE;
          this.lastDeltaE += incE;
          if (incE > 0) {
            this.filamentUsedMm += incE;
            const areaMm2 = Math.PI * (this.machine.filamentDiameterMm * 0.5) ** 2;
            const poly = POLYMER_PROFILES[this.slicerParams.polymer];
            this.filamentUsedGrams = ((this.filamentUsedMm * areaMm2) / 1000) * poly.densityGPerCm3;
          }
        }

        if (m.isExtrusion && m.deltaE > 0) {
          const w = this.slicerParams.lineWidthMm;
          const h = this.slicerParams.layerHeightMm;
          this.volumetricFlowMm3S = w * h * m.currentSpeed;
          const polymer = POLYMER_PROFILES[this.slicerParams.polymer];
          if (this.volumetricFlowMm3S > polymer.maxVolumetricFlowMm3S * 1.15) {
            this.emitDiagnosticOnce(
              newDiagnostics,
              'flow-limit',
              'volumetric_flow',
              'warning',
              'Volumetric Flow Limit Exceeded',
              `Flow rate ${this.volumetricFlowMm3S.toFixed(1)} mm³/s exceeds ${polymer.id} limit (${polymer.maxVolumetricFlowMm3S} mm³/s).`,
              'Reduce print speed or layer height to prevent under-extrusion.',
            );
          }
        } else {
          this.volumetricFlowMm3S = 0;
        }

        if (m.traveled >= m.totalDist - 1e-5) {
          this.nozzleX = m.endX;
          this.nozzleY = m.endY;
          const endCompZ = this.bedMeshReady
            ? this.samplePhysicalBedHeight(m.endX, m.endY)
            : 0;
          this.nozzleZ = Math.max(0, m.endZ + endCompZ + this.machine.zOffsetMm);

          const remE = m.deltaE - m.eApplied;
          if (Math.abs(remE) > 1e-7) {
            m.eApplied = m.deltaE;
            this.ePos += remE;
            this.lastDeltaE += remE;
            if (remE > 0) {
              this.filamentUsedMm += remE;
              const areaMm2 = Math.PI * (this.machine.filamentDiameterMm * 0.5) ** 2;
              const poly = POLYMER_PROFILES[this.slicerParams.polymer];
              this.filamentUsedGrams = ((this.filamentUsedMm * areaMm2) / 1000) * poly.densityGPerCm3;
            }
          }

          if (m.deltaE < 0) {
            this.lastRetractionMm = Math.abs(m.deltaE);
          }

          const defectMetric = this.evaluateStepPhysics(newDiagnostics, m.featureType, m.layerIdx, m.totalDist);
          if (m.totalDist > 0.01 && (m.deltaE > 0 || m.featureType === FeatureTypeCode.TRAVEL)) {
            newBeads.push({
              x0: m.startX,
              y0: m.startY,
              z0: Math.max(0, m.startZ),
              x1: m.endX,
              y1: m.endY,
              z1: Math.max(0, m.endZ),
              widthMm: this.slicerParams.lineWidthMm,
              heightMm: this.slicerParams.layerHeightMm,
              featureType: m.deltaE > 0 ? m.featureType : FeatureTypeCode.TRAVEL,
              layerIdx: m.layerIdx,
              defectMetric,
            });
          }
          if (m.segIdx >= 0) {
            this.currentSegmentIdx = m.segIdx + 1;
          }
          this.activeMove = null;
          continue;
        }
        break;
      }

      // Fetch next commands from binary ring buffer without wasting remaining dt
      let spawnedMove = false;
      while (this.program && this.cursor < this.program.count) {
        const cmdIdx = this.cursor;
        const cmd = readCommand(this.program.opcodes, this.program.payloads, this.cursor++);
        if (cmd.opcode === CommandOpcode.HOME) {
          this.standaloneHoming = false;
          this.lifecycleState = SimLifecycleState.HOMING;
          this.homingStage = 0;
          this.stageTimerSec = 0;
          this.endstopFlags = 0;
          this.homingTargetSafeZ = Math.min(this.machine.buildVolumeZMm, Math.max(8, this.nozzleZ + 8));
          return;
        }
        if (cmd.opcode === CommandOpcode.AUTO_BED_LEVEL) {
          this.lifecycleState = SimLifecycleState.LEVELING;
          this.probeIndex = 0;
          this.stageTimerSec = 0;
          return;
        }
        if (cmd.opcode === CommandOpcode.SET_NOZZLE_TEMP) {
          this.nozzleTempTarget = cmd.temp;
          if (cmd.f > 0 && cmd.temp > 30) {
            this.waitForNozzle = true;
            return;
          }
        } else if (cmd.opcode === CommandOpcode.SET_BED_TEMP) {
          this.bedTempTarget = cmd.temp;
          if (cmd.f > 0 && cmd.temp > 25) {
            this.waitForBed = true;
            return;
          }
        } else if (cmd.opcode === CommandOpcode.SET_FAN_SPEED) {
          this.fanDuty = cmd.fan;
        } else if (cmd.opcode === CommandOpcode.SET_LAYER) {
          this.currentLayer = cmd.layerIdx;
        } else if (cmd.opcode === CommandOpcode.COOLDOWN_END) {
          this.beginFinishingPhase();
          return;
        } else if (
          cmd.opcode === CommandOpcode.MOVE_EXTRUSION ||
          cmd.opcode === CommandOpcode.MOVE_RAPID
        ) {
          if (cmd.opcode === CommandOpcode.MOVE_EXTRUSION && cmd.e > 0) {
            const poly = POLYMER_PROFILES[this.slicerParams.polymer];
            const effTarget = this.nozzleTempTarget > 0 ? this.nozzleTempTarget : this.slicerParams.nozzleTempC;
            if (Math.max(effTarget, this.nozzleTempActual) < poly.minMeltNozzleTemp) {
              this.activeFaultMask |= FaultMask.UNDER_MELT;
              this.playing = false;
              this.emitDiagnosticOnce(
                newDiagnostics,
                `fault-undermelt-${poly.id}`,
                'under_melt',
                'critical',
                `Sub-Melt Extrusion Blocked (${poly.id})`,
                `Temperature too low to melt ${poly.id} — increase head temperature above ${poly.minMeltNozzleTemp}°C.`,
                `Raise Nozzle Temperature above ${poly.minMeltNozzleTemp}°C to resume extrusion.`,
              );
              return;
            }
          }
          if (cmd.featureType === FeatureTypeCode.PRIME) {
            this.lifecycleState = SimLifecycleState.PRIMING;
          } else {
            this.lifecycleState = SimLifecycleState.PRINTING;
          }
          const totalDist = Math.hypot(
            cmd.x - this.nozzleX,
            cmd.y - this.nozzleY,
            cmd.z - this.nozzleZ,
          );
          const speedMmS = Math.max(2, cmd.f / 60);
          if (totalDist < 1e-4 && cmd.e !== 0) {
            if (cmd.e < 0) this.lastRetractionMm = Math.abs(cmd.e);
            this.ePos += cmd.e;
            this.lastDeltaE += cmd.e;
            continue;
          }
          if (totalDist >= 1e-4) {
            this.activeMove = {
              startX: this.nozzleX,
              startY: this.nozzleY,
              startZ: this.nozzleZ,
              endX: cmd.x,
              endY: cmd.y,
              endZ: cmd.z,
              totalDist,
              traveled: 0,
              targetSpeed: speedMmS,
              currentSpeed: Math.max(this.machine.maxJerkMmS, Math.min(speedMmS, 24)),
              deltaE: cmd.e,
              eApplied: 0,
              segIdx: this.cmdToSegIdx[cmdIdx] ?? -1,
              featureType: cmd.featureType,
              layerIdx: cmd.layerIdx,
              isExtrusion: cmd.opcode === CommandOpcode.MOVE_EXTRUSION && cmd.e > 0,
            };
            spawnedMove = true;
            break;
          }
        }
      }

      if (!spawnedMove && !this.activeMove && this.program && this.cursor >= this.program.count) {
        this.beginFinishingPhase();
        return;
      }
      if (!spawnedMove && !this.activeMove) {
        break;
      }
    }
  }

  private beginFinishingPhase(): void {
    this.ePos -= 2.0;
    this.lastDeltaE -= 2.0;
    this.nozzleTempTarget = 0;
    this.bedTempTarget = 0;
    this.waitForNozzle = false;
    this.waitForBed = false;
    this.feedrateMmS = 0;
    this.volumetricFlowMm3S = 0;
    this.activeMove = null;
    this.finishingElapsedSec = 0;
    this.finishingStartX = this.nozzleX;
    this.finishingStartY = this.nozzleY;
    this.finishingStartZ = this.nozzleZ;
    this.currentSegmentIdx = this.totalSegments;
    this.activeFaultMask &= ~(FaultMask.OVERHEAT_NOZZLE | FaultMask.OVERHEAT_BED);
    this.lifecycleState = SimLifecycleState.FINISHING;
  }

  private evaluateStepPhysics(
    newDiagnostics: DiagnosticEvent[],
    featureType: number,
    layerIdx: number,
    travelDist: number,
  ): number {
    const poly = POLYMER_PROFILES[this.slicerParams.polymer];
    const bedError = Math.abs(this.samplePhysicalBedHeight(this.nozzleX, this.nozzleY));
    const effectiveClearance = this.machine.zOffsetMm + (this.bedMeshReady ? 0 : bedError);

    // 1. Poor Bed Adhesion / Spaghetti trigger
    const bedTooCold = this.bedTempTarget < poly.minBedTemp - 15;
    const zTooHigh = effectiveClearance > 0.16;
    const tinyContact = this.contactAreaMm2 < 120;
    const unleveledRisk = !this.bedMeshReady && !this.machine.manualLevelingCompleted && this.getBedTiltNorm() > 0.15;

    let risk = 0;
    if (zTooHigh) risk += 0.55;
    if (bedTooCold) risk += 0.35;
    if (tinyContact) risk += 0.3;
    if (unleveledRisk) risk += 0.4;
    this.adhesionRisk = Math.min(1, risk);

    if (this.adhesionRisk >= 0.65 && layerIdx >= 1) {
      this.activeFaultMask |= FaultMask.BED_ADHESION;
      this.emitDiagnosticOnce(
        newDiagnostics,
        'fault-adhesion',
        'bed_adhesion',
        'critical',
        'First-Layer Bed Detachment (Spaghetti Risk)',
        `Adhesion risk ${(this.adhesionRisk * 100).toFixed(0)}%: clearance ${effectiveClearance.toFixed(2)}mm, bed ${this.bedTempTarget}°C.`,
        'Home (G28), complete G29 or manual bed leveling, and tune Z-offset near 0.00mm.',
      );
    }

    // 2. Corner Warping / Curling trigger (thermal gradient relative to Tg)
    const tgGap = Math.max(0, poly.tgCelsius - this.bedTempTarget);
    const earlyCoolingPenalty = layerIdx < 4 ? this.fanDuty * (poly.tgCelsius > 70 ? 0.45 : 0.05) : 0;
    const warpScore = Math.min(1, (tgGap / 45) * 0.8 + earlyCoolingPenalty);
    this.warpSeverity = Math.max(this.warpSeverity, warpScore);
    if (warpScore >= 0.45 && layerIdx >= 2) {
      this.activeFaultMask |= FaultMask.WARPING;
      this.emitDiagnosticOnce(
        newDiagnostics,
        'fault-warping',
        'warping',
        'critical',
        `Corner Warping Detected (${poly.id})`,
        `Bed temp (${this.bedTempTarget}°C) is far below ${poly.id} Tg (${poly.tgCelsius}°C) with ${(this.fanDuty * 100).toFixed(0)}% fan.`,
        `Raise bed temp to ${poly.recommendedBedTemp}°C and lower early fan cooling to ~${poly.recommendedFanPercent}%.`,
      );
    }

    // 3. Stringing / Oozing across non-extruding travel moves
    if (featureType === FeatureTypeCode.TRAVEL && travelDist > 8) {
      const overheat = Math.max(0, this.nozzleTempActual - poly.recommendedNozzleTemp) / 25;
      const retractDeficit = Math.max(0, 3.5 - Math.max(this.lastRetractionMm, this.slicerParams.retractionDistanceMm)) / 3.5;
      const stringScore = Math.min(1, overheat * 0.45 + retractDeficit * 0.75);
      this.stringingSeverity = Math.max(this.stringingSeverity, stringScore);
      if (stringScore >= 0.45) {
        this.activeFaultMask |= FaultMask.STRINGING;
        this.emitDiagnosticOnce(
          newDiagnostics,
          'fault-stringing',
          'stringing',
          'warning',
          'Stringing / Oozing Across Travel Moves',
          `Retraction (${this.slicerParams.retractionDistanceMm.toFixed(1)}mm) insufficient at ${this.nozzleTempTarget}°C across ${travelDist.toFixed(1)}mm travel.`,
          `Increase retraction to >= ${poly.recommendedRetractionMm}mm at ${poly.recommendedRetractionSpeedMmS}mm/s and lower nozzle temp.`,
        );
      }
    }

    // 4. Overhang Sagging without supports or cooling
    if (this.overhangRatio > 0.08 && !this.slicerParams.supportsEnabled && layerIdx >= 3) {
      const fanMitigation = this.fanDuty * 0.35;
      const sagScore = Math.min(1, this.overhangRatio * 2.2 - fanMitigation + 0.35);
      this.sagSeverity = Math.max(this.sagSeverity, sagScore);
      if (sagScore >= 0.45) {
        this.activeFaultMask |= FaultMask.OVERHANG_SAG;
        this.emitDiagnosticOnce(
          newDiagnostics,
          'fault-overhang-sag',
          'overhang_sag',
          'critical',
          'Unsupported Overhang Sagging',
          `Detected ${(this.overhangRatio * 100).toFixed(1)}% steep overhang area without tree supports.`,
          'Enable Organic Tree Supports and re-slice before printing.',
        );
      }
    }

    // 5. Real-Time Thermal Overheating & Structure Melting Physics
    const melt = this.evaluateOverheatPhysics(newDiagnostics);

    return Math.max(this.warpSeverity, this.stringingSeverity, this.sagSeverity, this.adhesionRisk, melt);
  }

  private emitDiagnosticOnce(
    out: DiagnosticEvent[],
    key: string,
    faultType: DiagnosticEvent['faultType'],
    severity: DiagnosticEvent['severity'],
    title: string,
    message: string,
    rootCauseHint: string,
  ): void {
    if (this.emittedDiagKeys.has(key)) return;
    this.emittedDiagKeys.add(key);
    out.push({
      id: `${key}-${Math.round(this.simTimeSec * 10)}`,
      timestampSec: Math.round(this.simTimeSec * 10) / 10,
      layerIdx: this.currentLayer,
      faultType,
      severity,
      title,
      message,
      rootCauseHint,
    });
  }
}

function deltaEClamp(v: number): number {
  return Math.max(-50, Math.min(50, v));
}
