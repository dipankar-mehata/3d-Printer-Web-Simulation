import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PRINT_BOUNDS } from '../core/constants.js';
import { checkBounds, clamp } from '../core/math-utils.js';
import { buildProceduralSampleGeometry } from './creators/sample-models.js';
import { bakeCreatorAssemblyGeometry, buildCreatorPrimitiveGeometry } from './creators/model-creator.js';
import { mountXyzGizmo } from './xyz-gizmo.js';

export class ModelStudioViewport {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.processType = 'fdm';
    this.bounds = PRINT_BOUNDS.fdm;
    this.disposed = false;
    this.rafId = 0;
    this.partMesh = null;
    this.supportGroup = new THREE.Group();
    this.creatorGroup = new THREE.Group();
    this.creatorMeshMap = new Map();
    this.boundaryLines = null;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xeef0f4);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.5, 2500);
    this.camera.position.set(165, 130, 185);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.innerWidth < 768 ? 1.5 : 2));
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.className = 'viewport-canvas';
    container.appendChild(this.renderer.domElement);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.085;
    this.orbit.maxPolarAngle = Math.PI * 0.92;
    this.orbit.minDistance = 24;
    this.orbit.maxDistance = 680;
    this.orbit.target.set(0, 16, 0);
    this.orbit.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

    this.hemi = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.35);
    this.keyLight = new THREE.DirectionalLight(0xffffff, 1.75);
    this.keyLight.position.set(180, 280, 190);
    this.fillLight = new THREE.DirectionalLight(0xe2e8f0, 0.85);
    this.fillLight.position.set(-180, 160, 120);
    this.rimLight = new THREE.DirectionalLight(0xffffff, 0.6);
    this.rimLight.position.set(0, 180, -220);
    this.scene.add(this.hemi, this.keyLight, this.fillLight, this.rimLight);

    this.buildPlateMesh = new THREE.Mesh(
      new THREE.BoxGeometry(220, 4, 220),
      new THREE.MeshStandardMaterial({
        color: 0xd8dde6,
        roughness: 0.65,
        metalness: 0.12,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    );
    this.buildPlateMesh.position.set(0, -2, 0);
    this.gridHelper = new THREE.GridHelper(220, 22, 0x64748b, 0x94a3b8);
    this.gridHelper.position.y = 0.05;
    this.scene.add(this.buildPlateMesh, this.gridHelper, this.supportGroup, this.creatorGroup);

    this.transformControls = new TransformControls(this.camera, this.renderer.domElement);
    this.transformControls.addEventListener('dragging-changed', (e) => {
      this.orbit.enabled = !e.value;
    });
    this.transformControls.addEventListener('objectChange', () => {
      this.clampAndReportTransform();
    });
    this.scene.add(this.transformControls.getHelper());

    this.gizmo = mountXyzGizmo(container, {
      testIdPrefix: 'studio',
      getCameraQuaternion: () => this.camera.quaternion,
      onSnapAxis: (axis) => this.snapCameraToAxis(axis),
      onOrbitDelta: (dx, dy) => this.orbitByDelta(dx, dy),
    });

    this.updateBoundaryBox('fdm');
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.startLoop();
  }

  startLoop() {
    const tick = () => {
      if (this.disposed) return;
      this.orbit.update();
      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  handleResize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  setTheme(mode) {
    const isDark = mode === 'dark';
    this.scene.background = new THREE.Color(isDark ? 0x11141b : 0xeef0f4);
    this.buildPlateMesh.material.color.setHex(isDark ? 0x252b38 : 0xd8dde6);
    this.hemi.intensity = isDark ? 1.15 : 1.35;
    this.keyLight.intensity = isDark ? 2.1 : 1.75;
    if (this.boundaryLines) {
      this.boundaryLines.material.color.setHex(isDark ? 0x64748b : 0x475569);
    }
  }

  setGizmoVisible(v) {
    this.gizmo.setVisible(v);
  }

  updateBoundaryBox(processType) {
    this.processType = processType;
    this.bounds = PRINT_BOUNDS[processType] || PRINT_BOUNDS.fdm;
    const { widthMm, depthMm, heightMm } = this.bounds;
    this.buildPlateMesh.geometry.dispose();
    this.buildPlateMesh.geometry = new THREE.BoxGeometry(widthMm, 4, depthMm);
    this.buildPlateMesh.position.set(0, -2, 0);

    if (this.boundaryLines) {
      this.scene.remove(this.boundaryLines);
      this.boundaryLines.geometry.dispose();
      this.boundaryLines.material.dispose();
    }
    const boxGeo = new THREE.BoxGeometry(widthMm, heightMm, depthMm);
    const edges = new THREE.EdgesGeometry(boxGeo);
    boxGeo.dispose();
    this.boundaryLines = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.35 }),
    );
    this.boundaryLines.position.set(0, heightMm * 0.5, 0);
    this.scene.add(this.boundaryLines);
  }

  snapCameraToAxis(axis) {
    const dist = Math.max(85, this.camera.position.distanceTo(this.orbit.target));
    const t = this.orbit.target;
    const dirs = {
      '+X': [1, 0.08, 0],
      '-X': [-1, 0.08, 0],
      '+Y': [0, 1, 0.04],
      '-Y': [0, -0.95, 0.31],
      '+Z': [0, 0.08, 1],
      '-Z': [0, 0.08, -1],
    };
    const [dx, dy, dz] = dirs[axis] || [1, 0.7, 1];
    this.camera.up.set(0, 1, 0);
    this.camera.position.copy(t).add(new THREE.Vector3(dx, dy, dz).normalize().multiplyScalar(dist));
    this.orbit.update();
  }

  orbitByDelta(dx, dy) {
    const offset = this.camera.position.clone().sub(this.orbit.target);
    const sph = new THREE.Spherical().setFromVector3(offset);
    sph.theta -= dx * 0.012;
    sph.phi = clamp(sph.phi - dy * 0.012, 0.08, Math.PI * 0.92);
    offset.setFromSpherical(sph);
    this.camera.position.copy(this.orbit.target).add(offset);
    this.orbit.update();
  }

  frameModel() {
    const target = this.partMesh && this.partMesh.visible ? this.partMesh : this.creatorGroup;
    const box = new THREE.Box3().setFromObject(target);
    if (box.isEmpty()) return;
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const maxDim = Math.max(24, size.x, size.y, size.z);
    const dist = clamp(maxDim * 2.5, 85, 360);
    this.orbit.target.set(center.x, Math.max(8, center.y), center.z);
    this.camera.position.set(center.x + dist * 0.68, Math.max(26, center.y + dist * 0.56), center.z + dist * 0.76);
    this.orbit.update();
  }

  attachGeometry(geometry, name, overhangDeg = 45) {
    if (this.partMesh) {
      this.transformControls.detach();
      this.scene.remove(this.partMesh);
      this.partMesh.geometry.dispose();
      this.partMesh.material.dispose();
      this.partMesh = null;
    }

    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    g.computeVertexNormals();
    g.computeBoundingBox();

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    g.boundingBox.getSize(size);
    g.boundingBox.getCenter(center);

    let autoScaleNotice = null;
    const maxDim = Math.max(size.x, size.y, size.z);
    if (maxDim > 0 && maxDim < 1.2) {
      g.scale(1000, 1000, 1000);
      autoScaleNotice = 'Auto-scaled meter model to millimeters (×1000).';
    } else {
      const limit = this.bounds;
      const factor = Math.min(
        size.x > limit.widthMm ? (limit.widthMm * 0.92) / size.x : 1,
        size.z > limit.depthMm ? (limit.depthMm * 0.92) / size.z : 1,
        size.y > limit.heightMm ? (limit.heightMm * 0.92) / size.y : 1,
      );
      if (factor < 0.999) {
        g.scale(factor, factor, factor);
        autoScaleNotice = `Auto-scaled oversized model to fit ${limit.widthMm}×${limit.depthMm}×${limit.heightMm} mm.`;
      }
    }

    g.computeBoundingBox();
    g.boundingBox.getCenter(center);
    g.translate(-center.x, -g.boundingBox.min.y, -center.z);
    g.computeVertexNormals();
    g.computeBoundingBox();

    const mat = new THREE.MeshStandardMaterial({
      color: 0xd4dae4,
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.08,
    });
    this.partMesh = new THREE.Mesh(g, mat);
    this.partMesh.name = name || 'LoadedModel';
    this.scene.add(this.partMesh);
    this.transformControls.attach(this.partMesh);
    this.updateOverhangColors(overhangDeg);
    this.frameModel();
    const report = this.computePrinterSpaceBuffers();
    return { ...report, autoScaleNotice };
  }

  async loadSample(sample) {
    if (sample.url) {
      const res = await fetch(sample.url);
      if (!res.ok) throw new Error(`Failed to load sample: ${sample.name}`);
      const buf = await res.arrayBuffer();
      const loader = new STLLoader();
      const geo = loader.parse(buf);
      geo.rotateX(-Math.PI / 2);
      return this.attachGeometry(geo, sample.name);
    }
    const geo = buildProceduralSampleGeometry(sample.procedural);
    return this.attachGeometry(geo, sample.name);
  }

  async loadFile(file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const buf = await file.arrayBuffer();
    if (ext === 'stl') {
      const geo = new STLLoader().parse(buf);
      geo.rotateX(-Math.PI / 2);
      return this.attachGeometry(geo, file.name);
    }
    if (ext === 'obj') {
      const text = new TextDecoder().decode(buf);
      const group = new OBJLoader().parse(text);
      const parts = [];
      group.traverse((o) => {
        if (o.isMesh && o.geometry) parts.push(o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone());
      });
      if (parts.length === 0) throw new Error('OBJ contains no mesh geometry.');
      const merged = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      return this.attachGeometry(merged, file.name);
    }
    if (ext === '3mf') {
      const group = new ThreeMFLoader().parse(buf);
      const parts = [];
      group.traverse((o) => {
        if (o.isMesh && o.geometry) {
          const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
          g.rotateX(-Math.PI / 2);
          parts.push(g);
        }
      });
      if (parts.length === 0) throw new Error('3MF contains no mesh geometry.');
      const merged = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      return this.attachGeometry(merged, file.name);
    }
    if (ext === 'glb' || ext === 'gltf') {
      const loader = new GLTFLoader();
      const gltf = await new Promise((resolve, reject) => loader.parse(buf, '', resolve, reject));
      const parts = [];
      gltf.scene.traverse((o) => {
        if (o.isMesh && o.geometry) parts.push(o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone());
      });
      if (parts.length === 0) throw new Error('GLB/GLTF contains no mesh geometry.');
      const merged = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      return this.attachGeometry(merged, file.name);
    }
    throw new Error(`Unsupported model extension: .${ext}`);
  }

  syncCreatorObjects(objects, selectedId) {
    for (const [id, mesh] of this.creatorMeshMap.entries()) {
      if (!objects.find((o) => o.id === id)) {
        this.creatorGroup.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        this.creatorMeshMap.delete(id);
      }
    }
    for (const obj of objects) {
      let mesh = this.creatorMeshMap.get(obj.id);
      if (!mesh) {
        const geo = buildCreatorPrimitiveGeometry(obj.shape);
        const mat = new THREE.MeshStandardMaterial({
          color: obj.role === 'hole' ? 0xef4444 : 0xd4dae4,
          transparent: obj.role === 'hole',
          opacity: obj.role === 'hole' ? 0.35 : 1,
          roughness: 0.42,
        });
        mesh = new THREE.Mesh(geo, mat);
        this.creatorGroup.add(mesh);
        this.creatorMeshMap.set(obj.id, mesh);
      }
      mesh.visible = obj.visible !== false;
      mesh.position.set(obj.positionMm[0], obj.positionMm[2], -obj.positionMm[1]);
      mesh.rotation.set(
        (obj.rotationDeg[0] * Math.PI) / 180,
        (obj.rotationDeg[1] * Math.PI) / 180,
        (obj.rotationDeg[2] * Math.PI) / 180,
      );
      mesh.scale.set(Math.max(0.1, obj.scale[0]), Math.max(0.1, obj.scale[1]), Math.max(0.1, obj.scale[2]));
      mesh.material.emissive.setHex(obj.id === selectedId ? 0x38bdf8 : 0x000000);
      mesh.material.emissiveIntensity = obj.id === selectedId ? 0.25 : 0;
    }
  }

  applyCreatorMode(active, objects, selectedId) {
    if (this.partMesh) this.partMesh.visible = !active;
    this.creatorGroup.visible = active;
    if (active) {
      this.transformControls.detach();
      this.syncCreatorObjects(objects, selectedId);
    } else if (this.partMesh) {
      this.transformControls.attach(this.partMesh);
    }
  }

  bakeCreator(objects, overhangDeg) {
    const geo = bakeCreatorAssemblyGeometry(objects);
    if (!geo) return null;
    return this.attachGeometry(geo, 'Custom CSG Assembly', overhangDeg);
  }

  updateOverhangColors(thresholdDeg) {
    if (!this.partMesh) return;
    const g = this.partMesh.geometry;
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    if (!pos || !norm) return;
    const colors = new Float32Array(pos.count * 3);
    const cosCrit = Math.cos((clamp(thresholdDeg, 15, 80) * Math.PI) / 180);
    const q = new THREE.Quaternion();
    this.partMesh.getWorldQuaternion(q);
    const nVec = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      nVec.set(norm.getX(i), norm.getY(i), norm.getZ(i)).applyQuaternion(q);
      const isOverhang = nVec.y < -cosCrit;
      if (isOverhang) {
        colors[i * 3] = 0.92;
        colors[i * 3 + 1] = 0.34;
        colors[i * 3 + 2] = 0.3;
      } else {
        colors[i * 3] = 0.85;
        colors[i * 3 + 1] = 0.87;
        colors[i * 3 + 2] = 0.9;
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  setTransformMode(mode) {
    this.transformControls.setMode(mode);
  }

  autoFitToBounds() {
    if (!this.partMesh) return;
    this.partMesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.partMesh);
    if (box.isEmpty()) return;
    const size = new THREE.Vector3();
    box.getSize(size);
    const factor = Math.min(
      (this.bounds.widthMm * 0.95) / Math.max(0.1, size.x),
      (this.bounds.depthMm * 0.95) / Math.max(0.1, size.z),
      (this.bounds.heightMm * 0.95) / Math.max(0.1, size.y),
      1,
    );
    this.partMesh.scale.multiplyScalar(factor);
    this.partMesh.position.set(0, 0, 0);
    this.clampAndReportTransform();
    this.frameModel();
  }

  dropToBed() {
    if (!this.partMesh) return;
    this.clampAndReportTransform();
  }

  clampAndReportTransform() {
    if (!this.partMesh) return;
    this.partMesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.partMesh);
    if (Number.isFinite(box.min.y)) {
      this.partMesh.position.y -= box.min.y;
    }
    if (this.callbacks.onTransformUpdated) {
      const report = this.computePrinterSpaceBuffers();
      this.callbacks.onTransformUpdated({
        positionMm: [
          this.partMesh.position.x + this.bounds.widthMm * 0.5,
          this.bounds.depthMm * 0.5 - this.partMesh.position.z,
          Math.max(0, this.partMesh.position.y),
        ],
        rotationDeg: [
          (this.partMesh.rotation.x * 180) / Math.PI,
          (this.partMesh.rotation.y * 180) / Math.PI,
          (this.partMesh.rotation.z * 180) / Math.PI,
        ],
        scale: [this.partMesh.scale.x, this.partMesh.scale.y, this.partMesh.scale.z],
        ...report,
      });
    }
  }

  computePrinterSpaceBuffers() {
    if (!this.partMesh) return null;
    this.partMesh.updateMatrixWorld(true);
    const g = this.partMesh.geometry;
    const posAttr = g.attributes.position;
    if (!posAttr) return null;
    const out = new Float32Array(posAttr.count * 3);
    const v = new THREE.Vector3();
    const hw = this.bounds.widthMm * 0.5;
    const hd = this.bounds.depthMm * 0.5;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (let i = 0; i < posAttr.count; i++) {
      v.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i)).applyMatrix4(this.partMesh.matrixWorld);
      // Viewport Y-up -> Printer Z-up [0..W, 0..D, 0..H]
      const px = v.x + hw;
      const py = hd - v.z;
      const pz = v.y;
      out[i * 3] = px;
      out[i * 3 + 1] = py;
      out[i * 3 + 2] = pz;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (pz < minZ) minZ = pz;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
      if (pz > maxZ) maxZ = pz;
    }

    const boundsMm = [minX, minY, minZ, maxX, maxY, maxZ];
    const bCheck = checkBounds(boundsMm, this.bounds);
    return {
      positions: out,
      vertexCount: posAttr.count,
      triangleCount: Math.floor(posAttr.count / 3),
      boundsMm,
      inBounds: bCheck.inBounds,
      outReason: bCheck.outReason,
    };
  }

  renderTreeSupportPreview(treeBranches) {
    while (this.supportGroup.children.length > 0) {
      const ch = this.supportGroup.children.pop();
      ch.geometry.dispose();
      ch.material.dispose();
    }
    if (!treeBranches || treeBranches.length === 0) return;
    const hw = this.bounds.widthMm * 0.5;
    const hd = this.bounds.depthMm * 0.5;
    const mat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, metalness: 0.1 });
    for (const seg of treeBranches) {
      const a = new THREE.Vector3(seg[0] - hw, seg[2], hd - seg[1]);
      const b = new THREE.Vector3(seg[3] - hw, seg[5], hd - seg[4]);
      const len = a.distanceTo(b);
      if (!Number.isFinite(len) || len < 0.08) continue;
      const geo = new THREE.CylinderGeometry(seg[7] || 0.55, seg[6] || 0.85, len, 7);
      const mesh = new THREE.Mesh(geo, mat.clone());
      mesh.position.addVectors(a, b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      this.supportGroup.add(mesh);
    }
    mat.dispose();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.gizmo.dispose();
    this.transformControls.dispose();
    this.orbit.dispose();
    this.renderer.dispose();
  }
}
