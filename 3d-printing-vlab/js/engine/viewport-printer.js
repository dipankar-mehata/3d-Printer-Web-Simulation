import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PRINT_BOUNDS } from '../core/constants.js';
import { clamp } from '../core/math-utils.js';
import { simFrameRef } from '../core/store.js';
import { ExtrusionPool } from './extrusion-pool.js';
import { createPartInspector } from './part-inspector.js';
import { mountXyzGizmo } from './xyz-gizmo.js';
import { buildFdmRig } from './rigs/fdm-rig.js';
import { buildSlsRig } from './rigs/sls-rig.js';
import { buildSlaRig } from './rigs/sla-rig.js';
import { FinishStage } from './finish-stage.js';
import { SupportShatterEffect } from './support-shatter.js';

export class PrinterViewport {
  constructor(container, store, callbacks = {}) {
    this.container = container;
    this.store = store;
    this.callbacks = callbacks;
    this.processType = 'fdm';
    this.activeRig = null;
    this.activePlan = null;
    this.finishActive = false;
    this.disposed = false;
    this.rafId = 0;
    this.lastTimeMs = performance.now();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xeef0f4);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.5, 2500);
    this.camera.position.set(245, 200, 265);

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
    this.orbit.maxDistance = 880;
    this.orbit.target.set(0, 38, 0);
    this.orbit.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

    this.hemi = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.45);
    this.keyLight = new THREE.DirectionalLight(0xffffff, 1.95);
    this.keyLight.position.set(240, 420, 250);
    this.fillLight = new THREE.DirectionalLight(0xf1f5f9, 0.9);
    this.fillLight.position.set(-260, 220, 180);
    this.rimLight = new THREE.DirectionalLight(0xffffff, 0.65);
    this.rimLight.position.set(-140, 260, -280);
    this.scene.add(this.hemi, this.keyLight, this.fillLight, this.rimLight);

    this.contentGroup = new THREE.Group();
    this.partPool = new ExtrusionPool(220, 220, 'part');
    this.supportPool = new ExtrusionPool(220, 220, 'support');
    this.shatter = new SupportShatterEffect();
    this.contentGroup.add(this.partPool.root, this.supportPool.root, this.shatter.group);
    this.scene.add(this.contentGroup);

    this.finishStage = new FinishStage();
    this.scene.add(this.finishStage.group);

    this.gizmo = mountXyzGizmo(container, {
      testIdPrefix: 'printer',
      getCameraQuaternion: () => this.camera.quaternion,
      onSnapAxis: (axis) => this.snapCameraToAxis(axis),
      onOrbitDelta: (dx, dy) => this.orbitByDelta(dx, dy),
    });

    this.inspector = createPartInspector({
      container,
      camera: this.camera,
      getActiveRigRoot: () => this.activeRig?.root || null,
      isEnabled: () => !this.finishActive && this.store.getState().viewportLayout !== 'max-model',
      onFocusNode: (node) => {
        if (window.LAB_CONFIG?.constructionMode) this.focusOnObject(node);
      },
    });

    this.camGoal = null;
    this.defaultCamPos = new THREE.Vector3(245, 200, 265);
    this.defaultCamTarget = new THREE.Vector3(0, 38, 0);
    this.orbit.addEventListener('start', () => {
      this.camGoal = null;
    });

    this.setProcess('fdm');
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.startLoop();
  }

  startLoop() {
    const tmpPos = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const tick = (nowMs) => {
      if (this.disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastTimeMs) / 1000));
      this.lastTimeMs = nowMs;
      const st = this.store.getState();

      if (this.finishActive) {
        if (this.activeRig) this.activeRig.root.visible = false;
        this.finishStage.step(dt, this.contentGroup);
        this.shatter.step(dt);
      } else if (this.activeRig) {
        this.activeRig.root.visible = true;
        if (this.processType === 'sls') {
          this.activeRig.update(simFrameRef, st.slsConfig, dt);
          this.activeRig.piston.getWorldPosition(tmpPos);
          this.contentGroup.position.set(0, tmpPos.y + 6, 0);
          this.contentGroup.rotation.set(0, 0, 0);
        } else if (this.processType === 'sla') {
          this.activeRig.update(simFrameRef, st.slaConfig, this.activePlan);
          this.activeRig.root.updateMatrixWorld(true);
          this.activeRig.undersideAnchor.getWorldPosition(tmpPos);
          this.contentGroup.position.copy(tmpPos);
          this.contentGroup.rotation.set(Math.PI, 0, 0);
        } else {
          this.activeRig.update(simFrameRef, st.machine, dt);
          this.activeRig.bedTiltGroup.getWorldPosition(tmpPos);
          this.activeRig.bedTiltGroup.getWorldQuaternion(tmpQuat);
          this.contentGroup.position.copy(tmpPos);
          this.contentGroup.quaternion.copy(tmpQuat);
        }
      }

      if (this.activePlan && !this.finishActive) {
        const showSegs = st.lifecycleState === 8 ? this.activePlan.segments.length : simFrameRef.currentSegmentIdx;
        this.partPool.revealUpToSeg(showSegs);
        if (!st.supportsRemoved) this.supportPool.revealUpToSeg(showSegs);
      }

      this.inspector.tick(nowMs);
      if (this.camGoal) {
        const k = 1 - Math.exp(-7 * dt);
        this.camera.position.lerp(this.camGoal.pos, k);
        this.orbit.target.lerp(this.camGoal.target, k);
        if (
          this.camera.position.distanceTo(this.camGoal.pos) < 0.6 &&
          this.orbit.target.distanceTo(this.camGoal.target) < 0.6
        ) {
          this.camera.position.copy(this.camGoal.pos);
          this.orbit.target.copy(this.camGoal.target);
          this.camGoal = null;
        }
      }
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
    this.hemi.intensity = isDark ? 1.25 : 1.45;
    this.keyLight.intensity = isDark ? 2.2 : 1.95;
    this.fillLight.intensity = isDark ? 1.1 : 0.9;
    this.rimLight.intensity = isDark ? 0.9 : 0.65;
    this.finishStage.setTheme(mode);
  }

  setGizmoVisible(v) {
    this.gizmo.setVisible(v);
  }

  setProcess(processType) {
    this.inspector.reset();
    if (this.activeRig) {
      this.scene.remove(this.activeRig.root);
      this.activeRig.dispose();
      this.activeRig = null;
    }
    this.processType = processType;
    if (processType === 'sls') {
      this.activeRig = buildSlsRig();
      this.partPool.setSurfaceProfile('sls');
      this.supportPool.setSurfaceProfile('sls');
      this.orbit.target.set(0, 26, 0);
      this.camera.position.set(275, 225, 295);
    } else if (processType === 'sla') {
      this.activeRig = buildSlaRig();
      this.partPool.setSurfaceProfile('sla', { cured: false });
      this.supportPool.setSurfaceProfile('sla', { cured: false });
      this.orbit.target.set(0, 56, 0);
      this.camera.position.set(225, 165, 245);
    } else {
      this.activeRig = buildFdmRig();
      const s = this.store.getState().slicer;
      this.partPool.setSurfaceProfile('fdm', { layerHeightMm: s.layerHeightMm, finish: s.filamentFinish });
      this.orbit.target.set(0, 38, 0);
      this.camera.position.set(245, 200, 265);
    }
    this.scene.add(this.activeRig.root);
    this.defaultCamPos.copy(this.camera.position);
    this.defaultCamTarget.copy(this.orbit.target);
    this.camGoal = null;
    this.contentGroup.position.set(0, 0, 0);
    this.contentGroup.rotation.set(0, 0, 0);
    this.orbit.update();
  }

  focusOnObject(node) {
    if (!node) return;
    node.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(node);
    if (box.isEmpty()) return;
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const radius = Math.max(18, Math.hypot(size.x, size.y, size.z) * 0.52);
    const fovRad = (this.camera.fov * Math.PI) / 180;
    const dist = clamp((radius / Math.sin(fovRad * 0.5)) * 1.55, 76, 360);

    // Choose a clean 3/4 view angle biased slightly forward & above the highlighted part
    let dir = new THREE.Vector3(0.62, 0.42, 0.78);
    if (center.y < -15) {
      // Lower optical/base components (e.g. SLA UV LED matrix, FDM leveling screws)
      dir.set(0.55, 0.16, 0.92);
    } else if (center.z > 80) {
      dir.set(0.32, 0.36, 0.92);
    } else if (center.x < -80) {
      // Left-side Z poles/leadscrews/spool: view slightly from front-left so nothing occludes them
      dir.set(0.52, 0.38, 0.84);
    }
    dir.normalize();
    this.camGoal = {
      target: center.clone(),
      pos: center.clone().add(dir.multiplyScalar(dist)),
    };
  }

  resetCameraToDefault() {
    this.camGoal = {
      target: this.defaultCamTarget.clone(),
      pos: this.defaultCamPos.clone(),
    };
  }

  loadPlan(plan) {
    this.shatter.reset();
    this.finishStage.stop();
    this.activePlan = plan;
    const lim = PRINT_BOUNDS[this.processType] || PRINT_BOUNDS.fdm;
    this.partPool.loadPlan(plan, lim.widthMm, lim.depthMm);
    this.supportPool.loadPlan(plan, lim.widthMm, lim.depthMm);
    this.supportPool.root.visible = true;
    this.partPool.revealUpToSeg(0);
    this.supportPool.revealUpToSeg(0);
  }

  resetForNewPrint() {
    this.shatter.reset();
    this.finishStage.stop();
    this.finishActive = false;
    this.activePlan = null;
    this.partPool.clear();
    this.supportPool.clear();
    this.partPool.root.position.set(0, 0, 0);
    this.supportPool.root.position.set(0, 0, 0);
    this.contentGroup.position.set(0, 0, 0);
    this.contentGroup.rotation.set(0, 0, 0);
    if (this.activeRig) this.activeRig.root.visible = true;
  }

  revealFullPart() {
    if (!this.activePlan) return;
    this.partPool.revealUpToSeg(this.activePlan.segments.length);
    if (!this.store.getState().supportsRemoved) {
      this.supportPool.revealUpToSeg(this.activePlan.segments.length);
    }
  }

  setFinishActive(active, opts = {}) {
    this.finishActive = active;
    this.inspector.reset();
    if (!active) {
      this.shatter.reset();
      this.finishStage.stop();
      this.partPool.root.position.set(0, 0, 0);
      this.supportPool.root.position.set(0, 0, 0);
      this.shatter.group.position.set(0, 0, 0);
    }
    if (this.activeRig) this.activeRig.root.visible = !active;
    this.finishStage.syncState(active, { processType: this.processType, slsPowderCleared: Boolean(opts.slsPowderCleared) });
    if (active) {
      this.contentGroup.position.set(0, 0, 0);
      this.contentGroup.rotation.set(0, 0, 0);
      this.partPool.root.position.set(0, 0, 0);
      this.supportPool.root.position.set(0, 0, 0);
      this.revealFullPart();
      const box = new THREE.Box3().setFromObject(this.partPool.root);
      if (!box.isEmpty()) {
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        // Re-center finished part strictly to (0, 0) on the Finish Page turntable (never off-centered!)
        const ox = -center.x;
        const oy = -box.min.y;
        const oz = -center.z;
        this.partPool.root.position.set(ox, oy, oz);
        this.supportPool.root.position.set(ox, oy, oz);
        this.shatter.group.position.set(ox, oy, oz);
        const centeredBox = new THREE.Box3().setFromObject(this.partPool.root);
        this.finishStage.resizeForBox(centeredBox);
        const radius = Math.max(40, Math.hypot(size.x, size.y, size.z) * 0.65);
        const fovRad = (this.camera.fov * Math.PI) / 180;
        const dist = (radius / Math.sin(fovRad * 0.5)) * 1.45;
        this.orbit.target.set(0, Math.max(12, size.y * 0.5), 0);
        this.camera.position.set(dist * 0.72, Math.max(24, size.y * 0.5 + dist * 0.52), dist * 0.76);
        this.orbit.update();
      }
    }
    if (this.processType === 'sla' && opts.slaUvCured) {
      this.partPool.setSurfaceProfile('sla', { cured: true });
    }
  }

  startFinishAnim(mode, onDone) {
    const box = new THREE.Box3().setFromObject(this.partPool.root);
    this.finishStage.resizeForBox(box);
    this.finishStage.startAnimation(mode, onDone);
  }

  triggerSupportShatter(supportsEnabled, actualCount, onDone) {
    if (!supportsEnabled || actualCount <= 0) {
      if (onDone) onDone(false);
      return false;
    }
    const ok = this.shatter.trigger(this.activePlan, this.processType);
    if (ok) {
      this.supportPool.root.visible = false;
    }
    if (onDone) onDone(ok);
    return ok;
  }

  updateSurfaceQuality() {
    const st = this.store.getState();
    this.partPool.setSurfaceProfile(st.printerProcess, {
      layerHeightMm: st.slicer.layerHeightMm,
      cured: st.slaUvCured,
      finish: st.slicer.filamentFinish,
    });
  }

  snapCameraToAxis(axis) {
    const dist = Math.max(85, this.camera.position.distanceTo(this.orbit.target));
    const t = this.orbit.target;
    const dirs = {
      '+X': [1, 0.08, 0], '-X': [-1, 0.08, 0],
      '+Y': [0, 1, 0.04], '-Y': [0, -0.95, 0.31],
      '+Z': [0, 0.08, 1], '-Z': [0, 0.08, -1],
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

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.gizmo.dispose();
    this.inspector.dispose();
    if (this.activeRig) this.activeRig.dispose();
    this.partPool.dispose();
    this.supportPool.dispose();
    this.shatter.dispose();
    this.finishStage.dispose();
    this.orbit.dispose();
    this.renderer.dispose();
  }
}
