import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { BedCornerOffsets, FilamentFinish, PrinterProcessType } from '@lab/protocol';

export const FILAMENT_FINISH_HEX: Record<FilamentFinish, number> = {
  'off-white': 0xf3f2ed,
  'cool-gray': 0x9ca3af,
  charcoal: 0x2a2c32,
};

export interface PrinterPartMetadata {
  id: string;
  printerType: PrinterProcessType;
  title: string;
  uses: string;
  printImpact: string;
}

export function tagPartHierarchy(
  obj: THREE.Object3D,
  meta: PrinterPartMetadata,
  overwrite = false,
): void {
  obj.userData.partMeta = meta;
  obj.userData.partInfo = meta;
  obj.traverse((child) => {
    if (overwrite || !child.userData.partMeta) {
      child.userData.partMeta = meta;
    }
    if (overwrite || !child.userData.partInfo) {
      child.userData.partInfo = meta;
    }
  });
}

function addSubtleEdgeLines(
  mesh: THREE.Mesh,
  edgeMat: THREE.LineBasicMaterial,
  thresholdAngle = 22,
): void {
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(mesh.geometry, thresholdAngle),
    edgeMat,
  );
  edges.raycast = () => {};
  mesh.add(edges);
}

export function disposeObject3DTree(root: THREE.Object3D): void {
  const seenGeo = new Set<THREE.BufferGeometry>();
  const seenMat = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !seenGeo.has(mesh.geometry)) {
      seenGeo.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const mats = Array.isArray(mesh.material)
      ? mesh.material
      : mesh.material
        ? [mesh.material]
        : [];
    for (const mat of mats) {
      if (seenMat.has(mat)) continue;
      seenMat.add(mat);
      const std = mat as THREE.MeshStandardMaterial;
      for (const tex of [std.map, std.roughnessMap, std.metalnessMap, std.normalMap, std.emissiveMap]) {
        if (tex && !seenTex.has(tex)) {
          seenTex.add(tex);
          tex.dispose();
        }
      }
      mat.dispose();
    }
  });
}

export interface DynamicFilamentPath {
  filamentMesh: THREE.Mesh;
  ptfeMesh: THREE.Mesh;
  filamentMat: THREE.MeshStandardMaterial;
  flowTexture: THREE.CanvasTexture | null;
  update: (extruderTopWorld: THREE.Vector3, ePosMm: number) => void;
  dispose: () => void;
}

export interface LcdDisplayController {
  texture: THREE.CanvasTexture;
  update: (
    nozzleActual: number,
    nozzleTarget: number,
    bedActual: number,
    bedTarget: number,
    fanPercent: number,
    statusLabel: string,
  ) => void;
  dispose: () => void;
}

export interface CornerLevelAssembly {
  knob: THREE.Object3D | null;
  spring: THREE.Object3D | null;
  screwShaft: THREE.Object3D | null;
}

export interface PrinterRigNodes {
  root: THREE.Group;
  frameStatic: THREE.Object3D;
  standingPillarsZ: THREE.Object3D;
  bedCarriageX: THREE.Object3D;
  bedTiltGroup: THREE.Object3D;
  zCarriageBridge: THREE.Object3D;
  printHeadCarriageY: THREE.Object3D;
  /** Compatibility aliases preserved for existing consumers */
  bedCarriageY: THREE.Object3D;
  gantryZ: THREE.Object3D;
  extruderCarriageX: THREE.Object3D;
  nozzleTipAnchor: THREE.Object3D;
  blTouchProbe: THREE.Object3D;
  blTouchPin: THREE.Object3D | null;
  coolingFan: THREE.Object3D;
  spoolHolder: THREE.Object3D;
  leftLeadscrew: THREE.Object3D | null;
  rightLeadscrew: THREE.Object3D | null;
  bedKnobs: {
    fl: THREE.Object3D | null;
    fr: THREE.Object3D | null;
    bl: THREE.Object3D | null;
    br: THREE.Object3D | null;
  };
  cornerAssemblies: {
    fl: CornerLevelAssembly;
    fr: CornerLevelAssembly;
    bl: CornerLevelAssembly;
    br: CornerLevelAssembly;
  };
  nozzleConeMat: THREE.MeshStandardMaterial | null;
  filamentCoreMat: THREE.MeshStandardMaterial | null;
  extruderEntryAnchor: THREE.Object3D;
  spoolExitAnchor: THREE.Object3D;
  guideEyeletAnchor: THREE.Object3D;
  endstopLeds: THREE.Object3D;
  endstopMaterials: {
    x: THREE.MeshStandardMaterial | null;
    y: THREE.MeshStandardMaterial | null;
    z: THREE.MeshStandardMaterial | null;
  };
  lcdController: LcdDisplayController | null;
  dynamicFilament: DynamicFilamentPath | null;
  nozzleTipLocalY: number;
  dispose: () => void;
}

export function createBuildPlateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 1024, 1024);
  grad.addColorStop(0, '#5a606b');
  grad.addColorStop(1, '#4f555f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  for (let i = 0; i < 6500; i++) {
    const rx = (i * 7919) % 1024;
    const ry = (i * 6271) % 1024;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.035)' : 'rgba(17, 17, 19, 0.04)';
    ctx.fillRect(rx, ry, 2, 2);
  }

  const pxPerMm = 1024 / 220;

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
  ctx.lineWidth = 1;
  for (let mm = 0; mm <= 220; mm += 10) {
    const p = mm * pxPerMm;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 1024);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(1024, p);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.lineWidth = 1.8;
  for (let mm = 10; mm <= 210; mm += 50) {
    const p = mm * pxPerMm;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 1024);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(1024, p);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(512 - 18, 512);
  ctx.lineTo(512 + 18, 512);
  ctx.moveTo(512, 512 - 18);
  ctx.lineTo(512, 512 + 18);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(244, 244, 245, 0.55)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 1016, 1016);

  ctx.fillStyle = 'rgba(244, 244, 245, 0.86)';
  ctx.font = '600 22px -apple-system, BlinkMacSystemFont, Inter, sans-serif';
  ctx.fillText('220 × 220 mm PEI', 28, 992);
  ctx.font = '600 18px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('0,0', 22, 956);
  ctx.fillText('X+', 974, 992);
  ctx.fillText('Y+', 22, 36);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSpoolWindingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 256);

  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = x % 32 === 0 ? 'rgba(17, 17, 19, 0.14)' : 'rgba(17, 17, 19, 0.05)';
    ctx.fillRect(x, 0, 3, 256);
  }
  for (let y = 0; y < 256; y += 6) {
    ctx.fillStyle = 'rgba(17, 17, 19, 0.08)';
    ctx.fillRect(0, y, 256, 1.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLeadscrewTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#d4d4d8';
  ctx.fillRect(0, 0, 64, 128);
  ctx.strokeStyle = '#71717a';
  ctx.lineWidth = 3;
  for (let y = -64; y < 192; y += 10) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(64, y + 16);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 24);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFilamentFlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 64, 256);
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = 'rgba(17, 17, 19, 0.28)';
    ctx.fillRect(0, y, 64, 5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLcdDisplayController(): LcdDisplayController {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  let lastKey = '';

  const update = (
    nozzleActual: number,
    nozzleTarget: number,
    bedActual: number,
    bedTarget: number,
    fanPercent: number,
    statusLabel: string,
  ) => {
    const key = `${Math.round(nozzleActual)}|${Math.round(nozzleTarget)}|${Math.round(bedActual)}|${Math.round(bedTarget)}|${Math.round(fanPercent)}|${statusLabel}`;
    if (key === lastKey) return;
    lastKey = key;

    ctx.fillStyle = '#f4f4f5';
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = '#d4d4d8';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, 252, 92);

    ctx.fillStyle = '#111113';
    ctx.font = 'bold 18px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(`E:${Math.round(nozzleActual)}/${Math.round(nozzleTarget)}C`, 12, 30);
    ctx.fillText(`B:${Math.round(bedActual)}/${Math.round(bedTarget)}C`, 136, 30);

    ctx.fillStyle = '#52525b';
    ctx.font = '600 15px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(`FAN ${Math.round(fanPercent)}%`, 12, 58);
    ctx.fillText(statusLabel.slice(0, 14), 12, 82);

    texture.needsUpdate = true;
  };

  update(22, 205, 22, 60, 100, 'READY');

  return {
    texture,
    update,
    dispose: () => texture.dispose(),
  };
}

function createHelicalSpringGeometry(nominalHeight = 14): THREE.TubeGeometry {
  const turns = 7.5;
  const radius = 5.4;
  const pts: THREE.Vector3[] = [];
  const samples = 56;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const angle = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(angle) * radius, t * nominalHeight, Math.sin(angle) * radius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, 52, 0.85, 6, false);
}

function createDynamicFilamentPath(
  root: THREE.Group,
  spoolExitAnchor: THREE.Object3D,
  guideEyeletAnchor: THREE.Object3D,
): DynamicFilamentPath {
  const STEPS = 28;
  const SIDES = 8;
  const vertCount = (STEPS + 1) * SIDES;
  const indexCount = STEPS * SIDES * 6;

  const createTubeGeo = () => {
    const pos = new Float32Array(vertCount * 3);
    const norm = new Float32Array(vertCount * 3);
    const uv = new Float32Array(vertCount * 2);
    const idx = new Uint16Array(indexCount);

    let p = 0;
    for (let i = 0; i < STEPS; i++) {
      for (let s = 0; s < SIDES; s++) {
        const next = (s + 1) % SIDES;
        const a = i * SIDES + s;
        const b = i * SIDES + next;
        const c = (i + 1) * SIDES + next;
        const d = (i + 1) * SIDES + s;
        idx[p++] = a;
        idx[p++] = b;
        idx[p++] = c;
        idx[p++] = a;
        idx[p++] = c;
        idx[p++] = d;
      }
    }
    for (let i = 0; i <= STEPS; i++) {
      const v = i / STEPS;
      for (let s = 0; s < SIDES; s++) {
        const idx2 = (i * SIDES + s) * 2;
        uv[idx2] = s / SIDES;
        uv[idx2 + 1] = v;
      }
    }

    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(pos, 3);
    const normAttr = new THREE.BufferAttribute(norm, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    normAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('normal', normAttr);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    return { geo, pos, norm, posAttr, normAttr };
  };

  const innerBuf = createTubeGeo();
  const ptfeBuf = createTubeGeo();

  const flowTexture = typeof document !== 'undefined' ? createFilamentFlowTexture() : null;

  const filamentMat = new THREE.MeshStandardMaterial({
    color: FILAMENT_FINISH_HEX['off-white'],
    map: flowTexture,
    roughness: 0.42,
    metalness: 0.05,
  });

  const ptfeMat = new THREE.MeshStandardMaterial({
    color: 0xf4f4f5,
    roughness: 0.22,
    metalness: 0.02,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });

  const filamentMesh = new THREE.Mesh(innerBuf.geo, filamentMat);
  filamentMesh.name = 'FilamentStrandMesh';
  filamentMesh.castShadow = true;
  filamentMesh.frustumCulled = false;

  const ptfeMesh = new THREE.Mesh(ptfeBuf.geo, ptfeMat);
  ptfeMesh.name = 'PtfeTubeMesh';
  ptfeMesh.frustumCulled = false;
  ptfeMesh.renderOrder = 2;

  tagPartHierarchy(ptfeMesh, {
    id: 'fdm-ptfe-feed',
    printerType: 'fdm',
    title: 'Bowden PTFE Tube & Filament Path',
    uses: 'Guides 1.75 mm solid filament smoothly from the top spool into the moving printhead.',
    printImpact: 'Excessive friction or slack spikes retraction stringing and under-extrusion.',
  });

  root.add(filamentMesh, ptfeMesh);

  const pSpool = new THREE.Vector3();
  const pGuide = new THREE.Vector3();
  const pArc = new THREE.Vector3();
  const pEntryTop = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const upRef = new THREE.Vector3(0, 0, 1);
  const binorm = new THREE.Vector3();
  const normVec = new THREE.Vector3();
  const pt = new THREE.Vector3();

  let lastEntryX = NaN;
  let lastEntryY = NaN;
  let lastEntryZ = NaN;

  const writeTubeFromPoints = (
    curve: THREE.CatmullRomCurve3,
    tStart: number,
    tEnd: number,
    radius: number,
    buf: ReturnType<typeof createTubeGeo>,
  ) => {
    for (let i = 0; i <= STEPS; i++) {
      const t = tStart + ((tEnd - tStart) * i) / STEPS;
      curve.getPoint(t, pt);
      curve.getTangent(t, tangent);
      upRef.set(0, 0, 1);
      if (Math.abs(tangent.dot(upRef)) > 0.92) {
        upRef.set(1, 0, 0);
      }
      binorm.crossVectors(tangent, upRef).normalize();
      normVec.crossVectors(binorm, tangent).normalize();

      for (let s = 0; s < SIDES; s++) {
        const theta = (s / SIDES) * Math.PI * 2;
        const ct = Math.cos(theta);
        const st = Math.sin(theta);
        const nx = binorm.x * ct + normVec.x * st;
        const ny = binorm.y * ct + normVec.y * st;
        const nz = binorm.z * ct + normVec.z * st;
        const vIdx = (i * SIDES + s) * 3;
        buf.pos[vIdx] = pt.x + nx * radius;
        buf.pos[vIdx + 1] = pt.y + ny * radius;
        buf.pos[vIdx + 2] = pt.z + nz * radius;
        buf.norm[vIdx] = nx;
        buf.norm[vIdx + 1] = ny;
        buf.norm[vIdx + 2] = nz;
      }
    }
    buf.posAttr.needsUpdate = true;
    buf.normAttr.needsUpdate = true;
  };

  const update = (extruderTopLocalToRoot: THREE.Vector3, ePosMm: number) => {
    if (flowTexture) {
      flowTexture.offset.y = -(ePosMm * 0.045) % 1;
    }

    if (
      Math.abs(extruderTopLocalToRoot.x - lastEntryX) < 0.05 &&
      Math.abs(extruderTopLocalToRoot.y - lastEntryY) < 0.05 &&
      Math.abs(extruderTopLocalToRoot.z - lastEntryZ) < 0.05
    ) {
      return;
    }
    lastEntryX = extruderTopLocalToRoot.x;
    lastEntryY = extruderTopLocalToRoot.y;
    lastEntryZ = extruderTopLocalToRoot.z;

    root.updateMatrixWorld(true);
    spoolExitAnchor.getWorldPosition(pSpool);
    guideEyeletAnchor.getWorldPosition(pGuide);
    root.worldToLocal(pSpool);
    root.worldToLocal(pGuide);

    pEntryTop.copy(extruderTopLocalToRoot);
    const archLift = Math.max(46, (pGuide.y - pEntryTop.y) * 0.34 + 34);
    pArc.set(
      (pGuide.x + pEntryTop.x) * 0.5 + 16,
      Math.max(pGuide.y - 14, pEntryTop.y + archLift),
      (pGuide.z + pEntryTop.z) * 0.5 - 12,
    );

    const curve = new THREE.CatmullRomCurve3([
      pSpool.clone(),
      pGuide.clone(),
      pArc.clone(),
      new THREE.Vector3(pEntryTop.x, pEntryTop.y + 18, pEntryTop.z),
      pEntryTop.clone(),
    ]);

    writeTubeFromPoints(curve, 0.0, 1.0, 1.05, innerBuf);
    writeTubeFromPoints(curve, 0.27, 0.99, 2.25, ptfeBuf);
  };

  const dispose = () => {
    innerBuf.geo.dispose();
    ptfeBuf.geo.dispose();
    filamentMat.dispose();
    ptfeMat.dispose();
    flowTexture?.dispose();
  };

  return { filamentMesh, ptfeMesh, filamentMat, flowTexture, update, dispose };
}

/**
 * Generates an articulated Cartesian FDM printer rig matching strict industrial kinematics:
 * - BedCarriage_X moves strictly along X on twin horizontal linear rails (x in 0..220mm)
 * - 4 elongating/compressing corner leveling screw assemblies tilt/height-shift the PEI bed live
 * - StandingPillars_Z carry ZCarriageBridge (strict vertical Z-travel, zero detachment)
 * - PrintHeadCarriage_Y slides strictly along ZCarriageBridge's Y-axis linear rail (y in 0..220mm)
 */
export function buildProceduralPrinterRig(attachCanvasTexture = true): PrinterRigNodes {
  const root = new THREE.Group();
  root.name = 'FDMPrinterRoot';

  const anodizedMat = new THREE.MeshStandardMaterial({
    color: 0x27272a,
    metalness: 0.62,
    roughness: 0.38,
  });
  const satinAluminumMat = new THREE.MeshStandardMaterial({
    color: 0xd4d4d8,
    metalness: 0.85,
    roughness: 0.25,
  });
  const chromeSteelMat = new THREE.MeshStandardMaterial({
    color: 0xe4e4e7,
    metalness: 0.92,
    roughness: 0.16,
  });
  const mattePolymerMat = new THREE.MeshStandardMaterial({
    color: 0x3f3f46,
    metalness: 0.12,
    roughness: 0.65,
  });
  const beltRubberMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    metalness: 0.05,
    roughness: 0.84,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc9933b,
    metalness: 0.94,
    roughness: 0.2,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const spoolCoilMat = new THREE.MeshStandardMaterial({
    color: FILAMENT_FINISH_HEX['off-white'],
    map: attachCanvasTexture ? createSpoolWindingTexture() : null,
    metalness: 0.04,
    roughness: 0.48,
  });
  const leadscrewMat = attachCanvasTexture
    ? new THREE.MeshStandardMaterial({
        color: 0xd4d4d8,
        map: createLeadscrewTexture(),
        metalness: 0.82,
        roughness: 0.28,
      })
    : chromeSteelMat;

  // 1. FrameStatic + Twin Horizontal X Linear Rails (wide X-bed travel clearance)
  const frameStatic = new THREE.Group();
  frameStatic.name = 'FrameStatic';

  const frameEdgeMat = new THREE.LineBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.28,
  });

  // Wide front & rear X-axis base beams (outside the 220mm bed Z footprint)
  const frontRearBaseGeo = new THREE.BoxGeometry(500, 24, 24);
  const frontBase = new THREE.Mesh(frontRearBaseGeo, anodizedMat);
  frontBase.position.set(0, -36, 152);
  frontBase.castShadow = true;
  frontBase.receiveShadow = true;
  addSubtleEdgeLines(frontBase, frameEdgeMat);
  const rearBase = new THREE.Mesh(frontRearBaseGeo, anodizedMat);
  rearBase.position.set(0, -36, -152);
  rearBase.castShadow = true;
  rearBase.receiveShadow = true;
  addSubtleEdgeLines(rearBase, frameEdgeMat);

  // Left & Right X-rail support side beams + Center X belt track
  const sideEndGeo = new THREE.BoxGeometry(24, 24, 328);
  const leftEndBar = new THREE.Mesh(sideEndGeo, anodizedMat);
  leftEndBar.position.set(-238, -36, 0);
  addSubtleEdgeLines(leftEndBar, frameEdgeMat);
  const rightEndBar = new THREE.Mesh(sideEndGeo, anodizedMat);
  rightEndBar.position.set(238, -36, 0);
  addSubtleEdgeLines(rightEndBar, frameEdgeMat);

  const centerXBeam = new THREE.Mesh(new THREE.BoxGeometry(460, 16, 34), anodizedMat);
  centerXBeam.position.set(0, -36, 0);
  const xBelt = new THREE.Mesh(new THREE.BoxGeometry(456, 4, 6), beltRubberMat);
  xBelt.position.set(0, -25, 0);
  const xMotor = new THREE.Mesh(new THREE.BoxGeometry(34, 30, 34), beltRubberMat);
  xMotor.position.set(-218, -30, 0);
  const xIdler = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 12, 16), satinAluminumMat);
  xIdler.position.set(218, -26, 0);

  // Twin parallel horizontal X linear guide rails spanning +-235mm
  const xLinearGroup = new THREE.Group();
  xLinearGroup.name = 'XLinearRails';
  const xRodGeo = new THREE.CylinderGeometry(4.5, 4.5, 468, 14);
  for (const rz of [-64, 64] as const) {
    const rod = new THREE.Mesh(xRodGeo, chromeSteelMat);
    rod.rotation.z = Math.PI / 2;
    rod.position.set(0, -23, rz);
    const mountL = new THREE.Mesh(new THREE.BoxGeometry(14, 18, 18), mattePolymerMat);
    mountL.position.set(-234, -27, rz);
    const mountR = new THREE.Mesh(new THREE.BoxGeometry(14, 18, 18), mattePolymerMat);
    mountR.position.set(234, -27, rz);
    xLinearGroup.add(rod, mountL, mountR);
  }
  tagPartHierarchy(xLinearGroup, {
    id: 'fdm-x-rails',
    printerType: 'fdm',
    title: 'Twin Horizontal X-Axis Linear Rails',
    uses: 'Supports and guides BedCarriage_X cleanly left-to-right across 0–220 mm travel.',
    printImpact: 'Zero rail backlash prevents wavy vertical shells and shifted X layers.',
  });

  // 4 rubber leveling feet under frame corners
  const footGeo = new THREE.CylinderGeometry(11, 13, 8, 18);
  for (const [fx, fz] of [
    [-230, 152],
    [230, 152],
    [-230, -152],
    [230, -152],
  ] as const) {
    const foot = new THREE.Mesh(footGeo, beltRubberMat);
    foot.position.set(fx, -52, fz);
    foot.castShadow = true;
    frameStatic.add(foot);
  }

  frameStatic.add(
    frontBase,
    rearBase,
    leftEndBar,
    rightEndBar,
    centerXBeam,
    xBelt,
    xMotor,
    xIdler,
    xLinearGroup,
  );

  // StandingPillars_Z: Dual Rigid Rear Vertical Columns (z = -152, clear of BedCarriage_X X-travel)
  const standingPillarsZ = new THREE.Group();
  standingPillarsZ.name = 'StandingPillars_Z';
  const pillarGeo = new THREE.BoxGeometry(24, 366, 26);
  const leftPillar = new THREE.Mesh(pillarGeo, anodizedMat);
  leftPillar.position.set(-54, 146, -152);
  leftPillar.castShadow = true;
  const rightPillar = new THREE.Mesh(pillarGeo, anodizedMat);
  rightPillar.position.set(54, 146, -152);
  rightPillar.castShadow = true;
  const topGantryBar = new THREE.Mesh(new THREE.BoxGeometry(156, 22, 32), anodizedMat);
  topGantryBar.position.set(0, 322, -152);
  const topTrim = new THREE.Mesh(new THREE.BoxGeometry(160, 4, 34), satinAluminumMat);
  topTrim.position.set(0, 335, -152);

  // Twin vertical Z chrome guide shafts (engaged directly by ZCarriageBridge bearings)
  const zGuideGeo = new THREE.CylinderGeometry(5, 5, 346, 14);
  const zShaftLeft = new THREE.Mesh(zGuideGeo, chromeSteelMat);
  zShaftLeft.position.set(-38, 150, -134);
  const zShaftRight = new THREE.Mesh(zGuideGeo, chromeSteelMat);
  zShaftRight.position.set(38, 150, -134);

  // Twin rotating threaded Z leadscrews + bottom Z stepper motors + shaft couplers
  const leadscrewGeo = new THREE.CylinderGeometry(4.2, 4.2, 320, 16);
  const leftLeadscrew = new THREE.Mesh(leadscrewGeo, leadscrewMat);
  leftLeadscrew.name = 'LeftLeadscrew';
  leftLeadscrew.position.set(-20, 156, -134);
  const rightLeadscrew = new THREE.Mesh(leadscrewGeo, leadscrewMat);
  rightLeadscrew.name = 'RightLeadscrew';
  rightLeadscrew.position.set(20, 156, -134);

  const motorGeo = new THREE.BoxGeometry(30, 30, 30);
  const couplerGeo = new THREE.CylinderGeometry(6.5, 6.5, 16, 16);
  for (const sx of [-20, 20] as const) {
    const motor = new THREE.Mesh(motorGeo, beltRubberMat);
    motor.position.set(sx, -24, -134);
    const coupler = new THREE.Mesh(couplerGeo, satinAluminumMat);
    coupler.position.set(sx, -1, -134);
    standingPillarsZ.add(motor, coupler);
  }
  standingPillarsZ.add(
    leftPillar,
    rightPillar,
    topGantryBar,
    topTrim,
    zShaftLeft,
    zShaftRight,
    leftLeadscrew,
    rightLeadscrew,
  );
  tagPartHierarchy(standingPillarsZ, {
    id: 'fdm-standing-pillars-z',
    printerType: 'fdm',
    title: 'Standing Z-Pillars & Twin Leadscrews',
    uses: 'Supports the Z-carriage bridge rigidly while leadscrews step layers along Z.',
    printImpact: 'Ensures consistent layer height with zero Z-wobble or bridge deflection.',
  });
  frameStatic.add(standingPillarsZ);

  // Front Minimalist Status LCD Console
  const lcdHousing = new THREE.Mesh(new THREE.BoxGeometry(84, 34, 18), anodizedMat);
  lcdHousing.position.set(170, -16, 166);
  lcdHousing.rotation.x = -0.42;
  const lcdController = attachCanvasTexture ? createLcdDisplayController() : null;
  const lcdScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(66, 20),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: lcdController?.texture ?? null,
      roughness: 0.25,
      metalness: 0.08,
    }),
  );
  lcdScreen.name = 'LcdScreenMesh';
  lcdScreen.position.set(170, -12.5, 175);
  lcdScreen.rotation.x = -0.42;
  tagPartHierarchy(lcdScreen, {
    id: 'fdm-lcd-console',
    printerType: 'fdm',
    title: 'Front LCD Status Console',
    uses: 'Displays live nozzle/bed temperatures, cooling fan %, and printer lifecycle state.',
    printImpact: 'Monitors thermal stability at a glance without interrupting extrusion.',
  });
  frameStatic.add(lcdHousing, lcdScreen);

  // SpoolHolder + Wound Filament Spool + Guide Eyelet
  const spoolHolder = new THREE.Group();
  spoolHolder.name = 'SpoolHolder';
  spoolHolder.position.set(-48, 333, -148);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(14, 72, 22), anodizedMat);
  arm.position.set(0, 35, 0);
  const spindle = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 86, 18), satinAluminumMat);
  spindle.rotation.x = Math.PI / 2;
  spindle.position.set(0, 68, 28);

  const spoolGroup = new THREE.Group();
  spoolGroup.name = 'FilamentSpool';
  spoolGroup.position.set(0, 68, 36);

  const flangeGeo = new THREE.CylinderGeometry(60, 60, 3.5, 36);
  const flangeA = new THREE.Mesh(flangeGeo, mattePolymerMat);
  flangeA.rotation.x = Math.PI / 2;
  flangeA.position.z = -22;
  const flangeB = new THREE.Mesh(flangeGeo, mattePolymerMat);
  flangeB.rotation.x = Math.PI / 2;
  flangeB.position.z = 22;

  const spokeGeo = new THREE.BoxGeometry(8, 110, 4.5);
  for (let a = 0; a < 3; a++) {
    const spoke = new THREE.Mesh(spokeGeo, satinAluminumMat);
    spoke.rotation.z = (a * Math.PI) / 3;
    spoke.position.z = 24;
    spoolGroup.add(spoke);
  }

  const filamentCore = new THREE.Mesh(new THREE.CylinderGeometry(51, 51, 40, 36), spoolCoilMat);
  filamentCore.name = 'FilamentCoreMesh';
  filamentCore.rotation.x = Math.PI / 2;
  filamentCore.castShadow = true;
  spoolGroup.add(flangeA, flangeB, filamentCore);
  tagPartHierarchy(spoolGroup, {
    id: 'fdm-filament-spool',
    printerType: 'fdm',
    title: 'Rotated Filament Spool (1.75 mm)',
    uses: 'Feeds thermoplastic filament coiled symmetrically according to extruder ΔE steps.',
    printImpact: 'Smooth unwinding prevents filament tension tangles and under-extrusion.',
  });

  const guideEyelet = new THREE.Mesh(new THREE.TorusGeometry(4.2, 1.3, 10, 20), satinAluminumMat);
  guideEyelet.name = 'SpoolGuideRing';
  guideEyelet.position.set(60, 6, 36);
  guideEyelet.rotation.x = Math.PI / 2;

  const spoolExitAnchor = new THREE.Object3D();
  spoolExitAnchor.name = 'SpoolExitAnchor';
  spoolExitAnchor.position.set(48, 52, 36);

  const guideEyeletAnchor = new THREE.Object3D();
  guideEyeletAnchor.name = 'GuideEyeletAnchor';
  guideEyeletAnchor.position.set(60, 6, 36);

  spoolHolder.add(arm, spindle, spoolGroup, guideEyelet, spoolExitAnchor, guideEyeletAnchor);
  frameStatic.add(spoolHolder);

  // Endstop LEDs mounted directly at homing endstop extremes (X=0 bed limit, Y=0 rear, Z=0 pillar bottom)
  const endstopLeds = new THREE.Group();
  endstopLeds.name = 'EndstopLEDs';
  const makeLedMat = (): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({
      color: 0x52525b,
      emissive: 0x000000,
      emissiveIntensity: 0.9,
    });
  const xLedMat = makeLedMat();
  const yLedMat = makeLedMat();
  const zLedMat = makeLedMat();

  const ledGeo = new THREE.SphereGeometry(3.5, 12, 12);
  const xLed = new THREE.Mesh(ledGeo, xLedMat);
  xLed.name = 'EndstopLED_X';
  xLed.position.set(-224, -18, 64);
  const yLed = new THREE.Mesh(ledGeo, yLedMat);
  yLed.name = 'EndstopLED_Y';
  yLed.position.set(0, 30, -138);
  const zLed = new THREE.Mesh(ledGeo, zLedMat);
  zLed.name = 'EndstopLED_Z';
  zLed.position.set(-54, 4, -138);
  endstopLeds.add(xLed, yLed, zLed);
  frameStatic.add(endstopLeds);

  tagPartHierarchy(frameStatic, {
    id: 'fdm-frame-static',
    printerType: 'fdm',
    title: 'Anodized Cartesian Frame',
    uses: 'Rigid aluminum extrusion chassis grounding X, Y, and Z motion systems.',
    printImpact: 'High frame stiffness minimizes ringing/ghosting artifacts at fast print speeds.',
  });

  root.add(frameStatic);

  // 2. BedCarriage_X (moves strictly on X along twin horizontal linear rails)
  const bedCarriageX = new THREE.Group();
  bedCarriageX.name = 'BedCarriage_X';

  const xSpider = new THREE.Mesh(new THREE.BoxGeometry(200, 5, 200), anodizedMat);
  xSpider.position.set(0, -18, 0);
  const bearingGeo = new THREE.BoxGeometry(26, 12, 16);
  for (const [bx, bz] of [
    [-68, -64],
    [68, -64],
    [-68, 64],
    [68, 64],
  ] as const) {
    const blk = new THREE.Mesh(bearingGeo, satinAluminumMat);
    blk.position.set(bx, -23, bz);
    bedCarriageX.add(blk);
  }
  bedCarriageX.add(xSpider);

  // Upper Bed Tilt Group (rests atop the 4 elongating corner leveling screws; top flush at y=0)
  const bedTiltGroup = new THREE.Group();
  bedTiltGroup.name = 'BedTiltGroup';

  const plateMat = attachCanvasTexture
    ? new THREE.MeshStandardMaterial({
        map: createBuildPlateTexture(),
        roughness: 0.52,
        metalness: 0.18,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      })
    : new THREE.MeshStandardMaterial({
        color: 0x565b66,
        roughness: 0.52,
        metalness: 0.18,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      });

  const buildSheet = new THREE.Mesh(new THREE.BoxGeometry(220, 2, 220), plateMat);
  buildSheet.position.set(0, -1, 0);
  buildSheet.receiveShadow = true;

  const tabGeo = new THREE.BoxGeometry(24, 1.5, 10);
  const leftTab = new THREE.Mesh(tabGeo, satinAluminumMat);
  leftTab.position.set(-76, -1, 114);
  const rightTab = new THREE.Mesh(tabGeo, satinAluminumMat);
  rightTab.position.set(76, -1, 114);

  const aluminumHeaterBed = new THREE.Mesh(new THREE.BoxGeometry(230, 3, 230), satinAluminumMat);
  aluminumHeaterBed.position.set(0, -3.5, 0);
  aluminumHeaterBed.castShadow = true;
  addSubtleEdgeLines(aluminumHeaterBed, frameEdgeMat);

  bedTiltGroup.add(buildSheet, leftTab, rightTab, aluminumHeaterBed);
  bedCarriageX.add(bedTiltGroup);

  // 4 Elongating / Compressing Corner Leveling Screw + Coil Spring + Knurled Thumbwheel Assemblies
  const wheelHubGeo = new THREE.CylinderGeometry(12.5, 12.5, 4, 18);
  const ribGeo = new THREE.BoxGeometry(27, 3.6, 2.2);
  const screwGeo = new THREE.CylinderGeometry(2.4, 2.4, 22, 12);
  const springGeo = createHelicalSpringGeometry(14);
  const cornerAssemblies: PrinterRigNodes['cornerAssemblies'] = {
    fl: { knob: null, spring: null, screwShaft: null },
    fr: { knob: null, spring: null, screwShaft: null },
    bl: { knob: null, spring: null, screwShaft: null },
    br: { knob: null, spring: null, screwShaft: null },
  };
  const bedKnobs: PrinterRigNodes['bedKnobs'] = { fl: null, fr: null, bl: null, br: null };

  for (const [wx, wz, key, knobName] of [
    [-92, 92, 'fl', 'BedKnob_FL'],
    [92, 92, 'fr', 'BedKnob_FR'],
    [-92, -92, 'bl', 'BedKnob_BL'],
    [92, -92, 'br', 'BedKnob_BR'],
  ] as const) {
    const screwShaft = new THREE.Mesh(screwGeo, chromeSteelMat);
    screwShaft.name = `BedScrew_${key.toUpperCase()}`;
    screwShaft.position.set(wx, -16, wz);

    const spring = new THREE.Mesh(springGeo, satinAluminumMat);
    spring.name = `BedSpring_${key.toUpperCase()}`;
    // Pivot sits flush at xSpider top (y = -15.5); +Y scales linearly to meet aluminumHeaterBed underside (y = -5 + cornerVisY)
    spring.position.set(wx, -15.5, wz);

    const knobGroup = new THREE.Group();
    knobGroup.name = knobName;
    // Top of knob (height 4) sits flush against xSpider underside (y = -20.5)
    knobGroup.position.set(wx, -22.5, wz);
    const wheelDisc = new THREE.Mesh(wheelHubGeo, mattePolymerMat);
    knobGroup.add(wheelDisc);
    for (let r = 0; r < 6; r++) {
      const rib = new THREE.Mesh(ribGeo, satinAluminumMat);
      rib.rotation.y = (r * Math.PI) / 6;
      knobGroup.add(rib);
    }

    const screwMeta: PrinterPartMetadata = {
      id: `fdm-bed-screw-${key}`,
      printerType: 'fdm',
      title: `Bed Leveling Screw & Spring (${key.toUpperCase()})`,
      uses: 'Elongates or compresses as thumbwheel turns to level the heated build plate.',
      printImpact: 'Proper tramming keeps nozzle-to-bed squish uniform to eliminate warping/spaghetti.',
    };
    tagPartHierarchy(knobGroup, screwMeta);
    tagPartHierarchy(spring, screwMeta);
    tagPartHierarchy(screwShaft, screwMeta);

    bedKnobs[key] = knobGroup;
    cornerAssemblies[key] = { knob: knobGroup, spring, screwShaft };
    bedCarriageX.add(screwShaft, spring, knobGroup);
  }

  tagPartHierarchy(bedTiltGroup, {
    id: 'fdm-bed-carriage-x',
    printerType: 'fdm',
    title: 'PEI Heated Bed (BedCarriage_X)',
    uses: 'Translates cleanly along X linear rails while heated magnetic sheet anchors molten plastic.',
    printImpact: 'Flat thermal uniformity (60–110°C) prevents corner curling and detached layers.',
  });
  root.add(bedCarriageX);

  // 3. ZCarriageBridge (glides strictly vertically on StandingPillars_Z — zero detachment)
  const zCarriageBridge = new THREE.Group();
  zCarriageBridge.name = 'ZCarriageBridge';
  zCarriageBridge.position.set(0, 15, 0);

  // Rear Z-saddle clamping around both vertical chrome Z guide shafts & brass leadscrew nuts
  const rearSaddle = new THREE.Mesh(new THREE.BoxGeometry(116, 28, 34), anodizedMat);
  rearSaddle.position.set(0, 48, -138);
  rearSaddle.castShadow = true;

  for (const sx of [-38, 38] as const) {
    const zSleeve = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 36, 16), chromeSteelMat);
    zSleeve.position.set(sx, 48, -134);
    zCarriageBridge.add(zSleeve);
  }
  for (const nx of [-20, 20] as const) {
    const brassNut = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.2, 10, 16), brassMat);
    brassNut.position.set(nx, 48, -134);
    zCarriageBridge.add(brassNut);
  }

  // Forward overhead Y-axis linear rail cantilever extending z = -146 .. +134 at x = 0, y = 48
  const yRailBeam = new THREE.Mesh(new THREE.BoxGeometry(20, 18, 284), anodizedMat);
  yRailBeam.position.set(0, 56, -6);
  yRailBeam.castShadow = true;
  const yLinearGuide = new THREE.Mesh(new THREE.BoxGeometry(8, 7, 272), chromeSteelMat);
  yLinearGuide.position.set(0, 46, -6);
  const yBelt = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 270), beltRubberMat);
  yBelt.position.set(9, 52, -6);
  const yRearMotor = new THREE.Mesh(new THREE.BoxGeometry(24, 24, 24), beltRubberMat);
  yRearMotor.position.set(0, 62, -148);
  const yFrontEndcap = new THREE.Mesh(new THREE.BoxGeometry(22, 22, 14), mattePolymerMat);
  yFrontEndcap.position.set(0, 55, 134);

  zCarriageBridge.add(rearSaddle, yRailBeam, yLinearGuide, yBelt, yRearMotor, yFrontEndcap);
  tagPartHierarchy(zCarriageBridge, {
    id: 'fdm-z-carriage-bridge',
    printerType: 'fdm',
    title: 'Z-Carriage Bridge & Overhead Y-Rail',
    uses: 'Couples Z leadscrew lift motion while supporting Y-axis printhead travel above the bed.',
    printImpact: 'Maintains perpendicular Z/Y tramming so vertical walls stack cleanly without tilting.',
  });

  // 4. PrintHeadCarriage_Y (child of ZCarriageBridge; slides along Y-rail z=-110..+110, nozzle tip at local y=0)
  const printHeadCarriageY = new THREE.Group();
  printHeadCarriageY.name = 'PrintHeadCarriage_Y';

  const ySaddleBlock = new THREE.Mesh(new THREE.BoxGeometry(28, 16, 40), mattePolymerMat);
  ySaddleBlock.position.set(0, 46, 0);

  const shroud = new THREE.Mesh(new THREE.BoxGeometry(40, 38, 34), anodizedMat);
  shroud.position.set(0, 31, 0);
  shroud.castShadow = true;
  const faceplateTrim = new THREE.Mesh(new THREE.BoxGeometry(34, 30, 2), satinAluminumMat);
  faceplateTrim.position.set(0, 31, 17.5);

  const heatsinkCore = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 22, 16), chromeSteelMat);
  heatsinkCore.position.set(0, 23, 0);
  printHeadCarriageY.add(ySaddleBlock, heatsinkCore);
  for (let f = 0; f < 5; f++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(22, 1.6, 20), satinAluminumMat);
    fin.position.set(0, 15 + f * 3.8, 0);
    printHeadCarriageY.add(fin);
  }

  // Pneumatic PTFE coupler right atop Y-carriage entry
  const ptfeCollar = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 5.2, 8, 16), brassMat);
  ptfeCollar.position.set(0, 68, 0);
  const extruderEntryAnchor = new THREE.Object3D();
  extruderEntryAnchor.name = 'ExtruderFilamentEntry';
  extruderEntryAnchor.position.set(0, 72, 0);

  const nozzleTipAnchor = new THREE.Object3D();
  nozzleTipAnchor.name = 'NozzleTipAnchor';
  nozzleTipAnchor.position.set(0, 0, 0);

  const heatblock = new THREE.Mesh(new THREE.BoxGeometry(18, 9.5, 18), satinAluminumMat);
  heatblock.position.set(0, 9.5, 0);
  const sockCollar = new THREE.Mesh(new THREE.BoxGeometry(19.2, 5.5, 19.2), beltRubberMat);
  sockCollar.position.set(0, 8, 0);

  // Tapered machined brass nozzle whose tip sits flush at local Y = 0
  const nozzleHex = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 2.5, 6), brassMat);
  nozzleHex.position.set(0, 4.75, 0);
  const nozzleCone = new THREE.Mesh(new THREE.ConeGeometry(3.2, 4.2, 20), brassMat);
  nozzleCone.name = 'NozzleCone';
  nozzleCone.rotation.x = Math.PI;
  nozzleCone.position.set(0, 2.1, 0);
  nozzleCone.castShadow = true;

  tagPartHierarchy(nozzleCone, {
    id: 'fdm-brass-nozzle',
    printerType: 'fdm',
    title: '0.4 mm Machined Brass Hotend & Nozzle',
    uses: 'Melts thermoplastic above polymer melting temp and meters 0.44 mm extrusion width.',
    printImpact: 'Sub-melt temp blocks extrusion; over-temp degrades resin causing stringing & slumping.',
  });
  tagPartHierarchy(heatblock, {
    id: 'fdm-brass-nozzle',
    printerType: 'fdm',
    title: 'Heater Block & Machined Brass Nozzle',
    uses: 'Conducts PID-controlled heat into the filament melt zone.',
    printImpact: 'Stable nozzle temperature keeps flow viscosity uniform across layers.',
  });

  // BLTouch Probe
  const blTouchProbe = new THREE.Group();
  blTouchProbe.name = 'BLTouchProbe';
  blTouchProbe.position.set(-26, 22, 6);
  const probeBody = new THREE.Mesh(
    new THREE.CylinderGeometry(5.2, 5.2, 21, 16),
    new THREE.MeshStandardMaterial({
      color: 0xe4e4e7,
      transparent: true,
      opacity: 0.88,
      roughness: 0.22,
    }),
  );
  const probePin = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 0.8, 14, 12), chromeSteelMat);
  probePin.name = 'BLTouchPin';
  probePin.position.set(0, -10, 0);
  blTouchProbe.add(probeBody, probePin);
  tagPartHierarchy(blTouchProbe, {
    id: 'fdm-bltouch-probe',
    printerType: 'fdm',
    title: 'G29 Auto Bed Leveling Probe (BLTouch)',
    uses: 'Samples a 5×5 height grid across the build plate prior to Layer 0.',
    printImpact: 'Compensates slight bed tilt via live bilinear Z adjustments during printing.',
  });

  // Part Cooling Fan
  const coolingFan = new THREE.Group();
  coolingFan.name = 'CoolingFan';
  coolingFan.position.set(0, 31, 19.5);
  const fanShroudRing = new THREE.Mesh(new THREE.TorusGeometry(12.5, 2.0, 12, 28), mattePolymerMat);
  const fanImpeller = new THREE.Group();
  fanImpeller.name = 'FanImpeller';
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(4.0, 4.0, 5, 16), satinAluminumMat);
  hub.rotation.x = Math.PI / 2;
  fanImpeller.add(hub);
  for (let i = 0; i < 7; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(2.4, 9.5, 1.4), satinAluminumMat);
    const angle = (i / 7) * Math.PI * 2;
    blade.position.set(Math.cos(angle) * 7.0, Math.sin(angle) * 7.0, 0.5);
    blade.rotation.z = angle + 0.45;
    fanImpeller.add(blade);
  }
  coolingFan.add(fanShroudRing, fanImpeller);
  tagPartHierarchy(coolingFan, {
    id: 'fdm-cooling-fan',
    printerType: 'fdm',
    title: 'Part Cooling Impeller Fan',
    uses: 'Blows forced convection air across freshly extruded plastic just below the nozzle.',
    printImpact: 'Insufficient cooling on PLA above Tg triggers overhang drooping and heat buildup.',
  });

  printHeadCarriageY.add(
    shroud,
    faceplateTrim,
    ptfeCollar,
    extruderEntryAnchor,
    nozzleTipAnchor,
    heatblock,
    sockCollar,
    nozzleHex,
    nozzleCone,
    blTouchProbe,
    coolingFan,
  );
  tagPartHierarchy(printHeadCarriageY, {
    id: 'fdm-printhead-y',
    printerType: 'fdm',
    title: 'Y-Axis Printhead Carriage',
    uses: 'Translates cleanly along ZCarriageBridge Y-rail with hotend, probe & cooling fan.',
    printImpact: 'Direct-aligned nozzle tracks bed surface with zero X/Y drift.',
  });

  zCarriageBridge.add(printHeadCarriageY);
  root.add(zCarriageBridge);

  const dynamicFilament = attachCanvasTexture
    ? createDynamicFilamentPath(root, spoolExitAnchor, guideEyeletAnchor)
    : null;

  const dispose = () => {
    dynamicFilament?.dispose();
    lcdController?.dispose();
    disposeObject3DTree(root);
  };

  return {
    root,
    frameStatic,
    standingPillarsZ,
    bedCarriageX,
    bedTiltGroup,
    zCarriageBridge,
    printHeadCarriageY,
    bedCarriageY: bedCarriageX,
    gantryZ: zCarriageBridge,
    extruderCarriageX: printHeadCarriageY,
    nozzleTipAnchor,
    blTouchProbe,
    blTouchPin: probePin,
    coolingFan: fanImpeller,
    spoolHolder: spoolGroup,
    leftLeadscrew,
    rightLeadscrew,
    bedKnobs,
    cornerAssemblies,
    nozzleConeMat: brassMat,
    filamentCoreMat: spoolCoilMat,
    extruderEntryAnchor,
    spoolExitAnchor,
    guideEyeletAnchor,
    endstopLeds,
    endstopMaterials: {
      x: xLedMat,
      y: yLedMat,
      z: zLedMat,
    },
    lcdController,
    dynamicFilament,
    nozzleTipLocalY: 0,
    dispose,
  };
}

function bindNodesFromScene(root: THREE.Group): PrinterRigNodes | null {
  const frameStatic = root.getObjectByName('FrameStatic');
  const standingPillarsZ = root.getObjectByName('StandingPillars_Z');
  const bedCarriageX = root.getObjectByName('BedCarriage_X');
  const bedTiltGroup = root.getObjectByName('BedTiltGroup');
  const zCarriageBridge = root.getObjectByName('ZCarriageBridge');
  const printHeadCarriageY = root.getObjectByName('PrintHeadCarriage_Y');
  const blTouchProbe = root.getObjectByName('BLTouchProbe');
  const coolingFan = root.getObjectByName('FanImpeller') ?? root.getObjectByName('CoolingFan');
  const spoolHolder = root.getObjectByName('FilamentSpool') ?? root.getObjectByName('SpoolHolder');
  const endstopLeds = root.getObjectByName('EndstopLEDs');

  if (
    !frameStatic ||
    !standingPillarsZ ||
    !bedCarriageX ||
    !bedTiltGroup ||
    !zCarriageBridge ||
    !printHeadCarriageY ||
    !blTouchProbe ||
    !coolingFan ||
    !spoolHolder ||
    !endstopLeds
  ) {
    return null;
  }

  const buildSheetMesh = bedTiltGroup.children[0] as THREE.Mesh | undefined;
  if (buildSheetMesh && buildSheetMesh.isMesh) {
    buildSheetMesh.receiveShadow = true;
    buildSheetMesh.material = new THREE.MeshStandardMaterial({
      map: createBuildPlateTexture(),
      roughness: 0.52,
      metalness: 0.18,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    });
  }

  const leftLeadscrew = root.getObjectByName('LeftLeadscrew') ?? null;
  const rightLeadscrew = root.getObjectByName('RightLeadscrew') ?? null;
  const screwTexMat = new THREE.MeshStandardMaterial({
    color: 0xd4d4d8,
    map: createLeadscrewTexture(),
    metalness: 0.82,
    roughness: 0.28,
  });
  for (const screw of [leftLeadscrew, rightLeadscrew]) {
    if (screw && (screw as THREE.Mesh).isMesh) {
      (screw as THREE.Mesh).material = screwTexMat;
    }
  }

  const filamentCoreMesh = root.getObjectByName('FilamentCoreMesh') as THREE.Mesh | undefined;
  const filamentCoreMat = new THREE.MeshStandardMaterial({
    color: FILAMENT_FINISH_HEX['off-white'],
    map: createSpoolWindingTexture(),
    metalness: 0.04,
    roughness: 0.48,
  });
  if (filamentCoreMesh && filamentCoreMesh.isMesh) {
    filamentCoreMesh.material = filamentCoreMat;
  }

  const nozzleMesh = root.getObjectByName('NozzleCone') as THREE.Mesh | undefined;
  const nozzleConeMat = new THREE.MeshStandardMaterial({
    color: 0xc9933b,
    metalness: 0.94,
    roughness: 0.2,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  if (nozzleMesh && nozzleMesh.isMesh) {
    nozzleMesh.material = nozzleConeMat;
  }

  let spoolExitAnchor = root.getObjectByName('SpoolExitAnchor');
  if (!spoolExitAnchor) {
    spoolExitAnchor = new THREE.Object3D();
    spoolExitAnchor.position.set(48, 52, 36);
    spoolHolder.parent?.add(spoolExitAnchor);
  }
  let guideEyeletAnchor = root.getObjectByName('GuideEyeletAnchor');
  if (!guideEyeletAnchor) {
    guideEyeletAnchor = new THREE.Object3D();
    guideEyeletAnchor.position.set(60, 6, 36);
    spoolHolder.parent?.add(guideEyeletAnchor);
  }
  let extruderEntryAnchor = root.getObjectByName('ExtruderFilamentEntry');
  if (!extruderEntryAnchor) {
    extruderEntryAnchor = new THREE.Object3D();
    extruderEntryAnchor.position.set(0, 72, 0);
    printHeadCarriageY.add(extruderEntryAnchor);
  }
  let nozzleTipAnchor = root.getObjectByName('NozzleTipAnchor');
  if (!nozzleTipAnchor) {
    nozzleTipAnchor = new THREE.Object3D();
    nozzleTipAnchor.position.set(0, 0, 0);
    printHeadCarriageY.add(nozzleTipAnchor);
  }

  const getLedMat = (name: string): THREE.MeshStandardMaterial | null => {
    const obj = endstopLeds.getObjectByName(name) as THREE.Mesh | undefined;
    if (!obj || !obj.isMesh) return null;
    const mat = new THREE.MeshStandardMaterial({
      color: 0x52525b,
      emissive: 0x000000,
      emissiveIntensity: 0.9,
    });
    obj.material = mat;
    return mat;
  };

  const dynamicFilament = createDynamicFilamentPath(root, spoolExitAnchor, guideEyeletAnchor);

  const lcdMesh = root.getObjectByName('LcdScreenMesh') as THREE.Mesh | undefined;
  const lcdController = createLcdDisplayController();
  if (lcdMesh && lcdMesh.isMesh) {
    lcdMesh.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: lcdController.texture,
      roughness: 0.25,
      metalness: 0.08,
    });
  }

  const corner = (key: 'FL' | 'FR' | 'BL' | 'BR'): CornerLevelAssembly => ({
    knob: root.getObjectByName(`BedKnob_${key}`) ?? null,
    spring: root.getObjectByName(`BedSpring_${key}`) ?? null,
    screwShaft: root.getObjectByName(`BedScrew_${key}`) ?? null,
  });
  const ca = {
    fl: corner('FL'),
    fr: corner('FR'),
    bl: corner('BL'),
    br: corner('BR'),
  };

  return {
    root,
    frameStatic,
    standingPillarsZ,
    bedCarriageX,
    bedTiltGroup,
    zCarriageBridge,
    printHeadCarriageY,
    bedCarriageY: bedCarriageX,
    gantryZ: zCarriageBridge,
    extruderCarriageX: printHeadCarriageY,
    nozzleTipAnchor,
    blTouchProbe,
    blTouchPin: blTouchProbe.getObjectByName('BLTouchPin') ?? null,
    coolingFan,
    spoolHolder,
    leftLeadscrew,
    rightLeadscrew,
    bedKnobs: {
      fl: ca.fl.knob,
      fr: ca.fr.knob,
      bl: ca.bl.knob,
      br: ca.br.knob,
    },
    cornerAssemblies: ca,
    nozzleConeMat,
    filamentCoreMat,
    extruderEntryAnchor,
    spoolExitAnchor,
    guideEyeletAnchor,
    endstopLeds,
    endstopMaterials: {
      x: getLedMat('EndstopLED_X'),
      y: getLedMat('EndstopLED_Y'),
      z: getLedMat('EndstopLED_Z'),
    },
    lcdController,
    dynamicFilament,
    nozzleTipLocalY: 0,
    dispose: () => {
      dynamicFilament?.dispose();
      lcdController?.dispose();
      disposeObject3DTree(root);
    },
  };
}

export async function loadPrinterRig(
  glbUrl = `${import.meta.env?.BASE_URL ?? '/'}assets/printer/fdm_printer.glb`,
): Promise<{ nodes: PrinterRigNodes; source: 'glb' | 'procedural' }> {
  try {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(glbUrl);
    const bound = bindNodesFromScene(gltf.scene);
    if (bound) {
      return { nodes: bound, source: 'glb' };
    }
  } catch {
    // Fall back gracefully to deterministic procedural rig
  }
  return { nodes: buildProceduralPrinterRig(true), source: 'procedural' };
}

export function setPrinterFilamentFinish(nodes: PrinterRigNodes, finish: FilamentFinish): void {
  const hex = FILAMENT_FINISH_HEX[finish] ?? FILAMENT_FINISH_HEX['off-white'];
  nodes.filamentCoreMat?.color.setHex(hex);
  nodes.dynamicFilament?.filamentMat.color.setHex(hex);
}

const _entryWorld = new THREE.Vector3();
let _lastFilamentPoseX = NaN;
let _lastFilamentPoseY = NaN;
let _lastFilamentPoseZ = NaN;
let _lastFilamentEPos = NaN;
let _lastNodesRef: PrinterRigNodes | null = null;

/**
 * Updates Cartesian FDM kinematics strictly:
 * - BedCarriage_X moves strictly on X along twin horizontal linear rails (110 - clamp(x,0,220))
 * - ZCarriageBridge glides strictly vertically along StandingPillars_Z (+Y)
 * - PrintHeadCarriage_Y glides strictly along ZCarriageBridge Y-rail (110 - clamp(y,0,220))
 * - 4 corner leveling thumbwheels spin and elongate/compress screws & springs smoothly in real time
 */
export function updatePrinterRigKinematics(
  nodes: PrinterRigNodes,
  poseMm: [number, number, number],
  fanRpm: number,
  ePosMm: number,
  endstopFlags: number,
  dtSec: number,
  nozzleTempActual = 22,
  liveState?: {
    nozzleTempTarget?: number;
    bedTempActual?: number;
    bedTempTarget?: number;
    fanPercent?: number;
    statusLabel?: string;
    bedCornerOffsets?: BedCornerOffsets;
    zOffsetMm?: number;
    bedPresentationSlideZMm?: number;
  },
): void {
  const clampedX = THREE.MathUtils.clamp(poseMm[0], 0, 220);
  const clampedY = THREE.MathUtils.clamp(poseMm[1], 0, 220);
  const clampedZ = THREE.MathUtils.clamp(poseMm[2], 0, 250);

  // Move X bed so printer coordinate X aligns strictly beneath printhead plane (world X = 0)
  const bedWorldX = 110 - clampedX;
  const headWorldY = clampedZ;
  const headWorldZ = 110 - clampedY;

  nodes.bedCarriageX.position.set(bedWorldX, 0, liveState?.bedPresentationSlideZMm ?? 0);
  nodes.zCarriageBridge.position.set(0, headWorldY, 0);
  nodes.printHeadCarriageY.position.set(0, 0, headWorldZ);

  // Real-time 4-corner screw/spring elongation + BedTiltGroup height & tilt plane fitting
  const c = liveState?.bedCornerOffsets ?? {
    frontLeftMm: 0,
    frontRightMm: 0,
    backLeftMm: 0,
    backRightMm: 0,
  };
  const avgMm = (c.frontLeftMm + c.frontRightMm + c.backLeftMm + c.backRightMm) * 0.25;
  const zShift = liveState?.zOffsetMm ? THREE.MathUtils.clamp(-liveState.zOffsetMm * 2.5, -1.6, 1.6) : 0;
  const VIS_SCALE = 14.0;
  const avgVisY = avgMm * VIS_SCALE + zShift;
  const avgTiltX = ((c.frontLeftMm + c.frontRightMm) - (c.backLeftMm + c.backRightMm)) * 0.5;
  const avgTiltZ = ((c.frontRightMm + c.backRightMm) - (c.frontLeftMm + c.backLeftMm)) * 0.5;

  // Exact pitch/roll matching +/-92mm corner span (184mm total span)
  const rx = THREE.MathUtils.clamp(Math.atan2(avgTiltX * VIS_SCALE, 184), -0.08, 0.08);
  const rz = THREE.MathUtils.clamp(Math.atan2(-avgTiltZ * VIS_SCALE, 184), -0.08, 0.08);
  nodes.bedTiltGroup.position.set(0, avgVisY, 0);
  nodes.bedTiltGroup.rotation.set(rx, 0, rz);

  const cornerEntries: [keyof typeof nodes.cornerAssemblies, number, number, number][] = [
    ['fl', c.frontLeftMm, -92, 92],
    ['fr', c.frontRightMm, 92, 92],
    ['bl', c.backLeftMm, -92, -92],
    ['br', c.backRightMm, 92, -92],
  ];
  const SPIDER_TOP_Y = -15.5;
  const NOMINAL_SPRING_H = 14.0;
  const SCREW_BOTTOM_Y = -27.5;
  for (const [k, offsetMm, wx, wz] of cornerEntries) {
    const asm = nodes.cornerAssemblies[k];
    // Compute exact local underside Y of aluminumHeaterBed (local y = -5.0) at (wx, wz)
    const cornerUndersideY = Math.max(
      SPIDER_TOP_Y + 4.5,
      avgVisY - 5.0 + wz * Math.sin(rx) - wx * Math.sin(rz),
    );
    const gapH = Math.max(4.5, Math.min(24.0, cornerUndersideY - SPIDER_TOP_Y));
    const stretchRatio = gapH / NOMINAL_SPRING_H;
    if (asm.knob) {
      asm.knob.rotation.y = -offsetMm * 32;
    }
    if (asm.spring) {
      asm.spring.position.y = SPIDER_TOP_Y;
      asm.spring.scale.set(1, stretchRatio, 1);
    }
    if (asm.screwShaft) {
      // Top is strictly flush with aluminumHeaterBed underside (never pierces buildSheet); bottom extends 3mm below thumbwheel
      const shaftLen = Math.max(12.0, cornerUndersideY - SCREW_BOTTOM_Y);
      const shaftScaleY = shaftLen / 22.0;
      asm.screwShaft.scale.set(1, shaftScaleY, 1);
      asm.screwShaft.position.y = cornerUndersideY - shaftLen * 0.5;
    }
  }

  // Dual leadscrews rotate proportionally to Z height (8mm lead per rev)
  const screwAngle = (headWorldY / 8) * Math.PI * 2;
  if (nodes.leftLeadscrew) nodes.leftLeadscrew.rotation.y = screwAngle;
  if (nodes.rightLeadscrew) nodes.rightLeadscrew.rotation.y = screwAngle;

  const effectiveFanRpm = fanRpm > 0 ? fanRpm : (liveState?.fanPercent ?? 0) * 24;
  if (effectiveFanRpm > 0) {
    nodes.coolingFan.rotation.z += (effectiveFanRpm / 60) * Math.PI * 2 * dtSec;
  }

  // Rotate filament spool proportionally to extruder ΔE coordinate
  nodes.spoolHolder.rotation.z = -ePosMm * 0.032;

  // Dynamic PTFE & visible filament path tracking PrintHeadCarriage_Y
  const poseMoved =
    nodes !== _lastNodesRef ||
    Math.abs(bedWorldX - _lastFilamentPoseX) > 0.04 ||
    Math.abs(headWorldY - _lastFilamentPoseY) > 0.04 ||
    Math.abs(headWorldZ - _lastFilamentPoseZ) > 0.04 ||
    Math.abs(ePosMm - _lastFilamentEPos) > 1e-4;
  if (nodes.dynamicFilament && poseMoved) {
    _lastNodesRef = nodes;
    _lastFilamentPoseX = bedWorldX;
    _lastFilamentPoseY = headWorldY;
    _lastFilamentPoseZ = headWorldZ;
    _lastFilamentEPos = ePosMm;
    nodes.root.updateMatrixWorld(true);
    nodes.extruderEntryAnchor.getWorldPosition(_entryWorld);
    nodes.root.worldToLocal(_entryWorld);
    nodes.dynamicFilament.update(_entryWorld, ePosMm);
  }

  // Physically meaningful subtle warm amber tint on heated brass nozzle above 110°C
  const effectiveHeatTemp = Math.max(nozzleTempActual, (liveState?.nozzleTempTarget ?? 0) * 0.55);
  if (nodes.nozzleConeMat) {
    const heatNorm = THREE.MathUtils.clamp((effectiveHeatTemp - 110) / 140, 0, 1);
    nodes.nozzleConeMat.emissive.setHex(0xd97706);
    nodes.nozzleConeMat.emissiveIntensity = heatNorm * 0.28;
  }

  // Live printer front LCD readout
  if (nodes.lcdController) {
    nodes.lcdController.update(
      nozzleTempActual,
      liveState?.nozzleTempTarget ?? 0,
      liveState?.bedTempActual ?? 22,
      liveState?.bedTempTarget ?? 0,
      liveState?.fanPercent ?? 0,
      liveState?.statusLabel ?? 'READY',
    );
  }

  const setLed = (mat: THREE.MeshStandardMaterial | null, triggered: boolean): void => {
    if (!mat) return;
    if (triggered) {
      mat.color.setHex(0xe4e4e7);
      mat.emissive.setHex(0x16a34a);
      mat.emissiveIntensity = 0.85;
    } else {
      mat.color.setHex(0x52525b);
      mat.emissive.setHex(0x000000);
      mat.emissiveIntensity = 0;
    }
  };
  setLed(nodes.endstopMaterials.x, (endstopFlags & 1) !== 0);
  setLed(nodes.endstopMaterials.y, (endstopFlags & 2) !== 0);
  setLed(nodes.endstopMaterials.z, (endstopFlags & 4) !== 0);
}
