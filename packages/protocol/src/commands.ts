export const FeatureTypeCode = {
  UNKNOWN: 0,
  WALL_OUTER: 1,
  WALL_INNER: 2,
  INFILL: 3,
  SUPPORT: 4,
  SKIRT: 5,
  BRIM: 6,
  PRIME: 7,
  TRAVEL: 8,
} as const;

export type FeatureTypeValue = (typeof FeatureTypeCode)[keyof typeof FeatureTypeCode];

export const CommandOpcode = {
  NOP: 0,
  MOVE_RAPID: 1,
  MOVE_EXTRUSION: 2,
  HOME: 3,
  AUTO_BED_LEVEL: 4,
  SET_POSITIONING: 5,
  SET_EXTRUDER_MODE: 6,
  SET_NOZZLE_TEMP: 7,
  SET_BED_TEMP: 8,
  SET_FAN_SPEED: 9,
  SET_LAYER: 10,
  SET_FEATURE_TYPE: 11,
  COOLDOWN_END: 12,
  RESET_EXTRUDER: 13,
} as const;

export type CommandOpcodeValue = (typeof CommandOpcode)[keyof typeof CommandOpcode];

/**
 * Payload stride in Float32 elements per compiled command:
 * [0]=X, [1]=Y, [2]=Z, [3]=E, [4]=F, [5]=Temp, [6]=Fan, [7]=FeatureType, [8]=LayerIdx
 */
export const CMD_PAYLOAD_STRIDE = 9;

export type GcodeDialect = 'marlin' | 'klipper' | 'cura' | 'prusaslicer' | 'orca' | 'bambu';

export interface TimelineSegment {
  segIdx: number;
  cmdIdx: number;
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
  eCum: number;
  nozzleTempC: number;
  bedTempC: number;
  isSupportOrAdhesion: boolean;
}

export interface GcodeTimeline {
  segments: TimelineSegment[];
  layerStartSegment: number[];
  layerEndSegment: number[];
  partCountAtSeg: Uint32Array;
  supportCountAtSeg: Uint32Array;
  travelCountAtSeg: Uint32Array;
  totalPartBeads: number;
  totalSupportBeads: number;
  totalActualSupportBeads?: number;
}

export interface CompiledCommandBuffer {
  count: number;
  opcodes: Uint8Array;
  payloads: Float32Array;
  totalLayers: number;
  estimatedDurationSec: number;
  estimatedFilamentMm: number;
  dialect?: GcodeDialect;
  boundsMm?: [number, number, number, number, number, number];
}

export interface CommandRecord {
  opcode: CommandOpcodeValue;
  x: number;
  y: number;
  z: number;
  e: number;
  f: number;
  temp: number;
  fan: number;
  featureType: FeatureTypeValue;
  layerIdx: number;
}

export function allocateCommandBuffer(capacity: number): {
  opcodes: Uint8Array;
  payloads: Float32Array;
} {
  return {
    opcodes: new Uint8Array(capacity),
    payloads: new Float32Array(capacity * CMD_PAYLOAD_STRIDE),
  };
}

export function writeCommand(
  opcodes: Uint8Array,
  payloads: Float32Array,
  index: number,
  rec: CommandRecord,
): void {
  opcodes[index] = rec.opcode;
  const base = index * CMD_PAYLOAD_STRIDE;
  payloads[base] = rec.x;
  payloads[base + 1] = rec.y;
  payloads[base + 2] = rec.z;
  payloads[base + 3] = rec.e;
  payloads[base + 4] = rec.f;
  payloads[base + 5] = rec.temp;
  payloads[base + 6] = rec.fan;
  payloads[base + 7] = rec.featureType;
  payloads[base + 8] = rec.layerIdx;
}

export function readCommand(
  opcodes: Uint8Array,
  payloads: Float32Array,
  index: number,
): CommandRecord {
  const base = index * CMD_PAYLOAD_STRIDE;
  return {
    opcode: (opcodes[index] ?? CommandOpcode.NOP) as CommandOpcodeValue,
    x: payloads[base] ?? 0,
    y: payloads[base + 1] ?? 0,
    z: payloads[base + 2] ?? 0,
    e: payloads[base + 3] ?? 0,
    f: payloads[base + 4] ?? 0,
    temp: payloads[base + 5] ?? 0,
    fan: payloads[base + 6] ?? 0,
    featureType: (payloads[base + 7] ?? FeatureTypeCode.UNKNOWN) as FeatureTypeValue,
    layerIdx: Math.round(payloads[base + 8] ?? 0),
  };
}
