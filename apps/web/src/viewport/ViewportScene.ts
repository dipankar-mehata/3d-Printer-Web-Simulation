import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { ClippingGroup, WebGPURenderer } from 'three/webgpu';
import {
  type BeadSegment,
  type BedCornerOffsets,
  type CameraPreset,
  FaultMask,
  type FilamentFinish,
  type GcodeTimeline,
  LIFECYCLE_LABELS,
  type ModelTransform,
  type PolymerId,
  type PostPrintStage,
  SimLifecycleState,
} from '@lab/protocol';
import {
  createPartOverhangMaterial,
  type OverhangMaterialBundle,
  POLYMER_COLORS,
} from './DefectShaders';
import { ExtrusionPool, SupportExtrusionPool } from './ExtrusionPool';
import { SupportTreeMesh } from './SupportTreeMesh';
import { isSupportOrAdhesionFeature } from '../workers/gcodeCompiler';
import {
  computeLayFlatQuaternion,
  createIndependentGeometryView,
  evaluateMeshMetrics,
  extractPrinterSpaceBuffers,
  parseModelArrayBuffer,
  parseModelArrayBufferAsync,
  type ParsedMeshResult,
} from './ModelLoaders';
import {
  buildProceduralPrinterRig,
  loadPrinterRig,
  type PrinterRigNodes,
  setPrinterFilamentFinish,
  updatePrinterRigKinematics,
} from './PrinterRig';
import { transientTelemetry } from '../store/useLabStore';

export interface ViewportCallbacks {
  onRendererReady: (backend: 'webgpu' | 'webgl2') => void;
  onFpsSample: (fps: number) => void;
  onPreRender?: (dtSec: number) => void;
  onModelMetrics: (metrics: {
    triangleCount: number;
    vertexCount: number;
    isWatertight: boolean;
    overhangRatio: number;
    contactAreaMm2: number;
    boundsPrinterMm: [number, number, number, number, number, number];
  }) => void;
  onTransformChange: (transform: ModelTransform) => void;
  onCameraPresetChange?: (preset: CameraPreset) => void;
  onPostPrintStageSettled?: (nextStage: PostPrintStage) => void;
}

function createStudioBackdropTexture(themeMode: 'light' | 'dark' = 'light'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  if (themeMode === 'dark') {
    grad.addColorStop(0.0, '#0d0f13');
    grad.addColorStop(0.55, '#12151c');
    grad.addColorStop(1.0, '#17191e');
  } else {
    grad.addColorStop(0.0, '#f6f6f8');
    grad.addColorStop(0.55, '#f1f2f5');
    grad.addColorStop(1.0, '#eaecef');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ViewportScene {
  private container: HTMLElement;
  private callbacks: ViewportCallbacks;
  private renderer!: WebGPURenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private orbit: OrbitControls;
  private transformControls: TransformControls;
  private clippingGroup: ClippingGroup;
  private clipPlane: THREE.Plane;

  private printerNodes: PrinterRigNodes;
  private partMesh: THREE.Mesh | null = null;
  private overhangMaterial: OverhangMaterialBundle;
  private extrusionPool: ExtrusionPool;
  private supportExtrusionPool: SupportExtrusionPool;
  private supportTreeMesh: SupportTreeMesh;
  private bedMeshOverlay: THREE.Mesh | null = null;
  private keySoftbox: THREE.DirectionalLight;
  private studioShadowFloor: THREE.Mesh;
  private backdropTexture: THREE.CanvasTexture | null = null;
  private cooldownSlideProgress = 0;
  private postPrintAnimState: PostPrintStage | 'removing' = 'none';
  private supportCleanupProgress = 0;
  private partRemovalProgress = 0;
  private activeTimeline: GcodeTimeline | null = null;
  private timelinePrintedMode = false;
  private liveRigConfig: {
    nozzleTempTarget: number;
    bedTempTarget: number;
    fanPercent: number;
    bedCornerOffsets: BedCornerOffsets;
    zOffsetMm: number;
  } = {
    nozzleTempTarget: 205,
    bedTempTarget: 60,
    fanPercent: 100,
    bedCornerOffsets: { frontLeftMm: 0, frontRightMm: 0, backLeftMm: 0, backRightMm: 0 },
    zOffsetMm: 0,
  };

  private rafId: number | null = null;
  private disposed = false;
  private canvasEl: HTMLCanvasElement | null = null;
  private lastTimeMs = performance.now();
  private fpsFrames = 0;
  private fpsLastSampleMs = performance.now();
  private lowFpsStrikes = 0;
  private adaptiveLodMode: 'auto' | 8 | 4 = 'auto';
  private activeBeadLod: 8 | 4 = 8;

  private overhangThresholdDeg = 45;
  private bedSizeMm: [number, number] = [220, 220];
  private currentPreset: CameraPreset = 'isometric';
  private cameraLerpAlpha = 0;
  private targetCamPos = new THREE.Vector3(245, 205, 255);
  private targetCamLook = new THREE.Vector3(0, 38, 0);

  private isPrintingOrPaused = false;
  private ghostReferenceEnabled = false;
  private overhangInspecting = false;
  private overhangFilterEnabled = false;
  private supportsFilterEnabled = true;
  private isCustomGcodeMode = false;
  private activeFilamentFinish: FilamentFinish = 'off-white';
  private fullSliceGeometry: THREE.BufferGeometry | null = null;
  private resizeRafId: number | null = null;

  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, callbacks: ViewportCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    if (typeof document !== 'undefined') {
      this.backdropTexture = createStudioBackdropTexture();
      this.scene.background = this.backdropTexture;
    } else {
      this.scene.background = new THREE.Color(0xf2f3f6);
    }

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 2500);
    this.camera.position.copy(this.targetCamPos);

    this.orbit = new OrbitControls(this.camera, container);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.target.copy(this.targetCamLook);
    this.orbit.maxPolarAngle = Math.PI * 0.495;
    this.orbit.maxDistance = 850;
    this.orbit.minDistance = 20;
    this.orbit.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    // Bright studio softbox lighting rig (pure perceptual neutral + key shadow light)
    const studioHemi = new THREE.HemisphereLight(0xffffff, 0xd4d4d8, 1.45);
    this.keySoftbox = new THREE.DirectionalLight(0xfffdf9, 1.95);
    this.keySoftbox.position.set(240, 420, 250);
    this.keySoftbox.castShadow = false;
    this.keySoftbox.shadow.mapSize.set(512, 512);
    this.keySoftbox.shadow.camera.near = 60;
    this.keySoftbox.shadow.camera.far = 1100;
    this.keySoftbox.shadow.camera.left = -240;
    this.keySoftbox.shadow.camera.right = 240;
    this.keySoftbox.shadow.camera.top = 340;
    this.keySoftbox.shadow.camera.bottom = -160;
    this.keySoftbox.shadow.bias = -0.0006;

    const fillSoftbox = new THREE.DirectionalLight(0xf4f4f5, 0.85);
    fillSoftbox.position.set(-260, 220, 180);

    const rimSoftbox = new THREE.DirectionalLight(0xffffff, 0.55);
    rimSoftbox.position.set(-140, 260, -280);

    this.scene.add(studioHemi, this.keySoftbox, fillSoftbox, rimSoftbox);

    // Soft studio contact-shadow floor (upgraded to live ShadowMaterial in init() only on WebGPU)
    this.studioShadowFloor = new THREE.Mesh(
      new THREE.CircleGeometry(210, 48),
      new THREE.MeshBasicMaterial({
        color: 0x111113,
        transparent: true,
        opacity: 0.055,
        depthWrite: false,
      }),
    );
    this.studioShadowFloor.rotation.x = -Math.PI / 2;
    this.studioShadowFloor.position.y = -57.2;
    this.scene.add(this.studioShadowFloor);

    // Clipping group for Layer-Slice Cross-Section camera preset
    this.clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 45);
    this.clippingGroup = new ClippingGroup();
    this.clippingGroup.clippingPlanes = [this.clipPlane];
    this.clippingGroup.enabled = false;
    this.scene.add(this.clippingGroup);

    // Overhang TSL node material, chunked ExtrusionPool, SupportExtrusionPool & SupportTreeMesh
    this.overhangMaterial = createPartOverhangMaterial(this.overhangThresholdDeg);
    this.extrusionPool = new ExtrusionPool(8, this.bedSizeMm, 'part');
    this.supportExtrusionPool = new SupportExtrusionPool(8, this.bedSizeMm);
    this.supportTreeMesh = new SupportTreeMesh(this.bedSizeMm);
    this.clippingGroup.add(this.extrusionPool.root);
    this.clippingGroup.add(this.supportExtrusionPool.root);
    this.clippingGroup.add(this.supportTreeMesh.group);

    // Procedural printer rig on frame 1, asynchronously upgraded when .glb completes
    this.printerNodes = buildProceduralPrinterRig(true);
    setPrinterFilamentFinish(this.printerNodes, this.activeFilamentFinish);
    this.scene.add(this.printerNodes.root);

    // TransformControls (disabled automatically during printing)
    this.transformControls = new TransformControls(this.camera, container);
    this.transformControls.setSize(0.72);
    this.transformControls.addEventListener('dragging-changed', (event) => {
      this.orbit.enabled = !event.value;
    });
    this.transformControls.addEventListener('objectChange', () => {
      this.handlePartTransformUpdated();
    });
    this.scene.add(this.transformControls.getHelper());

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  };

  private handleContextRestored = (): void => {
    if (!this.disposed && this.rafId === null) {
      this.startLoop();
    }
  };

  async init(): Promise<void> {
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
    this.canvasEl = canvas;
    this.container.appendChild(canvas);

    let backend: 'webgpu' | 'webgl2' = 'webgl2';
    try {
      this.renderer = new WebGPURenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
      await this.renderer.init();
      const backendName = (this.renderer.backend as { isWebGPUBackend?: boolean })?.isWebGPUBackend;
      backend = backendName ? 'webgpu' : 'webgl2';
    } catch {
      this.renderer = new WebGPURenderer({
        canvas,
        antialias: true,
        forceWebGL: true,
      });
      await this.renderer.init();
      backend = 'webgl2';
    }

    if (this.disposed) return;

    const enableRealShadows = backend === 'webgpu';
    this.renderer.shadowMap.enabled = enableRealShadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.keySoftbox.castShadow = enableRealShadows;
    if (enableRealShadows) {
      this.studioShadowFloor.geometry.dispose();
      (this.studioShadowFloor.material as THREE.Material).dispose();
      this.studioShadowFloor.geometry = new THREE.PlaneGeometry(1400, 1400);
      this.studioShadowFloor.material = new THREE.ShadowMaterial({ color: 0x111113, opacity: 0.1 });
      this.studioShadowFloor.receiveShadow = true;
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;

    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const initDpr = isMobile
      ? Math.min(window.devicePixelRatio || 1, 1.5)
      : backend === 'webgpu'
        ? Math.min(window.devicePixelRatio || 1, 2)
        : Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(initDpr);
    if (backend === 'webgl2') {
      const memGb = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
      if (memGb <= 4) {
        this.activeBeadLod = 4;
        this.extrusionPool.setLodSegments(4);
        this.supportExtrusionPool.setLodSegments(4);
      }
    }
    this.handleResize();
    this.callbacks.onRendererReady(backend);

    // Load Meshopt-compressed .glb rig asynchronously (keeps procedural fallback if missing)
    void loadPrinterRig().then((loaded) => {
      if (this.disposed) return;
      if (loaded.source === 'glb') {
        this.scene.remove(this.printerNodes.root);
        this.printerNodes.dynamicFilament?.dispose();
        this.printerNodes = loaded.nodes;
        setPrinterFilamentFinish(this.printerNodes, this.activeFilamentFinish);
        this.scene.add(this.printerNodes.root);
      }
    });

    this.startLoop();
  }

  private handleResize(): void {
    if (this.disposed || !this.renderer) return;
    if (this.resizeRafId !== null) return;
    this.resizeRafId = requestAnimationFrame(() => {
      this.resizeRafId = null;
      if (this.disposed || !this.renderer) return;
      const width = this.container.clientWidth;
      const height = this.container.clientHeight;
      if (width < 2 || height < 2) return;
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height, false);
    });
  }

  private syncPresentationSuppression(): void {
    const printingOrPaused = this.isPrintingOrPaused;

    // 1. Suppress TransformControls completely during printing/paused
    const showGizmo = !printingOrPaused && !this.isCustomGcodeMode && Boolean(this.partMesh);
    this.transformControls.getHelper().visible = showGizmo;
    this.transformControls.enabled = showGizmo;

    // 2. Suppress STL mesh completely during printing (unless Ghost Reference toggled ON)
    if (this.partMesh) {
      if (this.isCustomGcodeMode) {
        this.partMesh.visible = false;
      } else if (printingOrPaused) {
        this.partMesh.visible = this.ghostReferenceEnabled;
        this.overhangMaterial.material.transparent = true;
        this.overhangMaterial.material.opacity = this.ghostReferenceEnabled ? 0.08 : 0.0;
        this.overhangMaterial.material.depthWrite = false;
      } else {
        this.partMesh.visible = true;
        this.overhangMaterial.material.transparent = false;
        this.overhangMaterial.material.opacity = 1.0;
        this.overhangMaterial.material.depthWrite = true;
      }
    }

    // 3. Overhang highlight ONLY active in Prepare mode when inspecting overhang/support controls
    const allowOverhangTint =
      !printingOrPaused &&
      !this.isCustomGcodeMode &&
      (this.overhangInspecting || this.overhangFilterEnabled);
    this.overhangMaterial.setOverhangHighlight(allowOverhangTint);

    // 4. SupportTreeMesh shows continuous Prepare preview; during printing, SupportExtrusionPool builds branches layer-by-layer!
    this.supportTreeMesh.setVisible(
      !printingOrPaused && !this.isCustomGcodeMode && this.supportsFilterEnabled && !this.activeTimeline,
    );

    // 5. Never render heatmap bed highlights while printing
    if (this.bedMeshOverlay) {
      this.bedMeshOverlay.visible =
        !printingOrPaused &&
        transientTelemetry.lifecycleState !== SimLifecycleState.IDLE &&
        transientTelemetry.bedMeshReady;
    }
  }

  private startLoop(): void {
    const tick = (nowMs: number): void => {
      if (this.disposed) return;
      const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - this.lastTimeMs) / 1000));
      this.lastTimeMs = nowMs;

      this.fpsFrames += 1;
      if (nowMs - this.fpsLastSampleMs >= 500) {
        const fps = Math.round((this.fpsFrames * 1000) / (nowMs - this.fpsLastSampleMs));
        this.callbacks.onFpsSample(fps);
        if (this.adaptiveLodMode === 'auto') {
          if (fps < 28) {
            this.lowFpsStrikes += 1;
            if (this.lowFpsStrikes === 2) {
              this.renderer.setPixelRatio(1);
            }
            if (this.lowFpsStrikes >= 3 && this.activeBeadLod === 8) {
              this.activeBeadLod = 4;
              this.renderer.setPixelRatio(1);
              this.extrusionPool.setLodSegments(4);
              this.supportExtrusionPool.setLodSegments(4);
              if (this.activeTimeline) {
                this.extrusionPool.loadTimeline(this.activeTimeline, {
                  stringingSeverity: transientTelemetry.stringingSeverity,
                  adhesionDetached: (transientTelemetry.activeFaultMask & FaultMask.BED_ADHESION) !== 0,
                });
                this.supportExtrusionPool.loadTimeline(this.activeTimeline, {
                  stringingSeverity: 0,
                  adhesionDetached: (transientTelemetry.activeFaultMask & FaultMask.BED_ADHESION) !== 0,
                });
                this.extrusionPool.revealUpToSegmentCount(transientTelemetry.currentSegmentIdx);
                this.supportExtrusionPool.revealUpToSegmentCount(transientTelemetry.currentSegmentIdx);
              }
            }
          } else {
            this.lowFpsStrikes = 0;
          }
        }
        this.fpsFrames = 0;
        this.fpsLastSampleMs = nowMs;
      }

      if (this.cameraLerpAlpha > 0) {
        if (this.currentPreset === 'nozzle') {
          const nx = transientTelemetry.nozzlePoseMm[0] - this.bedSizeMm[0] * 0.5;
          const ny = Math.max(0, transientTelemetry.nozzlePoseMm[2]);
          const nz = this.bedSizeMm[1] * 0.5 - transientTelemetry.nozzlePoseMm[1];
          this.targetCamLook.set(nx, ny + 4, nz);
          this.targetCamPos.set(nx + 40, ny + 24, nz + 46);
        }
        const alpha = Math.min(1, dtSec * 6.5);
        this.camera.position.lerp(this.targetCamPos, alpha);
        this.orbit.target.lerp(this.targetCamLook, alpha);
        if (
          this.currentPreset !== 'nozzle' &&
          this.camera.position.distanceTo(this.targetCamPos) < 0.5
        ) {
          this.cameraLerpAlpha = 0;
        }
      }

      this.callbacks.onPreRender?.(dtSec);

      // Compute post-print BedCarriage_Y slide forward & support cleanup / part removal animations
      if (this.postPrintAnimState === 'cleaning') {
        this.supportCleanupProgress = Math.min(1, this.supportCleanupProgress + dtSec * 0.9);
        const t = this.supportCleanupProgress;
        const liftY = t * t * 48;
        const scale = Math.max(0.25, 1 - t * 0.35);
        const opacity = Math.max(0, 1 - t * 1.1);
        this.supportExtrusionPool.setDetachAnimation(liftY, scale, opacity);
        if (this.supportCleanupProgress >= 1) {
          this.supportExtrusionPool.clear();
          this.postPrintAnimState = 'cleaned';
          this.callbacks.onPostPrintStageSettled?.('cleaned');
        }
      } else if (this.postPrintAnimState === 'removing') {
        this.partRemovalProgress = Math.min(1, this.partRemovalProgress + dtSec * 1.6);
        const t = this.partRemovalProgress;
        this.extrusionPool.setDetachAnimation(t * t * 65, Math.max(0.5, 1 - t * 0.25), Math.max(0, 1 - t * 1.15));
        this.cooldownSlideProgress = Math.max(0, 1 - t * 1.4);
        if (this.partRemovalProgress >= 1) {
          this.postPrintAnimState = 'none';
          this.timelinePrintedMode = false;
          this.cooldownSlideProgress = 0;
          this.extrusionPool.clear();
          this.supportExtrusionPool.clear();
          this.callbacks.onPostPrintStageSettled?.('none');
        }
      } else if (transientTelemetry.lifecycleState === SimLifecycleState.COMPLETED) {
        this.cooldownSlideProgress = Math.min(1, this.cooldownSlideProgress + dtSec * 0.9);
      } else if (this.postPrintAnimState === 'none') {
        this.cooldownSlideProgress = 0;
      }

      const slideZMm = this.cooldownSlideProgress * 48;
      const isActivelyPrinting =
        transientTelemetry.lifecycleState === SimLifecycleState.PRIMING ||
        transientTelemetry.lifecycleState === SimLifecycleState.PRINTING;
      const isLiveOrPausedOrDone =
        this.timelinePrintedMode ||
        isActivelyPrinting ||
        transientTelemetry.lifecycleState === SimLifecycleState.PAUSED ||
        transientTelemetry.lifecycleState === SimLifecycleState.COMPLETED ||
        transientTelemetry.lifecycleState === SimLifecycleState.COOLDOWN;

      // Update printer rig kinematics, leadscrews, corner knobs, bed tilt, LCD, PTFE & spool spin
      updatePrinterRigKinematics(
        this.printerNodes,
        transientTelemetry.nozzlePoseMm,
        transientTelemetry.fanRpm,
        transientTelemetry.ePosMm,
        transientTelemetry.endstopFlags,
        dtSec,
        transientTelemetry.nozzleTempActual,
        {
          nozzleTempTarget:
            transientTelemetry.lifecycleState === SimLifecycleState.IDLE &&
            transientTelemetry.nozzleTempTarget === 0
              ? this.liveRigConfig.nozzleTempTarget
              : transientTelemetry.nozzleTempTarget,
          bedTempActual: transientTelemetry.bedTempActual,
          bedTempTarget:
            transientTelemetry.lifecycleState === SimLifecycleState.IDLE &&
            transientTelemetry.bedTempTarget === 0
              ? this.liveRigConfig.bedTempTarget
              : transientTelemetry.bedTempTarget,
          fanPercent:
            transientTelemetry.lifecycleState === SimLifecycleState.IDLE
              ? this.liveRigConfig.fanPercent
              : transientTelemetry.fanPercent,
          statusLabel: LIFECYCLE_LABELS[transientTelemetry.lifecycleState] ?? 'READY',
          bedCornerOffsets: this.liveRigConfig.bedCornerOffsets,
          zOffsetMm: this.liveRigConfig.zOffsetMm,
          bedPresentationSlideZMm: slideZMm,
        },
      );

      // Keep clippingGroup (PEI contents, STL, partPool, supportPool) synchronized with BedCarriage_Y transform!
      this.clippingGroup.position.copy(this.printerNodes.bedCarriageY.position);
      this.clippingGroup.rotation.copy(this.printerNodes.bedCarriageY.rotation);
      if (this.bedMeshOverlay) {
        this.bedMeshOverlay.position.copy(this.printerNodes.bedCarriageY.position);
        this.bedMeshOverlay.position.y += 0.25;
        this.bedMeshOverlay.rotation.copy(this.printerNodes.bedCarriageY.rotation);
      }

      // Advance monotonic timeline drawRange smoothly without overwriting/duplicating vertices
      if (this.activeTimeline && isLiveOrPausedOrDone) {
        const defectMetric = Math.max(
          transientTelemetry.warpSeverity,
          transientTelemetry.sagSeverity,
        );
        const revealSegs =
          transientTelemetry.lifecycleState === SimLifecycleState.COMPLETED ||
          transientTelemetry.lifecycleState === SimLifecycleState.COOLDOWN
            ? this.activeTimeline.segments.length
            : transientTelemetry.currentSegmentIdx;
        this.extrusionPool.revealUpToSegmentCount(
          revealSegs,
          transientTelemetry.simTimeSec,
          defectMetric,
        );
        if (this.postPrintAnimState === 'none' || this.postPrintAnimState === 'completed') {
          this.supportExtrusionPool.revealUpToSegmentCount(
            revealSegs,
            transientTelemetry.simTimeSec,
            defectMetric,
          );
        }
      }

      // Sync active molten bead strictly to active pool (part vs support) right under brass nozzle tip
      const activeIsSupport = isSupportOrAdhesionFeature(transientTelemetry.activeBead.featureType);
      this.extrusionPool.setHotNozzleState(
        transientTelemetry.nozzlePoseMm,
        transientTelemetry.simTimeSec,
        isActivelyPrinting,
      );
      this.supportExtrusionPool.setHotNozzleState(
        transientTelemetry.nozzlePoseMm,
        transientTelemetry.simTimeSec,
        isActivelyPrinting,
      );
      this.extrusionPool.updateActiveBead(
        transientTelemetry.activeBead,
        transientTelemetry.nozzlePoseMm,
        transientTelemetry.simTimeSec,
        isActivelyPrinting && !activeIsSupport,
      );
      this.supportExtrusionPool.updateActiveBead(
        transientTelemetry.activeBead,
        transientTelemetry.nozzlePoseMm,
        transientTelemetry.simTimeSec,
        isActivelyPrinting && activeIsSupport,
      );

      this.syncPresentationSuppression();

      this.overhangMaterial.uWarpFactor.value = transientTelemetry.warpSeverity;
      this.overhangMaterial.uSagFactor.value = transientTelemetry.sagSeverity;
      const adhesionDetached = (transientTelemetry.activeFaultMask & FaultMask.BED_ADHESION) !== 0;

      if (this.postPrintAnimState === 'none') {
        this.extrusionPool.setDefectUniforms(
          transientTelemetry.warpSeverity,
          transientTelemetry.sagSeverity,
          adhesionDetached,
          transientTelemetry.meltSeverity,
        );
        this.supportExtrusionPool.setDefectUniforms(
          transientTelemetry.warpSeverity,
          transientTelemetry.sagSeverity,
          adhesionDetached,
          transientTelemetry.meltSeverity,
        );
      }

      this.orbit.update();
      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  public loadModelFromBuffer(
    buffer: ArrayBuffer,
    filename: string,
  ): {
    triangleCount: number;
    vertexCount: number;
    isWatertight: boolean;
  } {
    return this.attachParsedModel(parseModelArrayBuffer(buffer, filename));
  }

  public async loadModelFromBufferAsync(
    buffer: ArrayBuffer,
    filename: string,
    bedOffsetMm?: [number, number],
  ): Promise<{
    triangleCount: number;
    vertexCount: number;
    isWatertight: boolean;
  }> {
    const parsed = await parseModelArrayBufferAsync(buffer, filename, {
      overhangThresholdDeg: this.overhangThresholdDeg,
    });
    return this.attachParsedModel(parsed, bedOffsetMm);
  }

  public attachParsedModel(
    parsed: ParsedMeshResult,
    bedOffsetMm?: [number, number],
    shareIndependentCopy = false,
  ): {
    triangleCount: number;
    vertexCount: number;
    isWatertight: boolean;
    autoScaleReason?: string | null;
  } {
    this.isCustomGcodeMode = false;

    if (this.partMesh) {
      this.transformControls.detach();
      this.clippingGroup.remove(this.partMesh);
      this.partMesh.geometry.dispose();
    }
    if (this.fullSliceGeometry && this.fullSliceGeometry !== parsed.geometry) {
      this.fullSliceGeometry.dispose();
    }
    this.fullSliceGeometry = shareIndependentCopy
      ? createIndependentGeometryView(parsed.geometry)
      : parsed.geometry;

    const displaySrc = parsed.displayGeometry ?? this.fullSliceGeometry;
    const meshGeo =
      shareIndependentCopy && parsed.displayGeometry
        ? createIndependentGeometryView(displaySrc)
        : displaySrc;

    // Dynamically cap DPR <= 1.5 on heavy >200k triangle meshes or mobile devices to sustain >= 55 fps
    if (this.renderer && typeof window !== 'undefined') {
      const isHeavyOrMobile = parsed.triangleCount > 200_000 || window.innerWidth < 768;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isHeavyOrMobile ? 1.5 : 2));
    }

    const mesh = new THREE.Mesh(meshGeo, this.overhangMaterial.material);
    mesh.name = 'LoadedPartMesh';
    mesh.castShadow = parsed.triangleCount <= 120_000;
    mesh.receiveShadow = true;
    mesh.position.set(bedOffsetMm?.[0] ?? 0, 0, -(bedOffsetMm?.[1] ?? 0));
    mesh.rotation.set(0, 0, 0);
    mesh.scale.set(1, 1, 1);

    this.partMesh = mesh;
    this.clippingGroup.add(mesh);
    this.transformControls.attach(mesh);

    if (parsed.precomputedMetrics) {
      this.callbacks.onModelMetrics({
        triangleCount: parsed.triangleCount,
        vertexCount: parsed.vertexCount,
        isWatertight: parsed.isWatertight,
        ...parsed.precomputedMetrics,
      });
      this.callbacks.onTransformChange({
        positionMm: [
          Math.round((mesh.position.x + this.bedSizeMm[0] * 0.5) * 100) / 100,
          Math.round((this.bedSizeMm[1] * 0.5 - mesh.position.z) * 100) / 100,
          Math.round(mesh.position.y * 100) / 100,
        ],
        rotationDeg: [0, 0, 0],
        scale: [1, 1, 1],
      });
    } else {
      this.handlePartTransformUpdated();
    }
    this.syncPresentationSuppression();

    return {
      triangleCount: parsed.triangleCount,
      vertexCount: parsed.vertexCount,
      isWatertight: parsed.isWatertight,
      autoScaleReason: parsed.autoScaleReason,
    };
  }

  private handlePartTransformUpdated(): void {
    if (!this.partMesh) return;
    this.partMesh.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(this.partMesh);
    if (
      Number.isFinite(box.min.y) &&
      Math.abs(box.min.y) > 0.001 &&
      this.transformControls.mode !== 'translate'
    ) {
      this.partMesh.position.y -= box.min.y;
      this.partMesh.updateMatrixWorld(true);
    } else if (Number.isFinite(box.min.y) && box.min.y < 0) {
      this.partMesh.position.y -= box.min.y;
      this.partMesh.updateMatrixWorld(true);
    }

    const stats = evaluateMeshMetrics(
      this.partMesh.geometry,
      this.partMesh.matrixWorld,
      this.overhangThresholdDeg,
      this.bedSizeMm,
    );

    this.callbacks.onModelMetrics({
      triangleCount: Math.floor(
        (this.partMesh.geometry.index
          ? this.partMesh.geometry.index.count
          : this.partMesh.geometry.attributes.position!.count) / 3,
      ),
      vertexCount: this.partMesh.geometry.attributes.position!.count,
      isWatertight: true,
      overhangRatio: stats.overhangRatio,
      contactAreaMm2: stats.contactAreaMm2,
      boundsPrinterMm: stats.boundsPrinterMm,
    });

    this.callbacks.onTransformChange({
      positionMm: [
        Math.round((this.partMesh.position.x + this.bedSizeMm[0] * 0.5) * 100) / 100,
        Math.round((this.bedSizeMm[1] * 0.5 - this.partMesh.position.z) * 100) / 100,
        Math.round(this.partMesh.position.y * 100) / 100,
      ],
      rotationDeg: [
        Math.round(THREE.MathUtils.radToDeg(this.partMesh.rotation.x) * 10) / 10,
        Math.round(THREE.MathUtils.radToDeg(this.partMesh.rotation.y) * 10) / 10,
        Math.round(THREE.MathUtils.radToDeg(this.partMesh.rotation.z) * 10) / 10,
      ],
      scale: [
        Math.round(this.partMesh.scale.x * 1000) / 1000,
        Math.round(this.partMesh.scale.y * 1000) / 1000,
        Math.round(this.partMesh.scale.z * 1000) / 1000,
      ],
    });
  }

  public applyTransform(t: ModelTransform): void {
    if (!this.partMesh) return;
    this.partMesh.position.set(
      t.positionMm[0] - this.bedSizeMm[0] * 0.5,
      Math.max(0, t.positionMm[2]),
      this.bedSizeMm[1] * 0.5 - t.positionMm[1],
    );
    this.partMesh.rotation.set(
      THREE.MathUtils.degToRad(t.rotationDeg[0]),
      THREE.MathUtils.degToRad(t.rotationDeg[1]),
      THREE.MathUtils.degToRad(t.rotationDeg[2]),
    );
    this.partMesh.scale.set(
      Math.max(0.05, t.scale[0]),
      Math.max(0.05, t.scale[1]),
      Math.max(0.05, t.scale[2]),
    );
    this.handlePartTransformUpdated();
  }

  public layFlatOnBed(): void {
    if (!this.partMesh) return;
    const nextQuat = computeLayFlatQuaternion(this.partMesh.geometry, this.partMesh.quaternion);
    this.partMesh.quaternion.copy(nextQuat);
    this.partMesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.partMesh);
    if (Number.isFinite(box.min.y)) {
      this.partMesh.position.y -= box.min.y;
    }
    this.handlePartTransformUpdated();
  }

  public setTransformMode(mode: 'translate' | 'rotate' | 'scale'): void {
    this.transformControls.setMode(mode);
  }

  public setTransformGizmoVisible(_visible: boolean): void {
    this.syncPresentationSuppression();
  }

  public setPrintPresentationState(opts: {
    isPrintingOrPaused?: boolean;
    ghostReferenceEnabled?: boolean;
    overhangInspecting?: boolean;
    isCustomGcodeMode?: boolean;
  }): void {
    if (opts.isPrintingOrPaused !== undefined) this.isPrintingOrPaused = opts.isPrintingOrPaused;
    if (opts.ghostReferenceEnabled !== undefined) {
      this.ghostReferenceEnabled = opts.ghostReferenceEnabled;
    }
    if (opts.overhangInspecting !== undefined) this.overhangInspecting = opts.overhangInspecting;
    if (opts.isCustomGcodeMode !== undefined) this.isCustomGcodeMode = opts.isCustomGcodeMode;
    this.syncPresentationSuppression();
  }

  public setPartGhostOpacity(printing: boolean): void {
    this.setPrintPresentationState({ isPrintingOrPaused: printing });
  }

  public setOverhangThresholdDeg(deg: number): void {
    this.overhangThresholdDeg = deg;
    this.overhangMaterial.setThresholdDeg(deg);
    this.handlePartTransformUpdated();
  }

  public setOverhangHighlight(enabled: boolean): void {
    this.overhangFilterEnabled = enabled;
    this.syncPresentationSuppression();
  }

  public setPolymer(polymer: PolymerId): void {
    this.overhangMaterial.setPolymerColor(POLYMER_COLORS[polymer] ?? 0xd4d4d8);
  }

  public setThemeMode(mode: 'light' | 'dark'): void {
    if (typeof document !== 'undefined') {
      this.backdropTexture?.dispose();
      this.backdropTexture = createStudioBackdropTexture(mode);
      this.scene.background = this.backdropTexture;
    } else {
      this.scene.background = new THREE.Color(mode === 'dark' ? 0x12151c : 0xf2f3f6);
    }
    this.supportTreeMesh.setThemeMode(mode);
    this.keySoftbox.intensity = mode === 'dark' ? 2.15 : 1.95;
  }

  public setFilamentFinish(finish: FilamentFinish): void {
    this.activeFilamentFinish = finish;
    this.extrusionPool.setFilamentFinish(finish);
    this.supportExtrusionPool.setFilamentFinish(finish);
    setPrinterFilamentFinish(this.printerNodes, finish);
  }

  public setLiveRigControls(cfg: {
    nozzleTempTarget: number;
    bedTempTarget: number;
    fanPercent: number;
    bedCornerOffsets: BedCornerOffsets;
    zOffsetMm: number;
  }): void {
    this.liveRigConfig = {
      ...cfg,
      bedCornerOffsets: { ...cfg.bedCornerOffsets },
    };
  }

  public loadCompiledTimeline(timeline: GcodeTimeline): { hasSupportsOrAdhesion: boolean } {
    this.activeTimeline = timeline;
    this.timelinePrintedMode = false;
    this.postPrintAnimState = 'none';
    this.supportCleanupProgress = 0;
    this.partRemovalProgress = 0;
    this.cooldownSlideProgress = 0;
    const flags = { stringingSeverity: 0, adhesionDetached: false };
    this.extrusionPool.loadTimeline(timeline, flags);
    this.supportExtrusionPool.loadTimeline(timeline, flags);
    this.syncPresentationSuppression();
    return { hasSupportsOrAdhesion: timeline.totalSupportBeads > 0 };
  }

  public beginPrintTimeline(): void {
    this.timelinePrintedMode = true;
    this.postPrintAnimState = 'none';
    this.cooldownSlideProgress = 0;
    if (this.activeTimeline) {
      this.extrusionPool.resetDefectArtifacts();
      this.supportExtrusionPool.resetDefectArtifacts();
      this.extrusionPool.revealUpToSegmentCount(0);
      this.supportExtrusionPool.revealUpToSegmentCount(0);
    } else {
      this.clearExtrusionPool();
    }
    this.syncPresentationSuppression();
  }

  public startCleanupSupports(): void {
    if (this.supportExtrusionPool.getTotalBeadCount() === 0) {
      this.postPrintAnimState = 'cleaned';
      this.callbacks.onPostPrintStageSettled?.('cleaned');
      return;
    }
    this.postPrintAnimState = 'cleaning';
    this.supportCleanupProgress = 0;
  }

  public startRemoveFinishedPart(): void {
    this.postPrintAnimState = 'removing';
    this.partRemovalProgress = 0;
  }

  public setPostPrintVisualStage(stage: PostPrintStage): void {
    if (stage === 'completed' || stage === 'none') {
      this.postPrintAnimState = stage;
    }
  }

  public setCameraPreset(preset: CameraPreset): void {
    this.currentPreset = preset;
    this.clippingGroup.enabled = preset === 'cross-section';

    if (preset === 'isometric') {
      this.targetCamPos.set(245, 205, 255);
      this.targetCamLook.set(0, 38, 0);
    } else if (preset === 'top') {
      this.targetCamPos.set(0, 340, 1);
      this.targetCamLook.set(0, 0, 0);
    } else if (preset === 'nozzle') {
      const nx = transientTelemetry.nozzlePoseMm[0] - this.bedSizeMm[0] * 0.5;
      const ny = Math.max(0, transientTelemetry.nozzlePoseMm[2]);
      const nz = this.bedSizeMm[1] * 0.5 - transientTelemetry.nozzlePoseMm[1];
      this.targetCamPos.set(nx + 40, ny + 24, nz + 46);
      this.targetCamLook.set(nx, ny + 4, nz);
    } else if (preset === 'cross-section') {
      this.targetCamPos.set(175, 95, 185);
      this.targetCamLook.set(0, Math.min(30, this.clipPlane.constant * 0.5), 0);
    }
    this.cameraLerpAlpha = 1;
  }

  public setCrossSectionHeightMm(heightMm: number): void {
    this.clipPlane.constant = Math.max(0.2, heightMm);
  }

  public getPrinterSpaceGeometryBuffers(): {
    positions: Float32Array;
    indices: Uint32Array;
  } | null {
    if (!this.partMesh) return null;
    this.partMesh.updateMatrixWorld(true);
    const sliceGeo = this.fullSliceGeometry ?? this.partMesh.geometry;
    return extractPrinterSpaceBuffers(sliceGeo, this.partMesh.matrixWorld, this.bedSizeMm);
  }

  public getClippingGroup(): ClippingGroup {
    return this.clippingGroup;
  }

  public appendDepositedBeads(beads: BeadSegment[]): void {
    const stringSev = transientTelemetry.stringingSeverity;
    const detached = (transientTelemetry.activeFaultMask & FaultMask.BED_ADHESION) !== 0;
    if (this.activeTimeline) {
      // Timeline buffers already hold monotonic extrusion geometry; only append dynamic fault artifacts
      if (stringSev >= 0.45 || detached) {
        this.extrusionPool.appendDefectArtifacts(beads, stringSev, detached);
      }
      return;
    }
    const partBeads: BeadSegment[] = [];
    const supportBeads: BeadSegment[] = [];
    for (const b of beads) {
      if (b.featureType !== 8 && isSupportOrAdhesionFeature(b.featureType)) {
        supportBeads.push(b);
      } else {
        partBeads.push(b);
      }
    }
    if (partBeads.length > 0) {
      this.extrusionPool.appendBeads(
        partBeads,
        { stringingSeverity: stringSev, adhesionDetached: detached },
        transientTelemetry.simTimeSec,
      );
    }
    if (supportBeads.length > 0) {
      this.supportExtrusionPool.appendBeads(
        supportBeads,
        { stringingSeverity: 0, adhesionDetached: detached },
        transientTelemetry.simTimeSec,
      );
    }
  }

  public clearExtrusionPool(): void {
    this.cooldownSlideProgress = 0;
    this.timelinePrintedMode = false;
    this.postPrintAnimState = 'none';
    this.extrusionPool.clear();
    this.supportExtrusionPool.clear();
  }

  public clearActiveTimeline(): void {
    this.activeTimeline = null;
    this.clearExtrusionPool();
  }

  public appendTreeSupportSegments(packed: Float32Array): void {
    this.supportTreeMesh.appendSegments(packed);
  }

  public clearTreeSupportMesh(): void {
    this.supportTreeMesh.clear();
  }

  public getTreeSupportSegmentCount(): number {
    return this.supportTreeMesh.getSegmentCount();
  }

  public scrubExtrusionToLayer(layerIdx: number): void {
    if (this.activeTimeline) {
      this.timelinePrintedMode = layerIdx > 0;
      const segs = this.activeTimeline.segments;
      if (segs.length === 0) return;

      let targetCount = 0;
      let poseX = segs[0]!.x0;
      let poseY = segs[0]!.y0;
      let poseZ = segs[0]!.z0;
      let poseE = 0;

      if (layerIdx > 0) {
        const lookup = Math.min(this.activeTimeline.layerEndSegment.length - 1, layerIdx - 1);
        const endSegIdx = this.activeTimeline.layerEndSegment[lookup] ?? 0;
        const endSeg = segs[endSegIdx]!;
        targetCount = endSegIdx + 1;
        poseX = endSeg.x1;
        poseY = endSeg.y1;
        poseZ = endSeg.z1;
        poseE = endSeg.eCum;
      }

      if (layerIdx === 0) {
        this.extrusionPool.resetDefectArtifacts();
      }
      transientTelemetry.currentSegmentIdx = targetCount;
      transientTelemetry.nozzlePoseMm = [poseX, poseY, poseZ];
      transientTelemetry.ePosMm = poseE;
      transientTelemetry.activeBead.active = false;

      this.extrusionPool.revealUpToSegmentCount(targetCount);
      this.supportExtrusionPool.revealUpToSegmentCount(targetCount);
      this.syncPresentationSuppression();
      return;
    }

    this.extrusionPool.scrubToLayer(layerIdx);
    this.supportExtrusionPool.scrubToLayer(layerIdx);
  }

  public setVisibilityFilters(filters: {
    perimeters: boolean;
    infill: boolean;
    supports: boolean;
  }): void {
    this.supportsFilterEnabled = filters.supports;
    this.extrusionPool.setVisibility({ ...filters, travel: false });
    this.supportExtrusionPool.setVisibility({
      perimeters: filters.supports,
      infill: filters.supports,
      supports: filters.supports,
      travel: false,
    });
    this.syncPresentationSuppression();
  }

  public setBeadLod(mode: 'auto' | 8 | 4): void {
    this.adaptiveLodMode = mode;
    const nextN: 8 | 4 = mode === 'auto' ? 8 : mode;
    if (this.activeBeadLod !== nextN) {
      this.activeBeadLod = nextN;
      this.extrusionPool.setLodSegments(nextN);
      this.supportExtrusionPool.setLodSegments(nextN);
      if (this.activeTimeline) {
        this.extrusionPool.loadTimeline(this.activeTimeline, { stringingSeverity: 0, adhesionDetached: false });
        this.supportExtrusionPool.loadTimeline(this.activeTimeline, { stringingSeverity: 0, adhesionDetached: false });
      }
    }
  }

  public getBeadLod(): 8 | 4 {
    return this.activeBeadLod;
  }

  public getExtrusionStats(): { slabCount: number; beadCount: number } {
    return {
      slabCount: this.extrusionPool.getSlabCount(),
      beadCount: this.extrusionPool.getTotalBeadCount(),
    };
  }

  public updateBedMeshHeatmap(offsets: Float32Array): void {
    if (!this.bedMeshOverlay) {
      const geo = new THREE.PlaneGeometry(210, 210, 4, 4);
      geo.rotateX(-Math.PI / 2);
      const count = geo.attributes.position!.count;
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      const mat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.bedMeshOverlay = new THREE.Mesh(geo, mat);
      this.bedMeshOverlay.position.y = 0.25;
      this.scene.add(this.bedMeshOverlay);
    }

    const pos = this.bedMeshOverlay.geometry.attributes.position!;
    const col = this.bedMeshOverlay.geometry.attributes.color!;
    const color = new THREE.Color();

    for (let i = 0; i < Math.min(25, pos.count); i++) {
      const zErr = offsets[i] ?? 0;
      pos.setY(i, zErr * 6);
      const norm = THREE.MathUtils.clamp((zErr + 0.3) / 0.6, 0, 1);
      // Restrained studio cool-slate -> neutral -> subtle terracotta scale
      color.setRGB(0.45 + norm * 0.35, 0.55 - Math.abs(norm - 0.5) * 0.25, 0.62 - norm * 0.35);
      col.setXYZ(i, color.r, color.g, color.b);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.syncPresentationSuppression();
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
    }
    if (this.resizeRafId !== null) {
      cancelAnimationFrame(this.resizeRafId);
    }
    this.resizeObserver.disconnect();
    if (this.canvasEl) {
      this.canvasEl.removeEventListener('webglcontextlost', this.handleContextLost);
      this.canvasEl.removeEventListener('webglcontextrestored', this.handleContextRestored);
    }
    this.orbit.dispose();
    this.transformControls.dispose();
    this.printerNodes.dynamicFilament?.dispose();
    this.printerNodes.lcdController?.dispose();
    this.backdropTexture?.dispose();
    this.extrusionPool.dispose();
    this.supportExtrusionPool.dispose();
    this.supportTreeMesh.dispose();
    if (this.fullSliceGeometry && this.fullSliceGeometry !== this.partMesh?.geometry) {
      this.fullSliceGeometry.dispose();
    }
    this.bedMeshOverlay?.geometry.dispose();
    (this.bedMeshOverlay?.material as THREE.Material | undefined)?.dispose();
    this.partMesh?.geometry.dispose();
    this.renderer?.dispose();
    this.container.replaceChildren();
  }
}
