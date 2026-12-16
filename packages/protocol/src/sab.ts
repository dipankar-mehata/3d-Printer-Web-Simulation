import { FeatureTypeCode, type FeatureTypeValue } from './commands.js';
import type { FaultType } from './types.js';

export const SimLifecycleState = {
  IDLE: 0,
  HOMING: 1,
  LEVELING: 2,
  HEATING: 3,
  PRIMING: 4,
  PRINTING: 5,
  PAUSED: 6,
  COOLDOWN: 7,
  COMPLETED: 8,
  FAILED: 9,
} as const;

export type SimLifecycleCode = (typeof SimLifecycleState)[keyof typeof SimLifecycleState];

export const LIFECYCLE_LABELS: Record<SimLifecycleCode, string> = {
  [SimLifecycleState.IDLE]: 'Idle',
  [SimLifecycleState.HOMING]: 'Homing (G28)',
  [SimLifecycleState.LEVELING]: 'Bed Probing (G29)',
  [SimLifecycleState.HEATING]: 'Heating Nozzle & Bed',
  [SimLifecycleState.PRIMING]: 'Prime Line Extrusion',
  [SimLifecycleState.PRINTING]: 'Printing',
  [SimLifecycleState.PAUSED]: 'Paused',
  [SimLifecycleState.COOLDOWN]: 'Cooling Down',
  [SimLifecycleState.COMPLETED]: 'Completed',
  [SimLifecycleState.FAILED]: 'Fault Triggered',
};

export const FaultMask = {
  NONE: 0,
  BED_ADHESION: 1 << 0,
  WARPING: 1 << 1,
  STRINGING: 1 << 2,
  OVERHANG_SAG: 1 << 3,
  OVERHEAT_NOZZLE: 1 << 4,
  OVERHEAT_BED: 1 << 5,
  HEAT_BUILDUP: 1 << 6,
} as const;

export function decodeFaultMask(mask: number): FaultType[] {
  const faults: FaultType[] = [];
  if ((mask & FaultMask.BED_ADHESION) !== 0) faults.push('bed_adhesion');
  if ((mask & FaultMask.WARPING) !== 0) faults.push('warping');
  if ((mask & FaultMask.STRINGING) !== 0) faults.push('stringing');
  if ((mask & FaultMask.OVERHANG_SAG) !== 0) faults.push('overhang_sag');
  if ((mask & FaultMask.OVERHEAT_NOZZLE) !== 0) faults.push('overheat_nozzle');
  if ((mask & FaultMask.OVERHEAT_BED) !== 0) faults.push('overheat_bed');
  if ((mask & FaultMask.HEAT_BUILDUP) !== 0) faults.push('heat_buildup');
  return faults;
}

export const EndstopBit = {
  X: 1 << 0,
  Y: 1 << 1,
  Z: 1 << 2,
  BLTOUCH_DEPLOYED: 1 << 3,
} as const;

export const SAB_HEADER_SLOTS = 16; // 64 bytes
export const SAB_TELEMETRY_SLOTS = 36; // 144 bytes
export const SAB_BED_MESH_SLOTS = 25; // 100 bytes (padded to 128)
export const BEAD_FLOAT_STRIDE = 10;
export const DEFAULT_BEAD_RING_CAPACITY = 65536;

export const SAB_HEADER_OFFSET = 0;
export const SAB_TELEMETRY_OFFSET = 64;
export const SAB_BED_MESH_OFFSET = 208;
export const SAB_BEAD_RING_OFFSET = 336;

export function computeSabByteLength(beadRingCapacity = DEFAULT_BEAD_RING_CAPACITY): number {
  return SAB_BEAD_RING_OFFSET + beadRingCapacity * BEAD_FLOAT_STRIDE * Float32Array.BYTES_PER_ELEMENT;
}

export const HeaderSlot = {
  SEQUENCE: 0,
  LIFECYCLE: 1,
  CURRENT_LAYER: 2,
  TOTAL_LAYERS: 3,
  FAULT_MASK: 4,
  BEAD_WRITE_HEAD: 5,
  BEAD_RING_CAPACITY: 6,
  ENDSTOP_FLAGS: 7,
  BED_MESH_READY: 8,
  COMMAND_CURSOR: 9,
  CURRENT_SEGMENT: 10,
  TOTAL_SEGMENTS: 11,
  SCRUB_EPOCH: 12,
} as const;

export const TelemetrySlot = {
  NOZZLE_X: 0,
  NOZZLE_Y: 1,
  NOZZLE_Z: 2,
  E_POS: 3,
  FEEDRATE_MM_S: 4,
  VOLUMETRIC_FLOW_MM3_S: 5,
  NOZZLE_TEMP_ACTUAL: 6,
  NOZZLE_TEMP_TARGET: 7,
  BED_TEMP_ACTUAL: 8,
  BED_TEMP_TARGET: 9,
  FAN_RPM: 10,
  FAN_PERCENT: 11,
  SIM_TIME_SEC: 12,
  EST_REMAINING_SEC: 13,
  FILAMENT_USED_MM: 14,
  FILAMENT_USED_G: 15,
  WARP_SEVERITY: 16,
  STRINGING_SEVERITY: 17,
  SAG_SEVERITY: 18,
  ADHESION_RISK: 19,
  Z_OFFSET_MM: 20,
  BED_TILT_NORM: 21,
  ACTIVE_BEAD_FLAG: 22,
  ACTIVE_BEAD_START_X: 23,
  ACTIVE_BEAD_START_Y: 24,
  ACTIVE_BEAD_START_Z: 25,
  ACTIVE_BEAD_WIDTH_MM: 26,
  ACTIVE_BEAD_HEIGHT_MM: 27,
  ACTIVE_BEAD_FEATURE: 28,
  ACTIVE_BEAD_LAYER: 29,
  LAST_DELTA_E: 30,
  MELT_SEVERITY: 31,
  PART_TEMP_C: 32,
  HEAT_BUILDUP_SEVERITY: 33,
} as const;

export interface BeadSegment {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  widthMm: number;
  heightMm: number;
  featureType: FeatureTypeValue;
  layerIdx: number;
  defectMetric: number;
}

export interface TelemetryFrameSnapshot {
  sequence: number;
  lifecycleState: SimLifecycleCode;
  currentLayer: number;
  totalLayers: number;
  faultMask: number;
  beadWriteHead: number;
  endstopFlags: number;
  bedMeshReady: boolean;
  commandCursor: number;
  currentSegment?: number;
  totalSegments?: number;
  scrubEpoch?: number;
  nozzleX: number;
  nozzleY: number;
  nozzleZ: number;
  ePos: number;
  feedrateMmS: number;
  volumetricFlowMm3S: number;
  nozzleTempActual: number;
  nozzleTempTarget: number;
  bedTempActual: number;
  bedTempTarget: number;
  fanRpm: number;
  fanPercent: number;
  simTimeSec: number;
  estimatedRemainingSec: number;
  filamentUsedMm: number;
  filamentUsedGrams: number;
  warpSeverity: number;
  stringingSeverity: number;
  sagSeverity: number;
  adhesionRisk: number;
  zOffsetMm: number;
  bedTiltNorm: number;
  meltSeverity?: number;
  partTempC?: number;
  heatBuildupSeverity?: number;
  lastDeltaE?: number;
  activeBead?: {
    active: boolean;
    startX: number;
    startY: number;
    startZ: number;
    widthMm: number;
    heightMm: number;
    featureType: FeatureTypeValue;
    layerIdx: number;
  };
}

export interface TransferableFrameBatch {
  header: Int32Array;
  telemetry: Float32Array;
  bedMesh: Float32Array;
  newBeads: Float32Array;
}

export interface SabViews {
  buffer: SharedArrayBuffer;
  header: Int32Array;
  telemetry: Float32Array;
  bedMesh: Float32Array;
  beadRing: Float32Array;
  beadRingCapacity: number;
}

export function createSabViews(
  buffer: SharedArrayBuffer,
  beadRingCapacity = DEFAULT_BEAD_RING_CAPACITY,
): SabViews {
  const header = new Int32Array(buffer, SAB_HEADER_OFFSET, SAB_HEADER_SLOTS);
  const telemetry = new Float32Array(buffer, SAB_TELEMETRY_OFFSET, SAB_TELEMETRY_SLOTS);
  const bedMesh = new Float32Array(buffer, SAB_BED_MESH_OFFSET, SAB_BED_MESH_SLOTS);
  const beadRing = new Float32Array(
    buffer,
    SAB_BEAD_RING_OFFSET,
    beadRingCapacity * BEAD_FLOAT_STRIDE,
  );
  return { buffer, header, telemetry, bedMesh, beadRing, beadRingCapacity };
}

export function packBeadSegment(
  target: Float32Array,
  slotIndex: number,
  bead: BeadSegment,
): void {
  const base = slotIndex * BEAD_FLOAT_STRIDE;
  target[base] = bead.x0;
  target[base + 1] = bead.y0;
  target[base + 2] = bead.z0;
  target[base + 3] = bead.x1;
  target[base + 4] = bead.y1;
  target[base + 5] = bead.z1;
  target[base + 6] = bead.widthMm;
  target[base + 7] = bead.heightMm;
  target[base + 8] = bead.featureType;
  target[base + 9] = bead.layerIdx + Math.min(0.999, Math.max(0, bead.defectMetric) * 0.999);
}

export function unpackBeadSegment(source: Float32Array, slotIndex: number): BeadSegment {
  const base = slotIndex * BEAD_FLOAT_STRIDE;
  const packedLayerDefect = source[base + 9] ?? 0;
  const layerIdx = Math.floor(packedLayerDefect);
  const defectMetric = packedLayerDefect - layerIdx;
  return {
    x0: source[base] ?? 0,
    y0: source[base + 1] ?? 0,
    z0: source[base + 2] ?? 0,
    x1: source[base + 3] ?? 0,
    y1: source[base + 4] ?? 0,
    z1: source[base + 5] ?? 0,
    widthMm: source[base + 6] ?? 0.44,
    heightMm: source[base + 7] ?? 0.2,
    featureType: (source[base + 8] ?? FeatureTypeCode.UNKNOWN) as FeatureTypeValue,
    layerIdx,
    defectMetric,
  };
}

export function readSnapshotFromArrays(
  header: Int32Array,
  telemetry: Float32Array,
  useAtomics: boolean,
): TelemetryFrameSnapshot {
  const loadInt = (idx: number): number =>
    useAtomics ? Atomics.load(header, idx) : (header[idx] ?? 0);

  return {
    sequence: loadInt(HeaderSlot.SEQUENCE),
    lifecycleState: loadInt(HeaderSlot.LIFECYCLE) as SimLifecycleCode,
    currentLayer: loadInt(HeaderSlot.CURRENT_LAYER),
    totalLayers: loadInt(HeaderSlot.TOTAL_LAYERS),
    faultMask: loadInt(HeaderSlot.FAULT_MASK),
    beadWriteHead: loadInt(HeaderSlot.BEAD_WRITE_HEAD),
    endstopFlags: loadInt(HeaderSlot.ENDSTOP_FLAGS),
    bedMeshReady: loadInt(HeaderSlot.BED_MESH_READY) === 1,
    commandCursor: loadInt(HeaderSlot.COMMAND_CURSOR),
    currentSegment: loadInt(HeaderSlot.CURRENT_SEGMENT),
    totalSegments: loadInt(HeaderSlot.TOTAL_SEGMENTS),
    scrubEpoch: loadInt(HeaderSlot.SCRUB_EPOCH),
    nozzleX: telemetry[TelemetrySlot.NOZZLE_X] ?? 0,
    nozzleY: telemetry[TelemetrySlot.NOZZLE_Y] ?? 0,
    nozzleZ: telemetry[TelemetrySlot.NOZZLE_Z] ?? 0,
    ePos: telemetry[TelemetrySlot.E_POS] ?? 0,
    feedrateMmS: telemetry[TelemetrySlot.FEEDRATE_MM_S] ?? 0,
    volumetricFlowMm3S: telemetry[TelemetrySlot.VOLUMETRIC_FLOW_MM3_S] ?? 0,
    nozzleTempActual: telemetry[TelemetrySlot.NOZZLE_TEMP_ACTUAL] ?? 22,
    nozzleTempTarget: telemetry[TelemetrySlot.NOZZLE_TEMP_TARGET] ?? 0,
    bedTempActual: telemetry[TelemetrySlot.BED_TEMP_ACTUAL] ?? 22,
    bedTempTarget: telemetry[TelemetrySlot.BED_TEMP_TARGET] ?? 0,
    fanRpm: telemetry[TelemetrySlot.FAN_RPM] ?? 0,
    fanPercent: telemetry[TelemetrySlot.FAN_PERCENT] ?? 0,
    simTimeSec: telemetry[TelemetrySlot.SIM_TIME_SEC] ?? 0,
    estimatedRemainingSec: telemetry[TelemetrySlot.EST_REMAINING_SEC] ?? 0,
    filamentUsedMm: telemetry[TelemetrySlot.FILAMENT_USED_MM] ?? 0,
    filamentUsedGrams: telemetry[TelemetrySlot.FILAMENT_USED_G] ?? 0,
    warpSeverity: telemetry[TelemetrySlot.WARP_SEVERITY] ?? 0,
    stringingSeverity: telemetry[TelemetrySlot.STRINGING_SEVERITY] ?? 0,
    sagSeverity: telemetry[TelemetrySlot.SAG_SEVERITY] ?? 0,
    adhesionRisk: telemetry[TelemetrySlot.ADHESION_RISK] ?? 0,
    zOffsetMm: telemetry[TelemetrySlot.Z_OFFSET_MM] ?? 0,
    bedTiltNorm: telemetry[TelemetrySlot.BED_TILT_NORM] ?? 0,
    meltSeverity: telemetry[TelemetrySlot.MELT_SEVERITY] ?? 0,
    partTempC: telemetry[TelemetrySlot.PART_TEMP_C] ?? 24,
    heatBuildupSeverity: telemetry[TelemetrySlot.HEAT_BUILDUP_SEVERITY] ?? 0,
    lastDeltaE: telemetry[TelemetrySlot.LAST_DELTA_E] ?? 0,
    activeBead: {
      active: (telemetry[TelemetrySlot.ACTIVE_BEAD_FLAG] ?? 0) > 0.5,
      startX: telemetry[TelemetrySlot.ACTIVE_BEAD_START_X] ?? 0,
      startY: telemetry[TelemetrySlot.ACTIVE_BEAD_START_Y] ?? 0,
      startZ: telemetry[TelemetrySlot.ACTIVE_BEAD_START_Z] ?? 0,
      widthMm: telemetry[TelemetrySlot.ACTIVE_BEAD_WIDTH_MM] ?? 0.44,
      heightMm: telemetry[TelemetrySlot.ACTIVE_BEAD_HEIGHT_MM] ?? 0.2,
      featureType: (telemetry[TelemetrySlot.ACTIVE_BEAD_FEATURE] ?? FeatureTypeCode.WALL_OUTER) as FeatureTypeValue,
      layerIdx: Math.round(telemetry[TelemetrySlot.ACTIVE_BEAD_LAYER] ?? 0),
    },
  };
}

export function isCrossOriginIsolatedCapable(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    Boolean((globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated) &&
    typeof SharedArrayBuffer !== 'undefined'
  );
}
