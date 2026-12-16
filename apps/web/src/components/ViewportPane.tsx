import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  UploadCloud,
} from 'lucide-react';
import {
  type BeadSegment,
  type CameraPreset,
  decodeFaultMask,
  type FeatureTypeValue,
  LIFECYCLE_LABELS,
  POLYMER_PROFILES,
  SimLifecycleState,
} from '@lab/protocol';
import {
  SAMPLE_MODELS,
  transientTelemetry,
  useLabStore,
} from '../store/useLabStore';
import { ViewportScene } from '../viewport/ViewportScene';
import {
  autoCenterGcodeToBed,
  buildGcodeTimeline,
  compileGcodeToCommandBuffer,
} from '../workers/gcodeCompiler';
import { SimWorkerBridge } from '../workers/simBridge';
import { SlicerWorkerBridge } from '../workers/slicerBridge';

const CAMERA_PRESETS: { id: CameraPreset; label: string }[] = [
  { id: 'isometric', label: 'Isometric' },
  { id: 'nozzle', label: 'Nozzle Close-Up' },
  { id: 'top', label: 'Top' },
  { id: 'cross-section', label: 'Layer Cut' },
];

const SPEED_OPTIONS = [1, 10, 50, 100];

export function ViewportPane() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<ViewportScene | null>(null);
  const simBridgeRef = useRef<SimWorkerBridge | null>(null);
  const slicerBridgeRef = useRef<SlicerWorkerBridge | null>(null);
  const pendingPrintAfterSliceRef = useRef(false);
  const firstBeadClearRef = useRef(false);
  const rawCustomGcodeRef = useRef<string>('');
  const geometryEpochRef = useRef(0);
  const lastDiscreteKeyRef = useRef('');

  const [lodMode, setLodMode] = useState<'auto' | 8 | 4>('auto');
  const [dragActive, setDragActive] = useState(false);

  const model = useLabStore((s) => s.model);
  const transform = useLabStore((s) => s.transform);
  const cameraPreset = useLabStore((s) => s.cameraPreset);
  const crossSectionHeightMm = useLabStore((s) => s.crossSectionHeightMm);
  const visibility = useLabStore((s) => s.visibility);
  const transformMode = useLabStore((s) => s.transformMode);
  const ghostReferenceEnabled = useLabStore((s) => s.ghostReferenceEnabled);
  const overhangInspecting = useLabStore((s) => s.overhangInspecting);
  const isCustomGcode = useLabStore((s) => s.isCustomGcode);
  const postPrintStage = useLabStore((s) => s.postPrintStage);
  const hasPrintableSupports = useLabStore((s) => s.hasPrintableSupports);
  const themeMode = useLabStore((s) => s.themeMode);

  const slicer = useLabStore((s) => s.slicer);
  const machine = useLabStore((s) => s.machine);
  const fps = useLabStore((s) => s.fps);
  const lifecycleState = useLabStore((s) => s.lifecycleState);
  const playing = useLabStore((s) => s.playing);
  const speedMultiplier = useLabStore((s) => s.speedMultiplier);
  const currentLayer = useLabStore((s) => s.currentLayer);
  const totalLayers = useLabStore((s) => s.totalLayers);
  const estimatedDurationSec = useLabStore((s) => s.estimatedDurationSec);
  const estimatedFilamentMm = useLabStore((s) => s.estimatedFilamentMm);
  const estimatedFilamentGrams = useLabStore((s) => s.estimatedFilamentGrams);
  const nozzlePoseMm = useLabStore((s) => s.nozzlePoseMm);

  const setCameraPreset = useLabStore((s) => s.setCameraPreset);
  const setCrossSectionHeightMm = useLabStore((s) => s.setCrossSectionHeightMm);
  const setGhostReferenceEnabled = useLabStore((s) => s.setGhostReferenceEnabled);
  const setVisibilityFilter = useLabStore((s) => s.setVisibilityFilter);
  const setPlaybackState = useLabStore((s) => s.setPlaybackState);
  const viewportActions = useLabStore((s) => s.viewportActions);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let lastHudSyncMs = 0;

    const simBridge = new SimWorkerBridge(useLabStore.getState().machine, {
      onCompiled: (info) => {
        const st = useLabStore.getState();
        st.setSlicingState({
          slicingStatus: 'ready',
          slicingProgress: 1,
          totalLayers: info.totalLayers,
        });
        if (pendingPrintAfterSliceRef.current) {
          pendingPrintAfterSliceRef.current = false;
          firstBeadClearRef.current = false;
          vp.beginPrintTimeline();
          vp.setPrintPresentationState({ isPrintingOrPaused: true });
          st.setPostPrintStage('none');
          st.setPlaybackState({ playing: true });
          simBridge.setPlayback(true, st.speedMultiplier);
        }
      },
      onDiagnostic: (event) => {
        useLabStore.getState().pushDiagnostic(event);
      },
      onBeads: (beads) => {
        if (firstBeadClearRef.current) {
          firstBeadClearRef.current = false;
          sceneRef.current?.clearExtrusionPool();
        }
        sceneRef.current?.appendDepositedBeads(beads);
      },
      onBedMeshReady: (offsets) => {
        sceneRef.current?.updateBedMeshHeatmap(offsets);
        useLabStore.setState({ bedMeshReady: true });
      },
    });
    simBridgeRef.current = simBridge;

    const slicerBridge = new SlicerWorkerBridge({
      onRepairedMesh: (info) => {
        const cur = useLabStore.getState().model;
        if (cur) {
          useLabStore.getState().setLoadedModel({
            ...cur,
            isWatertight: info.isWatertight,
            triangleCount: info.repairedTriangleCount,
            overhangRatio: info.overhangRatio,
          });
        }
      },
      onBatch: (batch) => {
        useLabStore.getState().setSlicingState({
          slicingStatus: 'slicing',
          slicingProgress: batch.progress,
          totalLayers: batch.totalLayers,
        });
        if (batch.treeBranches.segments.length > 0) {
          sceneRef.current?.appendTreeSupportSegments(batch.treeBranches.segments);
        }
        const tp = batch.toolpaths.segments;
        const tpCount = Math.floor(tp.length / 10);
        if (tpCount > 0) {
          const previewBeads: BeadSegment[] = [];
          for (let i = 0; i < tpCount; i++) {
            const b = i * 10;
            previewBeads.push({
              x0: tp[b]!,
              y0: tp[b + 1]!,
              z0: tp[b + 2]!,
              x1: tp[b + 3]!,
              y1: tp[b + 4]!,
              z1: tp[b + 5]!,
              widthMm: tp[b + 6]!,
              heightMm: tp[b + 7]!,
              featureType: tp[b + 8]! as FeatureTypeValue,
              layerIdx: Math.round(tp[b + 9]!),
              defectMetric: 0,
            });
          }
          sceneRef.current?.appendDepositedBeads(previewBeads);
        }
      },
      onDone: (done) => {
        const st = useLabStore.getState();
        st.setSlicingState({
          slicingStatus: 'ready',
          slicingProgress: 1,
          slicingError: null,
          slicedGcode: done.fullGcode,
          totalLayers: done.totalLayers,
          estimatedDurationSec: done.estimatedDurationSec,
          estimatedFilamentMm: done.estimatedFilamentMm,
          estimatedFilamentGrams: done.estimatedFilamentGrams,
        });
        if (st.slicer.supportsEnabled && (sceneRef.current?.getTreeSupportSegmentCount() ?? 0) > 0) {
          st.markObjectiveComplete('supports');
        }
        const compiled = compileGcodeToCommandBuffer(done.fullGcode);
        const timeline = buildGcodeTimeline(
          compiled,
          st.slicer.lineWidthMm,
          st.slicer.layerHeightMm,
        );
        const tlInfo = sceneRef.current?.loadCompiledTimeline(timeline);
        st.setPostPrintStage('none', tlInfo?.hasSupportsOrAdhesion ?? false);
        simBridge.loadGcode(
          done.fullGcode,
          st.slicer,
          st.machine,
          st.model?.overhangRatio ?? 0,
          st.model?.contactAreaMm2 ?? 400,
        );
      },
      onError: (message) => {
        pendingPrintAfterSliceRef.current = false;
        useLabStore.getState().setSlicingState({
          slicingStatus: 'error',
          slicingError: message,
        });
      },
    });
    slicerBridgeRef.current = slicerBridge;

    const vp = new ViewportScene(container, {
      onRendererReady: (backend) => {
        useLabStore.getState().setRendererInfo(backend, 60);
      },
      onFpsSample: (sampledFps) => {
        const st = useLabStore.getState();
        if (st.rendererBackend !== 'initializing') {
          st.setRendererInfo(st.rendererBackend, sampledFps);
        }
      },
      onPreRender: () => {
        const sabBeads = simBridge.pollSabFrame();
        if (sabBeads.length > 0) {
          if (firstBeadClearRef.current) {
            firstBeadClearRef.current = false;
            vp.clearExtrusionPool();
          }
          vp.appendDepositedBeads(sabBeads);
        }
        const now = performance.now();
        if (now - lastHudSyncMs >= 100) {
          lastHudSyncMs = now;
          const st = useLabStore.getState();
          const faultList = decodeFaultMask(transientTelemetry.activeFaultMask);
          const pausedOrCompleted =
            transientTelemetry.lifecycleState === SimLifecycleState.COMPLETED ||
            transientTelemetry.lifecycleState === SimLifecycleState.IDLE;
          if (
            st.playing &&
            pausedOrCompleted &&
            transientTelemetry.lifecycleState === SimLifecycleState.COMPLETED
          ) {
            st.setPlaybackState({ playing: false });
            if (st.postPrintStage === 'none') {
              st.setPostPrintStage('completed');
              vp.setPostPrintVisualStage('completed');
            }
          }
          st.syncTelemetryHud({
            lifecycleState: transientTelemetry.lifecycleState,
            currentLayer: transientTelemetry.currentLayer,
            totalLayers: Math.max(st.totalLayers, transientTelemetry.totalLayers),
            nozzlePoseMm: [...transientTelemetry.nozzlePoseMm],
            nozzleTempActual: transientTelemetry.nozzleTempActual,
            nozzleTempTarget: transientTelemetry.nozzleTempTarget,
            bedTempActual: transientTelemetry.bedTempActual,
            bedTempTarget: transientTelemetry.bedTempTarget,
            fanRpm: transientTelemetry.fanRpm,
            volumetricFlowMm3S: transientTelemetry.volumetricFlowMm3S,
            activeFaults: faultList,
            bedMeshReady: transientTelemetry.bedMeshReady,
          });
        }
      },
      onModelMetrics: (metrics) => {
        const cur = useLabStore.getState().model;
        if (!cur) return;
        useLabStore.getState().setLoadedModel({
          ...cur,
          ...metrics,
        });
      },
      onTransformChange: (nextTransform) => {
        useLabStore.setState({ transform: nextTransform });
      },
      onPostPrintStageSettled: (nextStage) => {
        const st = useLabStore.getState();
        if (nextStage === 'cleaned') {
          st.setPostPrintStage('cleaned', false);
        } else if (nextStage === 'none') {
          st.setPostPrintStage('none', false);
          st.setPlaybackState({ playing: false });
          useLabStore.setState({
            lifecycleState: SimLifecycleState.IDLE,
            currentLayer: 0,
            activeFaults: [],
            diagnostics: [],
          });
          vp.setPrintPresentationState({ isPrintingOrPaused: false });
          if (!st.isCustomGcode) {
            st.viewportActions?.startSlice();
          } else if (rawCustomGcodeRef.current) {
            loadCustomGcodeText(rawCustomGcodeRef.current, st.customGcodeName ?? 'toolpath.gcode');
          }
        }
      },
    });
    sceneRef.current = vp;

    const loadBufferIntoScene = async (
      buffer: ArrayBuffer,
      displayName: string,
      fileKey: string,
      sourceUrl: string | null,
    ) => {
      rawCustomGcodeRef.current = '';
      geometryEpochRef.current += 1;
      vp.clearActiveTimeline();
      vp.clearTreeSupportMesh();
      vp.setPrintPresentationState({ isCustomGcodeMode: false, isPrintingOrPaused: false });
      const info = await vp.loadModelFromBufferAsync(buffer, fileKey);
      const st = useLabStore.getState();
      st.setCustomGcodeMeta({
        isCustomGcode: false,
        customGcodeName: null,
        customGcodeDialect: null,
        customGcodeBoundsMm: null,
        customGcodeOutOfBounds: false,
      });
      st.setSlicingState({
        slicingStatus: 'idle',
        slicingProgress: 0,
        slicedGcode: '',
        totalLayers: 0,
      });
      st.setLoadedModel({
        id: `${displayName}-${Date.now()}`,
        name: displayName,
        sourceUrl,
        triangleCount: info.triangleCount,
        vertexCount: info.vertexCount,
        isWatertight: info.isWatertight,
        overhangRatio: 0,
        contactAreaMm2: 0,
        boundsPrinterMm: [0, 0, 0, 0, 0, 0],
      });
      vp.setOverhangThresholdDeg(st.slicer.overhangThresholdDeg);
    };

    const loadCustomGcodeText = (gcode: string, displayName: string) => {
      rawCustomGcodeRef.current = gcode;
      pendingPrintAfterSliceRef.current = false;
      firstBeadClearRef.current = false;

      const st = useLabStore.getState();
      const compiled = compileGcodeToCommandBuffer(gcode);
      const bounds = compiled.boundsMm ?? [0, 0, 0, 0, 0, 0];
      const outOfBounds =
        bounds[3] > bounds[0] &&
        (bounds[0] < -1 ||
          bounds[1] < -1 ||
          bounds[3] > st.machine.buildVolumeXMm + 1 ||
          bounds[4] > st.machine.buildVolumeYMm + 1);

      const filamentAreaMm2 = Math.PI * (st.machine.filamentDiameterMm * 0.5) ** 2;
      const density = POLYMER_PROFILES[st.slicer.polymer].densityGPerCm3;
      const grams = ((compiled.estimatedFilamentMm * filamentAreaMm2) / 1000) * density;

      vp.clearActiveTimeline();
      vp.clearTreeSupportMesh();
      vp.setPrintPresentationState({ isCustomGcodeMode: true, isPrintingOrPaused: false });

      const timeline = buildGcodeTimeline(
        compiled,
        st.slicer.lineWidthMm,
        st.slicer.layerHeightMm,
      );
      const tlInfo = vp.loadCompiledTimeline(timeline);

      st.setCustomGcodeMeta({
        isCustomGcode: true,
        customGcodeName: displayName,
        customGcodeDialect: compiled.dialect ?? 'marlin',
        customGcodeBoundsMm: bounds,
        customGcodeOutOfBounds: outOfBounds,
      });
      st.setPostPrintStage('none', tlInfo.hasSupportsOrAdhesion);
      st.setSlicingState({
        slicedGcode: gcode,
        slicingStatus: 'ready',
        slicingProgress: 1,
        slicingError: null,
        totalLayers: compiled.totalLayers,
        estimatedDurationSec: Math.round(compiled.estimatedDurationSec),
        estimatedFilamentMm: Math.round(compiled.estimatedFilamentMm),
        estimatedFilamentGrams: Math.round(grams * 10) / 10,
      });
      st.setPlaybackState({ playing: false });

      simBridge.loadGcode(
        gcode,
        st.slicer,
        st.machine,
        0,
        400,
      );
    };

    const loadSampleModel = async (url: string, name: string) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to fetch sample model: ${url}`);
      const buffer = await res.arrayBuffer();
      const fileKey = url.split('/').pop() || `${name}.stl`;
      await loadBufferIntoScene(buffer, name, fileKey, url);
    };

    const loadUploadedFile = async (file: File) => {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (ext === 'gcode' || ext === 'gco' || ext === 'g') {
        const gcode = await file.text();
        loadCustomGcodeText(gcode, file.name);
        return;
      }
      const buffer = await file.arrayBuffer();
      await loadBufferIntoScene(buffer, file.name, file.name, null);
    };

    const startWasmSlice = () => {
      const st = useLabStore.getState();
      if (st.isCustomGcode) return;
      const buffers = vp.getPrinterSpaceGeometryBuffers();
      if (!buffers) return;
      vp.clearExtrusionPool();
      vp.clearTreeSupportMesh();
      st.clearDiagnostics();
      st.setSlicingState({
        slicingStatus: 'slicing',
        slicingProgress: 0,
        slicingError: null,
        slicedGcode: '',
      });
      slicerBridge.startSlice(
        buffers.positions,
        buffers.indices,
        st.transform,
        st.slicer,
        [st.machine.buildVolumeXMm, st.machine.buildVolumeYMm],
        st.machine.autoBedLevelingEnabled,
      );
    };

    useLabStore.getState().setViewportActions({
      applyTransform: (nextTransform) => vp.applyTransform(nextTransform),
      layFlatOnBed: () => vp.layFlatOnBed(),
      jogAxis: (axis, deltaMm) => {
        simBridge.jogAxis(axis, deltaMm);
        const st = useLabStore.getState();
        const next: [number, number, number] = [...st.nozzlePoseMm];
        if (axis === 'X') next[0] = Math.max(0, Math.min(st.machine.buildVolumeXMm, next[0] + deltaMm));
        if (axis === 'Y') next[1] = Math.max(0, Math.min(st.machine.buildVolumeYMm, next[1] + deltaMm));
        if (axis === 'Z') next[2] = Math.max(0, Math.min(st.machine.buildVolumeZMm, next[2] + deltaMm));
        st.setManualNozzlePose(next);
      },
      loadSampleModel,
      loadUploadedFile,
      autoCenterCustomGcode: () => {
        const st = useLabStore.getState();
        if (!st.isCustomGcode || !rawCustomGcodeRef.current || !st.customGcodeBoundsMm) return;
        const centered = autoCenterGcodeToBed(
          rawCustomGcodeRef.current,
          st.customGcodeBoundsMm,
          st.machine.buildVolumeXMm,
          st.machine.buildVolumeYMm,
        );
        loadCustomGcodeText(centered, st.customGcodeName ?? 'centered.gcode');
      },
      exitCustomGcodeMode: () => {
        const st = useLabStore.getState();
        const sample = SAMPLE_MODELS[0];
        if (sample) {
          void loadSampleModel(sample.url, sample.name);
        } else {
          st.setCustomGcodeMeta({ isCustomGcode: false });
          vp.setPrintPresentationState({ isCustomGcodeMode: false });
        }
      },
      resetScene: () => {
        pendingPrintAfterSliceRef.current = false;
        firstBeadClearRef.current = false;
        rawCustomGcodeRef.current = '';
        simBridge.reset();
        vp.clearActiveTimeline();
        vp.clearTreeSupportMesh();
        vp.setCameraPreset('isometric');
        vp.setPrintPresentationState({
          isPrintingOrPaused: false,
          ghostReferenceEnabled: false,
          overhangInspecting: false,
          isCustomGcodeMode: false,
        });
      },
      startSlice: () => {
        pendingPrintAfterSliceRef.current = false;
        startWasmSlice();
      },
      runCalibration: (mode) => {
        const st = useLabStore.getState();
        simBridge.runCalibration(mode);
        if (mode === 'home') {
          st.setManualNozzlePose([0, 0, 0]);
          st.setHomedAtLeastOnce(true);
          st.markObjectiveComplete('home');
        } else if (mode === 'g29_probe') {
          st.markObjectiveComplete('level');
        } else if (mode === 'manual_level') {
          st.setMachineConfig({ manualLevelingCompleted: true });
          st.markObjectiveComplete('level');
        }
      },
      setPlayback: (nextPlaying, speed) => {
        const st = useLabStore.getState();
        const effectiveSpeed = speed ?? st.speedMultiplier;
        if (nextPlaying && !st.slicedGcode) {
          pendingPrintAfterSliceRef.current = true;
          if (st.slicingStatus !== 'slicing') {
            startWasmSlice();
          }
          st.setPlaybackState({ speedMultiplier: effectiveSpeed });
          return;
        }
        if (nextPlaying && st.lifecycleState === SimLifecycleState.IDLE) {
          firstBeadClearRef.current = false;
          vp.beginPrintTimeline();
          st.setPostPrintStage('none');
        }
        st.setPlaybackState({ playing: nextPlaying, speedMultiplier: effectiveSpeed });
        vp.setPrintPresentationState({
          isPrintingOrPaused:
            nextPlaying ||
            (st.lifecycleState !== SimLifecycleState.IDLE &&
              st.lifecycleState !== SimLifecycleState.COMPLETED),
        });
        simBridge.setPlayback(nextPlaying, effectiveSpeed);
      },
      scrubLayer: (layerIdx) => {
        const st = useLabStore.getState();
        if (st.postPrintStage !== 'none' && layerIdx < st.totalLayers) {
          st.setPostPrintStage('none');
          vp.setPostPrintVisualStage('none');
        }
        const nextState =
          layerIdx === 0
            ? SimLifecycleState.IDLE
            : st.playing
              ? SimLifecycleState.PRINTING
              : SimLifecycleState.PAUSED;
        transientTelemetry.lifecycleState = nextState;
        sceneRef.current?.scrubExtrusionToLayer(layerIdx);
        simBridge.scrubLayer(layerIdx);
        useLabStore.setState({
          currentLayer: layerIdx,
          lifecycleState: nextState,
          nozzlePoseMm: [...transientTelemetry.nozzlePoseMm],
        });
      },
      cleanupSupports: () => {
        useLabStore.getState().setPostPrintStage('cleaning');
        sceneRef.current?.startCleanupSupports();
      },
      removeFinishedPart: () => {
        simBridge.reset();
        sceneRef.current?.startRemoveFinishedPart();
      },
    });

    void vp.init().then(() => {
      vp.setThemeMode(useLabStore.getState().themeMode);
      const defSample = SAMPLE_MODELS[0];
      if (defSample) {
        return loadSampleModel(defSample.url, defSample.name);
      }
    });

    return () => {
      useLabStore.getState().setViewportActions(null);
      slicerBridge.dispose();
      slicerBridgeRef.current = null;
      simBridge.dispose();
      simBridgeRef.current = null;
      vp.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Sync theme mode to 3D studio backdrop
  useEffect(() => {
    sceneRef.current?.setThemeMode(themeMode);
  }, [themeMode]);

  // Reactive real-time slicing whenever Prepare settings or geometry change (non-blocking)
  useEffect(() => {
    if (!viewportActions || !model || isCustomGcode) return;
    if (
      playing ||
      (lifecycleState !== SimLifecycleState.IDLE &&
        lifecycleState !== SimLifecycleState.COMPLETED)
    ) {
      return;
    }

    const discreteKey = `${model.id}|${slicer.polymer}|${slicer.infillPattern}|${slicer.adhesionType}|${slicer.supportsEnabled}|${slicer.treeMergeDistanceMm}|${slicer.treeTipDiameterMm}`;
    const isDiscreteChange = discreteKey !== lastDiscreteKeyRef.current;
    lastDiscreteKeyRef.current = discreteKey;

    const delayMs = isDiscreteChange ? 0 : 120;
    const timer = window.setTimeout(() => {
      viewportActions.startSlice();
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    viewportActions,
    model?.id,
    isCustomGcode,
    playing,
    lifecycleState,
    transform.positionMm[0],
    transform.positionMm[1],
    transform.positionMm[2],
    transform.rotationDeg[0],
    transform.rotationDeg[1],
    transform.rotationDeg[2],
    transform.scale[0],
    transform.scale[1],
    transform.scale[2],
    slicer.layerHeightMm,
    slicer.wallCount,
    slicer.infillDensityPercent,
    slicer.infillPattern,
    slicer.adhesionType,
    slicer.brimWidthMm,
    slicer.supportsEnabled,
    slicer.overhangThresholdDeg,
    slicer.treeBranchAngleDeg,
    slicer.treeMergeDistanceMm,
    slicer.treeTipDiameterMm,
    slicer.polymer,
    slicer.nozzleTempC,
    slicer.bedTempC,
    slicer.fanPercent,
    slicer.printSpeedMmS,
    slicer.retractionDistanceMm,
    slicer.retractionSpeedMmS,
    machine.autoBedLevelingEnabled,
  ]);

  useEffect(() => {
    simBridgeRef.current?.updateMachine(machine, slicer);
    sceneRef.current?.setLiveRigControls({
      nozzleTempTarget: slicer.nozzleTempC,
      bedTempTarget: slicer.bedTempC,
      fanPercent: slicer.fanPercent,
      bedCornerOffsets: machine.bedCornerOffsets,
      zOffsetMm: machine.zOffsetMm,
    });
  }, [machine, slicer]);

  useEffect(() => {
    sceneRef.current?.setCameraPreset(cameraPreset);
  }, [cameraPreset]);

  useEffect(() => {
    sceneRef.current?.setCrossSectionHeightMm(crossSectionHeightMm);
  }, [crossSectionHeightMm]);

  useEffect(() => {
    sceneRef.current?.setTransformMode(transformMode);
  }, [transformMode]);

  useEffect(() => {
    sceneRef.current?.setOverhangThresholdDeg(slicer.overhangThresholdDeg);
  }, [slicer.overhangThresholdDeg]);

  useEffect(() => {
    sceneRef.current?.setPolymer(slicer.polymer);
  }, [slicer.polymer]);

  useEffect(() => {
    sceneRef.current?.setFilamentFinish(slicer.filamentFinish);
  }, [slicer.filamentFinish]);

  useEffect(() => {
    sceneRef.current?.setOverhangHighlight(visibility.overhangs);
    sceneRef.current?.setVisibilityFilters(visibility);
  }, [visibility]);

  useEffect(() => {
    const isPrintingOrPaused =
      playing ||
      (lifecycleState !== SimLifecycleState.IDLE &&
        lifecycleState !== SimLifecycleState.COMPLETED);
    sceneRef.current?.setPrintPresentationState({
      isPrintingOrPaused,
      ghostReferenceEnabled,
      overhangInspecting,
      isCustomGcodeMode: isCustomGcode,
    });
  }, [playing, lifecycleState, ghostReferenceEnabled, overhangInspecting, isCustomGcode]);

  useEffect(() => {
    sceneRef.current?.setBeadLod(lodMode);
  }, [lodMode]);

  const handleDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    if (!dragActive) setDragActive(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragActive(false);
  };

  const handleDrop = async (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file && viewportActions) {
      await viewportActions.loadUploadedFile(file);
    }
  };

  const formatEta = (sec: number): string => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}m ${String(s).padStart(2, '0')}s`;
  };

  const isPrintingOrPaused =
    playing ||
    (lifecycleState !== SimLifecycleState.IDLE &&
      lifecycleState !== SimLifecycleState.COMPLETED);

  return (
    <section
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative h-full w-full overflow-hidden"
    >
      {/* Full-Bleed Three.js Studio Canvas */}
      <div
        ref={mountRef}
        data-testid="viewport-canvas-container"
        className="h-full w-full"
      />

      {/* Discreet Studio HUD Readout Strip (Top Center) */}
      <div className="pointer-events-none fixed left-1/2 top-[72px] z-10 -translate-x-1/2">
        <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#E4E4E7] bg-white/80 px-3 py-1 font-mono text-[10px] text-[#52525B] shadow-xs backdrop-blur-xl tabular-nums">
          <span data-testid="fps-counter" className="font-semibold text-[#111113]">
            {fps} FPS
          </span>
          <span className="text-[#D4D4D8]">·</span>
          <button
            type="button"
            data-testid="lod-toggle-btn"
            onClick={() => setLodMode((m) => (m === 'auto' ? 4 : m === 4 ? 8 : 'auto'))}
            title="Cycle Bead LOD (Auto / 4-gon Low-End / 8-gon High)"
            className="rounded-md bg-[#F3F4F6] px-1.5 py-0.5 text-[10px] font-medium text-[#111113] transition hover:bg-[#E4E4E7]"
          >
            LOD:{lodMode === 'auto' ? 'Auto' : `${lodMode}g`}
          </button>
          <span className="text-[#D4D4D8]">·</span>
          <span>
            XYZ ({nozzlePoseMm[0].toFixed(1)}, {nozzlePoseMm[1].toFixed(1)}, {nozzlePoseMm[2].toFixed(1)})
          </span>
        </div>
      </div>

      {/* Cross-Section Z-Plane Slider (only when Layer Cut preset is active) */}
      {cameraPreset === 'cross-section' && (
        <div className="fixed left-1/2 top-28 z-10 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-[#E4E4E7] bg-white/88 px-3.5 py-1.5 text-[11px] shadow-sm backdrop-blur-xl">
          <span className="font-medium text-[#52525B]">Z-Clip:</span>
          <input
            type="range"
            min={0.4}
            max={120}
            step={0.4}
            value={crossSectionHeightMm}
            onChange={(e) => setCrossSectionHeightMm(Number.parseFloat(e.target.value))}
            className="w-32 accent-[#111113]"
          />
          <span className="font-mono font-medium text-[#111113] tabular-nums">
            {crossSectionHeightMm.toFixed(1)} mm
          </span>
        </div>
      )}

      {/* Drag-and-Drop Frosted Overlay */}
      {dragActive && (
        <div className="pointer-events-none fixed inset-6 z-40 flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-[#111113]/40 bg-white/80 backdrop-blur-md">
          <UploadCloud className="mb-2 h-8 w-8 text-[#111113]" />
          <p className="text-sm font-semibold text-[#111113]">
            Drop 3D model (.stl, .obj, .3mf) or sliced toolpath (.gcode)
          </p>
        </div>
      )}

      {/* 3-Stage Post-Print Action Bar */}
      {postPrintStage !== 'none' && (
        <div
          data-testid="post-print-bar"
          className="pointer-events-none fixed inset-x-4 bottom-[74px] z-20 flex justify-center"
        >
          <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-[#E4E4E7] bg-white/92 px-3.5 py-2 text-xs shadow-lg backdrop-blur-xl">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[#111113]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#111113]" />
              {postPrintStage === 'cleaning'
                ? 'Detaching Supports...'
                : postPrintStage === 'cleaned'
                  ? 'Supports Removed — Ready to Inspect'
                  : 'Print Complete'}
            </span>

            {postPrintStage === 'completed' && hasPrintableSupports && (
              <button
                type="button"
                data-testid="cleanup-supports-btn"
                onClick={() => viewportActions?.cleanupSupports()}
                className="flex items-center gap-1.5 rounded-xl bg-[#111113] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#27272A]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Clean Up Supports</span>
              </button>
            )}

            <button
              type="button"
              data-testid="remove-part-btn"
              onClick={() => viewportActions?.removeFinishedPart()}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold transition ${
                postPrintStage === 'cleaned' || !hasPrintableSupports
                  ? 'bg-[#111113] text-white hover:bg-[#27272A]'
                  : 'border border-[#E4E4E7] bg-white text-[#111113] hover:bg-[#F3F4F6]'
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Remove Part &amp; Start New Print</span>
            </button>

            <button
              type="button"
              data-testid="postprint-export-btn"
              onClick={() => {
                const exportBtn = document.querySelector<HTMLButtonElement>('[data-testid="export-json-btn"]');
                if (exportBtn) {
                  exportBtn.click();
                } else {
                  document.querySelector<HTMLButtonElement>('[data-testid="export-menu-btn"]')?.click();
                }
              }}
              className="flex items-center gap-1 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6] px-2.5 py-1.5 text-[11px] font-medium text-[#52525B] transition hover:bg-white hover:text-[#111113]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Inspect / Export Report</span>
            </button>
          </div>
        </div>
      )}

      {/* Minimal Floating Bottom Playback & Camera Bar */}
      <div className="pointer-events-none fixed inset-x-4 bottom-3 z-20 flex justify-center">
        <div className="pointer-events-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E4E7] bg-white/82 px-3 py-2 text-xs shadow-sm backdrop-blur-xl">
          {/* Playback Controls + Speed Pill */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="bottom-play-btn"
              onClick={() => viewportActions?.setPlayback(!playing, speedMultiplier)}
              className="flex h-7 items-center gap-1 rounded-lg bg-[#111113] px-2.5 text-[11px] font-semibold text-white transition hover:bg-[#27272A]"
            >
              {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3 fill-current" />}
              <span>{playing ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              data-testid="abort-print-btn"
              title="Stop & Reset Printhead"
              onClick={() => {
                simBridgeRef.current?.reset();
                sceneRef.current?.clearExtrusionPool();
                setPlaybackState({ playing: false });
                sceneRef.current?.setPrintPresentationState({ isPrintingOrPaused: false });
                useLabStore.setState({
                  lifecycleState: SimLifecycleState.IDLE,
                  postPrintStage: 'none',
                  currentLayer: 0,
                });
              }}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white text-[#52525B] transition hover:bg-[#F3F4F6] hover:text-[#111113]"
            >
              <Square className="h-3 w-3 fill-current" />
            </button>

            <div className="ml-1 flex items-center rounded-lg bg-[#F3F4F6] p-0.5">
              {SPEED_OPTIONS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  data-testid={`speed-${spd}x`}
                  onClick={() => viewportActions?.setPlayback(playing, spd)}
                  className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums transition ${
                    speedMultiplier === spd
                      ? 'bg-[#111113] text-white'
                      : 'text-[#52525B] hover:text-[#111113]'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          {/* Layer Scrubber + ETA */}
          <div className="flex min-w-[180px] flex-1 items-center gap-2.5">
            <span className="shrink-0 font-mono text-[11px] font-medium text-[#111113] tabular-nums">
              Layer {currentLayer} / {totalLayers}
            </span>
            <input
              type="range"
              data-testid="layer-scrubber"
              min={0}
              max={Math.max(1, totalLayers)}
              value={currentLayer}
              onChange={(e) => viewportActions?.scrubLayer(Number.parseInt(e.target.value, 10))}
              className="h-1 w-full accent-[#111113]"
            />
            <span
              data-testid="lifecycle-label"
              className="hidden md:inline-block shrink-0 rounded-md border border-[#E4E4E7] bg-[#F3F4F6] px-2 py-0.5 text-[10px] font-medium text-[#111113]"
            >
              {LIFECYCLE_LABELS[lifecycleState]}
            </span>
            <span className="hidden xl:inline shrink-0 font-mono text-[10px] text-[#71717A] tabular-nums">
              {formatEta(estimatedDurationSec)} · {(estimatedFilamentMm / 1000).toFixed(2)}m /{' '}
              {estimatedFilamentGrams.toFixed(1)}g
            </span>
          </div>

          {/* Camera Preset Pills + Optional OFF-by-Default Ghost Reference */}
          <div className="flex items-center gap-1">
            <Camera className="mr-0.5 h-3.5 w-3.5 text-[#71717A]" />
            {CAMERA_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`camera-preset-${preset.id}`}
                onClick={() => setCameraPreset(preset.id)}
                className={`rounded-lg px-2 py-1 text-[10px] font-medium transition ${
                  cameraPreset === preset.id
                    ? 'bg-[#111113] text-white'
                    : 'text-[#52525B] hover:bg-[#F3F4F6] hover:text-[#111113]'
                }`}
              >
                {preset.label}
              </button>
            ))}

            {isPrintingOrPaused && !isCustomGcode && (
              <button
                type="button"
                data-testid="ghost-reference-toggle"
                onClick={() => setGhostReferenceEnabled(!ghostReferenceEnabled)}
                title="Toggle Faint Target Ghost Silhouette"
                className={`ml-1 flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-medium transition ${
                  ghostReferenceEnabled
                    ? 'border-[#111113] bg-[#111113] text-white'
                    : 'border-[#E4E4E7] bg-white text-[#71717A] hover:text-[#111113]'
                }`}
              >
                {ghostReferenceEnabled ? (
                  <Eye className="h-3 w-3" />
                ) : (
                  <EyeOff className="h-3 w-3" />
                )}
                <span className="hidden sm:inline">Ghost</span>
              </button>
            )}

            <button
              type="button"
              data-testid="toggle-travel-filter"
              onClick={() => setVisibilityFilter('travel', !visibility.travel)}
              title="Toggle Travel Path Lines"
              className={`ml-0.5 rounded-lg border px-2 py-1 text-[10px] font-medium transition ${
                visibility.travel
                  ? 'border-[#111113] bg-[#F3F4F6] text-[#111113]'
                  : 'border-transparent text-[#71717A] hover:bg-[#F3F4F6]'
              }`}
            >
              Travel
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
