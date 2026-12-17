import {
  BEAD_FLOAT_STRIDE,
  createSabViews,
  encodeProcessType,
  HeaderSlot,
  packBeadSegment,
  SAB_BED_MESH_SLOTS,
  SAB_HEADER_SLOTS,
  SAB_TELEMETRY_SLOTS,
  type SabViews,
  type SimRequest,
  type SimResponse,
  TelemetrySlot,
  DEFAULT_MACHINE_CONFIG,
  DEFAULT_SLICER_PARAMS,
  type BeadSegment,
} from '@lab/protocol';
import { compileGcodeToCommandBuffer } from './gcodeCompiler';
import { FdmSimulationEngine } from './simEngine';

let engine = new FdmSimulationEngine(DEFAULT_MACHINE_CONFIG, DEFAULT_SLICER_PARAMS);
let sabViews: SabViews | null = null;
let loopTimer: ReturnType<typeof setInterval> | null = null;
let sequenceCounter = 0;
let lastTickMs = performance.now();

function writeTelemetryToArrays(
  header: Int32Array,
  telemetry: Float32Array,
  bedMesh: Float32Array,
  useAtomics: boolean,
): void {
  sequenceCounter += 1;
  const setInt = (slot: number, val: number) => {
    if (useAtomics) Atomics.store(header, slot, val);
    else header[slot] = val;
  };

  setInt(HeaderSlot.LIFECYCLE, engine.lifecycleState);
  setInt(HeaderSlot.CURRENT_LAYER, engine.currentLayer);
  setInt(HeaderSlot.TOTAL_LAYERS, engine.totalLayers);
  setInt(HeaderSlot.FAULT_MASK, engine.activeFaultMask);
  setInt(HeaderSlot.ENDSTOP_FLAGS, engine.endstopFlags);
  setInt(HeaderSlot.BED_MESH_READY, engine.bedMeshReady ? 1 : 0);
  setInt(HeaderSlot.CURRENT_SEGMENT, engine.currentSegmentIdx);
  setInt(HeaderSlot.TOTAL_SEGMENTS, engine.totalSegments);
  setInt(HeaderSlot.SCRUB_EPOCH, engine.scrubEpoch);
  setInt(HeaderSlot.PROCESS_TYPE, encodeProcessType(engine.processType));
  setInt(HeaderSlot.PROCESS_STAGE, engine.processStage);
  setInt(HeaderSlot.PROCESS_ACTIVE_FLAG, engine.processActiveFlag);

  telemetry[TelemetrySlot.NOZZLE_X] = engine.nozzleX;
  telemetry[TelemetrySlot.NOZZLE_Y] = engine.nozzleY;
  telemetry[TelemetrySlot.NOZZLE_Z] = engine.nozzleZ;
  telemetry[TelemetrySlot.E_POS] = engine.ePos;
  telemetry[TelemetrySlot.FEEDRATE_MM_S] = engine.feedrateMmS;
  telemetry[TelemetrySlot.VOLUMETRIC_FLOW_MM3_S] = engine.volumetricFlowMm3S;
  telemetry[TelemetrySlot.NOZZLE_TEMP_ACTUAL] = engine.nozzleTempActual;
  telemetry[TelemetrySlot.NOZZLE_TEMP_TARGET] = engine.nozzleTempTarget;
  telemetry[TelemetrySlot.BED_TEMP_ACTUAL] = engine.bedTempActual;
  telemetry[TelemetrySlot.BED_TEMP_TARGET] = engine.bedTempTarget;
  telemetry[TelemetrySlot.FAN_RPM] = engine.fanRpm;
  telemetry[TelemetrySlot.FAN_PERCENT] = engine.fanDuty * 100;
  telemetry[TelemetrySlot.SIM_TIME_SEC] = engine.simTimeSec;
  telemetry[TelemetrySlot.FILAMENT_USED_MM] = engine.filamentUsedMm;
  telemetry[TelemetrySlot.FILAMENT_USED_G] = engine.filamentUsedGrams;
  telemetry[TelemetrySlot.WARP_SEVERITY] = engine.warpSeverity;
  telemetry[TelemetrySlot.STRINGING_SEVERITY] = engine.stringingSeverity;
  telemetry[TelemetrySlot.SAG_SEVERITY] = engine.sagSeverity;
  telemetry[TelemetrySlot.ADHESION_RISK] = engine.adhesionRisk;
  telemetry[TelemetrySlot.Z_OFFSET_MM] = engine.getActiveBeadState().active ? 0 : 0; // preserved below
  telemetry[TelemetrySlot.BED_TILT_NORM] = engine.getBedTiltNorm();
  telemetry[TelemetrySlot.MELT_SEVERITY] = engine.meltSeverity;
  telemetry[TelemetrySlot.PART_TEMP_C] = engine.partTempC;
  telemetry[TelemetrySlot.HEAT_BUILDUP_SEVERITY] = engine.heatBuildupSeverity;

  const ab = engine.getActiveBeadState();
  telemetry[TelemetrySlot.ACTIVE_BEAD_FLAG] = ab.active ? 1 : 0;
  telemetry[TelemetrySlot.ACTIVE_BEAD_START_X] = ab.startX;
  telemetry[TelemetrySlot.ACTIVE_BEAD_START_Y] = ab.startY;
  telemetry[TelemetrySlot.ACTIVE_BEAD_START_Z] = ab.startZ;
  telemetry[TelemetrySlot.ACTIVE_BEAD_WIDTH_MM] = ab.widthMm;
  telemetry[TelemetrySlot.ACTIVE_BEAD_HEIGHT_MM] = ab.heightMm;
  telemetry[TelemetrySlot.ACTIVE_BEAD_FEATURE] = ab.featureType;
  telemetry[TelemetrySlot.ACTIVE_BEAD_LAYER] = ab.layerIdx;
  telemetry[TelemetrySlot.LAST_DELTA_E] = engine.lastDeltaE;
  telemetry[TelemetrySlot.RECOATER_X_MM] = engine.recoaterXMm;
  telemetry[TelemetrySlot.RECOATER_ANGLE] = engine.recoaterAngle;
  telemetry[TelemetrySlot.UV_EXPOSURE_REM_S] = engine.uvExposureRemS;
  telemetry[TelemetrySlot.PROCESS_Z_MM] = engine.processZMm;
  telemetry[TelemetrySlot.CHAMBER_TEMP_C] = engine.nozzleTempActual;
  telemetry[TelemetrySlot.ACTIVE_MASK_LAYER] = engine.activeMaskLayer;

  bedMesh.set(engine.bedMeshOffsets);
  setInt(HeaderSlot.SEQUENCE, sequenceCounter);
}

function publishFrame(newBeads: BeadSegment[]): void {
  if (sabViews) {
    let writeHead = Atomics.load(sabViews.header, HeaderSlot.BEAD_WRITE_HEAD);
    for (let i = 0; i < newBeads.length; i++) {
      const slot = writeHead % sabViews.beadRingCapacity;
      packBeadSegment(sabViews.beadRing, slot, newBeads[i]!);
      writeHead += 1;
    }
    Atomics.store(sabViews.header, HeaderSlot.BEAD_WRITE_HEAD, writeHead);
    writeTelemetryToArrays(sabViews.header, sabViews.telemetry, sabViews.bedMesh, true);
  } else {
    const header = new Int32Array(SAB_HEADER_SLOTS);
    const telemetry = new Float32Array(SAB_TELEMETRY_SLOTS);
    const bedMesh = new Float32Array(SAB_BED_MESH_SLOTS);
    const packedBeads = new Float32Array(newBeads.length * BEAD_FLOAT_STRIDE);
    for (let i = 0; i < newBeads.length; i++) {
      packBeadSegment(packedBeads, i, newBeads[i]!);
    }
    writeTelemetryToArrays(header, telemetry, bedMesh, false);
    const msg: SimResponse = {
      type: 'SIM_FRAME_BATCH',
      batch: { header, telemetry, bedMesh, newBeads: packedBeads },
    };
    self.postMessage(msg, [
      header.buffer,
      telemetry.buffer,
      bedMesh.buffer,
      packedBeads.buffer,
    ]);
  }
}

function startLoop(): void {
  if (loopTimer !== null) return;
  lastTickMs = performance.now();
  loopTimer = setInterval(() => {
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0.001, (now - lastTickMs) / 1000));
    lastTickMs = now;
    const res = engine.stepFrame(dt);
    for (const ev of res.newDiagnostics) {
      self.postMessage({ type: 'SIM_DIAGNOSTIC', event: ev } satisfies SimResponse);
    }
    publishFrame(res.newBeads);
  }, 16);
}

self.onmessage = (event: MessageEvent<SimRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'SIM_INIT') {
      engine = new FdmSimulationEngine(msg.machine, DEFAULT_SLICER_PARAMS);
      sabViews = msg.sab ? createSabViews(msg.sab, msg.beadRingCapacity) : null;
      if (sabViews) {
        Atomics.store(sabViews.header, HeaderSlot.BEAD_WRITE_HEAD, 0);
        Atomics.store(sabViews.header, HeaderSlot.BEAD_RING_CAPACITY, msg.beadRingCapacity);
      }
      startLoop();
      self.postMessage({
        type: 'SIM_READY',
        requestId: msg.requestId,
        transport: sabViews ? 'sab' : 'transferable',
      } satisfies SimResponse);
    } else if (msg.type === 'SIM_LOAD_GCODE') {
      const compiled = compileGcodeToCommandBuffer(msg.gcode);
      engine.loadProgram(
        compiled,
        msg.params,
        msg.machine,
        msg.overhangRatio,
        msg.contactAreaMm2,
      );
      if (sabViews) {
        Atomics.store(sabViews.header, HeaderSlot.BEAD_WRITE_HEAD, 0);
      }
      publishFrame([]);
      self.postMessage({
        type: 'SIM_GCODE_COMPILED',
        requestId: msg.requestId,
        commandCount: compiled.count,
        totalLayers: compiled.totalLayers,
        totalSegments: engine.totalSegments,
        estimatedDurationSec: compiled.estimatedDurationSec,
        estimatedFilamentMm: compiled.estimatedFilamentMm,
        dialect: compiled.dialect,
        boundsMm: compiled.boundsMm,
      } satisfies SimResponse);
    } else if (msg.type === 'SIM_SET_PLAYBACK') {
      engine.setPlayback(msg.playing, msg.speedMultiplier);
    } else if (msg.type === 'SIM_UPDATE_MACHINE') {
      engine.updateMachineAndParams(msg.machine, msg.params);
    } else if (msg.type === 'SIM_SCRUB_LAYER') {
      engine.scrubToLayer(msg.layerIdx, msg.scrubEpoch);
      publishFrame([]);
    } else if (msg.type === 'SIM_JOG_AXIS') {
      engine.jogAxis(msg.axis, msg.deltaMm);
      publishFrame([]);
    } else if (msg.type === 'SIM_RUN_CALIBRATION') {
      const res = engine.runCalibration(msg.mode);
      for (const ev of res.newDiagnostics) {
        self.postMessage({ type: 'SIM_DIAGNOSTIC', event: ev } satisfies SimResponse);
      }
      publishFrame(res.newBeads);
    } else if (msg.type === 'SIM_LIVE_CONTROLS') {
      const res = engine.applyLiveControls({
        nozzleTempTarget: msg.nozzleTempTarget,
        bedTempTarget: msg.bedTempTarget,
        fanPercent: msg.fanPercent,
        flowRatePercent: msg.flowRatePercent,
      });
      for (const ev of res.newDiagnostics) {
        self.postMessage({ type: 'SIM_DIAGNOSTIC', event: ev } satisfies SimResponse);
      }
      publishFrame(res.newBeads);
    } else if (msg.type === 'SIM_EXTRUDE_ACTION') {
      const res = engine.runExtrudeAction(msg.action, msg.amountMm);
      for (const ev of res.newDiagnostics) {
        self.postMessage({ type: 'SIM_DIAGNOSTIC', event: ev } satisfies SimResponse);
      }
      publishFrame(res.newBeads);
    } else if (msg.type === 'SIM_SET_PROCESS') {
      engine.setProcessConfig(msg.processType, msg.slsConfig, msg.slaConfig);
      publishFrame([]);
    } else if (msg.type === 'SIM_RESET') {
      engine.reset();
      if (sabViews) {
        Atomics.store(sabViews.header, HeaderSlot.BEAD_WRITE_HEAD, 0);
      }
      publishFrame([]);
    }
  } catch (err) {
    self.postMessage({
      type: 'SIM_ERROR',
      requestId: 'requestId' in msg ? msg.requestId : '',
      message: err instanceof Error ? err.message : String(err),
    } satisfies SimResponse);
  }
};
