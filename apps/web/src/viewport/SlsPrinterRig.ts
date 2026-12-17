import * as THREE from 'three';
import { ProcessStageCode, type SlsMaterialId } from '@lab/protocol';
import { disposeObject3DTree, tagPartHierarchy } from './PrinterRig';

const RECOAT_DUST_COUNT = 200;
const RECOAT_GRAVITY_MM_S2 = -9.81 * 28;

const SLS_POWDER_HEX: Record<SlsMaterialId, number> = {
  PA12: 0xf1f3f5,
  AlSi10Mg: 0xcbd5e1,
  Ti6Al4V: 0x94a3b8,
};

export interface RecoaterDustController {
  points: THREE.Points;
  setMaterialColor: (mat: SlsMaterialId) => void;
  step: (
    dtSec: number,
    recoaterXMm: number,
    isActivelyRecoating: boolean,
    isPaused: boolean,
  ) => void;
  reset: () => void;
  dispose: () => void;
}

export interface SlsLcdController {
  texture: THREE.CanvasTexture;
  update: (
    chamberActualC: number,
    chamberTargetC: number,
    bedPreheatActualC: number,
    bedPreheatTargetC: number,
    laserPowerW: number,
    scanSpeedMmS: number,
    pistonZMm: number,
    statusLabel: string,
  ) => void;
  dispose: () => void;
}

export interface SlsRigNodes {
  root: THREE.Group;
  chamberFrame: THREE.Group;
  buildPistonGroup: THREE.Group;
  pistonBedTopAnchor: THREE.Object3D;
  powderSurfaceMesh: THREE.Mesh;
  recoaterCarriage: THREE.Group;
  recoaterRollerPivot: THREE.Group;
  powderWaveMesh: THREE.Mesh;
  opticalPlatform: THREE.Group;
  galvoYGimbal: THREE.Group;
  galvoXMirror: THREE.Group;
  laserBeamMesh: THREE.Mesh;
  laserBeamMat: THREE.MeshBasicMaterial;
  sinterSpotMesh: THREE.Mesh;
  sinterSpotMat: THREE.MeshBasicMaterial;
  dustController: RecoaterDustController;
  lcdController: SlsLcdController;
  dispose: () => void;
}

function createSlsBedGridTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#E6E8EC';
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(17, 17, 19, 0.14)';
    ctx.lineWidth = 1;
    const step = size / 22;
    for (let i = 0; i <= 22; i++) {
      const p = i * step;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(17, 17, 19, 0.34)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, size - 4, size - 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createSlsLcdController(): SlsLcdController {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;

  let lastDraw = '';
  const draw = (
    chamberActualC: number,
    chamberTargetC: number,
    bedPreheatActualC: number,
    bedPreheatTargetC: number,
    laserPowerW: number,
    scanSpeedMmS: number,
    pistonZMm: number,
    statusLabel: string,
  ): void => {
    const key = `${Math.round(chamberActualC)}/${Math.round(chamberTargetC)}|${Math.round(bedPreheatActualC)}/${Math.round(bedPreheatTargetC)}|${laserPowerW}|${scanSpeedMmS}|${pistonZMm.toFixed(2)}|${statusLabel}`;
    if (key === lastDraw || !ctx) return;
    lastDraw = key;

    ctx.fillStyle = '#0F131A';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, 500, 244);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('SLS POWDER SINTER SYSTEM', 24, 38);

    ctx.fillStyle = statusLabel.includes('SINTER') ? '#F59E0B' : '#38BDF8';
    ctx.fillRect(24, 52, 464, 3);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = 'bold 24px monospace';
    ctx.fillText(`CHM: ${Math.round(chamberActualC)}/${Math.round(chamberTargetC)}C`, 24, 96);
    ctx.fillText(`BED: ${Math.round(bedPreheatActualC)}/${Math.round(bedPreheatTargetC)}C`, 268, 96);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '20px monospace';
    ctx.fillText(`LASER: ${laserPowerW}W`, 24, 144);
    ctx.fillText(`SCAN: ${scanSpeedMmS} mm/s`, 268, 144);
    ctx.fillText(`PISTON Z: -${pistonZMm.toFixed(2)}mm`, 24, 184);

    ctx.fillStyle = '#34D399';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(`STATE: ${statusLabel.slice(0, 28)}`, 24, 228);

    texture.needsUpdate = true;
  };

  draw(24, 176, 24, 172, 32, 3500, 0, 'READY');
  return {
    texture,
    update: draw,
    dispose: () => texture.dispose(),
  };
}

function createRecoaterDustController(): RecoaterDustController {
  const positions = new Float32Array(RECOAT_DUST_COUNT * 3);
  const velocities = new Float32Array(RECOAT_DUST_COUNT * 3);
  const ages = new Float32Array(RECOAT_DUST_COUNT);
  const lifetimes = new Float32Array(RECOAT_DUST_COUNT);

  for (let i = 0; i < RECOAT_DUST_COUNT; i++) {
    positions[i * 3 + 1] = -999;
    ages[i] = 99;
    lifetimes[i] = 0.5;
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);

  const mat = new THREE.PointsMaterial({
    color: SLS_POWDER_HEX.PA12,
    size: 2.3,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'SlsRecoaterDustParticles';
  points.frustumCulled = false;
  points.renderOrder = 3;

  let seed = 0x517cc1b7;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  let spawnCursor = 0;
  let prevRecX = -155;
  let activeCount = 0;

  const reset = () => {
    activeCount = 0;
    for (let i = 0; i < RECOAT_DUST_COUNT; i++) {
      positions[i * 3 + 1] = -999;
      ages[i] = 99;
    }
    posAttr.needsUpdate = true;
    points.visible = false;
  };

  const step = (
    dtSec: number,
    recoaterXMm: number,
    isActivelyRecoating: boolean,
    isPaused: boolean,
  ) => {
    if (isPaused) return;
    const safeDt = Math.max(0.001, Math.min(0.05, dtSec));
    const dxRoller = recoaterXMm - prevRecX;
    prevRecX = recoaterXMm;

    const movingInsideBed =
      isActivelyRecoating &&
      Math.abs(dxRoller) > 0.01 &&
      recoaterXMm >= -114 &&
      recoaterXMm <= 114;

    if (movingInsideBed) {
      const dirSign = dxRoller >= 0 ? 1 : -1;
      const emitCount = 6;
      for (let e = 0; e < emitCount; e++) {
        const idx = spawnCursor;
        spawnCursor = (spawnCursor + 1) % RECOAT_DUST_COUNT;
        const idx3 = idx * 3;
        const edgeX = THREE.MathUtils.clamp(recoaterXMm + dirSign * 7.4 + (rand() - 0.5) * 3.0, -108, 108);
        positions[idx3] = edgeX;
        positions[idx3 + 1] = 0.6 + rand() * 2.2;
        positions[idx3 + 2] = (rand() - 0.5) * 204;

        velocities[idx3] = dirSign * (14 + rand() * 24);
        velocities[idx3 + 1] = 16 + rand() * 28;
        velocities[idx3 + 2] = (rand() - 0.5) * 14;
        ages[idx] = 0;
        lifetimes[idx] = 0.38 + rand() * 0.36;
      }
      activeCount = RECOAT_DUST_COUNT;
    }

    if (activeCount === 0) return;

    let anyAlive = false;
    for (let i = 0; i < RECOAT_DUST_COUNT; i++) {
      const age = ages[i]!;
      const life = lifetimes[i]!;
      if (age >= life) {
        positions[i * 3 + 1] = -999;
        continue;
      }
      anyAlive = true;
      ages[i] = age + safeDt;
      const idx3 = i * 3;
      velocities[idx3 + 1] = velocities[idx3 + 1]! + RECOAT_GRAVITY_MM_S2 * safeDt;
      const nx = THREE.MathUtils.clamp(positions[idx3]! + velocities[idx3]! * safeDt, -108, 108);
      let ny = positions[idx3 + 1]! + velocities[idx3 + 1]! * safeDt;
      const nz = THREE.MathUtils.clamp(positions[idx3 + 2]! + velocities[idx3 + 2]! * safeDt, -106, 106);
      if (ny <= 0.3) {
        ny = 0.3;
        ages[i] = life;
      }
      positions[idx3] = nx;
      positions[idx3 + 1] = ny;
      positions[idx3 + 2] = nz;
    }

    points.visible = anyAlive;
    if (!anyAlive) {
      activeCount = 0;
    }
    posAttr.needsUpdate = true;
  };

  points.visible = false;
  return {
    points,
    setMaterialColor: (materialId: SlsMaterialId) => {
      mat.color.setHex(SLS_POWDER_HEX[materialId] ?? SLS_POWDER_HEX.PA12);
    },
    step,
    reset,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

export function buildSlsPrinterRig(): SlsRigNodes {
  const root = new THREE.Group();
  root.name = 'SLSPrinterRoot';

  const outerChassisMat = new THREE.MeshStandardMaterial({
    color: 0x262930,
    metalness: 0.42,
    roughness: 0.54,
  });
  const brushedAluMat = new THREE.MeshStandardMaterial({
    color: 0xbac0ca,
    metalness: 0.68,
    roughness: 0.34,
  });
  const darkAnodizedMat = new THREE.MeshStandardMaterial({
    color: 0x16181e,
    metalness: 0.55,
    roughness: 0.45,
  });
  const chromeSteelMat = new THREE.MeshStandardMaterial({
    color: 0xdbe0e8,
    metalness: 0.88,
    roughness: 0.16,
  });
  const powderAlabasterMat = new THREE.MeshStandardMaterial({
    color: 0xeaecef,
    metalness: 0.02,
    roughness: 0.92,
  });
  const ceramicRollerMat = new THREE.MeshStandardMaterial({
    color: 0xd4d8e0,
    metalness: 0.25,
    roughness: 0.32,
  });

  // 1. Powder-Bed Chamber Chassis (enclosing x:-215..+215, z:-138..+138, y:-144..0 with recessed pit -111..+111)
  const chamberFrame = new THREE.Group();
  chamberFrame.name = 'SlsPowderChamber';

  // Bottom machine floor & leveling feet
  const machineFloor = new THREE.Mesh(new THREE.BoxGeometry(430, 8, 276), darkAnodizedMat);
  machineFloor.position.set(0, -142, 0);
  machineFloor.receiveShadow = true;
  chamberFrame.add(machineFloor);

  for (const [fx, fz] of [
    [-195, -120],
    [195, -120],
    [-195, 120],
    [195, 120],
  ] as const) {
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(12, 14, 10, 16), darkAnodizedMat);
    foot.position.set(fx, -151, fz);
    chamberFrame.add(foot);
  }

  const chamberEdgeMat = new THREE.LineBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.28,
  });
  const addSlsEdges = (mesh: THREE.Mesh): void => {
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 22), chamberEdgeMat);
    edges.raycast = () => {};
    mesh.add(edges);
  };

  // Front & back cabinet skirts around center pit (height 140mm -> y = -140..0)
  const frontWall = new THREE.Mesh(new THREE.BoxGeometry(430, 140, 27), outerChassisMat);
  frontWall.position.set(0, -70, 124.5);
  addSlsEdges(frontWall);
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(430, 140, 27), outerChassisMat);
  backWall.position.set(0, -70, -124.5);
  addSlsEdges(backWall);

  // Left/right solid walls separating pit from outer edge
  const leftEndCap = new THREE.Mesh(new THREE.BoxGeometry(16, 140, 222), outerChassisMat);
  leftEndCap.position.set(-207, -70, 0);
  addSlsEdges(leftEndCap);
  const rightEndCap = new THREE.Mesh(new THREE.BoxGeometry(16, 140, 222), outerChassisMat);
  rightEndCap.position.set(207, -70, 0);
  addSlsEdges(rightEndCap);

  // Pit inner dividers (separating feed hopper on left and overflow bin on right from center pit)
  const leftPitWall = new THREE.Mesh(new THREE.BoxGeometry(14, 140, 222), darkAnodizedMat);
  leftPitWall.position.set(-118, -70, 0);
  const rightPitWall = new THREE.Mesh(new THREE.BoxGeometry(14, 140, 222), darkAnodizedMat);
  rightPitWall.position.set(118, -70, 0);

  // Deck trim strips flush at y = 0 around pit
  const topTrimFront = new THREE.Mesh(new THREE.BoxGeometry(224, 2, 14), brushedAluMat);
  topTrimFront.position.set(0, -1, 118);
  const topTrimBack = new THREE.Mesh(new THREE.BoxGeometry(224, 2, 14), brushedAluMat);
  topTrimBack.position.set(0, -1, -118);

  chamberFrame.add(
    frontWall,
    backWall,
    leftEndCap,
    rightEndCap,
    leftPitWall,
    rightPitWall,
    topTrimFront,
    topTrimBack,
  );
  tagPartHierarchy(chamberFrame, {
    id: 'sls-powder-chamber',
    printerType: 'sls',
    title: 'Thermally Controlled Powder Chamber',
    uses: 'Pre-heats nitrogen-purged chamber just below polymer melt temp to reduce thermal stress.',
    printImpact: 'Uniform bed pre-heat eliminates SLS layer curl and warpage without support pillars.',
  });

  // 2. Side Feed Hopper (Left) & Overflow Powder Bin (Right)
  const feedHopper = new THREE.Group();
  feedHopper.name = 'SlsFeedHopper';
  const feedPowderBlock = new THREE.Mesh(new THREE.BoxGeometry(72, 112, 212), powderAlabasterMat);
  feedPowderBlock.position.set(-162, -57, 0);
  const feedRim = new THREE.Mesh(new THREE.BoxGeometry(76, 4, 218), brushedAluMat);
  feedRim.position.set(-162, -2, 0);
  feedHopper.add(feedPowderBlock, feedRim);
  tagPartHierarchy(feedHopper, {
    id: 'sls-feed-hopper',
    printerType: 'sls',
    title: 'Powder Feed Supply Hopper',
    uses: 'Raises fresh unsintered nylon/metal powder upward before every recoater sweep.',
    printImpact: 'Ensures consistent powder packing density across each thin 0.08–0.15 mm layer.',
  });

  const overflowBin = new THREE.Group();
  overflowBin.name = 'SlsOverflowBin';
  const overflowFill = new THREE.Mesh(new THREE.BoxGeometry(72, 84, 212), powderAlabasterMat);
  overflowFill.position.set(162, -92, 0);
  const overflowRim = new THREE.Mesh(new THREE.BoxGeometry(76, 4, 218), brushedAluMat);
  overflowRim.position.set(162, -4, 0);
  overflowBin.add(overflowFill, overflowRim);
  tagPartHierarchy(overflowBin, {
    id: 'sls-overflow-bin',
    printerType: 'sls',
    title: 'Excess Powder Overflow Bin',
    uses: 'Captures surplus swept powder at the end of every recoater roller pass for recycling.',
    printImpact: 'Prevents uneven powder ridges on the build plane so laser focus stays uniform.',
  });

  chamberFrame.add(feedHopper, overflowBin);

  // 3. Recessed Center Z-Axis Build Piston (moves strictly along Z/Three-Y inside pit without clipping)
  const buildPistonGroup = new THREE.Group();
  buildPistonGroup.name = 'SlsBuildPiston';
  const pistonPlate = new THREE.Mesh(new THREE.BoxGeometry(218, 8, 218), brushedAluMat);
  pistonPlate.position.set(0, -4, 0);
  pistonPlate.receiveShadow = true;

  const pistonRod = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 110, 18), chromeSteelMat);
  pistonRod.position.set(0, -63, 0);
  const pistonSealRing = new THREE.Mesh(new THREE.BoxGeometry(220, 2, 220), darkAnodizedMat);
  pistonSealRing.position.set(0, -9, 0);

  const pistonBedTopAnchor = new THREE.Object3D();
  pistonBedTopAnchor.name = 'SlsPistonBedTopAnchor';
  pistonBedTopAnchor.position.set(0, 0, 0);

  buildPistonGroup.add(pistonPlate, pistonRod, pistonSealRing, pistonBedTopAnchor);
  tagPartHierarchy(buildPistonGroup, {
    id: 'sls-build-piston',
    printerType: 'sls',
    title: 'Precision Z-Axis Build Piston',
    uses: 'Drops strictly vertically by 1x layerHeight before each fresh powder layer is swept.',
    printImpact: 'Accurate piston Z-indexing maintains exact dimensional height across hundreds of layers.',
  });

  // Translucent active powder-bed grid plane fixed at Y = 0 laser focal plane
  const powderSurfaceMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(218, 218),
    new THREE.MeshStandardMaterial({
      map: createSlsBedGridTexture(),
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      roughness: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    }),
  );
  powderSurfaceMesh.name = 'SlsPowderFocalPlane';
  powderSurfaceMesh.rotation.x = -Math.PI / 2;
  powderSurfaceMesh.position.set(0, 0.05, 0);

  root.add(chamberFrame, buildPistonGroup, powderSurfaceMesh);

  // 4. Twin Recoater Tracks & Motorized Cylindrical Recoater Roller (moves strictly along X at Y = 8.2)
  const trackGeo = new THREE.BoxGeometry(360, 5, 6);
  const frontTrack = new THREE.Mesh(trackGeo, chromeSteelMat);
  frontTrack.position.set(0, 2.5, 118);
  const backTrack = new THREE.Mesh(trackGeo, chromeSteelMat);
  backTrack.position.set(0, 2.5, -118);
  root.add(frontTrack, backTrack);

  const recoaterCarriage = new THREE.Group();
  recoaterCarriage.name = 'SlsRecoaterRoller';
  recoaterCarriage.position.set(-155, 8.2, 0);

  const frontBlock = new THREE.Mesh(new THREE.BoxGeometry(20, 14, 14), darkAnodizedMat);
  frontBlock.position.set(0, -1, 118);
  const backBlock = new THREE.Mesh(new THREE.BoxGeometry(20, 14, 14), darkAnodizedMat);
  backBlock.position.set(0, -1, -118);

  const recoaterRollerPivot = new THREE.Group();
  const rollerCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 7.2, 224, 24),
    ceramicRollerMat,
  );
  rollerCylinder.rotation.x = Math.PI / 2;
  rollerCylinder.castShadow = true;
  // Longitudinal stripe rings so rotation is visually unmistakable
  const stripeGeo = new THREE.BoxGeometry(15.2, 220, 1.4);
  const stripeMesh = new THREE.Mesh(stripeGeo, brushedAluMat);
  stripeMesh.rotation.x = Math.PI / 2;
  recoaterRollerPivot.add(rollerCylinder, stripeMesh);

  const powderWaveMesh = new THREE.Mesh(
    new THREE.BoxGeometry(8, 2.5, 214),
    powderAlabasterMat,
  );
  powderWaveMesh.position.set(9, -6.5, 0);
  powderWaveMesh.visible = false;

  recoaterCarriage.add(frontBlock, backBlock, recoaterRollerPivot, powderWaveMesh);
  tagPartHierarchy(recoaterCarriage, {
    id: 'sls-recoater-roller',
    printerType: 'sls',
    title: 'Counter-Rotating Recoater Roller',
    uses: 'Sweeps fresh micron-thin powder across the pit while counter-rotating to compact particles.',
    printImpact: 'Controls powder density and prevents shifting fragile sintered islands mid-print.',
  });
  root.add(recoaterCarriage);

  // 5. Overhead Optical Platform & Articulated X-Y Galvo Scanning Mirror Assembly
  const opticalPlatform = new THREE.Group();
  opticalPlatform.name = 'SlsOpticalPlatform';

  for (const [px, pz] of [
    [-198, -126],
    [198, -126],
    [-198, 126],
    [198, 126],
  ] as const) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(16, 224, 16), brushedAluMat);
    pillar.position.set(px, 112, pz);
    pillar.castShadow = true;
    opticalPlatform.add(pillar);
  }

  // Overhead gantry beams supporting center laser optical housing cleanly at y = 224
  const topLeftBeam = new THREE.Mesh(new THREE.BoxGeometry(18, 16, 268), outerChassisMat);
  topLeftBeam.position.set(-198, 224, 0);
  addSlsEdges(topLeftBeam);
  const topRightBeam = new THREE.Mesh(new THREE.BoxGeometry(18, 16, 268), outerChassisMat);
  topRightBeam.position.set(198, 224, 0);
  addSlsEdges(topRightBeam);
  const topCenterBridge = new THREE.Mesh(new THREE.BoxGeometry(414, 18, 46), outerChassisMat);
  topCenterBridge.position.set(0, 226, 0);
  addSlsEdges(topCenterBridge);
  const laserGeneratorBox = new THREE.Mesh(new THREE.BoxGeometry(92, 22, 54), darkAnodizedMat);
  laserGeneratorBox.position.set(-96, 236, 0);
  addSlsEdges(laserGeneratorBox);
  const opticalCollar = new THREE.Mesh(new THREE.CylinderGeometry(24, 20, 16, 20), brushedAluMat);
  opticalCollar.position.set(0, 217, 0);

  opticalPlatform.add(topLeftBeam, topRightBeam, topCenterBridge, laserGeneratorBox, opticalCollar);
  tagPartHierarchy(opticalPlatform, {
    id: 'sls-optical-platform',
    printerType: 'sls',
    title: 'Overhead Fiber Laser & Optical Bridge',
    uses: 'Mounts high-power laser collimator rigidly above the scan field for sharp beam spot size.',
    printImpact: 'Laser wattage & optical focus govern fuse penetration, part density, and detail.',
  });

  // Articulated X-Y Galvo Scanning Mirror bolted right underneath opticalCollar (y = 208)
  const galvoYGimbal = new THREE.Group();
  galvoYGimbal.name = 'SlsGalvoMirror';
  galvoYGimbal.position.set(0, 208, 0);
  const yokeBracket = new THREE.Mesh(new THREE.BoxGeometry(26, 6, 8), brushedAluMat);
  yokeBracket.position.set(0, 5, 0);
  const galvoXMirror = new THREE.Group();
  const mirrorPlate = new THREE.Mesh(
    new THREE.BoxGeometry(16, 2.2, 16),
    chromeSteelMat,
  );
  const mirrorBacking = new THREE.Mesh(new THREE.BoxGeometry(18, 2.4, 18), darkAnodizedMat);
  mirrorBacking.position.set(0, 2.0, 0);
  galvoXMirror.add(mirrorPlate, mirrorBacking);
  galvoYGimbal.add(yokeBracket, galvoXMirror);

  tagPartHierarchy(galvoYGimbal, {
    id: 'sls-galvo-mirror',
    printerType: 'sls',
    title: 'Dual-Axis X-Y Galvo Scanning Mirrors',
    uses: 'Steers the reflected laser beam across X/Y at thousands of mm/s with zero carriage inertia.',
    printImpact: 'Fast vector scanning fuses perimeters & infill accurately with sub-0.1 mm repeatability.',
  });
  opticalPlatform.add(galvoYGimbal);
  root.add(opticalPlatform);

  // 6. Dynamic Laser Beam & Active Sinter Spot
  const laserBeamMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.85,
  });
  const laserBeamMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.9, 1, 10), laserBeamMat);
  laserBeamMesh.name = 'SlsLaserBeam';
  laserBeamMesh.visible = false;

  const sinterSpotMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.92,
  });
  const sinterSpotMesh = new THREE.Mesh(new THREE.CircleGeometry(3.4, 20), sinterSpotMat);
  sinterSpotMesh.rotation.x = -Math.PI / 2;
  sinterSpotMesh.position.set(0, 0.3, 0);
  sinterSpotMesh.visible = false;
  root.add(laserBeamMesh, sinterSpotMesh);

  // 7. Front LCD Console
  const lcdController = createSlsLcdController();
  const lcdConsoleGroup = new THREE.Group();
  lcdConsoleGroup.position.set(132, -88, 141);
  const lcdFrame = new THREE.Mesh(new THREE.BoxGeometry(108, 56, 10), darkAnodizedMat);
  lcdFrame.rotation.x = -0.22;
  const lcdScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(96, 46),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: lcdController.texture,
      roughness: 0.25,
      metalness: 0.05,
    }),
  );
  lcdScreen.position.set(0, 1, 5.2);
  lcdScreen.rotation.x = -0.22;
  lcdConsoleGroup.add(lcdFrame, lcdScreen);
  tagPartHierarchy(lcdConsoleGroup, {
    id: 'sls-lcd-console',
    printerType: 'sls',
    title: 'SLS Chamber Telemetry Console',
    uses: 'Displays nitrogen chamber temperature, pre-heat status, laser output, and Z-piston depth.',
    printImpact: 'Lets operators monitor stable thermal sinter windows before thermal cooldown.',
  });
  root.add(lcdConsoleGroup);

  const dustController = createRecoaterDustController();
  root.add(dustController.points);

  return {
    root,
    chamberFrame,
    buildPistonGroup,
    pistonBedTopAnchor,
    powderSurfaceMesh,
    recoaterCarriage,
    recoaterRollerPivot,
    powderWaveMesh,
    opticalPlatform,
    galvoYGimbal,
    galvoXMirror,
    laserBeamMesh,
    laserBeamMat,
    sinterSpotMesh,
    sinterSpotMat,
    dustController,
    lcdController,
    dispose: () => {
      dustController.dispose();
      lcdController.dispose();
      disposeObject3DTree(root);
    },
  };
}

const _slsUp = new THREE.Vector3(0, 1, 0);
const _slsOrigin = new THREE.Vector3(0, 208, 0);
const _slsTarget = new THREE.Vector3();
const _slsDir = new THREE.Vector3();

export function updateSlsRigKinematics(
  nodes: SlsRigNodes,
  params: {
    targetXMm: number;
    targetYMm: number;
    pistonDropMm: number;
    recoaterXMm: number;
    recoaterAngle: number;
    processStage: number;
    laserActive: boolean;
    chamberActualC: number;
    chamberTargetC: number;
    bedPreheatActualC: number;
    bedPreheatTargetC: number;
    laserPowerW: number;
    scanSpeedMmS: number;
    statusLabel: string;
    dtSec?: number;
    materialId?: SlsMaterialId;
    isPaused?: boolean;
  },
): void {
  const worldX = THREE.MathUtils.clamp(params.targetXMm, 0, 220) - 110;
  const worldZ = 110 - THREE.MathUtils.clamp(params.targetYMm, 0, 220);

  // Build piston drops strictly along Z/Three-Y inside pit [0 .. 130mm]
  const clampedDrop = THREE.MathUtils.clamp(params.pistonDropMm, 0, 130);
  nodes.buildPistonGroup.position.set(0, -clampedDrop, 0);

  // Motorized cylindrical recoater roller tracks + counter-rotation + micro-powder dust
  const recX = THREE.MathUtils.clamp(params.recoaterXMm, -162, 162);
  nodes.recoaterCarriage.position.set(recX, 8.2, 0);
  nodes.recoaterRollerPivot.rotation.z = params.recoaterAngle;
  const isRecoating = params.processStage === ProcessStageCode.SLS_RECOAT;
  nodes.powderWaveMesh.visible = isRecoating;
  if (params.materialId) {
    nodes.dustController.setMaterialColor(params.materialId);
  }
  nodes.dustController.step(
    params.dtSec ?? 0.016,
    recX,
    isRecoating,
    Boolean(params.isPaused),
  );

  // X-Y Galvo Scanning Mirror anchored inside optical bridge (y=208)
  const beamHeight = 208;
  nodes.galvoYGimbal.rotation.x = THREE.MathUtils.clamp(-0.5 * Math.atan2(worldZ, beamHeight), -0.35, 0.35);
  nodes.galvoXMirror.rotation.z = THREE.MathUtils.clamp(0.5 * Math.atan2(worldX, beamHeight), -0.35, 0.35);

  // Dynamic Laser Beam & Glowing Sinter Spot
  nodes.laserBeamMesh.visible = params.laserActive;
  nodes.sinterSpotMesh.visible = params.laserActive;
  if (params.laserActive) {
    _slsTarget.set(worldX, 0.25, worldZ);
    _slsDir.subVectors(_slsTarget, _slsOrigin);
    const dist = Math.max(1, _slsDir.length());
    _slsDir.normalize();
    nodes.laserBeamMesh.position.copy(_slsOrigin).addScaledVector(_slsDir, dist * 0.5);
    nodes.laserBeamMesh.scale.set(1, dist, 1);
    nodes.laserBeamMesh.quaternion.setFromUnitVectors(_slsUp, _slsDir);
    nodes.sinterSpotMesh.position.set(worldX, 0.3, worldZ);
  }

  nodes.lcdController.update(
    params.chamberActualC,
    params.chamberTargetC,
    params.bedPreheatActualC,
    params.bedPreheatTargetC,
    params.laserPowerW,
    params.scanSpeedMmS,
    clampedDrop,
    params.statusLabel,
  );
}
