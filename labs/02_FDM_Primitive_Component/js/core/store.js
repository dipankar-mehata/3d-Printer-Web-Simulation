import {
  DEFAULT_MACHINE_CONFIG,
  DEFAULT_SLA_CONFIG,
  DEFAULT_SLICER_PARAMS,
  DEFAULT_SLS_CONFIG,
  LIFECYCLE,
  POLYMER_PROFILES,
} from './constants.js';

export const simFrameRef = {
  lifecycleState: LIFECYCLE.IDLE,
  processStage: 0,
  processActiveFlag: 0,
  currentLayer: 0,
  totalLayers: 0,
  currentSegmentIdx: 0,
  simTimeSec: 0,
  nozzlePoseMm: [0, 0, 12],
  nozzleTempActual: 24,
  nozzleTempTarget: 205,
  bedTempActual: 24,
  bedTempTarget: 60,
  partTempC: 24,
  fanPercent: 100,
  fanRpm: 0,
  ePosMm: 0,
  endstopFlags: 0,
  recoaterXMm: -136,
  recoaterAngle: 0,
  activeMaskLayer: -1,
  uvActive: false,
  warpSeverity: 0,
  sagSeverity: 0,
  meltSeverity: 0,
  heatBuildupSeverity: 0,
  maxMeltSeverityRecorded: 0,
  maxHeatBuildupRecorded: 0,
  volumetricFlowMm3S: 0,
  activeFaultMask: 0,
  activeFaults: [],
  bedMeshReady: false,
  activeBeadFeature: 0,
  scrubEpoch: 0,
  telemetryHistory: {
    t: [],
    nozzle: [],
    bed: [],
    flow: [],
  },
};

export function createStore(initialState) {
  let state = initialState;
  const globalListeners = new Set();
  const keyListeners = new Map();

  const notifyKey = (key) => {
    const set = keyListeners.get(key);
    if (set) {
      for (const fn of set) fn(state[key], state);
    }
  };

  return {
    getState() {
      return state;
    },
    setState(patch) {
      const nextPatch = typeof patch === 'function' ? patch(state) : patch;
      if (!nextPatch) return;
      const changedKeys = [];
      for (const k of Object.keys(nextPatch)) {
        if (!Object.is(state[k], nextPatch[k])) {
          changedKeys.push(k);
        }
      }
      if (changedKeys.length === 0) return;
      state = { ...state, ...nextPatch };
      for (const k of changedKeys) notifyKey(k);
      for (const fn of globalListeners) fn(state, changedKeys);
    },
    subscribe(fn) {
      globalListeners.add(fn);
      return () => globalListeners.delete(fn);
    },
    subscribeKey(key, fn) {
      let set = keyListeners.get(key);
      if (!set) {
        set = new Set();
        keyListeners.set(key, set);
      }
      set.add(fn);
      return () => set.delete(fn);
    },
  };
}

export function createUndoStack(maxDepth = 30) {
  const past = [];
  const future = [];
  return {
    push(snapshot) {
      past.push(structuredClone(snapshot));
      if (past.length > maxDepth) past.shift();
      future.length = 0;
    },
    undo(current) {
      if (past.length === 0) return null;
      future.push(structuredClone(current));
      return past.pop();
    },
    redo(current) {
      if (future.length === 0) return null;
      past.push(structuredClone(current));
      return future.pop();
    },
    canUndo() {
      return past.length > 0;
    },
    canRedo() {
      return future.length > 0;
    },
    clear() {
      past.length = 0;
      future.length = 0;
    },
  };
}

export function createInitialAppState() {
  return {
    theme: 'light',
    printerProcess: 'fdm',
    viewportLayout: 'max-model',
    activeMainView: 'studio',
    modelSourceMode: 'default',
    selectedSampleId: 'calibration-cube',
    modelInfo: {
      name: 'Calibration Cube (20 mm)',
      triangleCount: 0,
      vertexCount: 0,
      overhangRatio: 0,
      boundsMm: [100, 100, 0, 120, 120, 20],
      inBounds: true,
      outReason: '',
    },
    transform: {
      positionMm: [110, 110, 0],
      rotationDeg: [0, 0, 0],
      scale: [1, 1, 1],
    },
    transformMode: 'translate',
    slicer: { ...DEFAULT_SLICER_PARAMS },
    machine: structuredClone(DEFAULT_MACHINE_CONFIG),
    slsConfig: { ...DEFAULT_SLS_CONFIG },
    slaConfig: { ...DEFAULT_SLA_CONFIG },
    allowUnsupportedDemo: false,
    supportGateBlocked: false,
    slicingStatus: 'idle',
    slicingProgress: 0,
    slicingError: null,
    compiledPlan: null,
    compiledPlanRev: 0,
    sentPlanRev: -1,
    totalLayers: 0,
    estimatedDurationSec: 0,
    estimatedFilamentMm: 0,
    estimatedFilamentGrams: 0,
    playing: false,
    speedMultiplier: 10,
    lifecycleState: LIFECYCLE.IDLE,
    currentLayer: 0,
    postPrintStage: 'none',
    hasPrintableSupports: false,
    supportsRemoved: false,
    slsPowderCleared: false,
    slaIpaWashed: false,
    slaUvCured: false,
    showEndAnalysis: false,
    endAnalysisFloating: false,
    rightDrawerOpen: false,
    rightDrawerTab: 'telemetry',
    customObjects: [],
    selectedCustomObjectId: null,
    creatorAssemblyVersion: 0,
    paperTestSuccessAt: 0,
    filamentLoaded: true,
    activeLabId: null,
    labLocked: false,
    labEmbed: false,
    labStepIndex: 0,
    tutorialOpen: false,
    tutorialStep: 0,
    autoScaleNotice: null,
    toastMessage: null,
  };
}

export function getSliceSignature(state) {
  const s = state.slicer;
  const m = state.modelInfo;
  const t = state.transform;
  return [
    state.printerProcess,
    state.modelSourceMode,
    state.selectedSampleId,
    state.creatorAssemblyVersion,
    m.name,
    m.triangleCount,
    t.positionMm.map((n) => n.toFixed(1)).join(','),
    t.rotationDeg.map((n) => n.toFixed(1)).join(','),
    t.scale.map((n) => n.toFixed(2)).join(','),
    s.polymer,
    s.layerHeightMm,
    s.wallCount,
    s.infillDensityPercent,
    s.infillPattern,
    s.infillAngleDeg,
    s.printSpeedMmS,
    s.supportsEnabled ? 1 : 0,
    s.supportStyle,
    s.supportDensityPercent,
    s.overhangThresholdDeg,
    s.supportZGapMm,
    s.supportInterfaceEnabled ? 1 : 0,
  ].join('|');
}

export function getActivePolymer(state) {
  return POLYMER_PROFILES[state.slicer.polymer] || POLYMER_PROFILES.PLA;
}
