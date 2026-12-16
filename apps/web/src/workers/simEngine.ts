import {
  type BeadSegment,
  CommandOpcode,
  type CompiledCommandBuffer,
  type DiagnosticEvent,
  EndstopBit,
  FaultMask,
  FeatureTypeCode,
  type GcodeTimeline,
  type MachineConfig,
  POLYMER_PROFILES,
  readCommand,
  SimLifecycleState,
  type SimLifecycleCode,
  type SlicerParams,
} from '@lab/protocol';
import { buildGcodeTimeline } from './gcodeCompiler';

const FIXED_DT = 1 / 120;
const AMBIENT_TEMP_C = 22.0;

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
  public lastDeltaE = 0;
  public currentSegmentIdx = 0;
  public totalSegments = 0;
  public scrubEpoch = 0;

  private timeline: GcodeTimeline | null = null;
  private cmdToSegIdx = new Int32Array(0);
  private playing = false;
  private speedMultiplier = 10;
  private timeAccumulator = 0;

  // Sub-state for multi-step G28 / G29 / MOVE / WAIT / COOLDOWN
  private stageTimerSec = 0;
  private homingStage = 0;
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
    if (params) this.slicerParams = { ...params };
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

  public setPlayback(playing: boolean, speedMultiplier?: number): void {
    this.playing = playing;
    if (speedMultiplier !== undefined) {
      this.speedMultiplier = Math.max(1, Math.min(100, speedMultiplier));
    }
    if (playing && this.lifecycleState === SimLifecycleState.IDLE && this.program) {
      this.lifecycleState = SimLifecycleState.PRINTING;
    }
  }

  public runCalibration(mode: 'home' | 'g29_probe' | 'manual_level'): SimTickResult {
    const newDiagnostics: DiagnosticEvent[] = [];
    let bedMeshUpdated = false;
    if (mode === 'home') {
      this.nozzleX = 0;
      this.nozzleY = 0;
      this.nozzleZ = 0;
      this.endstopFlags = EndstopBit.X | EndstopBit.Y | EndstopBit.Z;
      this.lifecycleState = SimLifecycleState.HOMING;
      this.homingStage = 2;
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
    this.lastDeltaE = 0;
    this.currentSegmentIdx = 0;
    this.activeMove = null;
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

    if (!this.playing || !this.program) {
      // Gentle thermal decay even while paused if heater targets are 0
      this.stepThermalOde(realDtSec);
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

  private stepThermalOde(dt: number): void {
    // Hotend lumped RC ODE: Tau_heat ~ 14s, Tau_cool ~ 45s
    const nozzleDelta = this.nozzleTempTarget - this.nozzleTempActual;
    const nozzleTau = nozzleDelta > 0 ? 11.0 : 48.0;
    const maxHeatRate = 8.5; // degC/s (40W cartridge)
    const dNozzle = Math.max(-maxHeatRate, Math.min(maxHeatRate, nozzleDelta / nozzleTau)) * dt;
    this.nozzleTempActual += dNozzle;

    // Heated bed lumped RC ODE: larger thermal mass Tau ~ 24s
    const bedDelta = this.bedTempTarget - this.bedTempActual;
    const bedTau = bedDelta > 0 ? 22.0 : 95.0;
    const maxBedRate = 2.8;
    const dBed = Math.max(-maxBedRate, Math.min(maxBedRate, bedDelta / bedTau)) * dt;
    this.bedTempActual += dBed;

    // Fan RPM smoothing
    const targetRpm = this.fanDuty * 4800;
    this.fanRpm += (targetRpm - this.fanRpm) * Math.min(1, dt * 8);
  }

  private stepFixed(
    dt: number,
    newBeads: BeadSegment[],
    newDiagnostics: DiagnosticEvent[],
    onMeshReady: () => void,
  ): void {
    this.stepThermalOde(dt);

    if (this.lifecycleState === SimLifecycleState.COOLDOWN) {
      this.nozzleTempTarget = 0;
      this.bedTempTarget = 0;
      this.fanDuty = 1.0;
      this.feedrateMmS = 0;
      this.volumetricFlowMm3S = 0;
      // Assisted post-print cooling reaches safe removal threshold promptly
      this.nozzleTempActual += (AMBIENT_TEMP_C - this.nozzleTempActual) * Math.min(1, dt * 0.14);
      this.bedTempActual += (AMBIENT_TEMP_C - this.bedTempActual) * Math.min(1, dt * 0.08);
      if (this.nozzleTempActual < 55 && this.bedTempActual < 42) {
        this.lifecycleState = SimLifecycleState.COMPLETED;
        this.playing = false;
      }
      return;
    }

    // Handle active G28 homing animation
    if (this.lifecycleState === SimLifecycleState.HOMING) {
      this.stageTimerSec += dt;
      if (this.homingStage === 0) {
        const rate = 90 * dt;
        this.nozzleX = Math.max(0, this.nozzleX - rate);
        this.nozzleY = Math.max(0, this.nozzleY - rate);
        this.nozzleZ = Math.max(0, this.nozzleZ - rate * 0.4);
        if (this.nozzleX <= 0.1 && this.nozzleY <= 0.1 && this.nozzleZ <= 0.1) {
          this.endstopFlags = EndstopBit.X | EndstopBit.Y | EndstopBit.Z;
          this.homingStage = 1;
          this.stageTimerSec = 0;
        }
      } else if (this.homingStage === 1) {
        // 2-stage bounce off 5mm
        this.nozzleX = Math.min(5, this.nozzleX + 40 * dt);
        this.nozzleY = Math.min(5, this.nozzleY + 40 * dt);
        this.nozzleZ = Math.min(3, this.nozzleZ + 15 * dt);
        this.endstopFlags = 0;
        if (this.stageTimerSec >= 0.25) {
          this.homingStage = 2;
        }
      } else {
        this.nozzleX = Math.max(0, this.nozzleX - 20 * dt);
        this.nozzleY = Math.max(0, this.nozzleY - 20 * dt);
        this.nozzleZ = Math.max(0, this.nozzleZ - 10 * dt);
        if (this.nozzleX <= 0.05 && this.nozzleY <= 0.05 && this.nozzleZ <= 0.05) {
          this.nozzleX = 0;
          this.nozzleY = 0;
          this.nozzleZ = 0;
          this.endstopFlags = EndstopBit.X | EndstopBit.Y | EndstopBit.Z;
          this.lifecycleState = SimLifecycleState.PRINTING;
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
          this.lifecycleState = SimLifecycleState.HOMING;
          this.homingStage = 0;
          this.stageTimerSec = 0;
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
          this.ePos -= 1.5;
          this.lastDeltaE -= 1.5;
          this.nozzleZ = Math.min(this.machine.buildVolumeZMm, Math.max(15, this.nozzleZ + 15));
          this.nozzleX = 12;
          this.currentSegmentIdx = this.totalSegments;
          this.lifecycleState = SimLifecycleState.COOLDOWN;
          return;
        } else if (
          cmd.opcode === CommandOpcode.MOVE_EXTRUSION ||
          cmd.opcode === CommandOpcode.MOVE_RAPID
        ) {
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
        this.ePos -= 1.5;
        this.lastDeltaE -= 1.5;
        this.nozzleZ = Math.min(this.machine.buildVolumeZMm, Math.max(15, this.nozzleZ + 15));
        this.nozzleX = 12;
        this.currentSegmentIdx = this.totalSegments;
        this.lifecycleState = SimLifecycleState.COOLDOWN;
        return;
      }
      if (!spawnedMove && !this.activeMove) {
        break;
      }
    }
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
    const tinyContactNoBrim =
      this.contactAreaMm2 < 120 &&
      this.slicerParams.adhesionType !== 'brim' &&
      this.slicerParams.adhesionType !== 'raft';
    const unleveledRisk = !this.bedMeshReady && !this.machine.manualLevelingCompleted && this.getBedTiltNorm() > 0.15;

    let risk = 0;
    if (zTooHigh) risk += 0.55;
    if (bedTooCold) risk += 0.35;
    if (tinyContactNoBrim) risk += 0.3;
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
        'Home (G28), complete G29 or manual bed leveling, tune Z-offset near 0.00mm, or add a Brim.',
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

    return Math.max(this.warpSeverity, this.stringingSeverity, this.sagSeverity, this.adhesionRisk);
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
