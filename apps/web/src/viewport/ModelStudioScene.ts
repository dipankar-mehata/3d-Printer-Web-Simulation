import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { ClippingGroup, WebGPURenderer } from 'three/webgpu';
import {
  type BeadSegment,
  type FilamentFinish,
  type GcodeTimeline,
  type ModelTransform,
  type PolymerId,
} from '@lab/protocol';
import {
  createPartOverhangMaterial,
  type OverhangMaterialBundle,
  POLYMER_COLORS,
} from './DefectShaders';
import { ExtrusionPool, SupportExtrusionPool } from './ExtrusionPool';
import { SupportTreeMesh } from './SupportTreeMesh';
import {
  computeLayFlatQuaternion,
  createIndependentGeometryView,
  evaluateMeshMetrics,
  extractPrinterSpaceBuffers,
  parseModelArrayBufferAsync,
  type ParsedMeshResult,
} from './ModelLoaders';
import {
  buildPrimitiveLocalZUp,
  type CustomObjectItem,
} from './ParametricModelCreator';
import { createBuildPlateTexture } from './PrinterRig';

export interface ModelStudioCallbacks {
  onRendererReady: (backend: 'webgpu' | 'webgl2') => void;
  onModelMetrics: (metrics: {
    triangleCount: number;
    vertexCount: number;
    isWatertight: boolean;
    overhangRatio: number;
    contactAreaMm2: number;
    boundsPrinterMm: [number, number, number, number, number, number];
  }) => void;
  onTransformChange: (transform: ModelTransform) => void;
  onSelectCustomObject?: (id: string | null) => void;
  onCustomObjectTransformed?: (
    id: string,
    positionMm: [number, number, number],
    rotationDeg: [number, number, number],
    scale: [number, number, number],
  ) => void;
}

function createStudioBackdropTexture(themeMode: 'light' | 'dark'): THREE.CanvasTexture {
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
    grad.addColorStop(0.0, '#f6f7f9');
    grad.addColorStop(0.55, '#eff1f5');
    grad.addColorStop(1.0, '#e6e9ef');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Viewport A: Dedicated 3D Model & Slicer Studio scene displaying a standalone
 * 220x220 mm PEI bed, the active model (Created / Imported / Default), real-time
 * overhang mask, live infill/perimeter layer preview scrubber, and organic tree supports.
 */
export class ModelStudioScene {
  private container: HTMLElement;
  private callbacks: ModelStudioCallbacks;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer!: WebGPURenderer;
  private orbit: OrbitControls;
  private transformControls: TransformControls;
  private clippingGroup: ClippingGroup;

  private bedPlateMesh: THREE.Mesh;
  private bedGridHelper: THREE.GridHelper;
  private backdropTexture: THREE.CanvasTexture | null = null;
  private keyLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;

  private partMesh: THREE.Mesh | null = null;
  private fullSliceGeometry: THREE.BufferGeometry | null = null;
  private overhangMaterial: OverhangMaterialBundle;
  private extrusionPool: ExtrusionPool;
  private supportExtrusionPool: SupportExtrusionPool;
  private supportTreeMesh: SupportTreeMesh;
  private activeTimeline: GcodeTimeline | null = null;

  private overhangThresholdDeg = 45;
  private bedSizeMm: [number, number] = [220, 220];
  private showSlicedPreview = false;
  private overhangHighlight = true;
  private supportsEnabled = true;
  private previewLayer = 999;
  private previewTotalLayers = 1;

  // Interactive Multi-Object Create state
  private customCreatorActive = false;
  private customObjectsGroup = new THREE.Group();
  private customProxyMeshes = new Map<string, { mesh: THREE.Mesh; sig: string }>();
  private selectedCustomObjectId: string | null = null;
  private isDraggingGizmo = false;
  private pointerDownPos: { x: number; y: number } | null = null;
  private raycaster = new THREE.Raycaster();
  private canvasEl: HTMLCanvasElement | null = null;
  private tickFn: (() => void) | null = null;

  private rafId: number | null = null;
  private resizeRafId: number | null = null;
  private disposed = false;
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, callbacks: ModelStudioCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    if (typeof document !== 'undefined') {
      this.backdropTexture = createStudioBackdropTexture('light');
      this.scene.background = this.backdropTexture;
    } else {
      this.scene.background = new THREE.Color(0xf4f5f7);
    }

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.5, 2500);
    this.camera.position.set(165, 130, 185);

    this.orbit = new OrbitControls(this.camera, container);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.085;
    this.orbit.rotateSpeed = 0.85;
    this.orbit.zoomSpeed = 0.95;
    this.orbit.panSpeed = 0.85;
    this.orbit.screenSpacePanning = true;
    this.orbit.target.set(0, 14, 0);
    this.orbit.maxPolarAngle = Math.PI * 0.92;
    this.orbit.minDistance = 25;
    this.orbit.maxDistance = 650;
    this.orbit.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    this.hemiLight = new THREE.HemisphereLight(0xffffff, 0xd4d4d8, 1.45);
    this.keyLight = new THREE.DirectionalLight(0xfffdf9, 1.75);
    this.keyLight.position.set(180, 280, 190);
    const fill = new THREE.DirectionalLight(0xf4f4f5, 0.8);
    fill.position.set(-180, 160, 120);
    const rim = new THREE.DirectionalLight(0xffffff, 0.55);
    rim.position.set(0, 180, -220);
    this.scene.add(this.hemiLight, this.keyLight, fill, rim);

    // Clean standalone 220x220 mm PEI plate + subtle base plinth (polygonOffset avoids bed z-fighting)
    const plateTex = typeof document !== 'undefined' ? createBuildPlateTexture() : null;
    this.bedPlateMesh = new THREE.Mesh(
      new THREE.BoxGeometry(220, 4, 220),
      new THREE.MeshStandardMaterial({
        map: plateTex,
        color: 0xffffff,
        roughness: 0.45,
        metalness: 0.2,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      }),
    );
    this.bedPlateMesh.position.y = -2.0;
    this.scene.add(this.bedPlateMesh);

    this.bedGridHelper = new THREE.GridHelper(220, 22, 0xa1a1aa, 0xe4e4e7);
    this.bedGridHelper.position.y = 0.01;
    const gridMat = this.bedGridHelper.material as THREE.Material;
    gridMat.polygonOffset = true;
    gridMat.polygonOffsetFactor = 1;
    gridMat.polygonOffsetUnits = 1;
    this.scene.add(this.bedGridHelper);

    this.clippingGroup = new ClippingGroup();
    this.clippingGroup.enabled = false;
    this.scene.add(this.clippingGroup);

    this.overhangMaterial = createPartOverhangMaterial(this.overhangThresholdDeg);
    this.extrusionPool = new ExtrusionPool(4, this.bedSizeMm, 'part');
    this.supportExtrusionPool = new SupportExtrusionPool(4, this.bedSizeMm);
    this.supportTreeMesh = new SupportTreeMesh(this.bedSizeMm);
    this.clippingGroup.add(this.extrusionPool.root);
    this.clippingGroup.add(this.supportExtrusionPool.root);
    this.clippingGroup.add(this.supportTreeMesh.group);

    this.customObjectsGroup.name = 'CustomCreatorObjectsGroup';
    this.customObjectsGroup.visible = false;
    this.scene.add(this.customObjectsGroup);

    this.transformControls = new TransformControls(this.camera, container);
    this.transformControls.setSize(0.7);
    this.transformControls.addEventListener('dragging-changed', (ev) => {
      this.isDraggingGizmo = Boolean(ev.value);
      this.orbit.enabled = !ev.value;
    });
    this.transformControls.addEventListener('objectChange', () => {
      const attached = this.transformControls.object;
      const customId = attached?.userData?.customObjectId as string | undefined;
      if (this.customCreatorActive && !this.showSlicedPreview && attached && customId) {
        if (attached.position.y < 0) attached.position.y = 0;
        this.callbacks.onCustomObjectTransformed?.(
          customId,
          [
            Math.round(attached.position.x * 10) / 10,
            Math.round(-attached.position.z * 10) / 10,
            Math.max(0, Math.round(attached.position.y * 10) / 10),
          ],
          [
            Math.round(THREE.MathUtils.radToDeg(attached.rotation.x) * 10) / 10,
            Math.round(THREE.MathUtils.radToDeg(attached.rotation.y) * 10) / 10,
            Math.round(THREE.MathUtils.radToDeg(attached.rotation.z) * 10) / 10,
          ],
          [
            Math.max(0.1, Math.round(attached.scale.x * 100) / 100),
            Math.max(0.1, Math.round(attached.scale.y * 100) / 100),
            Math.max(0.1, Math.round(attached.scale.z * 100) / 100),
          ],
        );
        return;
      }
      this.handlePartTransformUpdated();
    });
    this.scene.add(this.transformControls.getHelper());

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
  }

  private handleCanvasPointerDown = (e: PointerEvent): void => {
    if (!this.customCreatorActive || this.showSlicedPreview || this.isDraggingGizmo) return;
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private handleCanvasPointerUp = (e: PointerEvent): void => {
    const start = this.pointerDownPos;
    this.pointerDownPos = null;
    if (!start || !this.customCreatorActive || this.showSlicedPreview || this.isDraggingGizmo) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) return;
    if (!this.canvasEl) return;

    const rect = this.canvasEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.customObjectsGroup.children, false);
    const hitId = hits[0]?.object?.userData?.customObjectId as string | undefined;
    if (hitId) {
      this.callbacks.onSelectCustomObject?.(hitId);
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  };

  private handleContextRestored = (): void => {
    if (!this.disposed && this.rafId === null && this.tickFn) {
      this.rafId = requestAnimationFrame(this.tickFn);
    }
  };

  async init(): Promise<void> {
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', this.handleCanvasPointerDown);
    canvas.addEventListener('pointerup', this.handleCanvasPointerUp);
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
      backend = (this.renderer.backend as { isWebGPUBackend?: boolean })?.isWebGPUBackend
        ? 'webgpu'
        : 'webgl2';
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

    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const dprCap = isMobile ? 1.5 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;

    this.handleResize();
    this.callbacks.onRendererReady(backend);

    const tick = () => {
      if (this.disposed) return;
      this.orbit.update();
      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(tick);
    };
    this.tickFn = tick;
    this.rafId = requestAnimationFrame(tick);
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

  public setThemeMode(mode: 'light' | 'dark'): void {
    if (typeof document !== 'undefined') {
      this.backdropTexture?.dispose();
      this.backdropTexture = createStudioBackdropTexture(mode);
      this.scene.background = this.backdropTexture;
    } else {
      this.scene.background = new THREE.Color(mode === 'dark' ? 0x12151c : 0xf4f5f7);
    }
    this.supportTreeMesh.setThemeMode(mode);
    if (mode === 'dark') {
      this.hemiLight.intensity = 1.65;
      this.keyLight.intensity = 1.95;
      (this.bedGridHelper.material as THREE.LineBasicMaterial).color.setHex(0x3f4756);
    } else {
      this.hemiLight.intensity = 1.45;
      this.keyLight.intensity = 1.75;
      (this.bedGridHelper.material as THREE.LineBasicMaterial).color.setHex(0xd4d4d8);
    }
  }

  public async loadModelFromBufferAsync(
    buffer: ArrayBuffer,
    filename: string,
    bedOffsetMm?: [number, number],
  ): Promise<{ triangleCount: number; vertexCount: number; isWatertight: boolean }> {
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
    if (this.partMesh) {
      if (this.transformControls.object === this.partMesh) {
        this.transformControls.detach();
      }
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

    if (this.renderer && typeof window !== 'undefined') {
      const isHeavyOrMobile = parsed.triangleCount > 200_000 || window.innerWidth < 768;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isHeavyOrMobile ? 1.5 : 2));
    }

    const mesh = new THREE.Mesh(meshGeo, this.overhangMaterial.material);
    mesh.name = 'StudioPartMesh';
    mesh.position.set(bedOffsetMm?.[0] ?? 0, 0, -(bedOffsetMm?.[1] ?? 0));
    mesh.rotation.set(0, 0, 0);
    mesh.scale.set(1, 1, 1);

    this.partMesh = mesh;
    this.clippingGroup.add(mesh);
    if (!this.customCreatorActive) {
      this.transformControls.attach(mesh);
    }
    this.syncPreviewVisibility();
    if (parsed.precomputedMetrics) {
      this.callbacks.onModelMetrics({
        triangleCount: parsed.triangleCount,
        vertexCount: parsed.vertexCount,
        isWatertight: parsed.isWatertight,
        ...parsed.precomputedMetrics,
      });
      this.callbacks.onTransformChange({
        positionMm: [
          mesh.position.x + this.bedSizeMm[0] * 0.5,
          this.bedSizeMm[1] * 0.5 - mesh.position.z,
          Math.max(0, mesh.position.y),
        ],
        rotationDeg: [0, 0, 0],
        scale: [1, 1, 1],
      });
    } else {
      this.handlePartTransformUpdated();
    }
    this.frameCameraOnModel();

    return {
      triangleCount: parsed.triangleCount,
      vertexCount: parsed.vertexCount,
      isWatertight: parsed.isWatertight,
      autoScaleReason: parsed.autoScaleReason,
    };
  }

  private clampPartScaleToBuildVolume(): boolean {
    if (!this.partMesh) return false;
    this.partMesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.partMesh);
    if (box.isEmpty()) return false;
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxW = this.bedSizeMm[0] - 2;
    const maxD = this.bedSizeMm[1] - 2;
    const maxH = 248;
    const factor = Math.min(
      size.x > maxW ? maxW / size.x : 1,
      size.z > maxD ? maxD / size.z : 1,
      size.y > maxH ? maxH / size.y : 1,
    );
    if (factor < 0.999) {
      this.partMesh.scale.multiplyScalar(factor);
      this.partMesh.updateMatrixWorld(true);
      return true;
    }
    return false;
  }

  private handlePartTransformUpdated(): void {
    if (!this.partMesh) return;
    this.clampPartScaleToBuildVolume();
    this.partMesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.partMesh);
    if (Number.isFinite(box.min.y) && Math.abs(box.min.y) > 0.001) {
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
      triangleCount: this.partMesh.geometry.index
        ? Math.floor(this.partMesh.geometry.index.count / 3)
        : Math.floor((this.partMesh.geometry.attributes.position?.count ?? 0) / 3),
      vertexCount: this.partMesh.geometry.attributes.position?.count ?? 0,
      isWatertight: true,
      ...stats,
    });
    this.callbacks.onTransformChange({
      positionMm: [
        this.partMesh.position.x + this.bedSizeMm[0] * 0.5,
        this.bedSizeMm[1] * 0.5 - this.partMesh.position.z,
        Math.max(0, this.partMesh.position.y),
      ],
      rotationDeg: [
        THREE.MathUtils.radToDeg(this.partMesh.rotation.x),
        THREE.MathUtils.radToDeg(this.partMesh.rotation.y),
        THREE.MathUtils.radToDeg(this.partMesh.rotation.z),
      ],
      scale: [this.partMesh.scale.x, this.partMesh.scale.y, this.partMesh.scale.z],
    });
  }

  public applyTransform(next: ModelTransform): void {
    if (!this.partMesh) return;
    this.partMesh.position.set(
      next.positionMm[0] - this.bedSizeMm[0] * 0.5,
      Math.max(0, next.positionMm[2]),
      this.bedSizeMm[1] * 0.5 - next.positionMm[1],
    );
    this.partMesh.rotation.set(
      THREE.MathUtils.degToRad(next.rotationDeg[0]),
      THREE.MathUtils.degToRad(next.rotationDeg[1]),
      THREE.MathUtils.degToRad(next.rotationDeg[2]),
    );
    this.partMesh.scale.set(
      Math.max(0.1, next.scale[0]),
      Math.max(0.1, next.scale[1]),
      Math.max(0.1, next.scale[2]),
    );
    this.handlePartTransformUpdated();
  }

  public getCameraQuaternion(out: THREE.Quaternion): THREE.Quaternion {
    return out.copy(this.camera.quaternion);
  }

  public snapCameraToAxis(axis: '+X' | '-X' | '+Y' | '-Y' | '+Z' | '-Z'): void {
    const dist = Math.max(85, this.camera.position.distanceTo(this.orbit.target));
    const t = this.orbit.target;
    const dirs: Record<typeof axis, [number, number, number]> = {
      '+X': [1, 0.08, 0],
      '-X': [-1, 0.08, 0],
      '+Y': [0, 1, 0.04],
      '-Y': [0, -0.95, 0.31],
      '+Z': [0, 0.08, 1],
      '-Z': [0, 0.08, -1],
    };
    const [dx, dy, dz] = dirs[axis];
    const v = new THREE.Vector3(dx, dy, dz).normalize().multiplyScalar(dist);
    this.camera.up.set(0, 1, 0);
    this.camera.position.copy(t).add(v);
    this.orbit.update();
  }

  public orbitByDelta(dx: number, dy: number): void {
    const offset = this.camera.position.clone().sub(this.orbit.target);
    const sph = new THREE.Spherical().setFromVector3(offset);
    sph.theta -= dx * 0.012;
    sph.phi = THREE.MathUtils.clamp(sph.phi - dy * 0.012, 0.08, Math.PI * 0.92);
    offset.setFromSpherical(sph);
    this.camera.position.copy(this.orbit.target).add(offset);
    this.orbit.update();
  }

  public frameCameraOnModel(): void {
    const targetObj = this.customCreatorActive ? this.customObjectsGroup : this.partMesh;
    if (!targetObj) return;
    targetObj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(targetObj);
    if (box.isEmpty()) return;
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const maxDim = Math.max(24, size.x, size.y, size.z);
    const dist = Math.max(85, Math.min(340, maxDim * 2.55));
    this.orbit.target.set(center.x, Math.max(8, center.y), center.z);
    this.camera.position.set(
      center.x + dist * 0.68,
      Math.max(28, center.y + dist * 0.56),
      center.z + dist * 0.78,
    );
    this.orbit.update();
  }

  public layFlatOnBed(): void {
    if (!this.partMesh) return;
    const flatQ = computeLayFlatQuaternion(this.partMesh.geometry, this.partMesh.quaternion);
    this.partMesh.quaternion.copy(flatQ);
    this.handlePartTransformUpdated();
  }

  public setTransformMode(mode: 'translate' | 'rotate' | 'scale'): void {
    this.transformControls.setMode(mode);
  }

  public setOverhangThresholdDeg(deg: number): void {
    this.overhangThresholdDeg = deg;
    this.overhangMaterial.setThresholdDeg(deg);
    this.handlePartTransformUpdated();
  }

  public setOverhangHighlight(enabled: boolean): void {
    this.overhangHighlight = enabled;
    this.overhangMaterial.setOverhangHighlight(enabled && !this.showSlicedPreview);
  }

  public setPolymer(polymer: PolymerId): void {
    this.overhangMaterial.setPolymerColor(POLYMER_COLORS[polymer] ?? 0xd4d4d8);
  }

  public setFilamentFinish(finish: FilamentFinish): void {
    this.extrusionPool.setFilamentFinish(finish);
    this.supportExtrusionPool.setFilamentFinish(finish);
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

  public clearSlicePreview(): void {
    this.activeTimeline = null;
    this.extrusionPool.clear();
    this.supportExtrusionPool.clear();
    this.supportTreeMesh.clear();
    this.syncPreviewVisibility();
  }

  public appendTreeSupportSegments(packed: Float32Array): void {
    this.supportTreeMesh.appendSegments(packed);
  }

  public getTreeSupportSegmentCount(): number {
    return this.supportTreeMesh.getSegmentCount();
  }

  public appendPreviewBeads(beads: BeadSegment[]): void {
    const partBeads: BeadSegment[] = [];
    const supBeads: BeadSegment[] = [];
    for (const b of beads) {
      if (b.featureType === 4) supBeads.push(b);
      else partBeads.push(b);
    }
    if (partBeads.length > 0) {
      this.extrusionPool.appendBeads(partBeads, { stringingSeverity: 0, adhesionDetached: false }, -100);
    }
    if (supBeads.length > 0) {
      this.supportExtrusionPool.appendBeads(supBeads, { stringingSeverity: 0, adhesionDetached: false }, -100);
    }
    if (this.showSlicedPreview) {
      const targetLayerIdx = this.previewLayer <= 0 ? -1 : this.previewLayer - 1;
      this.extrusionPool.scrubToLayer(targetLayerIdx);
      this.supportExtrusionPool.scrubToLayer(targetLayerIdx);
    }
  }

  public setSupportsEnabled(enabled: boolean): void {
    this.supportsEnabled = enabled;
    if (!enabled) {
      this.supportTreeMesh.clear();
    }
    this.syncPreviewVisibility();
  }

  public loadCompiledTimeline(timeline: GcodeTimeline): void {
    this.activeTimeline = timeline;
    this.previewTotalLayers = Math.max(1, timeline.layerEndSegment.length);
    const flags = { stringingSeverity: 0, adhesionDetached: false };
    this.extrusionPool.loadTimeline(timeline, flags);
    this.supportExtrusionPool.loadTimeline(timeline, flags);
    if (this.showSlicedPreview) {
      this.applyPreviewRevealCount();
    }
    this.syncPreviewVisibility();
  }

  private applyPreviewRevealCount(): void {
    if (!this.activeTimeline || this.previewTotalLayers <= 0) return;
    const total = Math.max(
      1,
      this.activeTimeline.layerEndSegment.length || this.previewTotalLayers,
    );
    const clamped = Math.max(0, Math.min(total, this.previewLayer));
    const targetCount =
      clamped === 0
        ? 0
        : (this.activeTimeline.layerEndSegment[
            Math.min(this.activeTimeline.layerEndSegment.length - 1, clamped - 1)
          ] ?? this.activeTimeline.segments.length - 1) + 1;
    this.extrusionPool.revealUpToSegmentCount(targetCount);
    this.supportExtrusionPool.revealUpToSegmentCount(targetCount);
  }

  public setSlicePreviewMode(enabled: boolean, previewLayer: number, totalLayers: number): void {
    this.showSlicedPreview = enabled;
    this.previewLayer = previewLayer;
    this.previewTotalLayers = Math.max(1, totalLayers);
    if (enabled) {
      this.applyPreviewRevealCount();
    }
    this.syncPreviewVisibility();
  }

  public setCustomCreatorState(
    active: boolean,
    objects: CustomObjectItem[],
    selectedId: string | null,
    rotateSnap15: boolean,
    gridSnapMm: 0 | 1 | 5,
  ): void {
    this.customCreatorActive = active;
    this.selectedCustomObjectId = selectedId;
    this.transformControls.setRotationSnap(rotateSnap15 ? THREE.MathUtils.degToRad(15) : null);
    this.transformControls.setTranslationSnap(gridSnapMm > 0 ? gridSnapMm : null);

    if (!active) {
      this.clearCustomProxyMeshes();
      if (this.partMesh && !this.showSlicedPreview) {
        this.transformControls.attach(this.partMesh);
      }
      this.syncPreviewVisibility();
      return;
    }

    const keepIds = new Set(objects.map((o) => o.id));
    for (const [id, entry] of this.customProxyMeshes.entries()) {
      if (!keepIds.has(id)) {
        if (this.transformControls.object === entry.mesh) {
          this.transformControls.detach();
        }
        this.customObjectsGroup.remove(entry.mesh);
        entry.mesh.geometry.dispose();
        (entry.mesh.material as THREE.Material).dispose();
        this.customProxyMeshes.delete(id);
      }
    }

    let selectedMesh: THREE.Mesh | null = null;
    let selectedLocked = false;

    for (const item of objects) {
      const sig = `${item.kind}|${item.widthMm}|${item.depthMm}|${item.heightMm}|${item.wallThicknessMm}|${item.sides}|${item.bakedPositions?.length ?? 0}`;
      let entry = this.customProxyMeshes.get(item.id);

      if (!entry || entry.sig !== sig) {
        const zGeo = buildPrimitiveLocalZUp(item);
        zGeo.rotateX(-Math.PI / 2); // Z-up printer geometry -> Three.js Y-up
        zGeo.computeVertexNormals();
        if (!entry) {
          const mat = new THREE.MeshStandardMaterial({
            roughness: 0.46,
            metalness: 0.06,
          });
          const mesh = new THREE.Mesh(zGeo, mat);
          mesh.name = `CustomProxy_${item.id}`;
          mesh.userData.customObjectId = item.id;
          this.customObjectsGroup.add(mesh);
          entry = { mesh, sig };
          this.customProxyMeshes.set(item.id, entry);
        } else {
          entry.mesh.geometry.dispose();
          entry.mesh.geometry = zGeo;
          entry.sig = sig;
        }
      }

      const mesh = entry.mesh;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const isSelected = item.id === selectedId;
      mesh.visible = item.visible;
      if (!this.isDraggingGizmo || !isSelected) {
        mesh.position.set(item.positionMm[0], Math.max(0, item.positionMm[2]), -item.positionMm[1]);
        mesh.rotation.set(
          THREE.MathUtils.degToRad(item.rotationDeg[0]),
          THREE.MathUtils.degToRad(item.rotationDeg[1]),
          THREE.MathUtils.degToRad(item.rotationDeg[2]),
        );
        mesh.scale.set(
          Math.max(0.1, item.scale[0]),
          Math.max(0.1, item.scale[1]),
          Math.max(0.1, item.scale[2]),
        );
      }

      if (item.role === 'hole') {
        mat.color.setHex(isSelected ? 0xf87171 : 0xdc2626);
        mat.transparent = true;
        mat.opacity = isSelected ? 0.56 : 0.36;
        mat.depthWrite = false;
        mat.emissive.setHex(0x991b1b);
        mat.emissiveIntensity = isSelected ? 0.25 : 0.08;
      } else {
        mat.color.setHex(isSelected ? 0xfafafa : 0xd4d4d8);
        mat.transparent = false;
        mat.opacity = 1.0;
        mat.depthWrite = true;
        mat.emissive.setHex(0x3b82f6);
        mat.emissiveIntensity = isSelected ? 0.09 : 0.0;
      }
      mat.needsUpdate = true;

      if (isSelected && item.visible) {
        selectedMesh = mesh;
        selectedLocked = item.locked;
      }
    }

    if (selectedMesh && !selectedLocked && !this.showSlicedPreview) {
      if (this.transformControls.object !== selectedMesh) {
        this.transformControls.attach(selectedMesh);
      }
    } else if (this.transformControls.object && this.transformControls.object !== this.partMesh) {
      this.transformControls.detach();
    }

    this.syncPreviewVisibility();
  }

  private clearCustomProxyMeshes(): void {
    for (const entry of this.customProxyMeshes.values()) {
      if (this.transformControls.object === entry.mesh) {
        this.transformControls.detach();
      }
      this.customObjectsGroup.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      (entry.mesh.material as THREE.Material).dispose();
    }
    this.customProxyMeshes.clear();
  }

  private syncPreviewVisibility(): void {
    const hasTimeline = this.activeTimeline !== null;
    const slicePreviewReady = this.showSlicedPreview && hasTimeline;
    const showCreatorProxies = this.customCreatorActive && !slicePreviewReady;
    this.customObjectsGroup.visible = showCreatorProxies;
    this.extrusionPool.root.visible = slicePreviewReady;
    this.supportExtrusionPool.root.visible = slicePreviewReady && this.supportsEnabled;
    this.supportTreeMesh.setVisible(this.supportsEnabled && !slicePreviewReady);
    this.extrusionPool.setVisibility({
      perimeters: true,
      infill: true,
      supports: this.supportsEnabled,
      travel: false,
    });
    this.supportExtrusionPool.setVisibility({
      perimeters: true,
      infill: true,
      supports: this.supportsEnabled,
      travel: false,
    });
    if (this.partMesh) {
      this.partMesh.visible = !showCreatorProxies && !slicePreviewReady;
      this.overhangMaterial.material.transparent = false;
      this.overhangMaterial.material.opacity = 1.0;
      this.overhangMaterial.material.depthWrite = true;
    }
    this.overhangMaterial.setOverhangHighlight(
      this.overhangHighlight && !slicePreviewReady && !showCreatorProxies,
    );
    const hasAttachedTarget = showCreatorProxies
      ? Boolean(this.selectedCustomObjectId && this.transformControls.object)
      : Boolean(this.partMesh);
    this.transformControls.getHelper().visible = !slicePreviewReady && hasAttachedTarget;
    this.transformControls.enabled = !slicePreviewReady && hasAttachedTarget;
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.resizeRafId !== null) cancelAnimationFrame(this.resizeRafId);
    this.resizeObserver.disconnect();
    if (this.canvasEl) {
      this.canvasEl.removeEventListener('pointerdown', this.handleCanvasPointerDown);
      this.canvasEl.removeEventListener('pointerup', this.handleCanvasPointerUp);
      this.canvasEl.removeEventListener('webglcontextlost', this.handleContextLost);
      this.canvasEl.removeEventListener('webglcontextrestored', this.handleContextRestored);
    }
    this.clearCustomProxyMeshes();
    this.orbit.dispose();
    this.transformControls.dispose();
    this.backdropTexture?.dispose();
    (this.bedPlateMesh.material as THREE.MeshStandardMaterial).map?.dispose();
    (this.bedPlateMesh.material as THREE.Material).dispose();
    this.bedPlateMesh.geometry.dispose();
    this.bedGridHelper.dispose();
    this.extrusionPool.dispose();
    this.supportExtrusionPool.dispose();
    this.supportTreeMesh.dispose();
    if (this.fullSliceGeometry && this.fullSliceGeometry !== this.partMesh?.geometry) {
      this.fullSliceGeometry.dispose();
    }
    this.partMesh?.geometry.dispose();
    this.renderer?.dispose();
    this.container.replaceChildren();
  }
}
