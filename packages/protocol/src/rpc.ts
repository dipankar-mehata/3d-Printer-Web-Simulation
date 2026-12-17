import type {
  DiagnosticEvent,
  InferenceTier,
  MachineConfig,
  ModelTransform,
  PrinterProcessType,
  SanitizedLabTelemetry,
  SlaProcessConfig,
  SlicerParams,
  SlsProcessConfig,
} from './types.js';
import type { GcodeDialect } from './commands.js';
import type { TransferableFrameBatch } from './sab.js';

// ============================================================================
// Slicer Worker RPC (UI <-> slicer.worker.ts)
// ============================================================================

export type SlicerRequest =
  | {
      type: 'SLICE_INIT';
      requestId: string;
    }
  | {
      type: 'SLICE_START';
      requestId: string;
      jobId?: number;
      positions: Float32Array;
      indices: Uint32Array;
      transform: ModelTransform;
      params: SlicerParams;
      bedSizeMm: [number, number];
      autoBedLevelingEnabled?: boolean;
    }
  | {
      type: 'SLICE_ABORT';
      requestId: string;
      jobId?: number;
    };

export interface TreeBranchSegmentBatch {
  layerStart: number;
  layerEnd: number;
  /** Packed [x0, y0, z0, r0, x1, y1, z1, r1] per segment */
  segments: Float32Array;
}

export interface ToolpathVertexBatch {
  layerStart: number;
  layerEnd: number;
  /** Packed [x0, y0, z0, x1, y1, z1, width, height, featureType, layerIdx] */
  segments: Float32Array;
}

export type SlicerProgressStage = 'parsing' | 'preparing' | 'slicing' | 'supports' | 'toolpaths';

export type SlicerResponse =
  | {
      type: 'SLICE_READY';
      requestId: string;
      wasmAbiVersion: string;
      simdEnabled: boolean;
    }
  | {
      type: 'SLICE_PROGRESS';
      requestId: string;
      jobId?: number;
      stage: SlicerProgressStage;
      progress: number;
      detail?: string;
    }
  | {
      type: 'SLICE_REPAIRED_MESH';
      requestId: string;
      jobId?: number;
      isWatertight: boolean;
      repairedTriangleCount: number;
      overhangRatio: number;
      boundingBoxMm: [number, number, number, number, number, number];
    }
  | {
      type: 'SLICE_BATCH';
      requestId: string;
      jobId?: number;
      progress: number;
      totalLayers: number;
      treeBranches: TreeBranchSegmentBatch;
      toolpaths: ToolpathVertexBatch;
      gcodeChunk: string;
    }
  | {
      type: 'SLICE_DONE';
      requestId: string;
      jobId?: number;
      totalLayers: number;
      estimatedDurationSec: number;
      estimatedFilamentMm: number;
      estimatedFilamentGrams: number;
      fullGcode: string;
    }
  | {
      type: 'SLICE_ERROR';
      requestId: string;
      jobId?: number;
      message: string;
    };

// ============================================================================
// Simulation Worker RPC (UI <-> sim.worker.ts)
// ============================================================================

export type SimRequest =
  | {
      type: 'SIM_INIT';
      requestId: string;
      sab: SharedArrayBuffer | null;
      beadRingCapacity: number;
      machine: MachineConfig;
    }
  | {
      type: 'SIM_LOAD_GCODE';
      requestId: string;
      gcode: string;
      params: SlicerParams;
      machine: MachineConfig;
      overhangRatio: number;
      contactAreaMm2: number;
    }
  | {
      type: 'SIM_SET_PLAYBACK';
      requestId: string;
      playing: boolean;
      speedMultiplier: number;
    }
  | {
      type: 'SIM_UPDATE_MACHINE';
      requestId: string;
      machine: MachineConfig;
      params?: SlicerParams;
    }
  | {
      type: 'SIM_SCRUB_LAYER';
      requestId: string;
      layerIdx: number;
      scrubEpoch?: number;
    }
  | {
      type: 'SIM_JOG_AXIS';
      requestId: string;
      axis: 'X' | 'Y' | 'Z' | 'E';
      deltaMm: number;
    }
  | {
      type: 'SIM_RUN_CALIBRATION';
      requestId: string;
      mode: 'home' | 'g29_probe' | 'manual_level';
    }
  | {
      type: 'SIM_LIVE_CONTROLS';
      requestId: string;
      nozzleTempTarget?: number;
      bedTempTarget?: number;
      fanPercent?: number;
      flowRatePercent?: number;
    }
  | {
      type: 'SIM_EXTRUDE_ACTION';
      requestId: string;
      action: 'load' | 'unload' | 'extrude' | 'retract';
      amountMm?: number;
    }
  | {
      type: 'SIM_SET_PROCESS';
      requestId: string;
      processType: PrinterProcessType;
      slsConfig?: SlsProcessConfig;
      slaConfig?: SlaProcessConfig;
    }
  | {
      type: 'SIM_RESET';
      requestId: string;
    };

export type SimResponse =
  | {
      type: 'SIM_READY';
      requestId: string;
      transport: 'sab' | 'transferable';
    }
  | {
      type: 'SIM_GCODE_COMPILED';
      requestId: string;
      commandCount: number;
      totalLayers: number;
      totalSegments?: number;
      estimatedDurationSec: number;
      estimatedFilamentMm: number;
      dialect?: GcodeDialect;
      boundsMm?: [number, number, number, number, number, number];
    }
  | {
      type: 'SIM_FRAME_BATCH';
      batch: TransferableFrameBatch;
    }
  | {
      type: 'SIM_DIAGNOSTIC';
      event: DiagnosticEvent;
    }
  | {
      type: 'SIM_ERROR';
      requestId: string;
      message: string;
    };

// ============================================================================
// AI Worker RPC (UI <-> ai.worker.ts)
// ============================================================================

export interface CitationChunk {
  chunkId: string;
  docId: string;
  title: string;
  section: string;
  score: number;
  snippet: string;
}

export interface AssistantResponsePayload {
  answer: string;
  citations: CitationChunk[];
  suggestedActions: string[];
  tierUsed: InferenceTier;
  guardrailStatus: 'allowed' | 'blocked_injection' | 'blocked_off_topic' | 'fallback_extractive';
  domainSimilarity: number;
  bm25Score: number;
}

export type AiRequest =
  | {
      type: 'AI_INIT';
      requestId: string;
      indexUrl: string;
      centroidsUrl: string;
    }
  | {
      type: 'AI_SET_TIER';
      requestId: string;
      tier: InferenceTier;
    }
  | {
      type: 'AI_QUERY';
      requestId: string;
      query: string;
      telemetry: SanitizedLabTelemetry;
    };

export type AiResponse =
  | {
      type: 'AI_READY';
      requestId: string;
      chunkCount: number;
      activeTier: InferenceTier;
      webGpuAvailable: boolean;
    }
  | {
      type: 'AI_LOAD_PROGRESS';
      requestId: string;
      tier: InferenceTier;
      progress: number;
      statusText: string;
    }
  | {
      type: 'AI_ANSWER';
      requestId: string;
      payload: AssistantResponsePayload;
    }
  | {
      type: 'AI_ERROR';
      requestId: string;
      message: string;
    };
