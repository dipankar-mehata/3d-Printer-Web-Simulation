import * as THREE from 'three';
import { type GcodeTimeline, FeatureTypeCode } from '@lab/protocol';
import { disposeObject3DTree, tagPartHierarchy } from './PrinterRig';

export interface SlaLcdController {
  texture: THREE.CanvasTexture;
  update: (
    exposureS: number,
    bottomExposureS: number,
    vatTempActualC: number,
    vatTempTargetC: number,
    zHeightMm: number,
    layerIdx: number,
    totalLayers: number,
    statusLabel: string,
  ) => void;
  dispose: () => void;
}

export interface SlaMaskController {
  texture: THREE.CanvasTexture;
  renderLayerMask: (
    timeline: GcodeTimeline | null,
    layerIdx: number,
    uvLit: boolean,
  ) => void;
  dispose: () => void;
}

export interface SlaRigNodes {
  root: THREE.Group;
  baseChassis: THREE.Group;
  chassisEdgeMat: THREE.LineBasicMaterial;
  zColumn: THREE.Group;
  zLeadscrew: THREE.Mesh;
  zDriveCoupler: THREE.Group;
  buildArmGroup: THREE.Group;
  buildPlateMesh: THREE.Mesh;
  buildPlateUndersideAnchor: THREE.Object3D;
  resinVatGroup: THREE.Group;
  liquidResinMesh: THREE.Mesh;
  maskingScreenMesh: THREE.Mesh;
  uvLedArrayGroup: THREE.Group;
  uvLedGlowMat: THREE.MeshBasicMaterial;
  uvBeamRaysMat: THREE.MeshBasicMaterial;
  uvHoodGroup: THREE.Group;
  lcdController: SlaLcdController;
  maskController: SlaMaskController;
  dispose: () => void;
}

function createSlaStatusLcdController(): SlaLcdController {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;

  let lastKey = '';
  const draw = (
    exposureS: number,
    bottomExposureS: number,
    vatTempActualC: number,
    vatTempTargetC: number,
    zHeightMm: number,
    layerIdx: number,
    totalLayers: number,
    statusLabel: string,
  ): void => {
    const key = `${exposureS.toFixed(1)}|${bottomExposureS}|${Math.round(vatTempActualC)}/${Math.round(vatTempTargetC)}|${zHeightMm.toFixed(2)}|${layerIdx}/${totalLayers}|${statusLabel}`;
    if (key === lastKey || !ctx) return;
    lastKey = key;

    ctx.fillStyle = '#0B0E17';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#3B3F54';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, 500, 244);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('MSLA 405nm UV RESIN SYSTEM', 24, 38);

    ctx.fillStyle = statusLabel.includes('UV') ? '#818CF8' : '#38BDF8';
    ctx.fillRect(24, 52, 464, 3);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = 'bold 22px monospace';
    ctx.fillText(`EXP: ${exposureS.toFixed(1)}s`, 24, 96);
    ctx.fillText(`BOT: ${bottomExposureS}s`, 268, 96);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '20px monospace';
    ctx.fillText(`VAT: ${Math.round(vatTempActualC)}/${Math.round(vatTempTargetC)}C`, 24, 142);
    ctx.fillText(`Z: ${zHeightMm.toFixed(2)}mm`, 268, 142);
    ctx.fillText(`LAYER: ${layerIdx}/${totalLayers}`, 24, 184);

    ctx.fillStyle = statusLabel.includes('UV') ? '#A78BFA' : '#34D399';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(`STATE: ${statusLabel.slice(0, 26)}`, 24, 228);

    texture.needsUpdate = true;
  };

  draw(2.4, 26, 26, 27, 45, 0, 0, 'READY');
  return {
    texture,
    update: draw,
    dispose: () => texture.dispose(),
  };
}

function createSlaMaskController(): SlaMaskController {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  let lastKey = '';

  const renderLayerMask = (
    timeline: GcodeTimeline | null,
    layerIdx: number,
    uvLit: boolean,
  ): void => {
    const key = `${timeline ? timeline.segments.length : 0}|${layerIdx}|${uvLit ? 1 : 0}`;
    if (key === lastKey || !ctx) return;
    lastKey = key;

    // Dark opaque LCD mask background when shuttered; glowing violet-tinted LCD backlight when UV flashes
    ctx.fillStyle = uvLit ? '#140E2E' : '#07090F';
    ctx.fillRect(0, 0, size, size);

    // Subtle LCD sub-pixel grid & active exposure border
    ctx.strokeStyle = uvLit ? 'rgba(167, 139, 250, 0.78)' : 'rgba(100, 116, 139, 0.32)';
    ctx.lineWidth = uvLit ? 4 : 2;
    ctx.strokeRect(4, 4, size - 8, size - 8);

    if (uvLit) {
      const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 24, size * 0.5, size * 0.5, size * 0.6);
      grad.addColorStop(0, 'rgba(139, 92, 246, 0.32)');
      grad.addColorStop(1, 'rgba(139, 92, 246, 0.04)');
      ctx.fillStyle = grad;
      ctx.fillRect(6, 6, size - 12, size - 12);
    }

    if (timeline && layerIdx >= 0 && layerIdx < timeline.layerStartSegment.length && uvLit) {
      const start = timeline.layerStartSegment[layerIdx] ?? 0;
      const end = timeline.layerEndSegment[layerIdx] ?? start;
      const scale = size / 220;

      ctx.strokeStyle = '#DDD6FE';
      ctx.shadowColor = '#A78BFA';
      ctx.shadowBlur = 12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = start; i <= end; i++) {
        const seg = timeline.segments[i];
        if (!seg || seg.featureType === FeatureTypeCode.TRAVEL) continue;
        ctx.moveTo(seg.x0 * scale, seg.y0 * scale);
        ctx.lineTo(seg.x1 * scale, seg.y1 * scale);
      }
      ctx.lineWidth = Math.max(2.6, 0.7 * scale);
      ctx.stroke();

      // Core bright 405nm UV center trace
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = Math.max(1.5, 0.34 * scale);
      ctx.stroke();
    } else if (uvLit) {
      // UV screen test / calibration flash ring when no timeline is active
      ctx.strokeStyle = '#C4B5FD';
      ctx.lineWidth = 6;
      ctx.strokeRect(96, 96, size - 192, size - 192);
    }

    texture.needsUpdate = true;
  };

  renderLayerMask(null, -1, false);
  return {
    texture,
    renderLayerMask,
    dispose: () => texture.dispose(),
  };
}

export function buildSlaPrinterRig(): SlaRigNodes {
  const root = new THREE.Group();
  root.name = 'SLAPrinterRoot';

  const darkAnodizedMat = new THREE.MeshStandardMaterial({
    color: 0x1c1f26,
    metalness: 0.52,
    roughness: 0.42,
  });
  const brushedAluMat = new THREE.MeshStandardMaterial({
    color: 0xc2c8d2,
    metalness: 0.72,
    roughness: 0.3,
  });
  const machinedSteelMat = new THREE.MeshStandardMaterial({
    color: 0xdee3eb,
    metalness: 0.88,
    roughness: 0.16,
  });
  const fepFilmMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.22,
    roughness: 0.12,
    metalness: 0.05,
    depthWrite: false,
  });
  const liquidResinMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.26,
    roughness: 0.14,
    metalness: 0.08,
    depthWrite: false,
  });
  const uvGlowMat = new THREE.MeshBasicMaterial({
    color: 0x8b5cf6,
    transparent: true,
    opacity: 0.14,
  });
  const uvBeamRaysMat = new THREE.MeshBasicMaterial({
    color: 0xa78bfa,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const clearLowerHousingMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.22,
    roughness: 0.12,
    metalness: 0.08,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const chassisEdgeMat = new THREE.LineBasicMaterial({
    color: 0x334155,
    transparent: true,
    opacity: 0.55,
  });

  // 1. Transparent Industrial Optical Base Chassis (x: -148..+148, z: -150..+145, y: -110..0)
  const baseChassis = new THREE.Group();
  baseChassis.name = 'SlaBaseChassis';

  const bottomPlate = new THREE.Mesh(new THREE.BoxGeometry(296, 10, 290), darkAnodizedMat);
  bottomPlate.position.set(0, -105, -2);
  bottomPlate.renderOrder = 0;

  const addTransparentPanel = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const panel = new THREE.Mesh(geo, clearLowerHousingMat);
    panel.position.set(x, y, z);
    panel.renderOrder = 4;
    panel.raycast = () => {};
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), chassisEdgeMat);
    edges.position.set(x, y, z);
    edges.renderOrder = 4;
    edges.raycast = () => {};
    baseChassis.add(panel, edges);
  };

  addTransparentPanel(296, 98, 6, 0, -50, 140);
  addTransparentPanel(296, 98, 6, 0, -50, -144);
  addTransparentPanel(6, 98, 278, -145, -50, -2);
  addTransparentPanel(6, 98, 278, 145, -50, -2);

  // Corner structural frame posts
  for (const [cx, cz] of [
    [-144, -142],
    [144, -142],
    [-144, 138],
    [144, 138],
  ] as const) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(10, 102, 10), darkAnodizedMat);
    post.position.set(cx, -50, cz);
    post.renderOrder = 1;
    baseChassis.add(post);
  }

  const deckFrameTopFront = new THREE.Mesh(new THREE.BoxGeometry(296, 3, 24), brushedAluMat);
  deckFrameTopFront.position.set(0, -1.5, 131);
  const deckFrameTopBack = new THREE.Mesh(new THREE.BoxGeometry(296, 3, 36), brushedAluMat);
  deckFrameTopBack.position.set(0, -1.5, -130);
  const deckFrameTopLeft = new THREE.Mesh(new THREE.BoxGeometry(34, 3, 240), brushedAluMat);
  deckFrameTopLeft.position.set(-131, -1.5, 1);
  const deckFrameTopRight = new THREE.Mesh(new THREE.BoxGeometry(34, 3, 240), brushedAluMat);
  deckFrameTopRight.position.set(131, -1.5, 1);

  for (const [fx, fz] of [
    [-128, -124],
    [128, -124],
    [-128, 124],
    [128, 124],
  ] as const) {
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(11, 13, 8, 16), darkAnodizedMat);
    foot.position.set(fx, -114, fz);
    baseChassis.add(foot);
  }

  baseChassis.add(
    bottomPlate,
    deckFrameTopFront,
    deckFrameTopBack,
    deckFrameTopLeft,
    deckFrameTopRight,
  );
  tagPartHierarchy(baseChassis, {
    id: 'sla-base-chassis',
    printerType: 'sla',
    title: 'Transparent MSLA Optical Chassis',
    uses: 'Exposes the 405 nm UV LED matrix, collimated optical rays, and Z-axis drive coupler.',
    printImpact: 'Rigid level optical deck guarantees distortion-free X-Y exposure across the vat.',
  });
  root.add(baseChassis);

  // 2. Visible Internal Mechanics: 405nm UV LED Matrix Board, Collimated Rays & Z Drive Coupler
  const uvLedArrayGroup = new THREE.Group();
  uvLedArrayGroup.name = 'SlaUvLedArray';
  const pcbBoard = new THREE.Mesh(new THREE.BoxGeometry(196, 4, 196), darkAnodizedMat);
  pcbBoard.position.set(0, -76, 0);
  pcbBoard.renderOrder = 0;
  const ledHeatsink = new THREE.Mesh(new THREE.BoxGeometry(188, 12, 188), brushedAluMat);
  ledHeatsink.position.set(0, -84, 0);
  ledHeatsink.renderOrder = 0;
  uvLedArrayGroup.add(pcbBoard, ledHeatsink);

  const ledLensGeo = new THREE.CylinderGeometry(9, 12, 6, 12);
  for (let gx = -68; gx <= 68; gx += 34) {
    for (let gz = -68; gz <= 68; gz += 34) {
      const diode = new THREE.Mesh(ledLensGeo, uvGlowMat);
      diode.position.set(gx, -71, gz);
      diode.renderOrder = 1;
      uvLedArrayGroup.add(diode);
    }
  }

  // Tapered collimated UV optical cone + vertical light ray columns projecting up to LCD & FEP
  const uvBeamCone = new THREE.Mesh(
    new THREE.CylinderGeometry(108, 92, 68, 4, 1, true),
    uvBeamRaysMat,
  );
  uvBeamCone.rotation.y = Math.PI / 4;
  uvBeamCone.position.set(0, -35, 0);
  uvBeamCone.renderOrder = 2;
  uvLedArrayGroup.add(uvBeamCone);

  const rayColGeo = new THREE.CylinderGeometry(4.5, 6.5, 68, 10);
  for (const [rx, rz] of [
    [-46, -46],
    [0, -46],
    [46, -46],
    [-46, 0],
    [0, 0],
    [46, 0],
    [-46, 46],
    [0, 46],
    [46, 46],
  ] as const) {
    const ray = new THREE.Mesh(rayColGeo, uvBeamRaysMat);
    ray.position.set(rx, -35, rz);
    ray.renderOrder = 2;
    uvLedArrayGroup.add(ray);
  }
  tagPartHierarchy(uvLedArrayGroup, {
    id: 'sla-uv-led-array',
    printerType: 'sla',
    title: '405 nm Collimated UV LED Matrix',
    uses: 'Projects uniform vertical 405 nm ultraviolet light upward through the masking LCD.',
    printImpact: 'Exposure duration (s) & UV uniformity determine crosslink cure depth & corner crispness.',
  });
  root.add(uvLedArrayGroup);

  // Visible Z-Axis Stepper Motor & Rotating Drive Coupler inside transparent rear base
  const zStepperGroup = new THREE.Group();
  zStepperGroup.name = 'SlaZStepperMotor';
  const stepperBody = new THREE.Mesh(new THREE.BoxGeometry(42, 34, 42), darkAnodizedMat);
  stepperBody.position.set(0, -83, -122);
  stepperBody.renderOrder = 0;
  const zDriveCoupler = new THREE.Group();
  zDriveCoupler.position.set(0, -56, -122);
  const couplerHub = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, 22, 18), brushedAluMat);
  couplerHub.renderOrder = 1;
  const couplerBand = new THREE.Mesh(new THREE.BoxGeometry(22, 6, 4), darkAnodizedMat);
  couplerBand.renderOrder = 1;
  const lowerShaft = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 64, 14), machinedSteelMat);
  lowerShaft.position.set(0, 34, 0);
  lowerShaft.renderOrder = 1;
  zDriveCoupler.add(couplerHub, couplerBand, lowerShaft);
  zStepperGroup.add(stepperBody, zDriveCoupler);
  tagPartHierarchy(zStepperGroup, {
    id: 'sla-z-stepper-coupler',
    printerType: 'sla',
    title: 'Z-Axis Stepper Motor & Drive Coupler',
    uses: 'Rotates the ballscrew inside the optical base to plunge & peel the build plate accurately.',
    printImpact: 'Zero-backlash coupling ensures repeatable micron-scale layer thickness.',
  });
  root.add(zStepperGroup);

  const maskController = createSlaMaskController();
  const maskingScreenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(220, 220),
    new THREE.MeshBasicMaterial({
      map: maskController.texture,
    }),
  );
  maskingScreenMesh.name = 'SlaMaskingScreen';
  maskingScreenMesh.rotation.x = -Math.PI / 2;
  maskingScreenMesh.position.set(0, 0.25, 0);
  maskingScreenMesh.renderOrder = 2;
  tagPartHierarchy(maskingScreenMesh, {
    id: 'sla-masking-lcd',
    printerType: 'sla',
    title: 'Monochrome Masking LCD Display',
    uses: 'Acts as a dynamic optical shutter opening transparent slice pixels for each UV flash.',
    printImpact: 'Defines exact 2D layer silhouettes with sharp micron-scale pixel edges.',
  });
  root.add(maskingScreenMesh);

  // 3. Machined Resin Vat with FEP Film & Translucent Liquid Photopolymer Resin
  const resinVatGroup = new THREE.Group();
  resinVatGroup.name = 'SlaResinVat';
  const vatFront = new THREE.Mesh(new THREE.BoxGeometry(252, 34, 14), darkAnodizedMat);
  vatFront.position.set(0, 17, 119);
  const vatBack = new THREE.Mesh(new THREE.BoxGeometry(252, 34, 14), darkAnodizedMat);
  vatBack.position.set(0, 17, -119);
  const vatLeft = new THREE.Mesh(new THREE.BoxGeometry(14, 34, 224), darkAnodizedMat);
  vatLeft.position.set(-119, 17, 0);
  const vatRight = new THREE.Mesh(new THREE.BoxGeometry(14, 34, 224), darkAnodizedMat);
  vatRight.position.set(119, 17, 0);

  const fepFilmMesh = new THREE.Mesh(new THREE.PlaneGeometry(222, 222), fepFilmMat);
  fepFilmMesh.rotation.x = -Math.PI / 2;
  fepFilmMesh.position.set(0, 0.55, 0);
  fepFilmMesh.renderOrder = 3;

  const liquidResinMesh = new THREE.Mesh(new THREE.BoxGeometry(222, 24, 222), liquidResinMat);
  liquidResinMesh.position.set(0, 12.6, 0);
  liquidResinMesh.renderOrder = 3;

  resinVatGroup.add(vatFront, vatBack, vatLeft, vatRight, fepFilmMesh, liquidResinMesh);
  tagPartHierarchy(resinVatGroup, {
    id: 'sla-resin-vat',
    printerType: 'sla',
    title: 'Machined Resin Vat & FEP Release Film',
    uses: 'Holds liquid photopolymer resin atop a low-stick tensioned fluoropolymer FEP window.',
    printImpact: 'FEP peel tension & resin temperature govern suction release forces during Z lift.',
  });
  root.add(resinVatGroup);

  // 4. Rigid Vertical Z Linear Rail & Ballscrew Column
  const zColumn = new THREE.Group();
  zColumn.name = 'SlaZColumn';
  const zMast = new THREE.Mesh(new THREE.BoxGeometry(58, 286, 26), darkAnodizedMat);
  zMast.position.set(0, 143, -138);
  zMast.castShadow = true;

  for (const rx of [-19, 19] as const) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 274, 14), machinedSteelMat);
    rail.position.set(rx, 143, -123);
    zColumn.add(rail);
  }
  const zLeadscrew = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 272, 16), brushedAluMat);
  zLeadscrew.position.set(0, 143, -122);
  const topCap = new THREE.Mesh(new THREE.BoxGeometry(64, 12, 34), brushedAluMat);
  topCap.position.set(0, 290, -134);
  zColumn.add(zMast, zLeadscrew, topCap);
  tagPartHierarchy(zColumn, {
    id: 'sla-z-column',
    printerType: 'sla',
    title: 'Dual-Rail Z Linear Guide & Ballscrew',
    uses: 'Positions the suspended build plate with sub-10 µm repeatability in the resin vat.',
    printImpact: 'Eliminates Z-wobble banding when performing repeated peel lift & plunge cycles.',
  });
  root.add(zColumn);

  // 5. Inverted Cantilever Build Arm & Metallic Z-Axis Build Plate
  const buildArmGroup = new THREE.Group();
  buildArmGroup.name = 'SlaBuildArm';
  buildArmGroup.position.set(0, 45, 0);

  const zCarriageBlock = new THREE.Mesh(new THREE.BoxGeometry(52, 34, 24), brushedAluMat);
  zCarriageBlock.position.set(0, 32, -122);
  const cantileverBoom = new THREE.Mesh(new THREE.BoxGeometry(36, 18, 128), darkAnodizedMat);
  cantileverBoom.position.set(0, 34, -58);
  const gimbalNeck = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 26, 20), brushedAluMat);
  gimbalNeck.position.set(0, 16, 0);
  const buildPlateMesh = new THREE.Mesh(new THREE.BoxGeometry(212, 7, 212), brushedAluMat);
  buildPlateMesh.position.set(0, 3.5, 0);
  buildPlateMesh.castShadow = true;

  // Exact underside of the inverted build plate (local y = 0) where inverted layers attach
  const buildPlateUndersideAnchor = new THREE.Object3D();
  buildPlateUndersideAnchor.name = 'SlaBuildPlateUnderside';
  buildPlateUndersideAnchor.position.set(0, 0, 0);

  buildArmGroup.add(
    zCarriageBlock,
    cantileverBoom,
    gimbalNeck,
    buildPlateMesh,
    buildPlateUndersideAnchor,
  );
  tagPartHierarchy(buildArmGroup, {
    id: 'sla-build-plate',
    printerType: 'sla',
    title: 'Inverted Metallic Z Build Plate & Lift Arm',
    uses: 'Submerges upside down into resin and lifts upward cleanly layer by layer for peel release.',
    printImpact: 'Bottom exposure binds Layer 0 firmly to brushed metal so heavy prints never detach.',
  });
  root.add(buildArmGroup);

  // 6. Toggleable Translucent UV Cover Hood (pivots open/closed cleanly about rear top edge)
  const uvHoodGroup = new THREE.Group();
  uvHoodGroup.name = 'SlaUvHood';
  uvHoodGroup.position.set(0, 0, -148);
  uvHoodGroup.renderOrder = 5;
  const hoodMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    transparent: true,
    opacity: 0.10,
    roughness: 0.12,
    metalness: 0.04,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const hoodLeft = new THREE.Mesh(new THREE.BoxGeometry(3, 294, 294), hoodMat);
  hoodLeft.position.set(-146, 147, 148);
  hoodLeft.raycast = () => {};
  const hoodRight = new THREE.Mesh(new THREE.BoxGeometry(3, 294, 294), hoodMat);
  hoodRight.position.set(146, 147, 148);
  hoodRight.raycast = () => {};
  const hoodFront = new THREE.Mesh(new THREE.BoxGeometry(290, 294, 3), hoodMat);
  hoodFront.position.set(0, 147, 294);
  hoodFront.raycast = () => {};
  const hoodTop = new THREE.Mesh(new THREE.BoxGeometry(294, 3, 296), hoodMat);
  hoodTop.position.set(0, 294, 148);
  uvHoodGroup.add(hoodLeft, hoodRight, hoodFront, hoodTop);
  tagPartHierarchy(uvHoodGroup, {
    id: 'sla-uv-hood',
    printerType: 'sla',
    title: '405 nm UV-Blocking Amber Enclosure Hood',
    uses: 'Shields photopolymer resin from stray ambient UV and retains exothermic vat warmth.',
    printImpact: 'Can be opened for inspection or kept closed to stabilize cure rate & resin viscosity.',
  });
  root.add(uvHoodGroup);

  // 7. Front Status LCD Console
  const lcdController = createSlaStatusLcdController();
  const lcdFrame = new THREE.Mesh(new THREE.BoxGeometry(108, 52, 10), darkAnodizedMat);
  lcdFrame.position.set(0, -52, 144);
  lcdFrame.rotation.x = -0.22;
  const lcdScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(96, 42),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: lcdController.texture,
      roughness: 0.22,
      metalness: 0.05,
    }),
  );
  lcdScreen.position.set(0, -51, 149.2);
  lcdScreen.rotation.x = -0.22;
  tagPartHierarchy(lcdFrame, {
    id: 'sla-lcd-console',
    printerType: 'sla',
    title: 'SLA Touch Telemetry & Exposure Display',
    uses: 'Monitors 405 nm UV layer countdown, bottom cure time, vat temperature, and peel height.',
    printImpact: 'Tracks exposure repeatability & suction release cycle timing across layers.',
  });
  root.add(lcdFrame, lcdScreen);

  return {
    root,
    baseChassis,
    chassisEdgeMat,
    zColumn,
    zLeadscrew,
    zDriveCoupler,
    buildArmGroup,
    buildPlateMesh,
    buildPlateUndersideAnchor,
    resinVatGroup,
    liquidResinMesh,
    maskingScreenMesh,
    uvLedArrayGroup,
    uvLedGlowMat: uvGlowMat,
    uvBeamRaysMat,
    uvHoodGroup,
    lcdController,
    maskController,
    dispose: () => {
      lcdController.dispose();
      maskController.dispose();
      disposeObject3DTree(root);
    },
  };
}

export function updateSlaRigKinematics(
  nodes: SlaRigNodes,
  params: {
    plateBottomYMm: number;
    uvActive: boolean;
    uvHoodClosed: boolean;
    timeline: GcodeTimeline | null;
    maskLayerIdx: number;
    exposureS: number;
    bottomExposureS: number;
    vatTempActualC: number;
    vatTempTargetC: number;
    currentLayer: number;
    totalLayers: number;
    statusLabel: string;
  },
): void {
  const clampedZ = THREE.MathUtils.clamp(params.plateBottomYMm, 0.5, 228);
  nodes.buildArmGroup.position.set(0, clampedZ, 0);
  const screwRot = (clampedZ / 4) * Math.PI * 2;
  nodes.zLeadscrew.rotation.y = screwRot;
  nodes.zDriveCoupler.rotation.y = screwRot;

  nodes.uvHoodGroup.rotation.x = params.uvHoodClosed ? 0 : -0.68;
  const flashWave = 0.5 + 0.5 * Math.sin(performance.now() * 0.028);
  nodes.uvLedGlowMat.opacity = params.uvActive ? 0.42 + 0.58 * flashWave : 0.14;
  nodes.uvBeamRaysMat.opacity = params.uvActive ? 0.18 + 0.44 * flashWave : 0.0;

  nodes.maskController.renderLayerMask(params.timeline, params.maskLayerIdx, params.uvActive);

  nodes.lcdController.update(
    params.exposureS,
    params.bottomExposureS,
    params.vatTempActualC,
    params.vatTempTargetC,
    clampedZ,
    params.currentLayer,
    params.totalLayers,
    params.statusLabel,
  );
}
