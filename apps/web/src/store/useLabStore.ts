import { create } from 'zustand';
import {
  DEFAULT_MACHINE_CONFIG,
  DEFAULT_SLA_CONFIG,
  DEFAULT_SLICER_PARAMS,
  DEFAULT_SLS_CONFIG,
  FeatureTypeCode,
  type FeatureTypeValue,
  type FilamentFinish,
  type GcodeDialect,
  type BedCornerOffsets,
  type CameraPreset,
  type DiagnosticEvent,
  type FaultType,
  type InfillPattern,
  type InferenceTier,
  type LabScenarioId,
  type MachineConfig,
  type ModelTransform,
  POLYMER_PROFILES,
  type PolymerId,
  type PostPrintStage,
  type PrinterProcessType,
  SimLifecycleState,
  type SimLifecycleCode,
  SLA_MATERIALS,
  type SlaProcessConfig,
  type SlaResinId,
  type SlicerParams,
  SLS_MATERIALS,
  type SlsMaterialId,
  type SlsProcessConfig,
  type SanitizedLabTelemetry,
} from '@lab/protocol';

import {
  applyBooleanBakeAsync,
  buildParametricShapeStl,
  createDefaultCustomObject,
  type BooleanOperationType,
  type CustomObjectItem,
  type CustomObjectRole,
  type CustomShapeKind,
  type LegacyCreatorShapeParams,
} from '../viewport/ParametricModelCreator';
import {
  computeRealLifeEngineeringAnalysis,
  type RealLifePrintAnalytics,
} from '../diagnostics/analysisEngine';

export type TransformMode = 'translate' | 'rotate' | 'scale';
export type ViewportLayoutMode = 'split' | 'max-model' | 'max-printer';
export type ModelSourceMode = 'default' | 'create' | 'import';
export type CreatorShapeKind = LegacyCreatorShapeParams['kind'];
export type CreatorShapeParams = LegacyCreatorShapeParams;
export type { CustomObjectItem, CustomObjectRole, CustomShapeKind, BooleanOperationType };

export type PrintAnalytics = RealLifePrintAnalytics;

export interface SampleModelDescriptor {
  id: string;
  name: string;
  url: string;
  description: string;
}

const BASE_URL = import.meta.env?.BASE_URL ?? '/';

export const SAMPLE_MODELS: SampleModelDescriptor[] = [
  {
    id: 'calibration-cube',
    name: 'Calibration Cube (20 mm)',
    url: `${BASE_URL}assets/sample-models/calibration-cube.stl`,
    description: '20x20x20 mm dimensional calibration cube with recessed top pocket.',
  },
  {
    id: 'overhang-test',
    name: 'Overhang Bridge & Angle Test',
    url: `${BASE_URL}assets/sample-models/overhang-test.stl`,
    description: '45°/60° wings + horizontal bridge cantilever for organic tree support testing.',
  },
  {
    id: 'stringing-towers',
    name: 'Dual-Tower Retraction Test',
    url: `${BASE_URL}assets/sample-models/stringing-towers.stl`,
    description: 'Twin 38 mm towers separated by a 30 mm travel gap for oozing/retraction tuning.',
  },
  {
    id: 'benchy-mini',
    name: 'Mini Tug Hull Benchmark',
    url: `${BASE_URL}assets/sample-models/benchy-mini.stl`,
    description: 'Sloped bow, cabin overhang, and smokestack benchmark part.',
  },
];

export interface LoadedModelMetadata {
  id: string;
  name: string;
  sourceUrl: string | null;
  triangleCount: number;
  vertexCount: number;
  isWatertight: boolean;
  overhangRatio: number;
  contactAreaMm2: number;
  boundsPrinterMm: [number, number, number, number, number, number];
}

export interface VisibilityFilters {
  perimeters: boolean;
  infill: boolean;
  supports: boolean;
  overhangs: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  guardrailStatus?: 'allowed' | 'blocked_injection' | 'blocked_off_topic' | 'fallback_extractive';
  tierUsed?: InferenceTier;
  citations?: {
    chunkId: string;
    title: string;
    section: string;
    score: number;
    snippet: string;
  }[];
  suggestedActions?: string[];
}

export interface LabObjectiveState {
  id: string;
  label: string;
  completed: boolean;
}

export interface LabDefinition {
  id: LabScenarioId;
  title: string;
  subtitle: string;
  defaultSampleId: string;
  objectives: string[];
}

export const LAB_DEFINITIONS: Record<LabScenarioId, LabDefinition> = {
  sandbox: {
    id: 'sandbox',
    title: 'Free Experimentation Sandbox',
    subtitle: 'Full access to arbitrary models, slicing parameters, and printer tuning',
    defaultSampleId: 'calibration-cube',
    objectives: ['Load or upload a 3D model', 'Configure slicer & machine parameters', 'Slice and simulate print'],
  },
  'lab-1-bed-leveling': {
    id: 'lab-1-bed-leveling',
    title: 'Lab 1: First Layer & Bed Leveling',
    subtitle: 'Home axes (G28), level the bed, tune Z-offset, and prevent first-layer spaghetti',
    defaultSampleId: 'calibration-cube',
    objectives: [
      'Run G28 Homing sequence',
      'Complete 4-corner manual leveling or G29 5x5 mesh probe',
      'Tune Z-offset within [-0.08, +0.05] mm',
      'Complete print without bed detachment fault',
    ],
  },
  'lab-2-thermal-warping': {
    id: 'lab-2-thermal-warping',
    title: 'Lab 2: Thermal Profiles & Warping',
    subtitle: 'Tune nozzle, heated bed, and cooling fan relative to polymer Tg (PLA vs ABS/PETG)',
    defaultSampleId: 'calibration-cube',
    objectives: [
      'Select engineering polymer (ABS or PETG)',
      'Set bed temp >= polymer Tg - 10°C and reduce early fan cooling',
      'Complete print with zero warping defects',
    ],
  },
  'lab-3-retraction-stringing': {
    id: 'lab-3-retraction-stringing',
    title: 'Lab 3: Retraction & Stringing',
    subtitle: 'Eliminate inter-tower oozing wisps via retraction distance, speed, and nozzle temp',
    defaultSampleId: 'stringing-towers',
    objectives: [
      'Load Dual-Tower Retraction Test',
      'Tune retraction distance >= 4.0 mm and speed >= 35 mm/s',
      'Print dual towers with stringing severity < 0.15',
    ],
  },
  'lab-4-overhang-trees': {
    id: 'lab-4-overhang-trees',
    title: 'Lab 4: Overhangs & Tree Supports',
    subtitle: 'Analyze overhang threshold and enable organic Rahm/Vanek tree supports',
    defaultSampleId: 'overhang-test',
    objectives: [
      'Inspect overhang faces above critical angle threshold',
      'Enable Organic Tree Supports and slice the overhang model',
      'Complete print with zero overhang sagging faults',
    ],
  },
  'lab-5-infill-efficiency': {
    id: 'lab-5-infill-efficiency',
    title: 'Lab 5: Infill Strength & Efficiency',
    subtitle: 'Compare Gyroid vs Grid infill density against filament mass and print time targets',
    defaultSampleId: 'benchy-mini',
    objectives: [
      'Configure Gyroid infill between 15% and 25%',
      'Keep estimated filament mass under target budget',
      'Slice and verify toolpath volumetric flow stability',
    ],
  },
  'lab-6-fault-diagnosis': {
    id: 'lab-6-fault-diagnosis',
    title: 'Lab 6: Fault Root-Cause Diagnosis',
    subtitle: 'Diagnose pre-faulted settings via telemetry, G-code, AI citations, and JSON report',
    defaultSampleId: 'overhang-test',
    objectives: [
      'Inspect active print diagnostic alerts and telemetry',
      'Consult AI Lab Assistant for KB-grounded root cause',
      'Correct the faulted parameters and export diagnostic JSON report',
    ],
  },
};

export interface TransientTelemetry {
  sequence: number;
  lifecycleState: SimLifecycleCode;
  nozzlePoseMm: [number, number, number];
  ePosMm: number;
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
  currentLayer: number;
  totalLayers: number;
  warpSeverity: number;
  stringingSeverity: number;
  sagSeverity: number;
  adhesionRisk: number;
  meltSeverity: number;
  partTempC: number;
  heatBuildupSeverity: number;
  endstopFlags: number;
  bedMeshReady: boolean;
  bedMeshOffsets: Float32Array;
  activeFaultMask: number;
  lastDeltaE: number;
  currentSegmentIdx: number;
  totalSegments: number;
  scrubEpoch: number;
  processType: PrinterProcessType;
  processStage: number;
  processActiveFlag: number;
  recoaterXMm: number;
  recoaterAngle: number;
  uvExposureRemS: number;
  processZMm: number;
  chamberTempC: number;
  activeMaskLayer: number;
  activeBead: {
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

export const transientTelemetry: TransientTelemetry = {
  sequence: 0,
  lifecycleState: SimLifecycleState.IDLE,
  nozzlePoseMm: [110, 110, 15],
  ePosMm: 0,
  feedrateMmS: 0,
  volumetricFlowMm3S: 0,
  nozzleTempActual: 22,
  nozzleTempTarget: 0,
  bedTempActual: 22,
  bedTempTarget: 0,
  fanRpm: 0,
  fanPercent: 0,
  simTimeSec: 0,
  estimatedRemainingSec: 0,
  filamentUsedMm: 0,
  filamentUsedGrams: 0,
  currentLayer: 0,
  totalLayers: 0,
  warpSeverity: 0,
  stringingSeverity: 0,
  sagSeverity: 0,
  adhesionRisk: 0,
  meltSeverity: 0,
  partTempC: 24,
  heatBuildupSeverity: 0,
  endstopFlags: 0,
  bedMeshReady: false,
  bedMeshOffsets: new Float32Array(25),
  activeFaultMask: 0,
  lastDeltaE: 0,
  currentSegmentIdx: 0,
  totalSegments: 0,
  scrubEpoch: 0,
  processType: 'fdm',
  processStage: 0,
  processActiveFlag: 0,
  recoaterXMm: -155,
  recoaterAngle: 0,
  uvExposureRemS: 0,
  processZMm: 0,
  chamberTempC: 24,
  activeMaskLayer: -1,
  activeBead: {
    active: false,
    startX: 110,
    startY: 110,
    startZ: 15,
    widthMm: 0.44,
    heightMm: 0.2,
    featureType: FeatureTypeCode.WALL_OUTER,
    layerIdx: 0,
  },
};

export interface ViewportActions {
  applyTransform: (transform: ModelTransform) => void;
  layFlatOnBed: () => void;
  jogAxis: (axis: 'X' | 'Y' | 'Z' | 'E', deltaMm: number) => void;
  loadSampleModel: (url: string, name: string) => Promise<void>;
  loadUploadedFile: (file: File) => Promise<void>;
  autoCenterCustomGcode: () => void;
  exitCustomGcodeMode: () => void;
  resetScene: () => void;
  startSlice: () => void;
  runCalibration: (mode: 'home' | 'g29_probe' | 'manual_level') => void;
  sendLiveControls: (ctrl: {
    nozzleTempTarget?: number;
    bedTempTarget?: number;
    fanPercent?: number;
    flowRatePercent?: number;
  }) => void;
  runExtrudeAction: (action: 'load' | 'unload' | 'extrude' | 'retract', amountMm?: number) => void;
  sendGcodeToPrinter: () => void;
  setPlayback: (playing: boolean, speedMultiplier?: number) => void;
  scrubLayer: (layerIdx: number) => void;
  cleanupSupports: () => void;
  removeFinishedPart: () => void;
  triggerFinishPostProcess: (mode: 'sls_dust' | 'sla_wash' | 'sla_cure') => void;
}

export interface LabStoreState {
  activeLab: LabScenarioId;
  currentLabStep: number;
  completedObjectives: Record<string, boolean>;
  leftDrawerOpen: boolean;
  rightDrawerOpen: boolean;
  chatDrawerOpen: boolean;
  storageModalOpen: boolean;
  viewportLayout: ViewportLayoutMode;
  pipCollapsed: boolean;
  activeMainView: 'studio' | 'finish';
  modelSourceMode: ModelSourceMode;
  creatorShape: CreatorShapeParams;
  customObjects: CustomObjectItem[];
  selectedObjectId: string | null;
  creatorHistoryPast: CustomObjectItem[][];
  creatorHistoryFuture: CustomObjectItem[][];
  creatorAssemblyVersion: number;
  creatorRotateSnap15: boolean;
  creatorGridSnapMm: 0 | 1 | 5;
  creatorUniformScale: boolean;
  previewLayer: number;
  tutorialOpen: boolean;
  tutorialStep: number;
  paperTestSuccessAt: number | null;
  filamentLoaded: boolean;
  meltSeverity: number;
  maxMeltSeverityRecorded: number;
  partTempC: number;
  heatBuildupSeverity: number;
  maxHeatBuildupRecorded: number;
  endAnalysisFloating: boolean;
  gcodeTransmittedAt: number | null;
  sentSliceSignature: string;
  crossOriginIsolated: boolean;
  rendererBackend: 'initializing' | 'webgpu' | 'webgl2';
  fps: number;

  model: LoadedModelMetadata | null;
  transform: ModelTransform;
  transformMode: TransformMode;

  printerProcess: PrinterProcessType;
  slsConfig: SlsProcessConfig;
  slaConfig: SlaProcessConfig;
  slsPowderCleared: boolean;
  slaIpaWashed: boolean;
  slaUvCured: boolean;

  slicer: SlicerParams;
  machine: MachineConfig;
  cameraPreset: CameraPreset;
  crossSectionHeightMm: number;
  visibility: VisibilityFilters;
  ghostReferenceEnabled: boolean;
  overhangInspecting: boolean;

  isCustomGcode: boolean;
  customGcodeName: string | null;
  customGcodeDialect: GcodeDialect | null;
  customGcodeBoundsMm: [number, number, number, number, number, number] | null;
  customGcodeOutOfBounds: boolean;

  slicingStatus: 'idle' | 'slicing' | 'ready' | 'error';
  slicingProgress: number;
  slicingStageLabel: string | null;
  autoScaleNotice: string | null;
  slicingError: string | null;
  slicedGcode: string;

  lifecycleState: SimLifecycleCode;
  playing: boolean;
  speedMultiplier: number;
  currentLayer: number;
  totalLayers: number;
  estimatedDurationSec: number;
  estimatedFilamentMm: number;
  estimatedFilamentGrams: number;
  nozzlePoseMm: [number, number, number];
  nozzleTempActual: number;
  nozzleTempTarget: number;
  bedTempActual: number;
  bedTempTarget: number;
  fanRpm: number;
  volumetricFlowMm3S: number;
  activeFaults: FaultType[];
  bedMeshReady: boolean;
  homedAtLeastOnce: boolean;
  postPrintStage: PostPrintStage;
  hasPrintableSupports: boolean;
  supportAnalysis: {
    needsSupports: boolean;
    overhangTriangleCount: number;
    maxOverhangDeg: number;
    islandCount: number;
  };
  supportWarningFlash: boolean;
  allowUnsupportedDemo: boolean;
  themeMode: 'light' | 'dark';

  diagnostics: DiagnosticEvent[];
  inferenceTier: InferenceTier;
  chatMessages: ChatMessage[];
  aiReady: boolean;
  aiGenerating: boolean;
  aiStatusText: string;

  viewportActions: ViewportActions | null;

  setViewportActions: (actions: ViewportActions | null) => void;
  toggleThemeMode: () => void;
  setActiveLab: (lab: LabScenarioId) => void;
  setLeftDrawerOpen: (open: boolean) => void;
  setRightDrawerOpen: (open: boolean) => void;
  setChatDrawerOpen: (open: boolean) => void;
  setStorageModalOpen: (open: boolean) => void;
  setRendererInfo: (backend: 'webgpu' | 'webgl2', fps: number) => void;
  setCameraPreset: (preset: CameraPreset) => void;
  setCrossSectionHeightMm: (heightMm: number) => void;
  setVisibilityFilter: (key: keyof VisibilityFilters, value: boolean) => void;
  setGhostReferenceEnabled: (enabled: boolean) => void;
  setOverhangInspecting: (active: boolean) => void;
  setFilamentFinish: (finish: FilamentFinish) => void;
  setCustomGcodeMeta: (patch: {
    isCustomGcode: boolean;
    customGcodeName?: string | null;
    customGcodeDialect?: GcodeDialect | null;
    customGcodeBoundsMm?: [number, number, number, number, number, number] | null;
    customGcodeOutOfBounds?: boolean;
  }) => void;
  setTransformMode: (mode: TransformMode) => void;
  setTransform: (transform: ModelTransform) => void;
  setLoadedModel: (model: LoadedModelMetadata | null) => void;
  setSlicerParam: <K extends keyof SlicerParams>(key: K, value: SlicerParams[K]) => void;
  setPolymer: (polymer: PolymerId) => void;
  setPrinterProcess: (process: PrinterProcessType) => void;
  setSlsMaterial: (material: SlsMaterialId) => void;
  setSlsConfig: (patch: Partial<SlsProcessConfig>) => void;
  setSlaMaterial: (material: SlaResinId) => void;
  setSlaConfig: (patch: Partial<SlaProcessConfig>) => void;
  setPostProcessFlag: (key: 'slsPowderCleared' | 'slaIpaWashed' | 'slaUvCured', value: boolean) => void;
  setInfillPattern: (pattern: InfillPattern) => void;
  setMachineConfig: (patch: Partial<MachineConfig>) => void;
  setViewportLayout: (layout: ViewportLayoutMode) => void;
  setPipCollapsed: (collapsed: boolean) => void;
  setActiveMainView: (view: 'studio' | 'finish') => void;
  setEndAnalysisFloating: (floating: boolean) => void;
  dismissEndAnalysis: () => void;
  setModelSourceMode: (mode: ModelSourceMode) => void;
  setCreatorShape: (patch: Partial<CreatorShapeParams>) => void;
  addCustomObject: (kind: CustomShapeKind, role?: CustomObjectRole) => void;
  updateCustomObject: (
    id: string,
    patch: Partial<CustomObjectItem>,
    recordHistory?: boolean,
  ) => void;
  selectCustomObject: (id: string | null) => void;
  duplicateCustomObject: (id: string) => void;
  deleteCustomObject: (id: string) => void;
  dropCustomObjectToBed: (id: string) => void;
  centerCustomObjectOnBed: (id: string) => void;
  mirrorCustomObject: (id: string, axis: 'x' | 'y' | 'z') => void;
  alignCustomObject: (id: string, mode: 'center-x' | 'center-y' | 'bed-z') => void;
  undoCreator: () => void;
  redoCreator: () => void;
  bakeCustomBoolean: (op: BooleanOperationType) => Promise<boolean>;
  setCreatorSnap: (patch: {
    creatorRotateSnap15?: boolean;
    creatorGridSnapMm?: 0 | 1 | 5;
    creatorUniformScale?: boolean;
  }) => void;
  setPreviewLayer: (layer: number) => void;
  startTutorial: () => void;
  setTutorialStep: (step: number) => void;
  closeTutorial: (markCompleted?: boolean) => void;
  triggerPaperTestSuccess: () => void;
  setFilamentLoaded: (loaded: boolean) => void;
  markGcodeTransmitted: () => void;
  setBedCornerOffset: (corner: keyof BedCornerOffsets, value: number) => void;
  stepZOffset: (deltaMm: number) => void;
  setManualNozzlePose: (pose: [number, number, number]) => void;
  pushDiagnostic: (event: DiagnosticEvent) => void;
  clearDiagnostics: () => void;
  syncTelemetryHud: (snap: {
    lifecycleState: SimLifecycleCode;
    currentLayer: number;
    totalLayers: number;
    nozzlePoseMm: [number, number, number];
    nozzleTempActual: number;
    nozzleTempTarget: number;
    bedTempActual: number;
    bedTempTarget: number;
    fanRpm: number;
    volumetricFlowMm3S: number;
    activeFaults: FaultType[];
    bedMeshReady: boolean;
  }) => void;
  setSlicingState: (patch: {
    slicingStatus?: 'idle' | 'slicing' | 'ready' | 'error';
    slicingProgress?: number;
    slicingStageLabel?: string | null;
    autoScaleNotice?: string | null;
    slicingError?: string | null;
    slicedGcode?: string;
    totalLayers?: number;
    estimatedDurationSec?: number;
    estimatedFilamentMm?: number;
    estimatedFilamentGrams?: number;
  }) => void;
  setPlaybackState: (patch: { playing?: boolean; speedMultiplier?: number }) => void;
  setPostPrintStage: (stage: PostPrintStage, hasSupports?: boolean) => void;
  setSupportAnalysis: (analysis: {
    needsSupports: boolean;
    overhangTriangleCount: number;
    maxOverhangDeg: number;
    islandCount: number;
  }) => void;
  setAllowUnsupportedDemo: (allow: boolean) => void;
  triggerSupportWarningFlash: () => void;
  markObjectiveComplete: (key: string) => void;
  setHomedAtLeastOnce: (v: boolean) => void;
  setInferenceTier: (tier: InferenceTier) => void;
  addChatMessage: (msg: ChatMessage) => void;
  setAiState: (patch: { aiReady?: boolean; aiGenerating?: boolean; aiStatusText?: string }) => void;
  resetSession: () => void;
}

export function getLiveSliceSignature(state: {
  printerProcess?: PrinterProcessType;
  model: LoadedModelMetadata | null;
  creatorAssemblyVersion: number;
  modelSourceMode: ModelSourceMode;
  transform: ModelTransform;
  slicer: SlicerParams;
  machine: MachineConfig;
}): string {
  const s = state.slicer;
  const t = state.transform;
  const srcKey =
    state.modelSourceMode === 'create' ? `c${state.creatorAssemblyVersion}` : (state.model?.id ?? 'none');
  return [
    state.printerProcess ?? 'fdm',
    srcKey,
    s.polymer,
    s.layerHeightMm.toFixed(3),
    s.wallCount,
    s.infillPattern,
    s.infillDensityPercent,
    s.infillAngleDeg,
    s.supportsEnabled ? s.supportStyle : 'off',
    s.supportDensityPercent,
    s.overhangThresholdDeg,
    s.printSpeedMmS,
    s.retractionDistanceMm,
    state.machine.autoBedLevelingEnabled ? 1 : 0,
    t.positionMm.map((n) => n.toFixed(1)).join(','),
    t.rotationDeg.map((n) => n.toFixed(1)).join(','),
    t.scale.map((n) => n.toFixed(2)).join(','),
  ].join('|');
}

const DEFAULT_TRANSFORM: ModelTransform = {
  positionMm: [110, 110, 0],
  rotationDeg: [0, 0, 0],
  scale: [1, 1, 1],
};

const INITIAL_CUSTOM_BOX: CustomObjectItem = {
  ...createDefaultCustomObject('box', 1, 'solid'),
  id: 'obj-initial-1',
  name: 'Box 1',
  positionMm: [0, 0, 0],
};

function cloneObjectsList(list: CustomObjectItem[]): CustomObjectItem[] {
  return list.map((o) => ({
    ...o,
    positionMm: [...o.positionMm],
    rotationDeg: [...o.rotationDeg],
    scale: [...o.scale],
  }));
}

export const useLabStore = create<LabStoreState>((set, get) => ({
  activeLab: 'sandbox',
  currentLabStep: 1,
  completedObjectives: {},
  leftDrawerOpen: true,
  rightDrawerOpen: false,
  chatDrawerOpen: false,
  storageModalOpen: false,
  crossOriginIsolated: typeof globalThis !== 'undefined' && Boolean(globalThis.crossOriginIsolated),
  rendererBackend: 'initializing',
  fps: 60,

  model: null,
  transform: { ...DEFAULT_TRANSFORM },
  transformMode: 'translate',

  printerProcess: 'fdm',
  slsConfig: { ...DEFAULT_SLS_CONFIG },
  slaConfig: { ...DEFAULT_SLA_CONFIG },
  slsPowderCleared: false,
  slaIpaWashed: false,
  slaUvCured: false,

  slicer: { ...DEFAULT_SLICER_PARAMS },
  machine: { ...DEFAULT_MACHINE_CONFIG, bedCornerOffsets: { ...DEFAULT_MACHINE_CONFIG.bedCornerOffsets } },
  cameraPreset: 'isometric',
  crossSectionHeightMm: 45,
  visibility: {
    perimeters: true,
    infill: true,
    supports: true,
    overhangs: false,
  },
  viewportLayout: 'max-model',
  pipCollapsed: false,
  activeMainView: 'studio',
  modelSourceMode: 'default',
  creatorShape: {
    kind: 'cube',
    widthMm: 28,
    depthMm: 28,
    heightMm: 22,
    wallThicknessMm: 3,
  },
  customObjects: [INITIAL_CUSTOM_BOX],
  selectedObjectId: INITIAL_CUSTOM_BOX.id,
  creatorHistoryPast: [],
  creatorHistoryFuture: [],
  creatorAssemblyVersion: 1,
  creatorRotateSnap15: false,
  creatorGridSnapMm: 0,
  creatorUniformScale: true,
  previewLayer: 999,
  tutorialOpen:
    typeof window !== 'undefined' && window.localStorage?.getItem('vlab_tutorial_completed') !== 'true',
  tutorialStep: 0,
  paperTestSuccessAt: null,
  filamentLoaded: true,
  meltSeverity: 0,
  maxMeltSeverityRecorded: 0,
  partTempC: 24,
  heatBuildupSeverity: 0,
  maxHeatBuildupRecorded: 0,
  endAnalysisFloating: false,
  gcodeTransmittedAt: null,
  sentSliceSignature: '',
  ghostReferenceEnabled: false,
  overhangInspecting: false,

  isCustomGcode: false,
  customGcodeName: null,
  customGcodeDialect: null,
  customGcodeBoundsMm: null,
  customGcodeOutOfBounds: false,

  slicingStatus: 'idle',
  slicingProgress: 0,
  slicingStageLabel: null,
  autoScaleNotice: null,
  slicingError: null,
  slicedGcode: '',

  lifecycleState: SimLifecycleState.IDLE,
  playing: false,
  speedMultiplier: 10,
  currentLayer: 0,
  totalLayers: 0,
  estimatedDurationSec: 0,
  estimatedFilamentMm: 0,
  estimatedFilamentGrams: 0,
  nozzlePoseMm: [110, 110, 15],
  nozzleTempActual: 24,
  nozzleTempTarget: 0,
  bedTempActual: 24,
  bedTempTarget: 0,
  fanRpm: 0,
  volumetricFlowMm3S: 0,
  activeFaults: [],
  bedMeshReady: false,
  homedAtLeastOnce: false,
  postPrintStage: 'none',
  hasPrintableSupports: false,
  supportAnalysis: {
    needsSupports: false,
    overhangTriangleCount: 0,
    maxOverhangDeg: 0,
    islandCount: 0,
  },
  supportWarningFlash: false,
  allowUnsupportedDemo: false,
  themeMode:
    typeof window !== 'undefined' && window.localStorage?.getItem('lab-theme-mode') === 'dark'
      ? 'dark'
      : 'light',

  diagnostics: [],
  inferenceTier: 'extractive',
  chatMessages: [
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Virtual Lab Assistant online (Extractive Hybrid RAG ready). Ask about bed leveling, Z-offset, polymer temperatures, retraction, organic tree supports, or active faults.',
      timestamp: Date.now(),
      guardrailStatus: 'allowed',
      tierUsed: 'extractive',
    },
  ],
  aiReady: false,
  aiGenerating: false,
  aiStatusText: 'Initializing local KB index...',

  viewportActions: null,

  setViewportActions: (actions) => set({ viewportActions: actions }),
  toggleThemeMode: () =>
    set((state) => {
      const next = state.themeMode === 'light' ? 'dark' : 'light';
      if (typeof window !== 'undefined') {
        window.localStorage?.setItem('lab-theme-mode', next);
      }
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.theme = next;
        document.documentElement.classList.toggle('dark', next === 'dark');
        document.documentElement.classList.toggle('light', next === 'light');
      }
      return { themeMode: next };
    }),
  setViewportLayout: (viewportLayout) =>
    set({
      viewportLayout,
      pipCollapsed: false,
      activeMainView: 'studio',
      endAnalysisFloating: false,
    }),
  setPipCollapsed: (pipCollapsed) => set({ pipCollapsed }),
  setActiveMainView: (activeMainView) =>
    set((state) => ({
      activeMainView,
      endAnalysisFloating: activeMainView === 'finish' ? state.endAnalysisFloating : false,
      ...(activeMainView === 'finish' &&
      typeof window !== 'undefined' &&
      window.innerWidth < 1024
        ? { rightDrawerOpen: false, chatDrawerOpen: false }
        : {}),
    })),
  setEndAnalysisFloating: (endAnalysisFloating) => set({ endAnalysisFloating }),
  dismissEndAnalysis: () => set({ activeMainView: 'studio', endAnalysisFloating: false }),
  setModelSourceMode: (modelSourceMode) =>
    set({ modelSourceMode, activeMainView: 'studio', endAnalysisFloating: false }),
  setCreatorShape: (patch) =>
    set((state) => {
      const nextLegacy = { ...state.creatorShape, ...patch };
      const targetId = state.selectedObjectId ?? state.customObjects[0]?.id;
      const mappedKind: CustomShapeKind | undefined = patch.kind
        ? patch.kind === 'cube'
          ? 'box'
          : patch.kind === 'bracket'
            ? 'arch'
            : patch.kind
        : undefined;
      if (!targetId) return { creatorShape: nextLegacy };
      const past = [...state.creatorHistoryPast, cloneObjectsList(state.customObjects)].slice(-30);
      return {
        creatorShape: nextLegacy,
        creatorHistoryPast: past,
        creatorHistoryFuture: [],
        creatorAssemblyVersion: state.creatorAssemblyVersion + 1,
        customObjects: state.customObjects.map((o) =>
          o.id === targetId
            ? {
                ...o,
                ...(mappedKind ? { kind: mappedKind } : {}),
                ...(patch.widthMm !== undefined ? { widthMm: patch.widthMm } : {}),
                ...(patch.depthMm !== undefined ? { depthMm: patch.depthMm } : {}),
                ...(patch.heightMm !== undefined ? { heightMm: patch.heightMm } : {}),
                ...(patch.wallThicknessMm !== undefined ? { wallThicknessMm: patch.wallThicknessMm } : {}),
              }
            : o,
        ),
      };
    }),
  addCustomObject: (kind, role = 'solid') =>
    set((state) => {
      const past = [...state.creatorHistoryPast, cloneObjectsList(state.customObjects)].slice(-30);
      const nextObj = createDefaultCustomObject(kind, state.customObjects.length + 1, role);
      return {
        creatorHistoryPast: past,
        creatorHistoryFuture: [],
        creatorAssemblyVersion: state.creatorAssemblyVersion + 1,
        customObjects: [...state.customObjects, nextObj],
        selectedObjectId: nextObj.id,
      };
    }),
  updateCustomObject: (id, patch, recordHistory = false) =>
    set((state) => {
      const past = recordHistory
        ? [...state.creatorHistoryPast, cloneObjectsList(state.customObjects)].slice(-30)
        : state.creatorHistoryPast;
      return {
        creatorHistoryPast: past,
        creatorHistoryFuture: recordHistory ? [] : state.creatorHistoryFuture,
        creatorAssemblyVersion: state.creatorAssemblyVersion + 1,
        customObjects: state.customObjects.map((o) => {
          if (o.id !== id) return o;
          if (o.locked && patch.locked === undefined && patch.visible === undefined) return o;
          return { ...o, ...patch };
        }),
      };
    }),
  selectCustomObject: (selectedObjectId) => set({ selectedObjectId }),
  duplicateCustomObject: (id) =>
    set((state) => {
      const src = state.customObjects.find((o) => o.id === id);
      if (!src) return state;
      const past = [...state.creatorHistoryPast, cloneObjectsList(state.customObjects)].slice(-30);
      const copy: CustomObjectItem = {
        ...src,
        id: `obj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${src.name} Copy`,
        locked: false,
        positionMm: [src.positionMm[0] + 12, src.positionMm[1] + 6, src.positionMm[2]],
        rotationDeg: [...src.rotationDeg],
        scale: [...src.scale],
      };
      return {
        creatorHistoryPast: past,
        creatorHistoryFuture: [],
        creatorAssemblyVersion: state.creatorAssemblyVersion + 1,
        customObjects: [...state.customObjects, copy],
        selectedObjectId: copy.id,
      };
    }),
  deleteCustomObject: (id) =>
    set((state) => {
      const remaining = state.customObjects.filter((o) => o.id !== id);
      const past = [...state.creatorHistoryPast, cloneObjectsList(state.customObjects)].slice(-30);
      const fallback = remaining.length > 0 ? remaining : [createDefaultCustomObject('box', 1, 'solid')];
      return {
        creatorHistoryPast: past,
        creatorHistoryFuture: [],
        creatorAssemblyVersion: state.creatorAssemblyVersion + 1,
        customObjects: fallback,
        selectedObjectId:
          state.selectedObjectId === id ? (fallback[0]?.id ?? null) : state.selectedObjectId,
      };
    }),
  dropCustomObjectToBed: (id) =>
    set((state) => {
      const past = [...state.creatorHistoryPast, cloneObjectsList(state.customObjects)].slice(-30);
      return {
        creatorHistoryPast: past,
        creatorHistoryFuture: [],
        creatorAssemblyVersion: state.creatorAssemblyVersion + 1,
        customObjects: state.customObjects.map((o) =>
          o.id === id && !o.locked
            ? { ...o, positionMm: [o.positionMm[0], o.positionMm[1], 0] }
            : o,
        ),
      };
    }),
  centerCustomObjectOnBed: (id) =>
    set((state) => {
      const past = [...state.creatorHistoryPast, cloneObjectsList(state.customObjects)].slice(-30);
      return {
        creatorHistoryPast: past,
        creatorHistoryFuture: [],
        creatorAssemblyVersion: state.creatorAssemblyVersion + 1,
        customObjects: state.customObjects.map((o) =>
          o.id === id && !o.locked
            ? { ...o, positionMm: [0, 0, o.positionMm[2]] }
            : o,
        ),
      };
    }),
  mirrorCustomObject: (id, axis) =>
    set((state) => {
      const past = [...state.creatorHistoryPast, cloneObjectsList(state.customObjects)].slice(-30);
      return {
        creatorHistoryPast: past,
        creatorHistoryFuture: [],
        creatorAssemblyVersion: state.creatorAssemblyVersion + 1,
        customObjects: state.customObjects.map((o) => {
          if (o.id !== id || o.locked) return o;
          const pos: [number, number, number] = [...o.positionMm];
          const rot: [number, number, number] = [...o.rotationDeg];
          if (axis === 'x') {
            pos[0] = -pos[0];
            rot[2] = -rot[2];
          } else if (axis === 'y') {
            pos[1] = -pos[1];
            rot[0] = -rot[0];
          } else {
            rot[1] = (rot[1] + 180) % 360;
          }
          return { ...o, positionMm: pos, rotationDeg: rot };
        }),
      };
    }),
  alignCustomObject: (id, mode) =>
    set((state) => {
      const past = [...state.creatorHistoryPast, cloneObjectsList(state.customObjects)].slice(-30);
      return {
        creatorHistoryPast: past,
        creatorHistoryFuture: [],
        creatorAssemblyVersion: state.creatorAssemblyVersion + 1,
        customObjects: state.customObjects.map((o) => {
          if (o.id !== id || o.locked) return o;
          const pos: [number, number, number] = [...o.positionMm];
          if (mode === 'center-x') pos[0] = 0;
          else if (mode === 'center-y') pos[1] = 0;
          else pos[2] = 0;
          return { ...o, positionMm: pos };
        }),
      };
    }),
  undoCreator: () =>
    set((state) => {
      if (state.creatorHistoryPast.length === 0) return state;
      const prev = state.creatorHistoryPast[state.creatorHistoryPast.length - 1]!;
      const past = state.creatorHistoryPast.slice(0, -1);
      const future = [cloneObjectsList(state.customObjects), ...state.creatorHistoryFuture].slice(0, 30);
      return {
        customObjects: prev,
        creatorHistoryPast: past,
        creatorHistoryFuture: future,
        creatorAssemblyVersion: state.creatorAssemblyVersion + 1,
        selectedObjectId: prev.some((o) => o.id === state.selectedObjectId)
          ? state.selectedObjectId
          : (prev[0]?.id ?? null),
      };
    }),
  redoCreator: () =>
    set((state) => {
      if (state.creatorHistoryFuture.length === 0) return state;
      const next = state.creatorHistoryFuture[0]!;
      const future = state.creatorHistoryFuture.slice(1);
      const past = [...state.creatorHistoryPast, cloneObjectsList(state.customObjects)].slice(-30);
      return {
        customObjects: next,
        creatorHistoryPast: past,
        creatorHistoryFuture: future,
        creatorAssemblyVersion: state.creatorAssemblyVersion + 1,
        selectedObjectId: next.some((o) => o.id === state.selectedObjectId)
          ? state.selectedObjectId
          : (next[0]?.id ?? null),
      };
    }),
  bakeCustomBoolean: async (op) => {
    const st = get();
    const baked = await applyBooleanBakeAsync(st.customObjects, st.selectedObjectId, op);
    if (!baked) return false;
    set((state) => {
      const past = [...state.creatorHistoryPast, cloneObjectsList(state.customObjects)].slice(-30);
      const hiddenInputs = state.customObjects.map((o) => (o.visible ? { ...o, visible: false } : o));
      return {
        creatorHistoryPast: past,
        creatorHistoryFuture: [],
        creatorAssemblyVersion: state.creatorAssemblyVersion + 1,
        customObjects: [...hiddenInputs, baked],
        selectedObjectId: baked.id,
      };
    });
    return true;
  },
  setCreatorSnap: (patch) => set(patch),
  setPreviewLayer: (previewLayer) => set({ previewLayer }),
  startTutorial: () =>
    set({
      tutorialOpen: true,
      tutorialStep: 0,
      activeMainView: 'studio',
      endAnalysisFloating: false,
      viewportLayout: 'max-model',
      pipCollapsed: false,
      supportWarningFlash: false,
    }),
  setTutorialStep: (tutorialStep) => set({ tutorialStep }),
  closeTutorial: (markCompleted = true) => {
    if (markCompleted && typeof window !== 'undefined') {
      window.localStorage?.setItem('vlab_tutorial_completed', 'true');
    }
    set({ tutorialOpen: false });
  },
  triggerPaperTestSuccess: () => set({ paperTestSuccessAt: Date.now() }),
  setFilamentLoaded: (filamentLoaded) => set({ filamentLoaded }),
  markGcodeTransmitted: () =>
    set((state) => ({
      gcodeTransmittedAt: Date.now(),
      sentSliceSignature: getLiveSliceSignature(state),
    })),

  setActiveLab: (lab) => {
    const def = LAB_DEFINITIONS[lab];
    const baseSlicer: SlicerParams = { ...DEFAULT_SLICER_PARAMS };
    const baseMachine: MachineConfig = {
      ...DEFAULT_MACHINE_CONFIG,
      bedCornerOffsets: { ...DEFAULT_MACHINE_CONFIG.bedCornerOffsets },
    };

    if (lab === 'lab-1-bed-leveling') {
      baseMachine.zOffsetMm = 0.28;
      baseMachine.autoBedLevelingEnabled = false;
      baseMachine.manualLevelingCompleted = false;
      baseMachine.bedCornerOffsets = {
        frontLeftMm: -0.25,
        frontRightMm: 0.3,
        backLeftMm: 0.15,
        backRightMm: -0.2,
      };
    } else if (lab === 'lab-2-thermal-warping') {
      baseSlicer.polymer = 'ABS';
      baseSlicer.nozzleTempC = 245;
      baseSlicer.bedTempC = 50; // intentionally low to show warping risk until student tunes it
      baseSlicer.fanPercent = 100;
    } else if (lab === 'lab-3-retraction-stringing') {
      baseSlicer.polymer = 'PLA';
      baseSlicer.nozzleTempC = 225;
      baseSlicer.retractionDistanceMm = 0.6;
      baseSlicer.retractionSpeedMmS = 20;
    } else if (lab === 'lab-4-overhang-trees') {
      baseSlicer.supportsEnabled = false;
      baseSlicer.overhangThresholdDeg = 45;
    } else if (lab === 'lab-5-infill-efficiency') {
      baseSlicer.infillPattern = 'grid';
      baseSlicer.infillDensityPercent = 50;
    } else if (lab === 'lab-6-fault-diagnosis') {
      baseSlicer.polymer = 'PETG';
      baseSlicer.nozzleTempC = 250;
      baseSlicer.bedTempC = 45;
      baseSlicer.retractionDistanceMm = 0.5;
      baseSlicer.supportsEnabled = false;
      baseMachine.zOffsetMm = 0.26;
    }

    const actions = get().viewportActions;
    actions?.resetScene();

    set({
      activeLab: lab,
      currentLabStep: 1,
      completedObjectives: {},
      slicer: baseSlicer,
      machine: baseMachine,
      diagnostics: [],
      activeFaults: [],
      playing: false,
      lifecycleState: SimLifecycleState.IDLE,
      currentLayer: 0,
      totalLayers: 0,
      slicingStatus: 'idle',
      slicingProgress: 0,
      slicedGcode: '',
      isCustomGcode: false,
      customGcodeName: null,
      customGcodeDialect: null,
      customGcodeBoundsMm: null,
      customGcodeOutOfBounds: false,
      postPrintStage: 'none',
      hasPrintableSupports: false,
      slsPowderCleared: false,
      slaIpaWashed: false,
      slaUvCured: false,
      activeMainView: 'studio',
      endAnalysisFloating: false,
      viewportLayout: 'max-model',
      pipCollapsed: false,
      supportWarningFlash: false,
      maxMeltSeverityRecorded: 0,
      meltSeverity: 0,
      heatBuildupSeverity: 0,
      maxHeatBuildupRecorded: 0,
      partTempC: 24,
    });

    const sample = SAMPLE_MODELS.find((m) => m.id === def.defaultSampleId);
    if (sample && actions) {
      void actions.loadSampleModel(sample.url, sample.name);
    }
  },

  setLeftDrawerOpen: (leftDrawerOpen) =>
    set((state) => {
      const compact = typeof window !== 'undefined' && window.innerWidth < 1024;
      if (compact && leftDrawerOpen) {
        return {
          leftDrawerOpen: true,
          rightDrawerOpen: false,
          chatDrawerOpen: false,
          activeMainView: 'studio' as const,
          endAnalysisFloating: false,
        };
      }
      return { leftDrawerOpen };
    }),
  setRightDrawerOpen: (rightDrawerOpen) =>
    set((state) => {
      const compact = typeof window !== 'undefined' && window.innerWidth < 1024;
      return {
        rightDrawerOpen,
        chatDrawerOpen: rightDrawerOpen ? false : state.chatDrawerOpen,
        ...(compact && rightDrawerOpen ? { leftDrawerOpen: false } : {}),
        ...(rightDrawerOpen ? { activeMainView: 'studio' as const, endAnalysisFloating: false } : {}),
      };
    }),
  setChatDrawerOpen: (chatDrawerOpen) =>
    set((state) => {
      const compact = typeof window !== 'undefined' && window.innerWidth < 1024;
      return {
        chatDrawerOpen,
        rightDrawerOpen: chatDrawerOpen ? false : state.rightDrawerOpen,
        ...(compact && chatDrawerOpen ? { leftDrawerOpen: false } : {}),
        ...(chatDrawerOpen ? { activeMainView: 'studio' as const, endAnalysisFloating: false } : {}),
      };
    }),
  setStorageModalOpen: (storageModalOpen) => set({ storageModalOpen }),
  setRendererInfo: (rendererBackend, fps) => set({ rendererBackend, fps }),
  setCameraPreset: (cameraPreset) => set({ cameraPreset }),
  setCrossSectionHeightMm: (crossSectionHeightMm) => set({ crossSectionHeightMm }),
  setVisibilityFilter: (key, value) =>
    set((state) => ({ visibility: { ...state.visibility, [key]: value } })),
  setGhostReferenceEnabled: (ghostReferenceEnabled) => set({ ghostReferenceEnabled }),
  setOverhangInspecting: (overhangInspecting) => set({ overhangInspecting }),
  setFilamentFinish: (filamentFinish) =>
    set((state) => ({ slicer: { ...state.slicer, filamentFinish } })),
  setCustomGcodeMeta: (patch) =>
    set((state) => ({
      activeMainView: 'studio',
      endAnalysisFloating: false,
      viewportLayout: 'max-model',
      pipCollapsed: false,
      supportWarningFlash: false,
      isCustomGcode: patch.isCustomGcode,
      customGcodeName: patch.customGcodeName !== undefined ? patch.customGcodeName : state.customGcodeName,
      customGcodeDialect:
        patch.customGcodeDialect !== undefined ? patch.customGcodeDialect : state.customGcodeDialect,
      customGcodeBoundsMm:
        patch.customGcodeBoundsMm !== undefined ? patch.customGcodeBoundsMm : state.customGcodeBoundsMm,
      customGcodeOutOfBounds:
        patch.customGcodeOutOfBounds !== undefined
          ? patch.customGcodeOutOfBounds
          : state.customGcodeOutOfBounds,
    })),
  setTransformMode: (transformMode) => set({ transformMode }),
  setTransform: (transform) => set({ transform }),
  setLoadedModel: (model) => set({ model }),

  setSlicerParam: (key, value) =>
    set((state) => ({ slicer: { ...state.slicer, [key]: value } })),

  setPolymer: (polymer) => {
    const profile = POLYMER_PROFILES[polymer];
    set((state) => ({
      slicer: {
        ...state.slicer,
        polymer,
        nozzleTempC: profile.recommendedNozzleTemp,
        bedTempC: profile.recommendedBedTemp,
        fanPercent: profile.recommendedFanPercent,
        retractionDistanceMm: profile.recommendedRetractionMm,
        retractionSpeedMmS: profile.recommendedRetractionSpeedMmS,
      },
    }));
  },

  setPrinterProcess: (printerProcess) => {
    set((state) => {
      if (state.printerProcess === printerProcess) return state;
      const defaultLayerH =
        printerProcess === 'fdm' ? 0.2 : printerProcess === 'sls' ? 0.1 : 0.05;
      return {
        printerProcess,
        viewportLayout: 'max-model',
        pipCollapsed: false,
        playing: false,
        lifecycleState: SimLifecycleState.IDLE,
        currentLayer: 0,
        postPrintStage: 'none',
        activeMainView: 'studio',
        endAnalysisFloating: false,
        slsPowderCleared: false,
        slaIpaWashed: false,
        slaUvCured: false,
        activeFaults: [],
        diagnostics: [],
        sentSliceSignature: '',
        slicer: {
          ...state.slicer,
          layerHeightMm: defaultLayerH,
        },
      };
    });
  },

  setSlsMaterial: (material) => {
    const prof = SLS_MATERIALS[material];
    set((state) => ({
      slsConfig: {
        ...state.slsConfig,
        material,
        laserPowerW: prof.recommendedLaserPowerW,
        bedPreheatC: prof.recommendedBedPreheatC,
        chamberTempTargetC: prof.recommendedChamberTempC,
        recoaterSpeedMmS: prof.recommendedRecoaterSpeedMmS,
        scanSpeedMmS: prof.recommendedScanSpeedMmS,
      },
    }));
  },

  setSlsConfig: (patch) =>
    set((state) => ({ slsConfig: { ...state.slsConfig, ...patch } })),

  setSlaMaterial: (material) => {
    const prof = SLA_MATERIALS[material];
    set((state) => ({
      slaConfig: {
        ...state.slaConfig,
        material,
        exposureTimeS: prof.recommendedExposureS,
        bottomExposureS: prof.recommendedBottomExposureS,
        liftHeightMm: prof.recommendedLiftHeightMm,
        liftSpeedMmS: prof.recommendedLiftSpeedMmS,
        vatTempTargetC: prof.recommendedVatTempC,
      },
    }));
  },

  setSlaConfig: (patch) =>
    set((state) => ({ slaConfig: { ...state.slaConfig, ...patch } })),

  setPostProcessFlag: (key, value) => set({ [key]: value }),

  setInfillPattern: (infillPattern) =>
    set((state) => ({ slicer: { ...state.slicer, infillPattern } })),

  setMachineConfig: (patch) =>
    set((state) => ({ machine: { ...state.machine, ...patch } })),

  setBedCornerOffset: (corner, value) =>
    set((state) => ({
      machine: {
        ...state.machine,
        bedCornerOffsets: { ...state.machine.bedCornerOffsets, [corner]: value },
      },
    })),

  stepZOffset: (deltaMm) =>
    set((state) => ({
      machine: {
        ...state.machine,
        zOffsetMm: Math.round((state.machine.zOffsetMm + deltaMm) * 100) / 100,
      },
    })),

  setManualNozzlePose: (nozzlePoseMm) => {
    transientTelemetry.nozzlePoseMm = [...nozzlePoseMm];
    set({ nozzlePoseMm });
  },

  pushDiagnostic: (event) =>
    set((state) => {
      if (state.diagnostics.some((d) => d.id === event.id)) return state;
      return { diagnostics: [event, ...state.diagnostics].slice(0, 60) };
    }),

  clearDiagnostics: () => set({ diagnostics: [] }),

  syncTelemetryHud: (snap) =>
    set((state) => {
      const m = Number.isFinite(transientTelemetry.meltSeverity) ? transientTelemetry.meltSeverity : 0;
      const hb = Number.isFinite(transientTelemetry.heatBuildupSeverity)
        ? transientTelemetry.heatBuildupSeverity
        : 0;
      const pt = Number.isFinite(transientTelemetry.partTempC) ? transientTelemetry.partTempC : 24;
      return {
        ...snap,
        nozzleTempActual: Number.isFinite(snap.nozzleTempActual) ? snap.nozzleTempActual : 24,
        bedTempActual: Number.isFinite(snap.bedTempActual) ? snap.bedTempActual : 24,
        fanRpm: Number.isFinite(snap.fanRpm) ? snap.fanRpm : 0,
        volumetricFlowMm3S: Number.isFinite(snap.volumetricFlowMm3S) ? snap.volumetricFlowMm3S : 0,
        partTempC: pt,
        meltSeverity: m,
        maxMeltSeverityRecorded: Math.max(state.maxMeltSeverityRecorded, m),
        heatBuildupSeverity: hb,
        maxHeatBuildupRecorded: Math.max(state.maxHeatBuildupRecorded, hb),
      };
    }),

  setSlicingState: (patch) => set(patch),

  setPlaybackState: (patch) => set(patch),
  setPostPrintStage: (postPrintStage, hasSupports) =>
    set((state) => ({
      postPrintStage,
      hasPrintableSupports: hasSupports !== undefined ? hasSupports : state.hasPrintableSupports,
    })),

  setSupportAnalysis: (supportAnalysis) => set({ supportAnalysis }),
  setAllowUnsupportedDemo: (allowUnsupportedDemo) => set({ allowUnsupportedDemo }),
  triggerSupportWarningFlash: () => {
    set({ supportWarningFlash: true });
    if (typeof window !== 'undefined') {
      window.setTimeout(() => set({ supportWarningFlash: false }), 1400);
    }
  },

  markObjectiveComplete: (key) =>
    set((state) => {
      if (state.completedObjectives[key]) return state;
      return {
        completedObjectives: { ...state.completedObjectives, [key]: true },
        currentLabStep: state.currentLabStep + 1,
      };
    }),

  setHomedAtLeastOnce: (homedAtLeastOnce) => set({ homedAtLeastOnce }),
  setInferenceTier: (inferenceTier) => set({ inferenceTier }),
  addChatMessage: (msg) =>
    set((state) => ({ chatMessages: [...state.chatMessages, msg] })),
  setAiState: (patch) => set(patch),

  resetSession: () => {
    transientTelemetry.lifecycleState = SimLifecycleState.IDLE;
    transientTelemetry.nozzlePoseMm = [110, 110, 15];
    transientTelemetry.nozzleTempActual = 24;
    transientTelemetry.bedTempActual = 24;
    transientTelemetry.partTempC = 24;
    transientTelemetry.heatBuildupSeverity = 0;
    transientTelemetry.meltSeverity = 0;
    transientTelemetry.activeFaultMask = 0;
    set({
      transform: { ...DEFAULT_TRANSFORM },
      slicer: { ...DEFAULT_SLICER_PARAMS },
      machine: {
        ...DEFAULT_MACHINE_CONFIG,
        bedCornerOffsets: { ...DEFAULT_MACHINE_CONFIG.bedCornerOffsets },
      },
      slicingStatus: 'idle',
      slicingProgress: 0,
      slicingStageLabel: null,
      autoScaleNotice: null,
      slicingError: null,
      slicedGcode: '',
      sentSliceSignature: '',
      lifecycleState: SimLifecycleState.IDLE,
      playing: false,
      currentLayer: 0,
      totalLayers: 0,
      nozzlePoseMm: [110, 110, 15],
      nozzleTempActual: 24,
      nozzleTempTarget: 0,
      bedTempActual: 24,
      bedTempTarget: 0,
      partTempC: 24,
      fanRpm: 0,
      volumetricFlowMm3S: 0,
      activeFaults: [],
      diagnostics: [],
      bedMeshReady: false,
      homedAtLeastOnce: false,
      completedObjectives: {},
      ghostReferenceEnabled: false,
      overhangInspecting: false,
      isCustomGcode: false,
      customGcodeName: null,
      customGcodeDialect: null,
      customGcodeBoundsMm: null,
      customGcodeOutOfBounds: false,
      postPrintStage: 'none',
      hasPrintableSupports: false,
      slsPowderCleared: false,
      slaIpaWashed: false,
      slaUvCured: false,
      activeMainView: 'studio',
      endAnalysisFloating: false,
      viewportLayout: 'max-model',
      pipCollapsed: false,
      supportWarningFlash: false,
      maxMeltSeverityRecorded: 0,
      meltSeverity: 0,
      heatBuildupSeverity: 0,
      maxHeatBuildupRecorded: 0,
      customObjects: [INITIAL_CUSTOM_BOX],
      selectedObjectId: INITIAL_CUSTOM_BOX.id,
      creatorHistoryPast: [],
      creatorHistoryFuture: [],
      creatorAssemblyVersion: 1,
    });
    void buildParametricShapeStl;
    get().viewportActions?.resetScene();
  },
}));

export function computeRealLifeAnalytics(state: LabStoreState): PrintAnalytics {
  return computeRealLifeEngineeringAnalysis(state);
}

export function buildSanitizedTelemetrySnapshot(state: LabStoreState): SanitizedLabTelemetry {
  const bedLevelingDone =
    state.machine.manualLevelingCompleted ||
    (state.machine.autoBedLevelingEnabled && state.bedMeshReady);
  return {
    labId: state.activeLab,
    currentLabStep: state.currentLabStep,
    lifecycleState: String(state.lifecycleState),
    polymer: state.slicer.polymer,
    nozzleTempActual: Math.round(state.nozzleTempActual * 10) / 10,
    nozzleTempTarget: state.slicer.nozzleTempC,
    bedTempActual: Math.round(state.bedTempActual * 10) / 10,
    bedTempTarget: state.slicer.bedTempC,
    fanPercent: state.slicer.fanPercent,
    zOffsetMm: state.machine.zOffsetMm,
    bedLevelingDone,
    autoBedLevelingEnabled: state.machine.autoBedLevelingEnabled,
    supportsEnabled: state.slicer.supportsEnabled,
    overhangThresholdDeg: state.slicer.overhangThresholdDeg,
    overhangRatio: Math.round((state.model?.overhangRatio ?? 0) * 1000) / 1000,
    infillPattern: state.slicer.infillPattern,
    infillDensityPercent: state.slicer.infillDensityPercent,
    retractionDistanceMm: state.slicer.retractionDistanceMm,
    retractionSpeedMmS: state.slicer.retractionSpeedMmS,
    printSpeedMmS: state.slicer.printSpeedMmS,
    currentLayer: state.currentLayer,
    totalLayers: state.totalLayers,
    volumetricFlowMm3S: Math.round(state.volumetricFlowMm3S * 100) / 100,
    activeFaults: [...state.activeFaults],
  };
}
