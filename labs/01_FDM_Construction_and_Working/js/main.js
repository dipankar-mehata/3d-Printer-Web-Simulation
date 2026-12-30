import {
  DEFAULT_SLA_CONFIG,
  DEFAULT_SLS_CONFIG,
  LIFECYCLE,
  POLYMER_PROFILES,
  PRINTER_PROCESS_LABELS,
  SAMPLE_MODELS,
} from './core/constants.js';
import { debounce, qs } from './core/dom.js';
import { createInitialAppState, createStore, getSliceSignature, simFrameRef } from './core/store.js';
import { ModelStudioViewport } from './engine/viewport-model.js';
import { PrinterViewport } from './engine/viewport-printer.js';
import { createLayoutController } from './ui/layout-controller.js';
import { mountFinishUI } from './ui/panel-finish.js';
import { mountModelPanel } from './ui/panel-model.js';
import { mountPrinterDock } from './ui/panel-printer.js';
import { mountTelemetryPanel } from './ui/panel-telemetry.js';
import { initTheme, toggleTheme } from './ui/theme.js';
import { mountTutorial } from './ui/tutorial.js';

const LAB = window.LAB_CONFIG || null;
const initialProcess = LAB?.printer || 'fdm';

const store = createStore({
  ...createInitialAppState(),
  printerProcess: initialProcess,
  allowUnsupportedDemo: Boolean(LAB?.allowUnsupportedDemo),
  viewportLayout: LAB?.constructionMode ? 'max-printer' : 'max-model',
});

if (LAB?.title) {
  document.title = LAB.title;
  const bt = qs('#brand-title');
  if (bt) bt.textContent = LAB.title;
}
if (LAB?.printer) {
  const pw = qs('#process-select-wrap');
  if (pw) pw.classList.add('hidden');
}

const slicerWorker = new Worker('./js/workers/slicer.worker.js', { type: 'module' });
const simWorker = new Worker('./js/workers/sim.worker.js', { type: 'module' });

let activeJobId = 0;
let lastPositions = null;
let pendingDemoLaunch = false;

const modelViewport = new ModelStudioViewport(qs('#model-canvas-stage'), {
  onTransformUpdated: (report) => {
    store.setState({
      transform: { positionMm: report.positionMm, rotationDeg: report.rotationDeg, scale: report.scale },
      modelInfo: {
        ...store.getState().modelInfo,
        triangleCount: report.triangleCount,
        vertexCount: report.vertexCount,
        boundsMm: report.boundsMm,
        inBounds: report.inBounds,
        outReason: report.outReason,
      },
    });
    if (report.positions) {
      lastPositions = report.positions;
      scheduleSlice(report.positions, 120);
    }
  },
});

const printerViewport = new PrinterViewport(qs('#printer-canvas-stage'), store);
printerViewport.setProcess(initialProcess);
modelViewport.updateBoundaryBox(initialProcess);
qs('#printer-pane-title').textContent = PRINTER_PROCESS_LABELS[initialProcess];

const layoutCtrl = createLayoutController({
  store,
  stageEl: qs('#dual-stage'),
  modelPane: qs('#model-pane'),
  printerPane: qs('#printer-pane'),
  onLayoutChange: (layout) => {
    const body = qs('#model-pane-body');
    const toggleBtn = qs('#btn-toggle-model-controls');
    if (layout === 'max-printer') {
      body.classList.add('controls-collapsed');
      toggleBtn.textContent = 'Settings';
    } else if (layout === 'max-model') {
      body.classList.remove('controls-collapsed');
      toggleBtn.textContent = 'Hide';
    }
    if (LAB?.constructionMode) {
      qs('#model-pane').classList.add('is-minimized');
      qs('#printer-header-actions').classList.add('hidden');
    }
    modelViewport.setGizmoVisible(!LAB?.constructionMode && layout !== 'max-printer');
    printerViewport.setGizmoVisible(layout !== 'max-model' && store.getState().activeMainView !== 'finish');
    setTimeout(() => {
      modelViewport.handleResize();
      printerViewport.handleResize();
    }, 30);
  },
});

initTheme(store, null, (mode) => {
  modelViewport.setTheme(mode);
  printerViewport.setTheme(mode);
  qs('#btn-theme').textContent = mode === 'dark' ? 'Light' : 'Dark';
});

const dispatchSliceNow = (positions) => {
  if (!positions || positions.length < 9) return;
  lastPositions = positions;
  const st = store.getState();
  const jobId = ++activeJobId;
  const sig = getSliceSignature(st);
  const copy = new Float32Array(positions);
  store.setState({ slicingStatus: 'slicing', slicingProgress: 0.05, slicingError: null });
  slicerWorker.postMessage({ type: 'ABORT', jobId: jobId - 1 });
  slicerWorker.postMessage(
    { type: 'SLICE_START', jobId, signature: sig, processType: st.printerProcess, params: st.slicer, positions: copy },
    [copy.buffer],
  );
};

const debouncedSlice = debounce(dispatchSliceNow, 90);
const scheduleSlice = (positions, delayMs = 0) => {
  if (delayMs <= 0) dispatchSliceNow(positions);
  else debouncedSlice(positions);
};

slicerWorker.onmessage = (e) => {
  const msg = e.data;
  if (msg.jobId && msg.jobId !== activeJobId) return;
  if (msg.type === 'SLICE_PROGRESS') {
    store.setState({ slicingProgress: msg.progress });
    qs('#model-progress-wrap').classList.remove('hidden');
    qs('#model-progress-fill').style.width = `${Math.round(msg.progress * 100)}%`;
  } else if (msg.type === 'SLICE_DONE') {
    qs('#model-progress-wrap').classList.add('hidden');
    const st = store.getState();
    const p = msg.plan;
    const needsSup =
      st.printerProcess !== 'sls' &&
      p.supportAnalysis?.needsSupports &&
      !st.slicer.supportsEnabled &&
      !st.allowUnsupportedDemo;
    modelViewport.renderTreeSupportPreview(p.treeBranches);
    store.setState({
      slicingStatus: 'ready',
      slicingProgress: 1,
      compiledPlan: p,
      compiledPlanRev: st.compiledPlanRev + 1,
      totalLayers: p.totalLayers,
      estimatedDurationSec: p.estimatedDurationSec,
      estimatedFilamentMm: p.estimatedFilamentMm,
      estimatedFilamentGrams: p.estimatedFilamentGrams,
      hasPrintableSupports: (p.totalActualSupportBeads || 0) > 0,
      supportGateBlocked: Boolean(needsSup),
      modelInfo: { ...st.modelInfo, overhangRatio: p.overhangRatio, boundsMm: p.boundsMm, inBounds: p.inBounds },
    });
    qs('#model-subtitle').textContent = `${p.totalLayers} layers · ${p.estimatedFilamentGrams.toFixed(1)} g`;
    if (pendingDemoLaunch) {
      pendingDemoLaunch = false;
      printerViewport.loadPlan(p);
      simWorker.postMessage({ type: 'SET_CONFIG', processType: initialProcess, slicer: st.slicer, slsConfig: st.slsConfig, slaConfig: st.slaConfig });
      simWorker.postMessage({ type: 'LOAD_PLAN', plan: p, slicer: st.slicer });
      simWorker.postMessage({ type: 'PLAYBACK', playing: true, speedMultiplier: 20 });
      store.setState({ playing: true, activeMainView: 'printer' });
    }
  } else if (msg.type === 'SLICE_ERROR') {
    qs('#model-progress-wrap').classList.add('hidden');
    store.setState({ slicingStatus: 'error', slicingError: msg.message });
  }
};

let lastUiTick = 0;
simWorker.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'GCODE_ERROR') {
    store.setState({ slicingError: msg.message });
    return;
  }
  if (msg.type === 'CUSTOM_GCODE_LOADED') {
    const p = msg.plan;
    store.setState({
      compiledPlan: p,
      totalLayers: p.totalLayers,
      hasPrintableSupports: (p.totalActualSupportBeads || 0) > 0,
      viewportLayout: 'max-printer',
      activeMainView: 'printer',
      postPrintStage: 'none',
      showEndAnalysis: false,
    });
    printerViewport.loadPlan(p);
    return;
  }
  if (msg.type !== 'SIM_TICK') return;
  const s = msg.state;
  Object.assign(simFrameRef, s);

  const now = performance.now();
  if (now - lastUiTick < 120) return;
  lastUiTick = now;

  const h = simFrameRef.telemetryHistory;
  h.nozzle.push(s.nozzleTempActual);
  h.bed.push(s.bedTempActual);
  if (h.nozzle.length > 90) { h.nozzle.shift(); h.bed.shift(); }

  const st = store.getState();
  if (s.lifecycleState !== st.lifecycleState || s.currentLayer !== st.currentLayer) {
    store.setState({ lifecycleState: s.lifecycleState, currentLayer: s.currentLayer });
  }

  if (s.lifecycleState === LIFECYCLE.COMPLETED && st.postPrintStage === 'none') {
    store.setState({
      playing: false,
      postPrintStage: 'completed',
      activeMainView: 'finish',
      showEndAnalysis: true,
      viewportLayout: 'max-printer',
    });
    printerViewport.setFinishActive(true, { slsPowderCleared: st.slsPowderCleared, slaUvCured: st.slaUvCured });
    printerViewport.setGizmoVisible(false);
    qs('#printer-header-actions').classList.add('hidden');
  }

  const alertEl = qs('#printer-alert-banner');
  const isFinish = store.getState().activeMainView === 'finish' && store.getState().postPrintStage !== 'none';
  if (isFinish || s.lifecycleState !== LIFECYCLE.PRINTING) {
    alertEl.classList.add('hidden');
  } else {
    const poly = POLYMER_PROFILES[st.slicer.polymer] || POLYMER_PROFILES.PLA;
    if (st.printerProcess === 'fdm' && s.nozzleTempTarget > 0 && s.nozzleTempTarget < poly.minMeltNozzleTemp) {
      alertEl.className = 'banner banner-danger';
      alertEl.textContent = `Temperature too low to melt ${poly.id} — increase head temperature above ${poly.minMeltNozzleTemp}°C.`;
    } else if (st.printerProcess === 'fdm' && s.activeFaults.includes('overheat_nozzle')) {
      alertEl.className = 'banner banner-danger';
      alertEl.textContent = `Overheating Detected: ${poly.id} exceeds ${poly.overheatNozzleTemp}°C safe limit.`;
    } else if (st.printerProcess === 'fdm' && s.activeFaults.includes('heat_buildup')) {
      alertEl.className = 'banner banner-warning';
      alertEl.textContent = `Cooling fan is OFF — heat buildup (${Math.round(s.partTempC)}°C) may cause drooping.`;
    } else {
      alertEl.classList.add('hidden');
    }
  }
};

const handleSendToPrinter = (custom = null) => {
  if (custom && custom.customGcode) {
    simWorker.postMessage({ type: 'LOAD_CUSTOM_GCODE', gcode: custom.customGcode });
    return;
  }
  const st = store.getState();
  if (!st.compiledPlan || st.supportGateBlocked || !st.modelInfo.inBounds) return;
  printerViewport.setFinishActive(false);
  if (!LAB?.constructionMode) qs('#printer-header-actions').classList.remove('hidden');
  printerViewport.loadPlan(st.compiledPlan);
  printerViewport.updateSurfaceQuality();
  simWorker.postMessage({ type: 'SET_CONFIG', processType: st.printerProcess, slicer: st.slicer, slsConfig: st.slsConfig, slaConfig: st.slaConfig });
  simWorker.postMessage({ type: 'LOAD_PLAN', plan: st.compiledPlan, slicer: st.slicer });
  store.setState({
    viewportLayout: 'max-printer',
    activeMainView: 'printer',
    postPrintStage: 'none',
    supportsRemoved: false,
    slsPowderCleared: false,
    slaIpaWashed: false,
    slaUvCured: false,
    showEndAnalysis: false,
    endAnalysisFloating: false,
    sentPlanRev: st.compiledPlanRev,
  });
};

const handleResetPrinter = () => {
  simWorker.postMessage({ type: 'RESET' });
  printerViewport.resetForNewPrint();
  if (!LAB?.constructionMode) qs('#printer-header-actions').classList.remove('hidden');
  store.setState({
    playing: false,
    lifecycleState: LIFECYCLE.IDLE,
    currentLayer: 0,
    postPrintStage: 'none',
    activeMainView: LAB?.constructionMode ? 'printer' : 'studio',
    supportsRemoved: false,
    slsPowderCleared: false,
    slaIpaWashed: false,
    slaUvCured: false,
    showEndAnalysis: false,
    endAnalysisFloating: false,
    viewportLayout: LAB?.constructionMode ? 'max-printer' : 'max-model',
  });
  // Restore clean studio model + re-slice if user returned from Finish/Print
  if (!LAB?.constructionMode && lastPositions) {
    scheduleSlice(lastPositions, 0);
  }
};

mountModelPanel({
  rootEl: qs('#model-controls-sidebar'),
  store,
  modelViewport,
  onRequestSlice: (positions, delayMs) => scheduleSlice(positions, delayMs),
  onSendToPrinter: handleSendToPrinter,
});

mountPrinterDock({
  dockEl: qs('#printer-dock'),
  store,
  simWorker,
  printerViewport,
  onResetPrinter: handleResetPrinter,
});

const telemetryCtrl = mountTelemetryPanel({ rootEl: qs('#drawer-telemetry-body'), store });

mountFinishUI({
  barEl: qs('#post-print-bar'),
  cardEl: qs('#analysis-card'),
  store,
  printerViewport,
  onPrintNew: handleResetPrinter,
});

const processSel = qs('#process-select');
processSel.value = initialProcess;
processSel.addEventListener('change', (e) => {
  const proc = e.target.value;
  store.setState({
    printerProcess: proc,
    slsConfig: { ...DEFAULT_SLS_CONFIG },
    slaConfig: { ...DEFAULT_SLA_CONFIG },
    activeMainView: 'studio',
    postPrintStage: 'none',
    showEndAnalysis: false,
    viewportLayout: 'max-model',
  });
  qs('#printer-pane-title').textContent = PRINTER_PROCESS_LABELS[proc];
  qs('#printer-header-actions').classList.remove('hidden');
  modelViewport.updateBoundaryBox(proc);
  printerViewport.setProcess(proc);
  printerViewport.setFinishActive(false);
  simWorker.postMessage({ type: 'SET_CONFIG', processType: proc });
  if (lastPositions) scheduleSlice(lastPositions, 0);
});

qs('#btn-theme').addEventListener('click', () =>
  toggleTheme(store, (mode) => {
    modelViewport.setTheme(mode);
    printerViewport.setTheme(mode);
    telemetryCtrl.redraw();
    qs('#btn-theme').textContent = mode === 'dark' ? 'Light' : 'Dark';
  }),
);

const tutorial = mountTutorial(store, {
  onRestartToStart: () => {
    qs('#right-drawer').classList.add('hidden');
    if (store.getState().activeMainView !== 'studio' || store.getState().postPrintStage !== 'none') {
      handleResetPrinter();
    }
    const body = qs('#model-pane-body');
    if (body) body.classList.remove('controls-collapsed');
    const toggleBtn = qs('#btn-toggle-model-controls');
    if (toggleBtn) toggleBtn.textContent = 'Hide';
    store.setState({
      activeMainView: LAB?.constructionMode ? 'printer' : 'studio',
      viewportLayout: LAB?.constructionMode ? 'max-printer' : 'max-model',
      showEndAnalysis: false,
      endAnalysisFloating: false,
    });
    window.setTimeout(() => {
      modelViewport.handleResize();
      printerViewport.handleResize();
    }, 30);
  },
});
if (!LAB?.constructionMode) {
  qs('#btn-tutorial').addEventListener('click', () => tutorial.open());
}

qs('#btn-toggle-model-controls').addEventListener('click', () => {
  const body = qs('#model-pane-body');
  const collapsed = body.classList.toggle('controls-collapsed');
  qs('#btn-toggle-model-controls').textContent = collapsed ? 'Settings' : 'Hide';
  setTimeout(() => modelViewport.handleResize(), 30);
});
qs('#btn-max-model').addEventListener('click', () => {
  store.setState({ viewportLayout: store.getState().viewportLayout === 'max-model' ? 'split' : 'max-model' });
});
qs('#btn-max-printer').addEventListener('click', () => {
  store.setState({ viewportLayout: store.getState().viewportLayout === 'max-printer' ? 'split' : 'max-printer' });
});
qs('#btn-restore-split').addEventListener('click', () => store.setState({ viewportLayout: 'split' }));

qs('#btn-telemetry').addEventListener('click', () => qs('#right-drawer').classList.remove('hidden'));
qs('#btn-close-drawer').addEventListener('click', () => qs('#right-drawer').classList.add('hidden'));

store.subscribeKey('activeMainView', (view) => {
  qs('#step-prepare').classList.toggle('active', view === 'studio');
  qs('#step-print').classList.toggle('active', view === 'printer');
  qs('#step-finish').classList.toggle('active', view === 'finish');
});
store.subscribeKey('paperTestSuccessAt', (ts) => {
  qs('#paper-success-banner').classList.toggle('hidden', !ts);
});

// Construction Mode (Labs 1, 9, 12): big 3D printer window, compact bottom bar, Back/Next part tour + Print button
if (LAB?.constructionMode) {
  qs('#app').classList.add('construction-mode');
  qs('#model-pane').classList.add('is-minimized');
  qs('#btn-telemetry').classList.add('hidden');
  qs('#btn-tutorial').classList.remove('hidden');
  const dock = qs('#printer-dock');
  dock.innerHTML = '';
  const tourBtn = document.createElement('button');
  tourBtn.type = 'button';
  tourBtn.className = 'btn';
  tourBtn.textContent = 'Tour All Parts';
  const demoBtn = document.createElement('button');
  demoBtn.type = 'button';
  demoBtn.className = 'btn btn-primary';
  demoBtn.title = 'Print small calibration cube to demonstrate working';
  demoBtn.textContent = 'Print';
  const row = document.createElement('div');
  row.className = 'dock-row';
  row.style.width = '100%';
  row.append(tourBtn, demoBtn);
  dock.appendChild(row);

  let tourIdx = 0;
  let tourActive = false;
  const showTourStep = (idx) => {
    const parts = printerViewport.inspector.getPartsList();
    if (parts.length === 0) return;
    tourIdx = Math.max(0, Math.min(parts.length - 1, idx));
    tourActive = true;
    tourBtn.textContent = `Part ${tourIdx + 1}/${parts.length}`;
    printerViewport.inspector.highlightPart(parts[tourIdx].meta.id, {
      index: tourIdx,
      total: parts.length,
      onBack: () => showTourStep(tourIdx - 1),
      onNext: () => {
        if (tourIdx >= parts.length - 1) stopTour();
        else showTourStep(tourIdx + 1);
      },
      onClose: () => stopTour(),
    });
  };
  const stopTour = () => {
    tourActive = false;
    tourBtn.textContent = 'Tour All Parts';
    printerViewport.inspector.reset();
    printerViewport.resetCameraToDefault();
  };
  const startTourFromStart = () => {
    // Always restart from initial construction view (clear finished/demo print if active)
    if (store.getState().postPrintStage !== 'none' || store.getState().playing) {
      handleResetPrinter();
    }
    window.setTimeout(() => showTourStep(0), 60);
  };
  tourBtn.addEventListener('click', () => {
    if (tourActive) stopTour();
    else startTourFromStart();
  });
  qs('#btn-tutorial').addEventListener('click', startTourFromStart);
  demoBtn.addEventListener('click', () => {
    stopTour();
    const cube = SAMPLE_MODELS[0];
    pendingDemoLaunch = true;
    modelViewport.updateBoundaryBox(initialProcess);
    void modelViewport.loadSample(cube).then((info) => {
      if (!info) { pendingDemoLaunch = false; return; }
      dispatchSliceNow(info.positions);
    });
  });
  setTimeout(() => showTourStep(0), 420);
} else {
  const initSample = SAMPLE_MODELS.find((m) => m.id === LAB?.defaultSampleId) || SAMPLE_MODELS[0];
  void modelViewport.loadSample(initSample).then((info) => {
    if (!info) return;
    store.setState({
      selectedSampleId: initSample.id,
      modelInfo: { ...store.getState().modelInfo, name: initSample.name, ...info },
    });
    dispatchSliceNow(info.positions);
  });
}

void layoutCtrl;
