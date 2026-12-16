import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { BedCornerOffsets, FilamentFinish } from '@lab/protocol';

export const FILAMENT_FINISH_HEX: Record<FilamentFinish, number> = {
  'off-white': 0xf3f2ed,
  'cool-gray': 0x9ca3af,
  charcoal: 0x2a2c32,
};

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

export interface PrinterRigNodes {
  root: THREE.Group;
  frameStatic: THREE.Object3D;
  bedCarriageY: THREE.Object3D;
  gantryZ: THREE.Object3D;
  extruderCarriageX: THREE.Object3D;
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
}

export function createBuildPlateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  // Crisp satin slate-gray magnetic PEI base for clear light/dark filament contrast
  const grad = ctx.createLinearGradient(0, 0, 1024, 1024);
  grad.addColorStop(0, '#5a606b');
  grad.addColorStop(1, '#4f555f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Subtle powder-coated PEI micro-grain
  for (let i = 0; i < 6500; i++) {
    const rx = (i * 7919) % 1024;
    const ry = (i * 6271) % 1024;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.035)' : 'rgba(17, 17, 19, 0.04)';
    ctx.fillRect(rx, ry, 2, 2);
  }

  const pxPerMm = 1024 / 220;

  // Fine 10mm millimeter grid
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

  // Major 50mm grid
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

  // Center crosshair
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(512 - 18, 512);
  ctx.lineTo(512 + 18, 512);
  ctx.moveTo(512, 512 - 18);
  ctx.lineTo(512, 512 + 18);
  ctx.stroke();

  // Crisp outer perimeter frame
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

  // Winding coil bands along circumference so spool angular motion is unmistakable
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
  // Subtle feed tick rings along filament strand to visualize ΔE travel & retraction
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
    const archLift = Math.max(42, (pGuide.y - pEntryTop.y) * 0.32 + 28);
    pArc.set(
      (pGuide.x + pEntryTop.x) * 0.5 + 18,
      Math.max(pGuide.y - 16, pEntryTop.y + archLift),
      (pGuide.z + pEntryTop.z) * 0.5 + 14,
    );

    const curve = new THREE.CatmullRomCurve3([
      pSpool.clone(),
      pGuide.clone(),
      pArc.clone(),
      new THREE.Vector3(pEntryTop.x, pEntryTop.y + 18, pEntryTop.z),
      pEntryTop.clone(),
    ]);

    // Continuous visible filament strand all the way from spool tangent to extruder entry
    writeTubeFromPoints(curve, 0.0, 1.0, 1.05, innerBuf);
    // Outer translucent PTFE sleeve guides from top eyelet into extruder pneumatic fitting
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
 * Generates a studio-grade articulated Cartesian FDM printer rig with realistic
 * mechanical components, PEI textured bed sheet, leadscrews, rubber belts,
 * machined brass nozzle, BLTouch probe, and rotating filament spool.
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

  // 1. FrameStatic
  const frameStatic = new THREE.Group();
  frameStatic.name = 'FrameStatic';

  // Left & Right 40x40 base extrusions + molded rubber feet
  const baseSideGeo = new THREE.BoxGeometry(26, 26, 356);
  const leftBase = new THREE.Mesh(baseSideGeo, anodizedMat);
  leftBase.position.set(-148, -36, 0);
  leftBase.castShadow = true;
  leftBase.receiveShadow = true;
  const rightBase = new THREE.Mesh(baseSideGeo, anodizedMat);
  rightBase.position.set(148, -36, 0);
  rightBase.castShadow = true;
  rightBase.receiveShadow = true;
  frameStatic.add(leftBase, rightBase);

  // 4 rubber leveling feet under base rails
  const footGeo = new THREE.CylinderGeometry(11, 13, 8, 18);
  for (const [fx, fz] of [
    [-148, 152],
    [148, 152],
    [-148, -152],
    [148, -152],
  ] as const) {
    const foot = new THREE.Mesh(footGeo, beltRubberMat);
    foot.position.set(fx, -53, fz);
    foot.castShadow = true;
    frameStatic.add(foot);
  }

  // Front & rear crossbars + center Y rail extrusion + twin steel guide rods + Y timing belt
  const crossBaseGeo = new THREE.BoxGeometry(322, 24, 24);
  const frontBar = new THREE.Mesh(crossBaseGeo, anodizedMat);
  frontBar.position.set(0, -36, 162);
  const rearBar = new THREE.Mesh(crossBaseGeo, anodizedMat);
  rearBar.position.set(0, -36, -162);
  const centerYBeam = new THREE.Mesh(new THREE.BoxGeometry(36, 18, 326), anodizedMat);
  centerYBeam.position.set(0, -36, 0);
  const yBelt = new THREE.Mesh(new THREE.BoxGeometry(6, 5, 316), beltRubberMat);
  yBelt.position.set(0, -25, 0);
  const yRodGeo = new THREE.CylinderGeometry(4, 4, 320, 12);
  const yRodLeft = new THREE.Mesh(yRodGeo, chromeSteelMat);
  yRodLeft.rotation.x = Math.PI / 2;
  yRodLeft.position.set(-64, -22, 0);
  const yRodRight = new THREE.Mesh(yRodGeo, chromeSteelMat);
  yRodRight.rotation.x = Math.PI / 2;
  yRodRight.position.set(64, -22, 0);
  frameStatic.add(frontBar, rearBar, centerYBeam, yBelt, yRodLeft, yRodRight);

  // Dual vertical Z-columns + brushed corner gussets + Z stepper motors & shaft couplers
  const pillarGeo = new THREE.BoxGeometry(26, 352, 42);
  const leftPillar = new THREE.Mesh(pillarGeo, anodizedMat);
  leftPillar.position.set(-148, 146, -24);
  leftPillar.castShadow = true;
  const rightPillar = new THREE.Mesh(pillarGeo, anodizedMat);
  rightPillar.position.set(148, 146, -24);
  rightPillar.castShadow = true;
  frameStatic.add(leftPillar, rightPillar);

  const motorGeo = new THREE.BoxGeometry(32, 34, 32);
  const couplerGeo = new THREE.CylinderGeometry(7, 7, 16, 16);
  for (const sx of [-126, 126] as const) {
    const motor = new THREE.Mesh(motorGeo, beltRubberMat);
    motor.position.set(sx, -24, -24);
    const coupler = new THREE.Mesh(couplerGeo, satinAluminumMat);
    coupler.position.set(sx, 2, -24);
    frameStatic.add(motor, coupler);
  }

  // Top gantry bridge + top bearing pillow blocks + aluminum endcaps
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(324, 24, 42), anodizedMat);
  topBar.position.set(0, 312, -24);
  topBar.castShadow = true;
  const topTrim = new THREE.Mesh(new THREE.BoxGeometry(326, 4, 44), satinAluminumMat);
  topTrim.position.set(0, 325, -24);
  frameStatic.add(topBar, topTrim);

  // Dual rotating threaded Z leadscrews
  const leadscrewGeo = new THREE.CylinderGeometry(4.2, 4.2, 308, 16);
  const leftLeadscrew = new THREE.Mesh(leadscrewGeo, leadscrewMat);
  leftLeadscrew.name = 'LeftLeadscrew';
  leftLeadscrew.position.set(-126, 158, -24);
  const rightLeadscrew = new THREE.Mesh(leadscrewGeo, leadscrewMat);
  rightLeadscrew.name = 'RightLeadscrew';
  rightLeadscrew.position.set(126, 158, -24);
  frameStatic.add(leftLeadscrew, rightLeadscrew);

  // Sleek front status bezel (Braun-inspired minimalist matte front strip)
  const lcdHousing = new THREE.Mesh(new THREE.BoxGeometry(84, 34, 18), anodizedMat);
  lcdHousing.position.set(106, -15, 174);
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
  lcdScreen.position.set(106, -11.5, 183);
  lcdScreen.rotation.x = -0.42;
  frameStatic.add(lcdHousing, lcdScreen);

  // 2. SpoolHolder + Wound Filament Spool + Guide Eyelet
  const spoolHolder = new THREE.Group();
  spoolHolder.name = 'SpoolHolder';
  spoolHolder.position.set(-64, 325, -24);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(14, 78, 22), anodizedMat);
  arm.position.set(0, 38, 0);
  const spindle = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 86, 18), satinAluminumMat);
  spindle.rotation.x = Math.PI / 2;
  spindle.position.set(0, 72, 28);

  const spoolGroup = new THREE.Group();
  spoolGroup.name = 'FilamentSpool';
  spoolGroup.position.set(0, 72, 36);

  const flangeGeo = new THREE.CylinderGeometry(64, 64, 3.5, 36);
  const flangeA = new THREE.Mesh(flangeGeo, mattePolymerMat);
  flangeA.rotation.x = Math.PI / 2;
  flangeA.position.z = -24;
  const flangeB = new THREE.Mesh(flangeGeo, mattePolymerMat);
  flangeB.rotation.x = Math.PI / 2;
  flangeB.position.z = 24;

  // Radial spoke bars so flange spin is highly legible
  const spokeGeo = new THREE.BoxGeometry(8, 118, 4.5);
  for (let a = 0; a < 3; a++) {
    const spoke = new THREE.Mesh(spokeGeo, satinAluminumMat);
    spoke.rotation.z = (a * Math.PI) / 3;
    spoke.position.z = 25;
    spoolGroup.add(spoke);
  }

  const filamentCore = new THREE.Mesh(new THREE.CylinderGeometry(54, 54, 44, 36), spoolCoilMat);
  filamentCore.name = 'FilamentCoreMesh';
  filamentCore.rotation.x = Math.PI / 2;
  filamentCore.castShadow = true;
  spoolGroup.add(flangeA, flangeB, filamentCore);

  const guideEyelet = new THREE.Mesh(new THREE.TorusGeometry(4.2, 1.3, 10, 20), satinAluminumMat);
  guideEyelet.name = 'SpoolGuideRing';
  guideEyelet.position.set(64, 2, 24);
  guideEyelet.rotation.x = Math.PI / 2;

  const spoolExitAnchor = new THREE.Object3D();
  spoolExitAnchor.name = 'SpoolExitAnchor';
  spoolExitAnchor.position.set(50, 56, 36);

  const guideEyeletAnchor = new THREE.Object3D();
  guideEyeletAnchor.name = 'GuideEyeletAnchor';
  guideEyeletAnchor.position.set(64, 2, 24);

  spoolHolder.add(arm, spindle, spoolGroup, guideEyelet, spoolExitAnchor, guideEyeletAnchor);
  frameStatic.add(spoolHolder);

  // 3. EndstopLEDs (minimal desaturated indicators until triggered)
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
  xLed.position.set(-134, 24, -24);
  const yLed = new THREE.Mesh(ledGeo, yLedMat);
  yLed.name = 'EndstopLED_Y';
  yLed.position.set(-22, -22, -148);
  const zLed = new THREE.Mesh(ledGeo, zLedMat);
  zLed.name = 'EndstopLED_Z';
  zLed.position.set(-134, 4, -8);
  endstopLeds.add(xLed, yLed, zLed);
  frameStatic.add(endstopLeds);

  root.add(frameStatic);

  // 4. BedCarriage_Y (Build plate top sits flush at world Y = 0)
  const bedCarriageY = new THREE.Group();
  bedCarriageY.name = 'BedCarriage_Y';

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

  // Magnetic spring-steel front grip tabs
  const tabGeo = new THREE.BoxGeometry(24, 1.5, 10);
  const leftTab = new THREE.Mesh(tabGeo, satinAluminumMat);
  leftTab.position.set(-76, -1, 114);
  const rightTab = new THREE.Mesh(tabGeo, satinAluminumMat);
  rightTab.position.set(76, -1, 114);

  const aluminumHeaterBed = new THREE.Mesh(new THREE.BoxGeometry(232, 4, 232), satinAluminumMat);
  aluminumHeaterBed.position.set(0, -4, 0);
  aluminumHeaterBed.castShadow = true;

  const ySpider = new THREE.Mesh(new THREE.BoxGeometry(196, 6, 196), anodizedMat);
  ySpider.position.set(0, -21, 0);

  // 4 corner coil springs & knurled brushed aluminum leveling thumb-wheels
  const wheelGeo = new THREE.CylinderGeometry(13, 13, 4.5, 12);
  const springGeo = new THREE.CylinderGeometry(4.5, 4.5, 13, 12);
  const bedKnobs: PrinterRigNodes['bedKnobs'] = { fl: null, fr: null, bl: null, br: null };
  for (const [wx, wz, key, name] of [
    [-95, 95, 'fl', 'BedKnob_FL'],
    [95, 95, 'fr', 'BedKnob_FR'],
    [-95, -95, 'bl', 'BedKnob_BL'],
    [95, -95, 'br', 'BedKnob_BR'],
  ] as const) {
    const spring = new THREE.Mesh(springGeo, chromeSteelMat);
    spring.position.set(wx, -11, wz);
    const wheel = new THREE.Mesh(wheelGeo, satinAluminumMat);
    wheel.name = name;
    wheel.position.set(wx, -17, wz);
    bedKnobs[key] = wheel;
    bedCarriageY.add(spring, wheel);
  }
  bedCarriageY.add(buildSheet, leftTab, rightTab, aluminumHeaterBed, ySpider);
  root.add(bedCarriageY);

  // 5. Gantry_Z
  const gantryZ = new THREE.Group();
  gantryZ.name = 'Gantry_Z';
  gantryZ.position.set(0, 15, 0);

  const xRail = new THREE.Mesh(new THREE.BoxGeometry(278, 18, 18), anodizedMat);
  xRail.position.set(0, 35, -24);
  xRail.castShadow = true;
  const xLinearRail = new THREE.Mesh(new THREE.BoxGeometry(268, 7, 6), chromeSteelMat);
  xLinearRail.position.set(0, 35, -14);
  const xBelt = new THREE.Mesh(new THREE.BoxGeometry(270, 4, 3), beltRubberMat);
  xBelt.position.set(0, 26, -17);
  const leftBracket = new THREE.Mesh(new THREE.BoxGeometry(24, 48, 38), mattePolymerMat);
  leftBracket.position.set(-134, 32, -24);
  const rightBracket = new THREE.Mesh(new THREE.BoxGeometry(24, 48, 38), mattePolymerMat);
  rightBracket.position.set(134, 32, -24);
  gantryZ.add(xRail, xLinearRail, xBelt, leftBracket, rightBracket);

  // 6. ExtruderCarriage_X (machined nozzle cone tip sits cleanly at local Y = 0)
  const extruderCarriageX = new THREE.Group();
  extruderCarriageX.name = 'ExtruderCarriage_X';

  const shroud = new THREE.Mesh(new THREE.BoxGeometry(42, 44, 34), anodizedMat);
  shroud.position.set(0, 34, -2);
  shroud.castShadow = true;
  const faceplateTrim = new THREE.Mesh(new THREE.BoxGeometry(36, 36, 2), satinAluminumMat);
  faceplateTrim.position.set(0, 34, 15.5);

  // Finned aluminum heatsink stack
  const heatsinkCore = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 22, 16), chromeSteelMat);
  heatsinkCore.position.set(0, 23, 0);
  extruderCarriageX.add(heatsinkCore);
  for (let f = 0; f < 5; f++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(22, 1.6, 20), satinAluminumMat);
    fin.position.set(0, 15 + f * 3.8, 0);
    extruderCarriageX.add(fin);
  }

  // Pneumatic PTFE coupler right atop extruder entry
  const ptfeCollar = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 5.2, 8, 16), brassMat);
  ptfeCollar.position.set(0, 60, 0);
  const extruderEntryAnchor = new THREE.Object3D();
  extruderEntryAnchor.name = 'ExtruderFilamentEntry';
  extruderEntryAnchor.position.set(0, 64, 0);

  // Heater block + dark silicone sock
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

  // 7. BLTouchProbe
  const blTouchProbe = new THREE.Group();
  blTouchProbe.name = 'BLTouchProbe';
  blTouchProbe.position.set(-28, 22, 6);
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

  // 8. CoolingFan (circular duct + spinning dual-hub 7-blade impeller)
  const coolingFan = new THREE.Group();
  coolingFan.name = 'CoolingFan';
  coolingFan.position.set(0, 34, 17.5);
  const fanShroudRing = new THREE.Mesh(new THREE.TorusGeometry(13.5, 2.2, 12, 28), mattePolymerMat);
  const fanImpeller = new THREE.Group();
  fanImpeller.name = 'FanImpeller';
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 5, 16), satinAluminumMat);
  hub.rotation.x = Math.PI / 2;
  fanImpeller.add(hub);
  for (let i = 0; i < 7; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(2.6, 10.5, 1.4), satinAluminumMat);
    const angle = (i / 7) * Math.PI * 2;
    blade.position.set(Math.cos(angle) * 7.6, Math.sin(angle) * 7.6, 0.5);
    blade.rotation.z = angle + 0.45;
    fanImpeller.add(blade);
  }
  coolingFan.add(fanShroudRing, fanImpeller);

  extruderCarriageX.add(
    shroud,
    faceplateTrim,
    ptfeCollar,
    extruderEntryAnchor,
    heatblock,
    sockCollar,
    nozzleHex,
    nozzleCone,
    blTouchProbe,
    coolingFan,
  );
  gantryZ.add(extruderCarriageX);
  root.add(gantryZ);

  const dynamicFilament = attachCanvasTexture
    ? createDynamicFilamentPath(root, spoolExitAnchor, guideEyeletAnchor)
    : null;

  return {
    root,
    frameStatic,
    bedCarriageY,
    gantryZ,
    extruderCarriageX,
    blTouchProbe,
    blTouchPin: probePin,
    coolingFan: fanImpeller,
    spoolHolder: spoolGroup,
    leftLeadscrew,
    rightLeadscrew,
    bedKnobs,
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
  };
}

function bindNodesFromScene(root: THREE.Group): PrinterRigNodes | null {
  const frameStatic = root.getObjectByName('FrameStatic');
  const bedCarriageY = root.getObjectByName('BedCarriage_Y');
  const gantryZ = root.getObjectByName('Gantry_Z');
  const extruderCarriageX = root.getObjectByName('ExtruderCarriage_X');
  const blTouchProbe = root.getObjectByName('BLTouchProbe');
  const coolingFan = root.getObjectByName('FanImpeller') ?? root.getObjectByName('CoolingFan');
  const spoolHolder = root.getObjectByName('FilamentSpool') ?? root.getObjectByName('SpoolHolder');
  const endstopLeds = root.getObjectByName('EndstopLEDs');

  if (
    !frameStatic ||
    !bedCarriageY ||
    !gantryZ ||
    !extruderCarriageX ||
    !blTouchProbe ||
    !coolingFan ||
    !spoolHolder ||
    !endstopLeds
  ) {
    return null;
  }

  // Apply crisp procedural PEI texture in browser
  const buildSheetMesh = bedCarriageY.children[0] as THREE.Mesh | undefined;
  if (buildSheetMesh && buildSheetMesh.isMesh) {
    buildSheetMesh.receiveShadow = true;
    buildSheetMesh.material = new THREE.MeshStandardMaterial({
      map: createBuildPlateTexture(),
      roughness: 0.52,
      metalness: 0.18,
    });
  }

  // Apply leadscrew spiral texture & winding spool texture in browser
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
    spoolExitAnchor.position.set(50, 56, 36);
    spoolHolder.parent?.add(spoolExitAnchor);
  }
  let guideEyeletAnchor = root.getObjectByName('GuideEyeletAnchor');
  if (!guideEyeletAnchor) {
    guideEyeletAnchor = new THREE.Object3D();
    guideEyeletAnchor.position.set(64, 2, 24);
    spoolHolder.parent?.add(guideEyeletAnchor);
  }
  let extruderEntryAnchor = root.getObjectByName('ExtruderFilamentEntry');
  if (!extruderEntryAnchor) {
    extruderEntryAnchor = new THREE.Object3D();
    extruderEntryAnchor.position.set(0, 64, 0);
    extruderCarriageX.add(extruderEntryAnchor);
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

  return {
    root,
    frameStatic,
    bedCarriageY,
    gantryZ,
    extruderCarriageX,
    blTouchProbe,
    blTouchPin: blTouchProbe.getObjectByName('BLTouchPin') ?? null,
    coolingFan,
    spoolHolder,
    leftLeadscrew,
    rightLeadscrew,
    bedKnobs: {
      fl: root.getObjectByName('BedKnob_FL') ?? null,
      fr: root.getObjectByName('BedKnob_FR') ?? null,
      bl: root.getObjectByName('BedKnob_BL') ?? null,
      br: root.getObjectByName('BedKnob_BR') ?? null,
    },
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
 * Updates physical printer kinematics (nozzle XYZ in mm), dual Z-leadscrew rotation,
 * cooling impeller spin, rotating spool & dynamic PTFE filament path tied strictly to ΔE,
 * and subtle hot nozzle amber feedback.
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
  const worldX = poseMm[0] - 110;
  const worldY = Math.max(0, poseMm[2]);
  const worldZ = 110 - poseMm[1];

  nodes.gantryZ.position.y = worldY;
  nodes.gantryZ.position.z = worldZ;
  nodes.extruderCarriageX.position.x = worldX;

  // BedCarriage_Y live physical corner leveling tilt, knob spin, Z-offset & presentation slide
  if (liveState?.bedCornerOffsets) {
    const c = liveState.bedCornerOffsets;
    const avgTiltX = ((c.frontLeftMm + c.frontRightMm) - (c.backLeftMm + c.backRightMm)) * 0.5;
    const avgTiltZ = ((c.frontRightMm + c.backRightMm) - (c.frontLeftMm + c.backLeftMm)) * 0.5;
    nodes.bedCarriageY.rotation.x = THREE.MathUtils.clamp(avgTiltX * 0.015, -0.04, 0.04);
    nodes.bedCarriageY.rotation.z = THREE.MathUtils.clamp(-avgTiltZ * 0.015, -0.04, 0.04);
    if (nodes.bedKnobs.fl) nodes.bedKnobs.fl.rotation.y = c.frontLeftMm * 14;
    if (nodes.bedKnobs.fr) nodes.bedKnobs.fr.rotation.y = c.frontRightMm * 14;
    if (nodes.bedKnobs.bl) nodes.bedKnobs.bl.rotation.y = c.backLeftMm * 14;
    if (nodes.bedKnobs.br) nodes.bedKnobs.br.rotation.y = c.backRightMm * 14;
  }
  const zShift = liveState?.zOffsetMm ? THREE.MathUtils.clamp(-liveState.zOffsetMm * 2.0, -1.2, 1.2) : 0;
  nodes.bedCarriageY.position.y = zShift;
  nodes.bedCarriageY.position.z = liveState?.bedPresentationSlideZMm ?? 0;

  // Dual leadscrews rotate proportionally to Z height (8mm lead per rev)
  const screwAngle = (worldY / 8) * Math.PI * 2;
  if (nodes.leftLeadscrew) nodes.leftLeadscrew.rotation.y = screwAngle;
  if (nodes.rightLeadscrew) nodes.rightLeadscrew.rotation.y = screwAngle;

  const effectiveFanRpm = fanRpm > 0 ? fanRpm : (liveState?.fanPercent ?? 0) * 24;
  if (effectiveFanRpm > 0) {
    nodes.coolingFan.rotation.z += (effectiveFanRpm / 60) * Math.PI * 2 * dtSec;
  }

  // Rotate filament spool proportionally to extruder ΔE coordinate
  nodes.spoolHolder.rotation.z = -ePosMm * 0.032;

  // Update dynamic curved PTFE & inner visible filament strand only when pose or E moved
  const poseMoved =
    nodes !== _lastNodesRef ||
    Math.abs(worldX - _lastFilamentPoseX) > 0.04 ||
    Math.abs(worldY - _lastFilamentPoseY) > 0.04 ||
    Math.abs(worldZ - _lastFilamentPoseZ) > 0.04 ||
    Math.abs(ePosMm - _lastFilamentEPos) > 1e-4;
  if (nodes.dynamicFilament && poseMoved) {
    _lastNodesRef = nodes;
    _lastFilamentPoseX = worldX;
    _lastFilamentPoseY = worldY;
    _lastFilamentPoseZ = worldZ;
    _lastFilamentEPos = ePosMm;
    nodes.root.updateMatrixWorld(true);
    nodes.extruderEntryAnchor.getWorldPosition(_entryWorld);
    nodes.root.worldToLocal(_entryWorld);
    nodes.dynamicFilament.update(_entryWorld, ePosMm);
  }

  // Physically meaningful subtle warm amber tint on heated brass nozzle above 110°C (or high target)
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

  if (nodes.blTouchPin) {
    const deployed = (endstopFlags & 8) !== 0;
    nodes.blTouchPin.position.y = deployed ? -17 : -10;
  }
}
