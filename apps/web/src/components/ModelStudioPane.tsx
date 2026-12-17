import { memo, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Layers,
  Maximize2,
  Minimize2,
  Send,
  Upload,
} from 'lucide-react';
import {
  type FilamentFinish,
  type InfillPattern,
  POLYMER_PROFILES,
  type PolymerId,
  SLA_MATERIALS,
  type SlaResinId,
  SLS_MATERIALS,
  type SlsMaterialId,
  type SupportStyle,
} from '@lab/protocol';
import {
  getLiveSliceSignature,
  SAMPLE_MODELS,
  useLabStore,
} from '../store/useLabStore';
import { ModelStudioScene } from '../viewport/ModelStudioScene';
import { buildCustomObjectsAssemblyStl } from '../viewport/ParametricModelCreator';
import { forwardFileUpload, forwardModelBuffer, registerStudioScene } from '../viewport/studioBridge';
import { MultiObjectCreatorPanel } from './MultiObjectCreatorPanel';

function formatEta(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

export const ModelStudioPane = memo(function ModelStudioPane() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const studioRef = useRef<ModelStudioScene | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const assemblyBuildIdRef = useRef(0);

  const [controlsOpen, setControlsOpen] = useState(true);
  const [previewEnabled, setPreviewEnabled] = useState(false);

  const model = useLabStore((s) => s.model);
  const printerProcess = useLabStore((s) => s.printerProcess);
  const slsConfig = useLabStore((s) => s.slsConfig);
  const slaConfig = useLabStore((s) => s.slaConfig);
  const slicer = useLabStore((s) => s.slicer);
  const machine = useLabStore((s) => s.machine);
  const transform = useLabStore((s) => s.transform);
  const themeMode = useLabStore((s) => s.themeMode);
  const slicingStatus = useLabStore((s) => s.slicingStatus);
  const slicingProgress = useLabStore((s) => s.slicingProgress);
  const slicingStageLabel = useLabStore((s) => s.slicingStageLabel);
  const autoScaleNotice = useLabStore((s) => s.autoScaleNotice);
  const gcodeTransmittedAt = useLabStore((s) => s.gcodeTransmittedAt);
  const sentSliceSignature = useLabStore((s) => s.sentSliceSignature);
  const lifecycleState = useLabStore((s) => s.lifecycleState);
  const playing = useLabStore((s) => s.playing);
  const totalLayers = useLabStore((s) => s.totalLayers);
  const previewLayer = useLabStore((s) => s.previewLayer);
  const estimatedDurationSec = useLabStore((s) => s.estimatedDurationSec);
  const estimatedFilamentMm = useLabStore((s) => s.estimatedFilamentMm);
  const estimatedFilamentGrams = useLabStore((s) => s.estimatedFilamentGrams);
  const viewportLayout = useLabStore((s) => s.viewportLayout);
  const modelSourceMode = useLabStore((s) => s.modelSourceMode);
  const customObjects = useLabStore((s) => s.customObjects);
  const selectedObjectId = useLabStore((s) => s.selectedObjectId);
  const creatorAssemblyVersion = useLabStore((s) => s.creatorAssemblyVersion);
  const creatorRotateSnap15 = useLabStore((s) => s.creatorRotateSnap15);
  const creatorGridSnapMm = useLabStore((s) => s.creatorGridSnapMm);
  const transformMode = useLabStore((s) => s.transformMode);
  const isCustomGcode = useLabStore((s) => s.isCustomGcode);

  const setViewportLayout = useLabStore((s) => s.setViewportLayout);
  const setModelSourceMode = useLabStore((s) => s.setModelSourceMode);
  const setSlicerParam = useLabStore((s) => s.setSlicerParam);
  const setPolymer = useLabStore((s) => s.setPolymer);
  const setSlsMaterial = useLabStore((s) => s.setSlsMaterial);
  const setSlaMaterial = useLabStore((s) => s.setSlaMaterial);
  const setInfillPattern = useLabStore((s) => s.setInfillPattern);
  const setFilamentFinish = useLabStore((s) => s.setFilamentFinish);
  const setPreviewLayer = useLabStore((s) => s.setPreviewLayer);
  const viewportActions = useLabStore((s) => s.viewportActions);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const studio = new ModelStudioScene(container, {
      onRendererReady: () => {},
      onModelMetrics: (metrics) => {
        const cur = useLabStore.getState().model;
        if (!cur) return;
        useLabStore.getState().setLoadedModel({ ...cur, ...metrics });
      },
      onTransformChange: (t) => {
        useLabStore.setState({ transform: t });
      },
      onSelectCustomObject: (id) => {
        useLabStore.getState().selectCustomObject(id);
      },
      onCustomObjectTransformed: (id, positionMm, rotationDeg, scale) => {
        useLabStore.getState().updateCustomObject(id, { positionMm, rotationDeg, scale }, false);
      },
    });
    studioRef.current = studio;
    registerStudioScene(studio);

    void studio.init().then(() => {
      studio.setThemeMode(useLabStore.getState().themeMode);
    });

    return () => {
      registerStudioScene(null);
      studio.dispose();
      studioRef.current = null;
    };
  }, []);

  useEffect(() => {
    studioRef.current?.setTransformMode(transformMode);
  }, [transformMode]);

  useEffect(() => {
    studioRef.current?.setCustomCreatorState(
      modelSourceMode === 'create',
      customObjects,
      selectedObjectId,
      creatorRotateSnap15,
      creatorGridSnapMm,
    );
  }, [
    modelSourceMode,
    customObjects,
    selectedObjectId,
    creatorRotateSnap15,
    creatorGridSnapMm,
  ]);

  // Global keyboard shortcuts (W/E/R gizmos, Ctrl/Cmd+Z/Shift+Z Undo/Redo, Ctrl/Cmd+D Duplicate, Space Play/Pause)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const st = useLabStore.getState();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (st.modelSourceMode === 'create') {
          e.preventDefault();
          if (e.shiftKey) st.redoCreator();
          else st.undoCreator();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        if (st.modelSourceMode === 'create' && st.selectedObjectId) {
          e.preventDefault();
          st.duplicateCustomObject(st.selectedObjectId);
        }
        return;
      }
      if (e.key === 'w' || e.key === 'W') {
        st.setTransformMode('translate');
      } else if (e.key === 'e' || e.key === 'E') {
        st.setTransformMode('rotate');
      } else if (e.key === 'r' || e.key === 'R') {
        st.setTransformMode('scale');
      } else if (e.code === 'Space' && st.viewportActions) {
        e.preventDefault();
        st.viewportActions.setPlayback(!st.playing, st.speedMultiplier);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    studioRef.current?.setThemeMode(themeMode);
  }, [themeMode]);

  useEffect(() => {
    studioRef.current?.setPolymer(slicer.polymer);
  }, [slicer.polymer]);

  useEffect(() => {
    studioRef.current?.setFilamentFinish(slicer.filamentFinish);
  }, [slicer.filamentFinish]);

  useEffect(() => {
    studioRef.current?.setOverhangThresholdDeg(slicer.overhangThresholdDeg);
  }, [slicer.overhangThresholdDeg]);

  useEffect(() => {
    studioRef.current?.setSupportsEnabled(slicer.supportsEnabled);
  }, [slicer.supportsEnabled]);

  useEffect(() => {
    if (totalLayers > 0 && (previewLayer > totalLayers || previewLayer === 0)) {
      setPreviewLayer(totalLayers);
      return;
    }
    const clamped = Math.min(Math.max(1, previewLayer), Math.max(1, totalLayers));
    studioRef.current?.setSlicePreviewMode(previewEnabled, clamped, totalLayers);
  }, [previewEnabled, previewLayer, totalLayers, setPreviewLayer]);

  // Build combined CSG STL whenever Custom Objects change in Create mode (monotonic cancellation guard)
  useEffect(() => {
    if (modelSourceMode !== 'create') return;
    const reqId = ++assemblyBuildIdRef.current;
    const timer = window.setTimeout(() => {
      const objectsSnapshot = useLabStore.getState().customObjects;
      void buildCustomObjectsAssemblyStl(objectsSnapshot).then((res) => {
        if (reqId !== assemblyBuildIdRef.current) return;
        void forwardModelBuffer(
          res.buffer,
          res.displayName,
          'custom-assembly.stl',
          null,
          res.centerOffsetMm,
        );
      });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [modelSourceMode, creatorAssemblyVersion]);

  const activePoly = POLYMER_PROFILES[slicer.polymer];
  const activeSlsMat = SLS_MATERIALS[slsConfig.material];
  const activeSlaMat = SLA_MATERIALS[slaConfig.material];
  const selectedSampleId =
    SAMPLE_MODELS.find((m) => m.url === model?.sourceUrl || m.name === model?.name)?.id ??
    'custom';

  const revealInteriorSlicePreview = () => {
    if (previewEnabled) return;
    setPreviewEnabled(true);
    const midLayer =
      totalLayers > 2
        ? Math.max(1, Math.min(totalLayers - 1, Math.floor(totalLayers * 0.5)))
        : Math.max(1, totalLayers);
    setPreviewLayer(midLayer);
  };

  const settingsChangedAfterSend =
    Boolean(gcodeTransmittedAt && sentSliceSignature) &&
    getLiveSliceSignature({
      printerProcess,
      model,
      creatorAssemblyVersion,
      modelSourceMode,
      transform,
      slicer,
      machine,
    }) !== sentSliceSignature &&
    (playing || lifecycleState !== 0);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await forwardFileUpload(file);
    e.target.value = '';
  };

  const handleDownloadGcode = () => {
    const st = useLabStore.getState();
    const gcode = st.slicedGcode || '';
    if (!gcode) return;
    const blob = new Blob([gcode], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${st.model?.name.replace(/\s+/g, '_') ?? 'sliced'}.gcode`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      data-testid="model-studio-pane"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer.files[0];
        if (file) void forwardFileUpload(file);
      }}
      className="relative flex h-full w-full flex-col overflow-hidden rounded-2xl border border-[#E4E4E7] bg-white shadow-sm"
    >
      {/* Viewport A Header */}
      <div className="relative z-10 flex shrink-0 items-center justify-between gap-2 border-b border-[#E4E4E7] bg-white/95 px-3 py-2 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#111113] text-white">
            <Box className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-[#111113]">
              3D Model &amp; Slicer Studio
            </div>
            <div
              data-testid="reactive-slice-status"
              className="truncate font-mono text-[10px] text-[#71717A] tabular-nums"
            >
              {slicingStatus === 'slicing'
                ? slicingStageLabel ?? 'Slicing toolpaths...'
                : totalLayers > 0
                  ? `${totalLayers} layers · ${formatEta(estimatedDurationSec)} · ${estimatedFilamentGrams.toFixed(1)}g (${(estimatedFilamentMm / 1000).toFixed(2)}m)`
                  : model
                    ? `${model.triangleCount} tris ready`
                    : 'Loading model...'}
            </div>
            {autoScaleNotice && (
              <div
                data-testid="autoscale-notice"
                className="truncate text-[9px] font-medium text-amber-600 dark:text-amber-400"
              >
                {autoScaleNotice}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setControlsOpen((v) => !v)}
            className="flex h-7 items-center gap-1 rounded-lg border border-[#E4E4E7] bg-[#F3F4F6] px-2 text-[10px] font-medium text-[#111113] hover:bg-white"
            title="Toggle Slicer Panel"
          >
            {controlsOpen ? <ChevronLeft className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{controlsOpen ? 'Hide' : 'Settings'}</span>
          </button>

          <button
            type="button"
            data-testid="maximize-model-btn"
            onClick={() =>
              setViewportLayout(viewportLayout === 'max-model' ? 'split' : 'max-model')
            }
            title={viewportLayout === 'max-model' ? 'Restore Split View' : 'Maximize Model Studio'}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white text-[#52525B] hover:bg-[#F3F4F6] hover:text-[#111113]"
          >
            {viewportLayout === 'max-model' ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            data-testid="minimize-model-btn"
            onClick={() => setViewportLayout('max-printer')}
            title="Minimize Model Studio"
            className="flex h-7 items-center rounded-lg border border-[#E4E4E7] bg-white px-2 text-[10px] font-medium text-[#52525B] hover:bg-[#F3F4F6] hover:text-[#111113]"
          >
            Min
          </button>
        </div>

        {/* Non-blocking thin progress hairline during heavy STL parse or WASM slicing */}
        {slicingStatus === 'slicing' && (
          <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] overflow-hidden bg-[var(--border-subtle)]">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-150"
              style={{ width: `${Math.max(8, Math.min(100, Math.round(slicingProgress * 100)))}%` }}
            />
          </div>
        )}
      </div>

      {/* Main Content: Collapsible Model/Slicer Controls + Viewport A Canvas */}
      <div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
        {controlsOpen && (
          <aside className="z-10 flex max-h-[45%] w-full shrink-0 flex-col overflow-y-auto border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 md:max-h-none md:w-[300px] md:border-b-0 md:border-r">
            {/* 3-Mode Model Source Toolbar */}
            <div
              data-testid="model-source-tabs"
              className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-recessed)] p-1"
            >
              {(
                [
                  ['default', 'Default'],
                  ['create', 'Create'],
                  ['import', 'Import'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`source-tab-${mode}`}
                  onClick={() => {
                    setModelSourceMode(mode);
                    if (mode === 'default' && !model?.sourceUrl && viewportActions) {
                      const defSample = SAMPLE_MODELS[0];
                      if (defSample) {
                        void viewportActions.loadSampleModel(defSample.url, defSample.name);
                      }
                    }
                  }}
                  className={`rounded-lg py-1.5 text-[11px] font-medium transition ${
                    modelSourceMode === mode
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Source Body */}
            <div className="mt-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-2.5">
              {modelSourceMode === 'default' && (
                <div className="space-y-2">
                  <select
                    aria-label="Sample Benchmark Model"
                    data-testid="sample-model-selector"
                    value={selectedSampleId}
                    onChange={(e) => {
                      const found = SAMPLE_MODELS.find((s) => s.id === e.target.value);
                      if (found && viewportActions) {
                        void viewportActions.loadSampleModel(found.url, found.name);
                      }
                    }}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)]"
                  >
                    <option value="custom" disabled>
                      Active Custom Model
                    </option>
                    {SAMPLE_MODELS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {modelSourceMode === 'create' && <MultiObjectCreatorPanel />}

              {modelSourceMode === 'import' && (
                <div className="space-y-2 text-center">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".stl,.obj,.3mf,.glb,.gltf,.gcode,.gco,.g"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    data-testid="studio-import-btn"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#D4D4D8] bg-white px-3 py-2.5 text-[11px] font-medium text-[#111113] hover:bg-[#F3F4F6]"
                  >
                    <Upload className="h-3.5 w-3.5 text-[#52525B]" />
                    Drop or Upload .stl / .obj / .3mf / .glb
                  </button>
                </div>
              )}

              <div className="mt-2 flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  data-testid="lay-flat-btn"
                  onClick={() => studioRef.current?.layFlatOnBed()}
                  className="rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1 text-[10px] font-medium text-[#111113] hover:bg-[#F3F4F6]"
                >
                  Lay Flat on Bed
                </button>
                <div className="flex gap-1">
                  {(['off-white', 'cool-gray', 'charcoal'] as FilamentFinish[]).map((fin) => (
                    <button
                      key={fin}
                      type="button"
                      onClick={() => setFilamentFinish(fin)}
                      title={fin}
                      className={`h-5 w-5 rounded-full border ${
                        slicer.filamentFinish === fin
                          ? 'ring-2 ring-[#111113] ring-offset-1'
                          : 'border-[#D4D4D8]'
                      }`}
                      style={{
                        backgroundColor:
                          fin === 'off-white' ? '#F3F2ED' : fin === 'cool-gray' ? '#9CA3AF' : '#2A2C32',
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {!isCustomGcode && (
              <div className="mt-2.5 space-y-2.5">
                {/* Process-Specific Material */}
                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-[#111113]">
                    <span>
                      {printerProcess === 'fdm'
                        ? 'Material'
                        : printerProcess === 'sls'
                          ? 'Powder Alloy / Polymer'
                          : 'UV Photopolymer Resin'}
                    </span>
                    <span className="font-mono text-[10px] text-[#71717A] tabular-nums">
                      {printerProcess === 'fdm'
                        ? `Melt ≥${activePoly.minMeltNozzleTemp}°C · Safe ≤${activePoly.overheatNozzleTemp}°C`
                        : printerProcess === 'sls'
                          ? `Melt ${activeSlsMat.meltPointC}°C · ${slsConfig.laserPowerW}W`
                          : `${activeSlaMat.curedTensileMpa} MPa · ${slaConfig.exposureTimeS.toFixed(1)}s`}
                    </span>
                  </div>

                  {printerProcess === 'fdm' && (
                    <div className="grid grid-cols-3 gap-1">
                      {(['PLA', 'PETG', 'ABS'] as PolymerId[]).map((poly) => (
                        <button
                          key={poly}
                          type="button"
                          data-testid={`polymer-${poly}`}
                          onClick={() => setPolymer(poly)}
                          className={`rounded-lg border py-1.5 text-[11px] font-semibold transition ${
                            slicer.polymer === poly
                              ? 'border-[#111113] bg-[#111113] text-white'
                              : 'border-[#E4E4E7] bg-white text-[#52525B] hover:text-[#111113]'
                          }`}
                        >
                          {poly}
                        </button>
                      ))}
                    </div>
                  )}

                  {printerProcess === 'sls' && (
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ['PA12', 'PA12 Nylon'],
                          ['AlSi10Mg', 'AlSi10Mg Al'],
                          ['Ti6Al4V', 'Ti6Al4V Ti'],
                        ] as [SlsMaterialId, string][]
                      ).map(([mat, label]) => (
                        <button
                          key={mat}
                          type="button"
                          data-testid={`sls-material-${mat}`}
                          onClick={() => setSlsMaterial(mat)}
                          className={`rounded-lg border px-1 py-1.5 text-[10px] font-semibold transition ${
                            slsConfig.material === mat
                              ? 'border-[#111113] bg-[#111113] text-white'
                              : 'border-[#E4E4E7] bg-white text-[#52525B] hover:text-[#111113]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}

                  {printerProcess === 'sla' && (
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ['STANDARD', 'Standard'],
                          ['TOUGH_ABS', 'Tough ABS'],
                          ['HIGH_TEMP', 'High-Temp'],
                        ] as [SlaResinId, string][]
                      ).map(([mat, label]) => (
                        <button
                          key={mat}
                          type="button"
                          data-testid={`sla-material-${mat}`}
                          onClick={() => setSlaMaterial(mat)}
                          className={`rounded-lg border px-1 py-1.5 text-[10px] font-semibold transition ${
                            slaConfig.material === mat
                              ? 'border-[#111113] bg-[#111113] text-white'
                              : 'border-[#E4E4E7] bg-white text-[#52525B] hover:text-[#111113]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Real-Time Layer Height */}
                <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-[#111113]">
                    <span>Layer Height</span>
                    <span className="font-mono text-[10px] tabular-nums">
                      {slicer.layerHeightMm.toFixed(2)} mm
                    </span>
                  </div>
                  <div className="mt-1.5 grid grid-cols-3 gap-1">
                    {(
                      printerProcess === 'sla'
                        ? ([
                            ['fine', 0.04, 'Ultra'],
                            ['standard', 0.05, 'Std'],
                            ['draft', 0.1, 'Fast'],
                          ] as const)
                        : printerProcess === 'sls'
                          ? ([
                              ['fine', 0.08, 'Fine'],
                              ['standard', 0.1, 'Std'],
                              ['draft', 0.16, 'Fast'],
                            ] as const)
                          : ([
                              ['fine', 0.12, 'Fine'],
                              ['standard', 0.2, 'Std'],
                              ['draft', 0.28, 'Draft'],
                            ] as const)
                    ).map(([id, val, label]) => (
                      <button
                        key={id}
                        type="button"
                        data-testid={`quality-${id}`}
                        onClick={() => setSlicerParam('layerHeightMm', val)}
                        className={`rounded-md border py-1 text-[10px] font-medium ${
                          Math.abs(slicer.layerHeightMm - val) < 0.015
                            ? 'border-[#111113] bg-[#111113] text-white'
                            : 'border-[#E4E4E7] bg-white text-[#52525B]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    data-testid="layer-height-slider"
                    min={printerProcess === 'sla' ? 0.04 : printerProcess === 'sls' ? 0.06 : 0.08}
                    max={printerProcess === 'sla' ? 0.15 : printerProcess === 'sls' ? 0.22 : 0.36}
                    step={printerProcess === 'fdm' ? 0.02 : 0.01}
                    value={slicer.layerHeightMm}
                    onChange={(e) => setSlicerParam('layerHeightMm', Number.parseFloat(e.target.value))}
                    className="mt-1.5 w-full accent-[#111113]"
                  />
                </div>

                {/* Real-Time Infill Pattern (Grid / Honeycomb / Gyroid), Density & Angle */}
                <div
                  data-testid="infill-pattern-grid"
                  className="space-y-2 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5"
                >
                  <div className="text-[11px] font-medium text-[#111113]">Infill Geometry</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['grid', 'honeycomb', 'gyroid'] as InfillPattern[]).map((pat) => (
                      <button
                        key={pat}
                        type="button"
                        data-testid={`infill-pattern-${pat}`}
                        onClick={() => {
                          setInfillPattern(pat);
                          revealInteriorSlicePreview();
                        }}
                        className={`rounded-md border py-1 text-[10px] font-medium capitalize ${
                          slicer.infillPattern === pat
                            ? 'border-[#111113] bg-[#111113] text-white'
                            : 'border-[#E4E4E7] bg-white text-[#52525B]'
                        }`}
                      >
                        {pat}
                      </button>
                    ))}
                  </div>

                  <label className="block">
                    <div className="flex justify-between text-[10px] text-[#52525B]">
                      <span>Fill Density</span>
                      <span className="font-mono tabular-nums">{slicer.infillDensityPercent}%</span>
                    </div>
                    <input
                      type="range"
                      data-testid="infill-density-slider"
                      min={0}
                      max={100}
                      step={5}
                      value={slicer.infillDensityPercent}
                      onChange={(e) => {
                        setSlicerParam('infillDensityPercent', Number.parseInt(e.target.value, 10));
                        revealInteriorSlicePreview();
                      }}
                      className="w-full accent-[#111113]"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between text-[10px] text-[#52525B]">
                      <span>Infill Angle</span>
                      <span className="font-mono tabular-nums">{slicer.infillAngleDeg}°</span>
                    </div>
                    <input
                      type="range"
                      data-testid="infill-angle-slider"
                      min={0}
                      max={180}
                      step={5}
                      value={slicer.infillAngleDeg}
                      onChange={(e) => {
                        setSlicerParam('infillAngleDeg', Number.parseInt(e.target.value, 10));
                        revealInteriorSlicePreview();
                      }}
                      className="w-full accent-[#111113]"
                    />
                  </label>
                </div>

                {/* Real-Time Supports (Tree Supports / Standard Supports) */}
                <div className="space-y-2 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[#111113]">
                      Support Structures
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={slicer.supportsEnabled}
                      data-testid="tree-supports-toggle"
                      onClick={() => setSlicerParam('supportsEnabled', !slicer.supportsEnabled)}
                      className={`relative h-5 w-9 rounded-full transition ${
                        slicer.supportsEnabled ? 'bg-[#111113]' : 'bg-[#D4D4D8]'
                      }`}
                    >
                      <span
                        className={`block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                          slicer.supportsEnabled ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {slicer.supportsEnabled && (
                    <>
                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            ['tree', 'Tree Supports'],
                            ['standard', 'Standard'],
                          ] as [SupportStyle, string][]
                        ).map(([style, label]) => (
                          <button
                            key={style}
                            type="button"
                            data-testid={`support-style-${style}`}
                            onClick={() => setSlicerParam('supportStyle', style)}
                            className={`rounded-md border py-1 text-[10px] font-medium ${
                              slicer.supportStyle === style
                                ? 'border-[#111113] bg-[#111113] text-white'
                                : 'border-[#E4E4E7] bg-white text-[#52525B]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <label className="block">
                        <div className="flex justify-between text-[10px] text-[#52525B]">
                          <span>Overhang Angle</span>
                          <span className="font-mono tabular-nums">
                            {slicer.overhangThresholdDeg}°
                          </span>
                        </div>
                        <input
                          type="range"
                          min={20}
                          max={75}
                          step={5}
                          value={slicer.overhangThresholdDeg}
                          onChange={(e) =>
                            setSlicerParam(
                              'overhangThresholdDeg',
                              Number.parseInt(e.target.value, 10),
                            )
                          }
                          className="w-full accent-[#111113]"
                        />
                      </label>
                      <label className="block">
                        <div className="flex justify-between text-[10px] text-[#52525B]">
                          <span>Support Density</span>
                          <span className="font-mono tabular-nums">
                            {slicer.supportDensityPercent}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={5}
                          max={50}
                          step={5}
                          value={slicer.supportDensityPercent}
                          onChange={(e) =>
                            setSlicerParam(
                              'supportDensityPercent',
                              Number.parseInt(e.target.value, 10),
                            )
                          }
                          className="w-full accent-[#111113]"
                        />
                      </label>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Handoff & Download Actions */}
            <div className="mt-3 space-y-1.5">
              <button
                type="button"
                data-testid="send-gcode-btn"
                disabled={totalLayers === 0}
                onClick={() => {
                  viewportActions?.sendGcodeToPrinter();
                  setPreviewEnabled(true);
                }}
                className={`touch-target flex h-9 w-full items-center justify-center gap-1.5 rounded-xl text-[11px] font-semibold shadow-xs transition disabled:opacity-40 ${
                  settingsChangedAfterSend
                    ? 'border border-amber-500 bg-amber-500 text-white hover:bg-amber-600'
                    : 'bg-[#111113] text-white hover:bg-[#27272A]'
                }`}
              >
                <Send className="h-3.5 w-3.5" />
                {settingsChangedAfterSend
                  ? 'Settings Changed — Re-Send to Printer'
                  : printerProcess === 'fdm'
                    ? 'Send G-Code to 3D Printer'
                    : `Send Slice to ${printerProcess.toUpperCase()} Printer`}
              </button>
              <button
                type="button"
                data-testid="download-gcode-btn"
                disabled={totalLayers === 0}
                onClick={handleDownloadGcode}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white text-[11px] font-medium text-[#111113] hover:bg-[#F3F4F6] disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5 text-[#52525B]" />
                Download .gcode
              </button>
            </div>
          </aside>
        )}

        {/* Viewport A 3D Canvas + Live Slice Layer Scrubber */}
        <div className="relative min-h-[240px] flex-1">
          <div ref={mountRef} data-testid="model-studio-canvas" className="h-full w-full" />

          {/* Floating Layer Preview Inspector Pill */}
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex justify-center">
            <div className="pointer-events-auto flex w-full max-w-[440px] items-center gap-2 rounded-xl border border-[#E4E4E7] bg-white/92 px-3 py-1.5 shadow-md backdrop-blur-md">
              <button
                type="button"
                data-testid="preview-slices-toggle"
                onClick={() => {
                  const next = !previewEnabled;
                  setPreviewEnabled(next);
                  if (next) setPreviewLayer(Math.max(1, Math.floor(totalLayers * 0.6)));
                }}
                className={`flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
                  previewEnabled
                    ? 'border-[#111113] bg-[#111113] text-white'
                    : 'border-[#E4E4E7] bg-[#F3F4F6] text-[#111113]'
                }`}
              >
                {previewEnabled ? <Layers className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                {previewEnabled ? 'Slices' : 'Inspect Mesh'}
              </button>
              <input
                type="range"
                data-testid="studio-layer-slider"
                min={0}
                max={Math.max(1, totalLayers)}
                value={Math.min(previewLayer, Math.max(1, totalLayers))}
                onChange={(e) => {
                  if (!previewEnabled) setPreviewEnabled(true);
                  setPreviewLayer(Number.parseInt(e.target.value, 10));
                }}
                className="h-1 flex-1 accent-[#111113]"
              />
              <span className="shrink-0 font-mono text-[10px] text-[#52525B] tabular-nums">
                L{Math.min(previewLayer, totalLayers)}/{totalLayers}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
});
