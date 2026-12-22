import { memo, useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import * as THREE from 'three';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Droplets,
  Eye,
  EyeOff,
  Fan,
  Flame,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Sun,
  UploadCloud,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  type BeadSegment,
  type CameraPreset,
  decodeFaultMask,
  type FeatureTypeValue,
  LIFECYCLE_LABELS,
  POLYMER_PROFILES,
  PRINTER_PROCESS_LABELS,
  SimLifecycleState,
  SLA_MATERIALS,
  SLS_MATERIALS,
} from '@lab/protocol';
import {
  getLiveSliceSignature,
  SAMPLE_MODELS,
  transientTelemetry,
  useLabStore,
} from '../store/useLabStore';
import { parseModelArrayBufferAsync } from '../viewport/ModelLoaders';
import type { PrinterPartMetadata } from '../viewport/PrinterRig';
import { ViewportScene } from '../viewport/ViewportScene';
import { PartInspectorTooltip } from './PartInspectorTooltip';
import { OrientationGizmo, type GizmoAxis } from './OrientationGizmo';
import {
  getStudioScene,
  registerModelForwarders,
  syncStudioTimeline,
  syncStudioTransform,
} from '../viewport/studioBridge';
import {
  autoCenterGcodeToBed,
  buildGcodeTimeline,
  compileGcodeToCommandBuffer,
} from '../workers/gcodeCompiler';
import { SimWorkerBridge } from '../workers/simBridge';
import { SlicerWorkerBridge } from '../workers/slicerBridge';

const CAMERA_PRESETS: { id: CameraPreset; label: string }[] = [
  { id: 'isometric', label: 'Isometric' },
  { id: 'nozzle', label: 'Nozzle' },
  { id: 'top', label: 'Top' },
  { id: 'cross-section', label: 'Slice Cut' },
];

const SPEED_OPTIONS = [1, 10, 50, 100];

type MachineDockTab = 'none' | 'bed' | 'temps' | 'extrusion' | 'cooling';

export const ViewportPane = memo(function ViewportPane() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<ViewportScene | null>(null);
  const simBridgeRef = useRef<SimWorkerBridge | null>(null);
  const slicerBridgeRef = useRef<SlicerWorkerBridge | null>(null);
  const pendingPrintAfterSliceRef = useRef(false);
  const pendingSendToPrinterRef = useRef(false);
  const activeSliceJobSigRef = useRef('');
  const lastCompletedSliceSigRef = useRef('');
  const compiledPlanRef = useRef<{
    signature: string;
    gcode: string;
    timeline: ReturnType<typeof buildGcodeTimeline>;
    hasSupportsOrAdhesion: boolean;
  } | null>(null);
  const firstBeadClearRef = useRef(false);
  const rawCustomGcodeRef = useRef<string>('');
  const lastDiscreteKeyRef = useRef('');

  const [lodMode, setLodMode] = useState<'auto' | 8 | 4>('auto');
  const [dragActive, setDragActive] = useState(false);
  const [machineTab, setMachineTab] = useState<MachineDockTab>('none');
  const [paperSuccessVisible, setPaperSuccessVisible] = useState(false);
  const [partInspectorInfo, setPartInspectorInfo] = useState<{
    meta: PrinterPartMetadata;
    clientX: number;
    clientY: number;
  } | null>(null);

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
  const slsPowderCleared = useLabStore((s) => s.slsPowderCleared);
  const slaIpaWashed = useLabStore((s) => s.slaIpaWashed);
  const slaUvCured = useLabStore((s) => s.slaUvCured);
  const setPostProcessFlag = useLabStore((s) => s.setPostProcessFlag);
  const themeMode = useLabStore((s) => s.themeMode);
  const viewportLayout = useLabStore((s) => s.viewportLayout);
  const paperTestSuccessAt = useLabStore((s) => s.paperTestSuccessAt);
  const filamentLoaded = useLabStore((s) => s.filamentLoaded);
  const activeFaults = useLabStore((s) => s.activeFaults);
  const gcodeTransmittedAt = useLabStore((s) => s.gcodeTransmittedAt);
  const sentSliceSignature = useLabStore((s) => s.sentSliceSignature);
  const creatorAssemblyVersion = useLabStore((s) => s.creatorAssemblyVersion);
  const modelSourceMode = useLabStore((s) => s.modelSourceMode);

  const printerProcess = useLabStore((s) => s.printerProcess);
  const slsConfig = useLabStore((s) => s.slsConfig);
  const slaConfig = useLabStore((s) => s.slaConfig);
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
  const nozzleTempActual = useLabStore((s) => s.nozzleTempActual);
  const bedTempActual = useLabStore((s) => s.bedTempActual);
  const partTempC = useLabStore((s) => s.partTempC);
  const activeMainView = useLabStore((s) => s.activeMainView);

  const setCameraPreset = useLabStore((s) => s.setCameraPreset);
  const setActiveMainView = useLabStore((s) => s.setActiveMainView);
  const setCrossSectionHeightMm = useLabStore((s) => s.setCrossSectionHeightMm);
  const setGhostReferenceEnabled = useLabStore((s) => s.setGhostReferenceEnabled);
  const setPlaybackState = useLabStore((s) => s.setPlaybackState);
  const setViewportLayout = useLabStore((s) => s.setViewportLayout);
  const setSlicerParam = useLabStore((s) => s.setSlicerParam);
  const setMachineConfig = useLabStore((s) => s.setMachineConfig);
  const setBedCornerOffset = useLabStore((s) => s.setBedCornerOffset);
  const stepZOffset = useLabStore((s) => s.stepZOffset);
  const setSlsConfig = useLabStore((s) => s.setSlsConfig);
  const setSlaConfig = useLabStore((s) => s.setSlaConfig);
  const setFilamentLoaded = useLabStore((s) => s.setFilamentLoaded);
  const triggerPaperTestSuccess = useLabStore((s) => s.triggerPaperTestSuccess);
  const viewportActions = useLabStore((s) => s.viewportActions);

  const gizmoQuatRef = useRef(new THREE.Quaternion());
  const getGizmoQuaternion = useCallback(
    () => (sceneRef.current ? sceneRef.current.getCameraQuaternion(gizmoQuatRef.current) : null),
    [],
  );
  const handleGizmoSnap = useCallback((axis: GizmoAxis) => {
    sceneRef.current?.snapCameraToAxis(axis);
  }, []);
  const handleGizmoOrbit = useCallback((dx: number, dy: number) => {
    sceneRef.current?.orbitByDelta(dx, dy);
  }, []);

  useEffect(() => {
    if (viewportLayout === 'max-model') {
      setMachineTab('none');
    }
  }, [viewportLayout]);

  // 4-second (4000 ms) Paper Test Success overlay auto-hide
  useEffect(() => {
    if (!paperTestSuccessAt) return;
    setPaperSuccessVisible(true);
    const t = window.setTimeout(() => setPaperSuccessVisible(false), 4000);
    return () => window.clearTimeout(t);
  }, [paperTestSuccessAt]);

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
          st.setActiveMainView('studio');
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
      onProgress: (info) => {
        useLabStore.getState().setSlicingState({
          slicingStatus: 'slicing',
          slicingProgress: info.progress,
          slicingStageLabel: info.detail ?? 'Slicing layer toolpaths...',
        });
      },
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
        const stNow = useLabStore.getState();
        const printerIdle = stNow.lifecycleState === SimLifecycleState.IDLE && !stNow.playing;
        stNow.setSlicingState({
          slicingStatus: 'slicing',
          slicingProgress: batch.progress,
          slicingStageLabel: `Building layers (${batch.toolpaths.layerEnd + 1}/${batch.totalLayers})...`,
          totalLayers: batch.totalLayers,
        });
        if (batch.treeBranches.segments.length > 0) {
          if (printerIdle) {
            sceneRef.current?.appendTreeSupportSegments(batch.treeBranches.segments);
          }
          getStudioScene()?.appendTreeSupportSegments(batch.treeBranches.segments);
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
          if (printerIdle) {
            sceneRef.current?.appendDepositedBeads(previewBeads);
          }
          getStudioScene()?.appendPreviewBeads(previewBeads);
        }
      },
      onDone: (done) => {
        const st = useLabStore.getState();
        st.setSlicingState({
          slicingStatus: 'ready',
          slicingProgress: 1,
          slicingStageLabel: null,
          slicingError: null,
          slicedGcode: done.fullGcode,
          totalLayers: done.totalLayers,
          estimatedDurationSec: done.estimatedDurationSec,
          estimatedFilamentMm: done.estimatedFilamentMm,
          estimatedFilamentGrams: done.estimatedFilamentGrams,
        });
        if (st.slicer.supportsEnabled && (getStudioScene()?.getTreeSupportSegmentCount() ?? 0) > 0) {
          st.markObjectiveComplete('supports');
        }
        const compiled = compileGcodeToCommandBuffer(done.fullGcode);
        const timeline = buildGcodeTimeline(
          compiled,
          st.slicer.lineWidthMm,
          st.slicer.layerHeightMm,
        );
        const hasSupports = (timeline.totalActualSupportBeads ?? 0) > 0;
        compiledPlanRef.current = {
          signature: activeSliceJobSigRef.current,
          gcode: done.fullGcode,
          timeline,
          hasSupportsOrAdhesion: hasSupports,
        };
        syncStudioTimeline(timeline);
        lastCompletedSliceSigRef.current = activeSliceJobSigRef.current;
        const printerIdle =
          st.lifecycleState === SimLifecycleState.IDLE && !st.playing && st.postPrintStage === 'none';
        if (pendingSendToPrinterRef.current) {
          pendingSendToPrinterRef.current = false;
          st.viewportActions?.sendGcodeToPrinter();
        } else if (printerIdle) {
          const tlInfo = sceneRef.current?.loadCompiledTimeline(timeline);
          st.setPostPrintStage('none', tlInfo?.hasSupportsOrAdhesion ?? false);
          simBridge.loadGcode(
            done.fullGcode,
            st.slicer,
            st.machine,
            st.model?.overhangRatio ?? 0,
            st.model?.contactAreaMm2 ?? 400,
          );
          if (st.gcodeTransmittedAt) {
            st.markGcodeTransmitted();
          }
        }
      },
      onError: (message) => {
        pendingPrintAfterSliceRef.current = false;
        pendingSendToPrinterRef.current = false;
        useLabStore.getState().setSlicingState({
          slicingStatus: 'error',
          slicingStageLabel: null,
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
        if (now - lastHudSyncMs >= 125) {
          lastHudSyncMs = now;
          const st = useLabStore.getState();
          const faultList = decodeFaultMask(transientTelemetry.activeFaultMask);
          const completed = transientTelemetry.lifecycleState === SimLifecycleState.COMPLETED;
          if (st.playing && completed) {
            st.setPlaybackState({ playing: false });
            if (st.postPrintStage === 'none') {
              st.setPostPrintStage('completed');
              vp.setPostPrintVisualStage('completed');
              st.setActiveMainView('finish');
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
        syncStudioTransform(nextTransform);
      },
      onPostPrintStageSettled: (nextStage) => {
        const st = useLabStore.getState();
        if (nextStage === 'cleaned') {
          st.setPostPrintStage('cleaned', false);
        } else if (nextStage === 'none') {
          st.setPostPrintStage('none', false);
          st.setActiveMainView('studio');
          st.setPlaybackState({ playing: false });
          useLabStore.setState({
            lifecycleState: SimLifecycleState.IDLE,
            currentLayer: 0,
            activeFaults: [],
            diagnostics: [],
            maxMeltSeverityRecorded: 0,
            meltSeverity: 0,
            heatBuildupSeverity: 0,
            maxHeatBuildupRecorded: 0,
            partTempC: 24,
            endAnalysisFloating: false,
          });
          vp.setPrintPresentationState({ isPrintingOrPaused: false });
          if (!st.isCustomGcode) {
            st.viewportActions?.startSlice();
          } else if (rawCustomGcodeRef.current) {
            loadCustomGcodeText(rawCustomGcodeRef.current, st.customGcodeName ?? 'toolpath.gcode');
          }
        }
      },
      onPartInspectorChange: (info) => {
        setPartInspectorInfo(info);
      },
    });
    sceneRef.current = vp;

    const loadBufferIntoScene = async (
      buffer: ArrayBuffer,
      displayName: string,
      fileKey: string,
      sourceUrl: string | null,
      bedOffsetMm?: [number, number],
    ) => {
      rawCustomGcodeRef.current = '';
      vp.clearActiveTimeline();
      vp.clearTreeSupportMesh();
      vp.setPrintPresentationState({ isCustomGcodeMode: false, isPrintingOrPaused: false });
      const stBefore = useLabStore.getState();
      stBefore.setSlicingState({
        slicingStatus: 'slicing',
        slicingProgress: 0.05,
        slicingStageLabel: `Parsing ${displayName}...`,
        slicingError: null,
        autoScaleNotice: null,
      });

      const parsed = await parseModelArrayBufferAsync(buffer, fileKey, {
        overhangThresholdDeg: stBefore.slicer.overhangThresholdDeg,
        onProgress: (progress, detail) => {
          useLabStore.getState().setSlicingState({
            slicingStatus: 'slicing',
            slicingProgress: progress * 0.2,
            slicingStageLabel: detail,
          });
        },
      });

      const studio = getStudioScene();
      let info: { triangleCount: number; vertexCount: number; isWatertight: boolean };
      if (studio) {
        studio.clearSlicePreview();
        vp.attachParsedModel(parsed, bedOffsetMm, true);
        info = studio.attachParsedModel(parsed, bedOffsetMm, false);
      } else {
        info = vp.attachParsedModel(parsed, bedOffsetMm, false);
      }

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
        slicingStageLabel: null,
        autoScaleNotice: parsed.autoScaleReason ?? null,
        slicedGcode: '',
        totalLayers: 0,
      });
      st.setActiveMainView('studio');
      st.setLoadedModel({
        id: `${displayName}-${Date.now()}`,
        name: displayName,
        sourceUrl,
        triangleCount: info.triangleCount,
        vertexCount: info.vertexCount,
        isWatertight: info.isWatertight,
        overhangRatio: parsed.precomputedMetrics?.overhangRatio ?? 0,
        contactAreaMm2: parsed.precomputedMetrics?.contactAreaMm2 ?? 0,
        boundsPrinterMm: parsed.precomputedMetrics?.boundsPrinterMm ?? [0, 0, 0, 0, 0, 0],
      });
      vp.setOverhangThresholdDeg(st.slicer.overhangThresholdDeg);
    };

    const loadCustomGcodeText = (gcode: string, displayName: string) => {
      rawCustomGcodeRef.current = gcode;
      pendingPrintAfterSliceRef.current = false;
      firstBeadClearRef.current = false;

      const st = useLabStore.getState();
      const compiled = compileGcodeToCommandBuffer(gcode);
      const timeline = buildGcodeTimeline(
        compiled,
        st.slicer.lineWidthMm,
        st.slicer.layerHeightMm,
      );
      if (compiled.count === 0 || timeline.segments.length === 0) {
        st.setSlicingState({
          slicingStatus: 'error',
          slicingProgress: 0,
          slicingStageLabel: null,
          slicingError: `Invalid or empty G-code (${displayName}): zero printable moves found.`,
        });
        st.setPlaybackState({ playing: false });
        return;
      }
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

      const tlInfo = vp.loadCompiledTimeline(timeline);
      syncStudioTimeline(timeline);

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
      simBridge.loadGcode(gcode, st.slicer, st.machine, 0, 400);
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
      useLabStore.getState().setModelSourceMode('import');
      await loadBufferIntoScene(buffer, file.name, file.name, null);
    };

    registerModelForwarders({
      onFile: loadUploadedFile,
      onBuffer: loadBufferIntoScene,
    });

    const startWasmSlice = () => {
      const st = useLabStore.getState();
      if (st.isCustomGcode) return;
      const jobSig = getLiveSliceSignature(st);
      if (
        st.slicingStatus === 'slicing' &&
        activeSliceJobSigRef.current === jobSig
      ) {
        return;
      }
      const buffers =
        getStudioScene()?.getPrinterSpaceGeometryBuffers() ?? vp.getPrinterSpaceGeometryBuffers();
      if (!buffers) return;
      activeSliceJobSigRef.current = jobSig;
      const printerIdle = st.lifecycleState === SimLifecycleState.IDLE && !st.playing;
      if (printerIdle) {
        vp.clearExtrusionPool();
        vp.clearTreeSupportMesh();
      }
      getStudioScene()?.clearSlicePreview();
      st.clearDiagnostics();
      st.setSlicingState({
        slicingStatus: 'slicing',
        slicingProgress: 0.04,
        slicingStageLabel: 'Preparing slicer toolpaths...',
        slicingError: null,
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
      applyTransform: (nextTransform) => {
        vp.applyTransform(nextTransform);
        syncStudioTransform(nextTransform);
      },
      layFlatOnBed: () => {
        vp.layFlatOnBed();
        getStudioScene()?.layFlatOnBed();
      },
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
        getStudioScene()?.clearSlicePreview();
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
        st.setHomedAtLeastOnce(true);
        st.markObjectiveComplete('home');
      } else if (mode === 'g29_probe') {
          st.markObjectiveComplete('level');
        } else if (mode === 'manual_level') {
          st.setMachineConfig({ manualLevelingCompleted: true });
          st.markObjectiveComplete('level');
        }
      },
      sendLiveControls: (ctrl) => {
        simBridge.sendLiveControls(ctrl);
      },
      runExtrudeAction: (action, amountMm) => {
        simBridge.runExtrudeAction(action, amountMm);
      },
      sendGcodeToPrinter: () => {
        const st = useLabStore.getState();
        const needsSupports =
          st.printerProcess !== 'sls' &&
          !st.allowUnsupportedDemo &&
          (st.supportAnalysis.needsSupports || (st.model?.overhangRatio ?? 0) > 0.04);
        if (needsSupports && !st.slicer.supportsEnabled) {
          st.triggerSupportWarningFlash();
          return;
        }
        const liveSig = getLiveSliceSignature(st);
        const staleSlice =
          !st.isCustomGcode &&
          st.model !== null &&
          liveSig !== lastCompletedSliceSigRef.current;
        if (st.slicingStatus === 'slicing' || !st.slicedGcode || staleSlice) {
          pendingSendToPrinterRef.current = true;
          if (st.slicingStatus !== 'slicing' && !st.isCustomGcode) {
            startWasmSlice();
          }
          return;
        }
        pendingSendToPrinterRef.current = false;
        simBridge.reset();
        vp.clearActiveTimeline();
        vp.clearTreeSupportMesh();
        const cachedPlan = compiledPlanRef.current;
        const timeline =
          cachedPlan && cachedPlan.signature === liveSig && cachedPlan.gcode === st.slicedGcode
            ? cachedPlan.timeline
            : buildGcodeTimeline(
                compileGcodeToCommandBuffer(st.slicedGcode),
                st.slicer.lineWidthMm,
                st.slicer.layerHeightMm,
              );
        const tlInfo = vp.loadCompiledTimeline(timeline);
        st.setPostPrintStage('none', tlInfo.hasSupportsOrAdhesion);
        st.setPlaybackState({ playing: false });
        useLabStore.setState({
          lifecycleState: SimLifecycleState.IDLE,
          currentLayer: 0,
          activeFaults: [],
          maxMeltSeverityRecorded: 0,
          meltSeverity: 0,
          heatBuildupSeverity: 0,
          maxHeatBuildupRecorded: 0,
          partTempC: 24,
        });
        vp.setPrintPresentationState({ isPrintingOrPaused: false });
        simBridge.loadGcode(
          st.slicedGcode,
          st.slicer,
          st.machine,
          st.model?.overhangRatio ?? 0,
          st.model?.contactAreaMm2 ?? 400,
        );
        simBridge.setProcessConfig(st.printerProcess, st.slsConfig, st.slaConfig);
        st.markGcodeTransmitted();
        st.setActiveMainView('studio');
        st.setViewportLayout('max-printer');
      },
      setPlayback: (nextPlaying, speed) => {
        const st = useLabStore.getState();
        const effectiveSpeed = speed ?? st.speedMultiplier;
        if (nextPlaying) {
          const needsSupports =
            st.printerProcess !== 'sls' &&
            !st.allowUnsupportedDemo &&
            (st.supportAnalysis.needsSupports || (st.model?.overhangRatio ?? 0) > 0.04);
          if (needsSupports && !st.slicer.supportsEnabled) {
            st.triggerSupportWarningFlash();
            return;
          }
        }
        if (nextPlaying && !st.slicedGcode) {
          pendingPrintAfterSliceRef.current = true;
          if (st.slicingStatus !== 'slicing') {
            startWasmSlice();
          }
          st.setPlaybackState({ speedMultiplier: effectiveSpeed });
          return;
        }
        if (nextPlaying && st.printerProcess === 'fdm') {
          const polyCheck = POLYMER_PROFILES[st.slicer.polymer];
          if (st.slicer.nozzleTempC < polyCheck.minMeltNozzleTemp) {
            simBridge.sendLiveControls({ nozzleTempTarget: st.slicer.nozzleTempC });
            st.pushDiagnostic({
              id: `ui-undermelt-${Date.now()}`,
              timestampSec: Math.round(transientTelemetry.simTimeSec * 10) / 10,
              layerIdx: st.currentLayer,
              faultType: 'under_melt',
              severity: 'critical',
              title: `Temperature Below ${polyCheck.id} Melt Point`,
              message: `Temperature too low to melt ${polyCheck.id} — increase head temperature above ${polyCheck.minMeltNozzleTemp}°C.`,
              rootCauseHint: `Raise Nozzle Temperature to >= ${polyCheck.recommendedNozzleTemp}°C before starting print.`,
            });
            return;
          }
        }
        if (nextPlaying && st.lifecycleState === SimLifecycleState.IDLE) {
          firstBeadClearRef.current = false;
          vp.beginPrintTimeline();
          st.setPostPrintStage('none');
          st.setActiveMainView('studio');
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
          st.setActiveMainView('studio');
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
        const st = useLabStore.getState();
        if (!st.hasPrintableSupports || (!st.slicer.supportsEnabled && !st.isCustomGcode)) {
          return;
        }
        st.setPostPrintStage('cleaning', false);
        sceneRef.current?.startCleanupSupports(st.slicer.supportsEnabled || st.isCustomGcode);
      },
      removeFinishedPart: () => {
        simBridge.reset();
        useLabStore.setState({
          slsPowderCleared: false,
          slaIpaWashed: false,
          slaUvCured: false,
        });
        sceneRef.current?.startRemoveFinishedPart();
      },
      triggerFinishPostProcess: (mode) => {
        const vpScene = sceneRef.current;
        if (!vpScene) return;
        vpScene.startFinishPostProcess(mode, () => {
          const store = useLabStore.getState();
          if (mode === 'sls_dust') store.setPostProcessFlag('slsPowderCleared', true);
          else if (mode === 'sla_wash') store.setPostProcessFlag('slaIpaWashed', true);
          else if (mode === 'sla_cure') store.setPostProcessFlag('slaUvCured', true);
        });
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
      registerModelForwarders(null);
      useLabStore.getState().setViewportActions(null);
      slicerBridge.dispose();
      slicerBridgeRef.current = null;
      simBridge.dispose();
      simBridgeRef.current = null;
      vp.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setThemeMode(themeMode);
  }, [themeMode]);

  useEffect(() => {
    setMachineTab('none');
    setPartInspectorInfo(null);
    simBridgeRef.current?.setProcessConfig(
      printerProcess,
      useLabStore.getState().slsConfig,
      useLabStore.getState().slaConfig,
    );
    sceneRef.current?.setPrinterProcess(printerProcess);
  }, [printerProcess]);

  useEffect(() => {
    const finishVisible = activeMainView === 'finish' && postPrintStage !== 'none';
    sceneRef.current?.setFinishStageActive(finishVisible, {
      slsPowderCleared,
      slaUvCured,
    });
  }, [activeMainView, postPrintStage, printerProcess, slsPowderCleared, slaIpaWashed, slaUvCured]);

  useEffect(() => {
    sceneRef.current?.setLiveSlsConfig(slsConfig);
    sceneRef.current?.setLiveSlaConfig(slaConfig);
    simBridgeRef.current?.setProcessConfig(printerProcess, slsConfig, slaConfig);
  }, [printerProcess, slsConfig, slaConfig]);

  useEffect(() => {
    sceneRef.current?.setSurfaceQuality(printerProcess, {
      layerHeightMm: slicer.layerHeightMm,
      cured: slaUvCured,
      finish: slicer.filamentFinish,
    });
  }, [printerProcess, slicer.layerHeightMm, slicer.filamentFinish, slaUvCured]);

  // Reactive real-time slicing whenever any Model/Slicer setting changes (0ms toggles, ~80ms sliders)
  useEffect(() => {
    if (!viewportActions || !model || isCustomGcode || postPrintStage !== 'none') {
      return;
    }

    const discreteKey = `${model.id}|${slicer.polymer}|${slicer.infillPattern}|${slicer.supportsEnabled}|${slicer.supportStyle}|${slicer.treeMergeDistanceMm}|${slicer.treeTipDiameterMm}`;
    const isDiscreteChange = discreteKey !== lastDiscreteKeyRef.current;
    lastDiscreteKeyRef.current = discreteKey;

    const delayMs = isDiscreteChange ? 0 : 80;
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
    postPrintStage,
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
    slicer.infillAngleDeg,
    slicer.supportsEnabled,
    slicer.supportStyle,
    slicer.supportDensityPercent,
    slicer.overhangThresholdDeg,
    slicer.treeBranchAngleDeg,
    slicer.treeMergeDistanceMm,
    slicer.treeTipDiameterMm,
    slicer.polymer,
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
    sceneRef.current?.setVisibilityFilters({
      perimeters: visibility.perimeters,
      infill: visibility.infill,
      supports: visibility.supports,
    });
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
  const poly = POLYMER_PROFILES[slicer.polymer];
  const slsMat = SLS_MATERIALS[slsConfig.material];
  const slaMat = SLA_MATERIALS[slaConfig.material];
  const isFinishStageActive = activeMainView === 'finish' && postPrintStage !== 'none';
  const isPostPrintCooling =
    isFinishStageActive ||
    postPrintStage !== 'none' ||
    lifecycleState === SimLifecycleState.FINISHING ||
    lifecycleState === SimLifecycleState.COMPLETED ||
    lifecycleState === SimLifecycleState.COOLDOWN;
  const underMeltActive =
    printerProcess === 'fdm' &&
    !isPostPrintCooling &&
    (activeFaults.includes('under_melt') || slicer.nozzleTempC < poly.minMeltNozzleTemp);
  const overheatActive =
    printerProcess === 'fdm' &&
    !isPostPrintCooling &&
    (activeFaults.includes('overheat_nozzle') ||
      activeFaults.includes('overheat_bed') ||
      slicer.nozzleTempC > poly.overheatNozzleTemp ||
      slicer.bedTempC > poly.overheatBedTemp);
  const fanOffWarningActive =
    printerProcess === 'fdm' &&
    !isPostPrintCooling &&
    lifecycleState === SimLifecycleState.PRINTING &&
    (activeFaults.includes('heat_buildup') ||
      (currentLayer >= 1 && slicer.fanPercent === 0 && poly.id === 'PLA'));
  const liveSliceSignature = getLiveSliceSignature({
    printerProcess,
    model,
    creatorAssemblyVersion,
    modelSourceMode,
    transform,
    slicer,
    machine,
  });
  const settingsChangedWhileActive =
    Boolean(gcodeTransmittedAt && sentSliceSignature) &&
    liveSliceSignature !== sentSliceSignature &&
    (playing || lifecycleState !== SimLifecycleState.IDLE);

  return (
    <section
      data-testid="printer-viewport-pane"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex h-full w-full flex-col overflow-hidden rounded-2xl border border-[#E4E4E7] bg-white shadow-sm"
    >
      {/* Viewport B Header */}
      <div className="z-10 flex shrink-0 items-center justify-between gap-2 border-b border-[#E4E4E7] bg-white/95 px-3 py-2 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2 font-mono text-[10px] text-[#52525B] tabular-nums">
          <span className="font-sans text-xs font-semibold text-[#111113]">
            {PRINTER_PROCESS_LABELS[printerProcess]}
          </span>
          <span className="text-[#D4D4D8]">·</span>
          <span data-testid="fps-counter" className="font-semibold text-[#111113]">
            {fps} FPS
          </span>
          <span className="hidden sm:inline text-[#D4D4D8]">·</span>
          <span className="hidden sm:inline">
            XYZ ({nozzlePoseMm[0].toFixed(1)}, {nozzlePoseMm[1].toFixed(1)},{' '}
            {nozzlePoseMm[2].toFixed(1)})
          </span>
        </div>

        {!isFinishStageActive && (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-testid="lod-toggle-btn"
              onClick={() => setLodMode((m) => (m === 'auto' ? 4 : m === 4 ? 8 : 'auto'))}
              className="rounded-lg border border-[#E4E4E7] bg-[#F3F4F6] px-2 py-1 font-mono text-[10px] font-medium text-[#111113] hover:bg-white"
            >
              LOD:{lodMode === 'auto' ? 'Auto' : `${lodMode}g`}
            </button>

            <button
              type="button"
              data-testid="maximize-printer-btn"
              onClick={() =>
                setViewportLayout(viewportLayout === 'max-printer' ? 'split' : 'max-printer')
              }
              title={viewportLayout === 'max-printer' ? 'Restore Split View' : 'Maximize 3D Printer'}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white text-[#52525B] hover:bg-[#F3F4F6] hover:text-[#111113]"
            >
              {viewportLayout === 'max-printer' ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              data-testid="minimize-printer-btn"
              onClick={() => setViewportLayout('max-model')}
              title="Minimize 3D Printer"
              className="flex h-7 items-center rounded-lg border border-[#E4E4E7] bg-white px-2 text-[10px] font-medium text-[#52525B] hover:bg-[#F3F4F6] hover:text-[#111113]"
            >
              Min
            </button>
          </div>
        )}
      </div>

      {/* Main 3D Canvas Stage */}
      <div className="relative min-h-[260px] flex-1">
        <div
          ref={mountRef}
          data-testid="viewport-canvas-container"
          className="h-full w-full"
        />
        <OrientationGizmo
          visible={
            !(activeMainView === 'finish' && postPrintStage !== 'none') &&
            viewportLayout !== 'max-model'
          }
          testIdPrefix="printer"
          getCameraQuaternion={getGizmoQuaternion}
          onSnapAxis={handleGizmoSnap}
          onOrbitDelta={handleGizmoOrbit}
        />

        {/* Real-Time Overheating / Stopped-Fan / Stale-Settings Banner */}
        {settingsChangedWhileActive && (
          <div
            data-testid="settings-changed-banner"
            className="absolute inset-x-3 top-3 z-20 mx-auto flex max-w-md items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50/95 px-3 py-1.5 text-[11px] font-medium text-amber-900 shadow-md backdrop-blur-md dark:border-amber-500/40 dark:bg-amber-950/90 dark:text-amber-100"
          >
            <span className="truncate font-semibold">
              Settings Changed — Re-Send to Printer
            </span>
            <button
              type="button"
              data-testid="resend-to-printer-btn"
              onClick={() => viewportActions?.sendGcodeToPrinter()}
              className="shrink-0 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[10px] font-semibold text-[var(--accent-fg)] transition hover:opacity-90"
            >
              Re-Send
            </button>
          </div>
        )}

        {(underMeltActive || overheatActive || fanOffWarningActive) && (
          <div
            data-testid={
              underMeltActive
                ? 'undermelt-error-banner'
                : overheatActive
                  ? 'overheat-warning-banner'
                  : 'fan-off-warning-banner'
            }
            className={`absolute inset-x-3 ${settingsChangedWhileActive ? 'top-14' : 'top-3'} z-20 mx-auto flex max-w-md items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-medium shadow-md backdrop-blur-md ${
              underMeltActive || overheatActive
                ? 'border-red-300 bg-red-50/95 text-red-900 dark:border-red-500/40 dark:bg-red-950/85 dark:text-red-100'
                : 'border-amber-300 bg-amber-50/95 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/85 dark:text-amber-100'
            }`}
          >
            <AlertTriangle
              className={`h-4 w-4 shrink-0 ${underMeltActive || overheatActive ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}
            />
            <span>
              {underMeltActive ? (
                <>
                  Temperature too low to melt {poly.id} — increase head temperature above{' '}
                  {poly.minMeltNozzleTemp}°C.
                </>
              ) : overheatActive ? (
                <>
                  <strong>Overheating Detected:</strong> {poly.id} exceeds safe thermal limit (
                  {poly.minNozzleTemp}–{poly.maxNozzleTemp}°C noz / {poly.minBedTemp}–{poly.maxBedTemp}°C
                  bed). Structure is melting — reduce temperature!
                </>
              ) : (
                <>
                  <strong>Cooling fan is OFF:</strong> heat buildup ({Math.round(partTempC)}°C part) may
                  cause drooping/melting on {poly.id} layers.
                </>
              )}
            </span>
          </div>
        )}

        {/* 4-Second (4000 ms) Paper Test Success Flash Notification */}
        {paperSuccessVisible && (
          <div
            data-testid="paper-test-success"
            className="absolute inset-x-4 top-14 z-30 mx-auto flex max-w-xs items-center justify-center gap-2 rounded-2xl border border-emerald-400 bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-xl"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>Success — Bed Level &amp; Paper Gap Calibrated!</span>
          </div>
        )}

        {/* Drag-and-Drop Overlay */}
        {dragActive && (
          <div className="pointer-events-none absolute inset-4 z-30 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#111113]/40 bg-white/80 backdrop-blur-md">
            <UploadCloud className="mb-2 h-8 w-8 text-[#111113]" />
            <p className="text-xs font-semibold text-[#111113]">
              Drop 3D model or .gcode file to slice &amp; print
            </p>
          </div>
        )}

        {/* 7-Second Hover Part Inspector Dialog (FDM / SLS / SLA) */}
        <PartInspectorTooltip
          meta={partInspectorInfo?.meta ?? null}
          clientX={partInspectorInfo?.clientX ?? 0}
          clientY={partInspectorInfo?.clientY ?? 0}
          containerRect={mountRef.current ? mountRef.current.getBoundingClientRect() : null}
          onClose={() => {
            setPartInspectorInfo(null);
            sceneRef.current?.dismissHoverInspector();
          }}
        />

        {/* Cross-Section Z-Plane Slider */}
        {cameraPreset === 'cross-section' && (
          <div className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#E4E4E7] bg-white/92 px-3 py-1 text-[11px] shadow-sm backdrop-blur-md">
            <span className="font-medium text-[#52525B]">Z-Clip:</span>
            <input
              type="range"
              min={0.4}
              max={120}
              step={0.4}
              value={crossSectionHeightMm}
              onChange={(e) => setCrossSectionHeightMm(Number.parseFloat(e.target.value))}
              className="w-28 accent-[#111113]"
            />
            <span className="font-mono font-medium text-[#111113] tabular-nums">
              {crossSectionHeightMm.toFixed(1)}mm
            </span>
          </div>
        )}

        {/* 3-Stage Post-Print Action Bar */}
        {postPrintStage !== 'none' && (
          <div
            data-testid="post-print-bar"
            className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center"
          >
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-[#E4E4E7] bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur-xl">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[#111113]">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#111113]" />
                {postPrintStage === 'cleaning'
                  ? 'Detaching Supports...'
                  : postPrintStage === 'cleaned'
                    ? 'Supports Removed'
                    : 'Print Complete'}
              </span>

              {postPrintStage === 'completed' &&
                printerProcess === 'sls' &&
                !slsPowderCleared && (
                  <button
                    type="button"
                    data-testid="bar-clear-powder-btn"
                    onClick={() => viewportActions?.triggerFinishPostProcess('sls_dust')}
                    className="touch-target flex items-center gap-1 rounded-xl bg-[#111113] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#27272A]"
                  >
                    <Sparkles className="h-3 w-3" />
                    Clear Powder / Dust
                  </button>
                )}

              {postPrintStage === 'completed' &&
                printerProcess === 'sla' &&
                !slaIpaWashed && (
                  <button
                    type="button"
                    data-testid="bar-ipa-wash-btn"
                    onClick={() => viewportActions?.triggerFinishPostProcess('sla_wash')}
                    className="touch-target flex items-center gap-1 rounded-xl bg-[#111113] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#27272A]"
                  >
                    Dip in IPA Wash Tank
                  </button>
                )}

              {postPrintStage === 'completed' &&
                printerProcess === 'sla' &&
                slaIpaWashed &&
                !slaUvCured && (
                  <button
                    type="button"
                    data-testid="bar-uv-cure-btn"
                    onClick={() => viewportActions?.triggerFinishPostProcess('sla_cure')}
                    className="touch-target flex items-center gap-1 rounded-xl bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                  >
                    Cure in UV Chamber
                  </button>
                )}

              {postPrintStage === 'completed' && hasPrintableSupports && (
                <button
                  type="button"
                  data-testid="cleanup-supports-btn"
                  onClick={() => {
                    void setPostProcessFlag;
                    viewportActions?.cleanupSupports();
                  }}
                  className="touch-target flex items-center gap-1 rounded-xl bg-[#111113] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#27272A]"
                >
                  <Sparkles className="h-3 w-3" />
                  Remove Supports
                </button>
              )}

              {activeMainView !== 'finish' && (
                <button
                  type="button"
                  data-testid="show-analysis-btn"
                  onClick={() => setActiveMainView('finish')}
                  className="touch-target flex items-center gap-1 rounded-xl border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111113] hover:bg-[#F3F4F6]"
                >
                  Show Analysis
                </button>
              )}

              <button
                type="button"
                data-testid="remove-part-btn"
                onClick={() => viewportActions?.removeFinishedPart()}
                className="touch-target flex items-center gap-1 rounded-xl border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111113] hover:bg-[#F3F4F6]"
              >
                <RotateCcw className="h-3 w-3" />
                Remove Part &amp; Start New Print
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Real-World 3D Printer Operational Machine Controls Dock (Hidden on Finish Stage) */}
      {!isFinishStageActive && (
        <div className="z-10 max-h-[45%] shrink-0 overflow-y-auto border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 backdrop-blur-md md:max-h-none md:overflow-visible">
        {/* Process-Adaptive Operational Machine Controls Dock */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            data-testid="printer-machine-tabs"
            className="flex flex-wrap items-center gap-1 rounded-xl bg-[#F3F4F6] p-0.5"
          >
            {printerProcess === 'fdm' &&
              (
                [
                  ['bed', 'Bed Level', Wrench],
                  ['temps', 'Temps', Flame],
                  ['extrusion', 'Extrusion', Droplets],
                  ['cooling', 'Cooling', Fan],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`machine-tab-${id}`}
                  onClick={() => setMachineTab((cur) => (cur === id ? 'none' : id))}
                  className={`touch-target flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    machineTab === id
                      ? 'bg-[#111113] text-white shadow-xs'
                      : 'text-[#52525B] hover:text-[#111113]'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              ))}

            {printerProcess === 'sls' &&
              (
                [
                  ['bed', 'Laser', Zap],
                  ['temps', 'Pre-Heat', Flame],
                  ['extrusion', 'Recoater', Wrench],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`sls-tab-${id}`}
                  onClick={() => setMachineTab((cur) => (cur === id ? 'none' : id))}
                  className={`touch-target flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    machineTab === id
                      ? 'bg-[#111113] text-white shadow-xs'
                      : 'text-[#52525B] hover:text-[#111113]'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              ))}

            {printerProcess === 'sla' &&
              (
                [
                  ['bed', 'Exposure', Sun],
                  ['temps', 'Z-Lift', Wrench],
                  ['extrusion', 'Resin Vat', Droplets],
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`sla-tab-${id}`}
                  onClick={() => setMachineTab((cur) => (cur === id ? 'none' : id))}
                  className={`touch-target flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    machineTab === id
                      ? 'bg-[#111113] text-white shadow-xs'
                      : 'text-[#52525B] hover:text-[#111113]'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              ))}
          </div>

          <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#52525B] tabular-nums">
            {printerProcess === 'fdm' && (
              <>
                <span>
                  N:{Math.round(nozzleTempActual)}/{slicer.nozzleTempC}°C
                </span>
                <span>·</span>
                <span>
                  B:{Math.round(bedTempActual)}/{slicer.bedTempC}°C
                </span>
                <span>·</span>
                <span>Fan:{slicer.fanPercent}%</span>
              </>
            )}
            {printerProcess === 'sls' && (
              <>
                <span>{slsMat.id}</span>
                <span>·</span>
                <span>{slsConfig.laserPowerW}W</span>
                <span>·</span>
                <span>Pre-Heat:{slsConfig.bedPreheatC}°C</span>
                <span>·</span>
                <span>Scan:{slsConfig.scanSpeedMmS}mm/s</span>
              </>
            )}
            {printerProcess === 'sla' && (
              <>
                <span>{slaMat.name.split(' ')[0]}</span>
                <span>·</span>
                <span>{slaConfig.wavelengthNm}nm UV</span>
                <span>·</span>
                <span>Exp:{slaConfig.exposureTimeS.toFixed(1)}s</span>
                <span>·</span>
                <span>Lift:{slaConfig.liftHeightMm.toFixed(1)}mm</span>
              </>
            )}
          </div>
        </div>

        {/* Process-Adaptive Machine Drawer Content */}
        {printerProcess === 'sls' && machineTab === 'bed' && (
          <div className="mt-2 grid gap-3 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5 sm:grid-cols-2">
            <label className="block">
              <div className="flex justify-between text-[11px] font-medium text-[#111113]">
                <span>Laser Power</span>
                <span className="font-mono tabular-nums">{slsConfig.laserPowerW} W</span>
              </div>
              <input
                type="range"
                data-testid="sls-laser-power-slider"
                min={15}
                max={400}
                step={5}
                value={slsConfig.laserPowerW}
                onChange={(e) => setSlsConfig({ laserPowerW: Number.parseInt(e.target.value, 10) })}
                className="mt-1 w-full accent-[#111113]"
              />
            </label>
            <label className="block">
              <div className="flex justify-between text-[11px] font-medium text-[#111113]">
                <span>Galvo Scan Speed</span>
                <span className="font-mono tabular-nums">{slsConfig.scanSpeedMmS} mm/s</span>
              </div>
              <input
                type="range"
                data-testid="sls-scan-speed-slider"
                min={600}
                max={5000}
                step={100}
                value={slsConfig.scanSpeedMmS}
                onChange={(e) => setSlsConfig({ scanSpeedMmS: Number.parseInt(e.target.value, 10) })}
                className="mt-1 w-full accent-[#111113]"
              />
            </label>
          </div>
        )}

        {printerProcess === 'sls' && machineTab === 'temps' && (
          <div className="mt-2 grid gap-3 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5 sm:grid-cols-2">
            <label className="block">
              <div className="flex justify-between text-[11px] font-medium text-[#111113]">
                <span>Powder Bed Pre-Heat</span>
                <span className="font-mono tabular-nums">{slsConfig.bedPreheatC}°C</span>
              </div>
              <input
                type="range"
                data-testid="sls-bed-preheat-slider"
                min={100}
                max={220}
                step={2}
                value={slsConfig.bedPreheatC}
                onChange={(e) => setSlsConfig({ bedPreheatC: Number.parseInt(e.target.value, 10) })}
                className="mt-1 w-full accent-[#111113]"
              />
            </label>
            <label className="block">
              <div className="flex justify-between text-[11px] font-medium text-[#111113]">
                <span>Sinter Chamber Target</span>
                <span className="font-mono tabular-nums">{slsConfig.chamberTempTargetC}°C</span>
              </div>
              <input
                type="range"
                data-testid="sls-chamber-temp-slider"
                min={100}
                max={220}
                step={2}
                value={slsConfig.chamberTempTargetC}
                onChange={(e) =>
                  setSlsConfig({ chamberTempTargetC: Number.parseInt(e.target.value, 10) })
                }
                className="mt-1 w-full accent-[#111113]"
              />
            </label>
          </div>
        )}

        {printerProcess === 'sls' && machineTab === 'extrusion' && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5">
            <label className="flex min-w-[200px] flex-1 items-center gap-2 text-[11px]">
              <span className="font-medium text-[#111113]">Recoater Speed:</span>
              <input
                type="range"
                data-testid="sls-recoater-speed-slider"
                min={50}
                max={250}
                step={10}
                value={slsConfig.recoaterSpeedMmS}
                onChange={(e) =>
                  setSlsConfig({ recoaterSpeedMmS: Number.parseInt(e.target.value, 10) })
                }
                className="max-w-[220px] flex-1 accent-[#111113]"
              />
              <span className="font-mono font-semibold tabular-nums">
                {slsConfig.recoaterSpeedMmS} mm/s
              </span>
            </label>
            <button
              type="button"
              data-testid="sls-home-piston-btn"
              onClick={() => viewportActions?.runCalibration('home')}
              className="rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111113] hover:bg-[#F3F4F6]"
            >
              Reset Build Piston
            </button>
          </div>
        )}

        {printerProcess === 'sla' && machineTab === 'bed' && (
          <div className="mt-2 grid gap-3 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5 sm:grid-cols-3">
            <label className="block">
              <div className="flex justify-between text-[11px] font-medium text-[#111113]">
                <span>Exposure Time</span>
                <span className="font-mono tabular-nums">{slaConfig.exposureTimeS.toFixed(1)} s</span>
              </div>
              <input
                type="range"
                data-testid="sla-exposure-slider"
                min={1.0}
                max={6.0}
                step={0.2}
                value={slaConfig.exposureTimeS}
                onChange={(e) =>
                  setSlaConfig({ exposureTimeS: Number.parseFloat(e.target.value) })
                }
                className="mt-1 w-full accent-[#111113]"
              />
            </label>
            <label className="block">
              <div className="flex justify-between text-[11px] font-medium text-[#111113]">
                <span>Bottom Exposure</span>
                <span className="font-mono tabular-nums">{slaConfig.bottomExposureS} s</span>
              </div>
              <input
                type="range"
                data-testid="sla-bottom-exposure-slider"
                min={10}
                max={60}
                step={2}
                value={slaConfig.bottomExposureS}
                onChange={(e) =>
                  setSlaConfig({ bottomExposureS: Number.parseInt(e.target.value, 10) })
                }
                className="mt-1 w-full accent-[#111113]"
              />
            </label>
            <div className="flex items-end justify-between gap-2">
              <div className="text-[10px] text-[#52525B]">
                LED Array: <strong className="text-[#111113]">405 nm UV</strong>
              </div>
              <button
                type="button"
                data-testid="sla-uv-test-btn"
                onClick={() => setSlaConfig({ uvTestActive: !slaConfig.uvTestActive })}
                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                  slaConfig.uvTestActive
                    ? 'bg-indigo-600 text-white'
                    : 'border border-[#E4E4E7] bg-white text-[#111113] hover:bg-[#F3F4F6]'
                }`}
              >
                {slaConfig.uvTestActive ? '405nm UV ON' : 'Test 405nm UV'}
              </button>
            </div>
          </div>
        )}

        {printerProcess === 'sla' && machineTab === 'temps' && (
          <div className="mt-2 grid gap-3 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5 sm:grid-cols-3">
            <label className="block">
              <div className="flex justify-between text-[11px] font-medium text-[#111113]">
                <span>Lift Height</span>
                <span className="font-mono tabular-nums">{slaConfig.liftHeightMm.toFixed(1)} mm</span>
              </div>
              <input
                type="range"
                data-testid="sla-lift-height-slider"
                min={3}
                max={12}
                step={0.5}
                value={slaConfig.liftHeightMm}
                onChange={(e) => setSlaConfig({ liftHeightMm: Number.parseFloat(e.target.value) })}
                className="mt-1 w-full accent-[#111113]"
              />
            </label>
            <label className="block">
              <div className="flex justify-between text-[11px] font-medium text-[#111113]">
                <span>Lift Speed</span>
                <span className="font-mono tabular-nums">{slaConfig.liftSpeedMmS} mm/s</span>
              </div>
              <input
                type="range"
                data-testid="sla-lift-speed-slider"
                min={25}
                max={120}
                step={5}
                value={slaConfig.liftSpeedMmS}
                onChange={(e) => setSlaConfig({ liftSpeedMmS: Number.parseInt(e.target.value, 10) })}
                className="mt-1 w-full accent-[#111113]"
              />
            </label>
            <div className="flex items-end justify-end gap-1.5">
              <button
                type="button"
                data-testid="sla-hood-toggle-btn"
                onClick={() => setSlaConfig({ uvHoodClosed: !slaConfig.uvHoodClosed })}
                className="rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#111113] hover:bg-[#F3F4F6]"
              >
                {slaConfig.uvHoodClosed ? 'Open UV Hood' : 'Close UV Hood'}
              </button>
            </div>
          </div>
        )}

        {printerProcess === 'sla' && machineTab === 'extrusion' && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5">
            <label className="flex min-w-[200px] flex-1 items-center gap-2 text-[11px]">
              <span className="font-medium text-[#111113]">Resin Vat Temp:</span>
              <input
                type="range"
                data-testid="sla-vat-temp-slider"
                min={20}
                max={40}
                step={1}
                value={slaConfig.vatTempTargetC}
                onChange={(e) =>
                  setSlaConfig({ vatTempTargetC: Number.parseInt(e.target.value, 10) })
                }
                className="max-w-[200px] flex-1 accent-[#111113]"
              />
              <span className="font-mono font-semibold tabular-nums">{slaConfig.vatTempTargetC}°C</span>
            </label>
            <span className="text-[10px] text-[#52525B]">
              FEP Peel Film Tension: <strong className="text-[#111113]">Nominal</strong>
            </span>
          </div>
        )}

        {/* Active FDM Machine Control Drawer Content */}
        {printerProcess === 'fdm' && machineTab === 'bed' && (
          <div className="mt-2 grid gap-2 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  data-testid="home-g28-btn"
                  onClick={() => viewportActions?.runCalibration('home')}
                  className="rounded-lg border border-[#E4E4E7] bg-white py-1.5 text-[11px] font-semibold text-[#111113] hover:bg-[#F3F4F6]"
                >
                  Home (G28)
                </button>
                <button
                  type="button"
                  data-testid="probe-g29-btn"
                  onClick={() => viewportActions?.runCalibration('g29_probe')}
                  className="rounded-lg border border-[#E4E4E7] bg-white py-1.5 text-[11px] font-semibold text-[#111113] hover:bg-[#F3F4F6]"
                >
                  Probe (G29)
                </button>
                <button
                  type="button"
                  data-testid="paper-test-verify-btn"
                  onClick={() => {
                    viewportActions?.runCalibration('manual_level');
                    setMachineConfig({ zOffsetMm: 0.0 });
                    triggerPaperTestSuccess();
                  }}
                  className="rounded-lg bg-[#111113] py-1.5 text-[11px] font-semibold text-white hover:bg-[#27272A]"
                >
                  Paper Test
                </button>
              </div>
              <div className="flex items-center justify-between gap-1 text-[10px]">
                <span className="text-[#52525B]">Z-Offset ({machine.zOffsetMm.toFixed(2)}mm)</span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    data-testid="zoffset-down-btn"
                    onClick={() => stepZOffset(-0.02)}
                    className="rounded border border-[#E4E4E7] bg-white px-2 py-0.5 font-mono"
                  >
                    -0.02
                  </button>
                  <button
                    type="button"
                    data-testid="zoffset-up-btn"
                    onClick={() => stepZOffset(0.02)}
                    className="rounded border border-[#E4E4E7] bg-white px-2 py-0.5 font-mono"
                  >
                    +0.02
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-6 gap-1 font-mono text-[10px]">
                {(['X', 'Y', 'Z'] as const).flatMap((axis) => [
                  <button
                    key={`${axis}-`}
                    type="button"
                    data-testid={`jog-${axis}-minus`}
                    onClick={() => viewportActions?.jogAxis(axis, -10)}
                    className="rounded border border-[#E4E4E7] bg-white py-1 text-[#52525B] hover:text-[#111113]"
                  >
                    -{axis}
                  </button>,
                  <button
                    key={`${axis}+`}
                    type="button"
                    data-testid={`jog-${axis}-10`}
                    onClick={() => viewportActions?.jogAxis(axis, 10)}
                    className="rounded border border-[#E4E4E7] bg-white py-1 text-[#52525B] hover:text-[#111113]"
                  >
                    +{axis}
                  </button>,
                ])}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['frontLeftMm', 'FL Corner'],
                  ['frontRightMm', 'FR Corner'],
                  ['backLeftMm', 'BL Corner'],
                  ['backRightMm', 'BR Corner'],
                ] as const
              ).map(([corner, label]) => (
                <label key={corner} className="block text-[10px] text-[#52525B]">
                  <div className="flex justify-between">
                    <span>{label}</span>
                    <span className="font-mono tabular-nums">
                      {machine.bedCornerOffsets[corner].toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-0.4}
                    max={0.4}
                    step={0.02}
                    value={machine.bedCornerOffsets[corner]}
                    onChange={(e) => setBedCornerOffset(corner, Number.parseFloat(e.target.value))}
                    className="w-full accent-[#111113]"
                  />
                </label>
              ))}
            </div>
          </div>
        )}

        {printerProcess === 'fdm' && machineTab === 'temps' && (
          <div className="mt-2 grid gap-3 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5 sm:grid-cols-2">
            <label className="block">
              <div className="flex justify-between text-[11px] font-medium text-[#111113]">
                <span>Head (Nozzle) Temp Target</span>
                <span className="font-mono tabular-nums">
                  {slicer.nozzleTempC}°C (Safe {poly.minNozzleTemp}–{poly.maxNozzleTemp}°C)
                </span>
              </div>
              <input
                type="range"
                data-testid="live-nozzle-temp-slider"
                min={0}
                max={290}
                step={5}
                value={slicer.nozzleTempC}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  setSlicerParam('nozzleTempC', val);
                  viewportActions?.sendLiveControls({ nozzleTempTarget: val });
                }}
                className="mt-1 w-full accent-[#111113]"
              />
            </label>
            <label className="block">
              <div className="flex justify-between text-[11px] font-medium text-[#111113]">
                <span>Heated Bed Temp Target</span>
                <span className="font-mono tabular-nums">
                  {slicer.bedTempC}°C (Safe {poly.minBedTemp}–{poly.maxBedTemp}°C)
                </span>
              </div>
              <input
                type="range"
                data-testid="live-bed-temp-slider"
                min={0}
                max={135}
                step={5}
                value={slicer.bedTempC}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  setSlicerParam('bedTempC', val);
                  viewportActions?.sendLiveControls({ bedTempTarget: val });
                }}
                className="mt-1 w-full accent-[#111113]"
              />
            </label>
          </div>
        )}

        {printerProcess === 'fdm' && machineTab === 'extrusion' && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                data-testid="extrude-load-btn"
                onClick={() => {
                  setFilamentLoaded(true);
                  viewportActions?.runExtrudeAction('load', 40);
                }}
                className="rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111113] hover:bg-[#F3F4F6]"
              >
                Load Filament ({filamentLoaded ? 'Loaded' : 'Empty'})
              </button>
              <button
                type="button"
                data-testid="extrude-unload-btn"
                onClick={() => {
                  setFilamentLoaded(false);
                  viewportActions?.runExtrudeAction('unload', 40);
                }}
                className="rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111113] hover:bg-[#F3F4F6]"
              >
                Unload
              </button>
              <button
                type="button"
                data-testid="extrude-purge-btn"
                disabled={underMeltActive}
                onClick={() => viewportActions?.runExtrudeAction('extrude', 10)}
                className="rounded-lg bg-[#111113] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#27272A] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Extrude +10mm
              </button>
              <button
                type="button"
                data-testid="extrude-retract-btn"
                disabled={underMeltActive}
                onClick={() => viewportActions?.runExtrudeAction('retract', 10)}
                className="rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111113] hover:bg-[#F3F4F6] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Retract -10mm
              </button>
            </div>
            <label className="flex min-w-[160px] items-center gap-2 text-[11px]">
              <span className="font-medium text-[#111113]">Flow:</span>
              <input
                type="range"
                min={80}
                max={120}
                step={2}
                value={machine.extrusionFlowPercent}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  setMachineConfig({ extrusionFlowPercent: val });
                  viewportActions?.sendLiveControls({ flowRatePercent: val });
                }}
                className="w-24 accent-[#111113]"
              />
              <span className="font-mono tabular-nums">{machine.extrusionFlowPercent}%</span>
            </label>
          </div>
        )}

        {printerProcess === 'fdm' && machineTab === 'cooling' && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-2.5">
            <label className="flex flex-1 items-center gap-2 text-[11px]">
              <span className="font-medium text-[#111113]">Part Cooling Fan:</span>
              <input
                type="range"
                data-testid="live-fan-slider"
                min={0}
                max={100}
                step={5}
                value={slicer.fanPercent}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  setSlicerParam('fanPercent', val);
                  viewportActions?.sendLiveControls({ fanPercent: val });
                }}
                className="max-w-[220px] flex-1 accent-[#111113]"
              />
              <span className="font-mono font-semibold tabular-nums">{slicer.fanPercent}%</span>
            </label>
            <div className="flex gap-1">
              {[0, 50, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => {
                    setSlicerParam('fanPercent', pct);
                    viewportActions?.sendLiveControls({ fanPercent: pct });
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-[10px] font-semibold ${
                    slicer.fanPercent === pct
                      ? 'border-[#111113] bg-[#111113] text-white'
                      : 'border-[#E4E4E7] bg-white text-[#52525B]'
                  }`}
                >
                  {pct === 0 ? 'Off' : `${pct}%`}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Print Playback, Speed, Layer Scrubber & Camera Bar */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="bottom-play-btn"
              onClick={() => viewportActions?.setPlayback(!playing, speedMultiplier)}
              className="touch-target flex h-8 items-center gap-1 rounded-xl bg-[#111113] px-3 text-[11px] font-semibold text-white hover:bg-[#27272A]"
            >
              {playing ? (
                <>
                  <Pause className="h-3 w-3" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3 w-3 fill-current" />
                  <span>Start</span>
                </>
              )}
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
                  activeMainView: 'studio',
                  endAnalysisFloating: false,
                  currentLayer: 0,
                  maxMeltSeverityRecorded: 0,
                  meltSeverity: 0,
                  heatBuildupSeverity: 0,
                  maxHeatBuildupRecorded: 0,
                  partTempC: 24,
                });
              }}
              className="touch-target flex h-8 w-8 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-[#52525B] hover:bg-[#F3F4F6] hover:text-[#111113]"
            >
              <Square className="h-3 w-3 fill-current" />
            </button>

            <div className="flex items-center rounded-xl bg-[#F3F4F6] p-0.5">
              {SPEED_OPTIONS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  data-testid={`speed-${spd}x`}
                  onClick={() => viewportActions?.setPlayback(playing, spd)}
                  className={`rounded-lg px-2 py-1 font-mono text-[10px] font-medium tabular-nums transition ${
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

          <div className="flex min-w-[160px] flex-1 items-center gap-2">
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
              className="hidden sm:inline-block shrink-0 rounded-md border border-[#E4E4E7] bg-[#F3F4F6] px-2 py-0.5 text-[10px] font-medium text-[#111113]"
            >
              {LIFECYCLE_LABELS[lifecycleState]}
            </span>
            <span className="hidden xl:inline shrink-0 font-mono text-[10px] text-[#71717A] tabular-nums">
              {formatEta(estimatedDurationSec)} · {(estimatedFilamentMm / 1000).toFixed(2)}m /{' '}
              {estimatedFilamentGrams.toFixed(1)}g
            </span>
          </div>

          <div className="flex items-center gap-1">
            <Camera className="mr-0.5 hidden h-3.5 w-3.5 text-[#71717A] sm:block" />
            {CAMERA_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`camera-${preset.id}`}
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
                className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-medium ${
                  ghostReferenceEnabled
                    ? 'border-[#111113] bg-[#111113] text-white'
                    : 'border-[#E4E4E7] bg-white text-[#71717A]'
                }`}
              >
                {ghostReferenceEnabled ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                <span>Ghost</span>
              </button>
            )}
          </div>
        </div>
        </div>
      )}
    </section>
  );
});
