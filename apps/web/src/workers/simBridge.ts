import {
  BEAD_FLOAT_STRIDE,
  type BeadSegment,
  computeSabByteLength,
  createSabViews,
  DEFAULT_BEAD_RING_CAPACITY,
  type DiagnosticEvent,
  FeatureTypeCode,
  type GcodeDialect,
  HeaderSlot,
  isCrossOriginIsolatedCapable,
  type MachineConfig,
  type PrinterProcessType,
  readSnapshotFromArrays,
  type SabViews,
  type SimRequest,
  type SimResponse,
  type SlaProcessConfig,
  type SlicerParams,
  type SlsProcessConfig,
  unpackBeadSegment,
} from '@lab/protocol';
import { transientTelemetry } from '../store/useLabStore';

export interface SimBridgeCallbacks {
  onCompiled?: (info: {
    commandCount: number;
    totalLayers: number;
    totalSegments?: number;
    estimatedDurationSec: number;
    estimatedFilamentMm: number;
    dialect?: GcodeDialect;
    boundsMm?: [number, number, number, number, number, number];
  }) => void;
  onDiagnostic?: (event: DiagnosticEvent) => void;
  onBeads?: (beads: BeadSegment[]) => void;
  onBedMeshReady?: (offsets: Float32Array) => void;
}

export class SimWorkerBridge {
  private worker: Worker;
  private sabViews: SabViews | null = null;
  private readBeadHead = 0;
  private callbacks: SimBridgeCallbacks;
  private lastBedMeshReady = false;
  private localScrubEpoch = 0;

  constructor(machine: MachineConfig, callbacks: SimBridgeCallbacks) {
    this.callbacks = callbacks;
    this.worker = new Worker(new URL('./sim.worker.ts', import.meta.url), {
      type: 'module',
    });

    const useSab = isCrossOriginIsolatedCapable();
    let sab: SharedArrayBuffer | null = null;
    if (useSab) {
      sab = new SharedArrayBuffer(computeSabByteLength(DEFAULT_BEAD_RING_CAPACITY));
      this.sabViews = createSabViews(sab, DEFAULT_BEAD_RING_CAPACITY);
    }

    this.worker.onmessage = (event: MessageEvent<SimResponse>) => {
      const msg = event.data;
      if (msg.type === 'SIM_GCODE_COMPILED') {
        this.readBeadHead = 0;
        this.lastBedMeshReady = false;
        this.callbacks.onCompiled?.(msg);
      } else if (msg.type === 'SIM_DIAGNOSTIC') {
        this.callbacks.onDiagnostic?.(msg.event);
      } else if (msg.type === 'SIM_FRAME_BATCH') {
        const snap = readSnapshotFromArrays(msg.batch.header, msg.batch.telemetry, false);
        this.applySnapshotToTransient(snap, msg.batch.bedMesh);
        const beadCount = Math.floor(msg.batch.newBeads.length / BEAD_FLOAT_STRIDE);
        if (beadCount > 0) {
          const beads: BeadSegment[] = [];
          for (let i = 0; i < beadCount; i++) {
            beads.push(unpackBeadSegment(msg.batch.newBeads, i));
          }
          this.callbacks.onBeads?.(beads);
        }
      }
    };

    const initReq: SimRequest = {
      type: 'SIM_INIT',
      requestId: 'sim-init',
      sab,
      beadRingCapacity: DEFAULT_BEAD_RING_CAPACITY,
      machine,
    };
    this.worker.postMessage(initReq);
  }

  /**
   * Called inside Three.js `requestAnimationFrame` loop to read SAB atomically
   * with zero React state flooding.
   */
  public pollSabFrame(): BeadSegment[] {
    if (!this.sabViews) return [];
    const snap = readSnapshotFromArrays(this.sabViews.header, this.sabViews.telemetry, true);
    this.applySnapshotToTransient(snap, this.sabViews.bedMesh);

    const writeHead = Atomics.load(this.sabViews.header, HeaderSlot.BEAD_WRITE_HEAD);
    const beads: BeadSegment[] = [];
    if (writeHead > this.readBeadHead) {
      const start = Math.max(this.readBeadHead, writeHead - this.sabViews.beadRingCapacity);
      for (let idx = start; idx < writeHead; idx++) {
        beads.push(
          unpackBeadSegment(this.sabViews.beadRing, idx % this.sabViews.beadRingCapacity),
        );
      }
      this.readBeadHead = writeHead;
    }
    return beads;
  }

  private applySnapshotToTransient(
    snap: ReturnType<typeof readSnapshotFromArrays>,
    bedMesh: Float32Array,
  ): void {
    // Drop stale in-flight worker telemetry belonging to an older scrub epoch
    if ((snap.scrubEpoch ?? 0) < this.localScrubEpoch) {
      return;
    }
    transientTelemetry.sequence = snap.sequence;
    transientTelemetry.lifecycleState = snap.lifecycleState;
    transientTelemetry.currentSegmentIdx = snap.currentSegment ?? 0;
    transientTelemetry.totalSegments = snap.totalSegments ?? 0;
    transientTelemetry.scrubEpoch = snap.scrubEpoch ?? 0;
    transientTelemetry.nozzlePoseMm[0] = snap.nozzleX;
    transientTelemetry.nozzlePoseMm[1] = snap.nozzleY;
    transientTelemetry.nozzlePoseMm[2] = snap.nozzleZ;
    transientTelemetry.ePosMm = snap.ePos;
    transientTelemetry.feedrateMmS = snap.feedrateMmS;
    transientTelemetry.volumetricFlowMm3S = snap.volumetricFlowMm3S;
    transientTelemetry.nozzleTempActual = snap.nozzleTempActual;
    transientTelemetry.nozzleTempTarget = snap.nozzleTempTarget;
    transientTelemetry.bedTempActual = snap.bedTempActual;
    transientTelemetry.bedTempTarget = snap.bedTempTarget;
    transientTelemetry.fanRpm = snap.fanRpm;
    transientTelemetry.fanPercent = snap.fanPercent;
    transientTelemetry.simTimeSec = snap.simTimeSec;
    transientTelemetry.filamentUsedMm = snap.filamentUsedMm;
    transientTelemetry.filamentUsedGrams = snap.filamentUsedGrams;
    transientTelemetry.currentLayer = snap.currentLayer;
    transientTelemetry.totalLayers = snap.totalLayers;
    transientTelemetry.warpSeverity = snap.warpSeverity;
    transientTelemetry.stringingSeverity = snap.stringingSeverity;
    transientTelemetry.sagSeverity = snap.sagSeverity;
    transientTelemetry.adhesionRisk = snap.adhesionRisk;
    transientTelemetry.endstopFlags = snap.endstopFlags;
    transientTelemetry.bedMeshReady = snap.bedMeshReady;
    transientTelemetry.activeFaultMask = snap.faultMask;
    transientTelemetry.meltSeverity = Number.isFinite(snap.meltSeverity) ? snap.meltSeverity! : 0;
    transientTelemetry.partTempC = Number.isFinite(snap.partTempC) ? snap.partTempC! : 24;
    transientTelemetry.heatBuildupSeverity = Number.isFinite(snap.heatBuildupSeverity)
      ? snap.heatBuildupSeverity!
      : 0;
    transientTelemetry.lastDeltaE = Number.isFinite(snap.lastDeltaE) ? snap.lastDeltaE! : 0;
    transientTelemetry.processType = snap.processType ?? 'fdm';
    transientTelemetry.processStage = snap.processStage ?? 0;
    transientTelemetry.processActiveFlag = snap.processActiveFlag ?? 0;
    transientTelemetry.recoaterXMm = snap.recoaterXMm ?? -155;
    transientTelemetry.recoaterAngle = snap.recoaterAngle ?? 0;
    transientTelemetry.uvExposureRemS = snap.uvExposureRemS ?? 0;
    transientTelemetry.processZMm = snap.processZMm ?? 0;
    transientTelemetry.chamberTempC = snap.chamberTempC ?? 24;
    transientTelemetry.activeMaskLayer = snap.activeMaskLayer ?? -1;
    if (snap.activeBead) {
      transientTelemetry.activeBead = {
        active: snap.activeBead.active,
        startX: snap.activeBead.startX,
        startY: snap.activeBead.startY,
        startZ: snap.activeBead.startZ,
        widthMm: snap.activeBead.widthMm,
        heightMm: snap.activeBead.heightMm,
        featureType: snap.activeBead.featureType ?? FeatureTypeCode.WALL_OUTER,
        layerIdx: snap.activeBead.layerIdx,
      };
    }
    transientTelemetry.bedMeshOffsets.set(bedMesh);

    if (snap.bedMeshReady && !this.lastBedMeshReady) {
      this.lastBedMeshReady = true;
      this.callbacks.onBedMeshReady?.(bedMesh);
    }
  }

  public loadGcode(
    gcode: string,
    params: SlicerParams,
    machine: MachineConfig,
    overhangRatio: number,
    contactAreaMm2: number,
  ): void {
    this.readBeadHead = 0;
    this.worker.postMessage({
      type: 'SIM_LOAD_GCODE',
      requestId: `load-${Date.now()}`,
      gcode,
      params,
      machine,
      overhangRatio,
      contactAreaMm2,
    } satisfies SimRequest);
  }

  public setPlayback(playing: boolean, speedMultiplier?: number): void {
    this.worker.postMessage({
      type: 'SIM_SET_PLAYBACK',
      requestId: 'playback',
      playing,
      speedMultiplier: speedMultiplier ?? 10,
    } satisfies SimRequest);
  }

  public updateMachine(machine: MachineConfig, params?: SlicerParams): void {
    this.worker.postMessage({
      type: 'SIM_UPDATE_MACHINE',
      requestId: 'update-machine',
      machine,
      params,
    } satisfies SimRequest);
  }

  public scrubLayer(layerIdx: number, epoch?: number): number {
    this.localScrubEpoch = epoch ?? this.localScrubEpoch + 1;
    this.worker.postMessage({
      type: 'SIM_SCRUB_LAYER',
      requestId: 'scrub',
      layerIdx,
      scrubEpoch: this.localScrubEpoch,
    } satisfies SimRequest);
    return this.localScrubEpoch;
  }

  public jogAxis(axis: 'X' | 'Y' | 'Z' | 'E', deltaMm: number): void {
    this.worker.postMessage({
      type: 'SIM_JOG_AXIS',
      requestId: 'jog',
      axis,
      deltaMm,
    } satisfies SimRequest);
  }

  public runCalibration(mode: 'home' | 'g29_probe' | 'manual_level'): void {
    this.worker.postMessage({
      type: 'SIM_RUN_CALIBRATION',
      requestId: 'cal',
      mode,
    } satisfies SimRequest);
  }

  public sendLiveControls(ctrl: {
    nozzleTempTarget?: number;
    bedTempTarget?: number;
    fanPercent?: number;
    flowRatePercent?: number;
  }): void {
    this.worker.postMessage({
      type: 'SIM_LIVE_CONTROLS',
      requestId: `live-${Date.now()}`,
      ...ctrl,
    } satisfies SimRequest);
  }

  public runExtrudeAction(
    action: 'load' | 'unload' | 'extrude' | 'retract',
    amountMm = 10,
  ): void {
    this.worker.postMessage({
      type: 'SIM_EXTRUDE_ACTION',
      requestId: `ext-${Date.now()}`,
      action,
      amountMm,
    } satisfies SimRequest);
  }

  public setProcessConfig(
    processType: PrinterProcessType,
    slsConfig?: SlsProcessConfig,
    slaConfig?: SlaProcessConfig,
  ): void {
    this.worker.postMessage({
      type: 'SIM_SET_PROCESS',
      requestId: 'process',
      processType,
      slsConfig,
      slaConfig,
    } satisfies SimRequest);
  }

  public reset(): void {
    this.readBeadHead = 0;
    this.lastBedMeshReady = false;
    this.localScrubEpoch = 0;
    this.worker.postMessage({ type: 'SIM_RESET', requestId: 'reset' } satisfies SimRequest);
  }

  public dispose(): void {
    this.worker.terminate();
  }
}
