import * as THREE from 'three';
import { SLS_MATERIALS } from '../../core/constants.js';
import { clamp } from '../../core/math-utils.js';

function tagPart(obj, info) {
  obj.userData.partInfo = info;
  obj.traverse((c) => { if (!c.userData.partInfo) c.userData.partInfo = info; });
}

function createSlsLcd() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  let lastKey = '';
  const update = (matName, powerW, preheatC, layer, status) => {
    const key = `${matName}|${Math.round(powerW)}|${Math.round(preheatC)}|${layer}|${status}`;
    if (key === lastKey || !ctx) return;
    lastKey = key;
    ctx.fillStyle = '#0b1018';
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 504, 184);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('SLS LASER SINTERING SYSTEM', 20, 34);
    ctx.fillStyle = '#f43f5e';
    ctx.fillRect(20, 44, 472, 2);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '19px monospace';
    ctx.fillText(`MAT: ${matName}`, 20, 84);
    ctx.fillText(`LASER: ${Math.round(powerW)}W`, 20, 122);
    ctx.fillText(`BED: ${Math.round(preheatC)}C`, 260, 122);
    ctx.fillStyle = status === 'SINTERING' ? '#fb7185' : '#34d399';
    ctx.font = 'bold 19px monospace';
    ctx.fillText(`STATE: ${status} · L${layer}`, 20, 164);
    tex.needsUpdate = true;
  };
  update('PA12', 32, 172, 0, 'READY');
  return { texture: tex, update, dispose: () => tex.dispose() };
}

export function buildSlsRig() {
  const root = new THREE.Group();
  root.name = 'SLSPrinterRig';

  const outer = new THREE.MeshStandardMaterial({ color: 0x363d4d, metalness: 0.48, roughness: 0.38 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d212b, metalness: 0.58, roughness: 0.4 });
  const alu = new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.86, roughness: 0.22 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 0.92, roughness: 0.14 });
  const powderMat = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.94, metalness: 0.02 });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.3 });

  const addEdged = (mesh, parent) => {
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 24), edgeMat);
    e.raycast = () => {};
    mesh.add(e);
    parent.add(mesh);
  };

  // 1. Powder-Bed Chamber, Side Feed Hopper, Overflow Chute & Front LCD
  const chamber = new THREE.Group();
  const front = new THREE.Mesh(new THREE.BoxGeometry(420, 130, 26), outer);
  front.position.set(0, -65, 118);
  const back = new THREE.Mesh(new THREE.BoxGeometry(420, 130, 26), outer);
  back.position.set(0, -65, -118);
  const left = new THREE.Mesh(new THREE.BoxGeometry(100, 130, 210), dark);
  left.position.set(-160, -65, 0);
  const right = new THREE.Mesh(new THREE.BoxGeometry(100, 130, 210), dark);
  right.position.set(160, -65, 0);
  // Powder feed hopper mound on -X side
  const feedWell = new THREE.Mesh(new THREE.BoxGeometry(68, 6, 178), powderMat);
  feedWell.position.set(-160, 2, 0);
  // Overflow chute recess on +X side
  const overflowWell = new THREE.Mesh(new THREE.BoxGeometry(62, 6, 178), new THREE.MeshStandardMaterial({ color: 0x111319, roughness: 0.9 }));
  overflowWell.position.set(160, -1, 0);
  addEdged(front, chamber);
  addEdged(back, chamber);
  addEdged(left, chamber);
  addEdged(right, chamber);
  chamber.add(feedWell, overflowWell);

  const lcd = createSlsLcd();
  const lcdBezel = new THREE.Mesh(new THREE.BoxGeometry(126, 52, 8), dark);
  lcdBezel.position.set(0, -64, 132);
  const lcdMesh = new THREE.Mesh(new THREE.PlaneGeometry(114, 42), new THREE.MeshBasicMaterial({ map: lcd.texture }));
  lcdMesh.position.set(0, -64, 136.5);
  chamber.add(lcdBezel, lcdMesh);

  tagPart(chamber, {
    id: 'sls-chamber',
    printerType: 'sls',
    title: 'Powder-Bed Chamber, Feed Hopper & Overflow',
    uses: 'Preheats loose powder just below melting point, feeds fresh powder on -X, and collects excess on +X.',
    printImpact: 'Uniform thermal control prevents curling and acts as natural self-support.',
  });
  root.add(chamber);

  // 2. Z-Axis Build Piston (steps strictly downward along Z)
  const piston = new THREE.Mesh(new THREE.BoxGeometry(208, 12, 208), alu);
  piston.position.set(0, -6, 0);
  const powderBed = new THREE.Mesh(new THREE.BoxGeometry(204, 4, 204), powderMat);
  powderBed.position.set(0, 0, 0);
  tagPart(piston, {
    id: 'sls-piston',
    printerType: 'sls',
    title: 'Z-Axis Build Piston Platform',
    uses: 'Steps strictly downward by exact layer thickness after each laser scan completes.',
    printImpact: 'Accurate piston drops ensure uniform fresh powder thickness every layer.',
  });
  root.add(piston, powderBed);

  // 3. Single-Direction X-Axis Recoater Roller (-X -> +X spreading sweep ONLY)
  const railGeo = new THREE.CylinderGeometry(3.8, 3.8, 380, 12);
  for (const rz of [-110, 110]) {
    const r = new THREE.Mesh(railGeo, steel);
    r.rotation.z = Math.PI / 2;
    r.position.set(0, 9, rz);
    root.add(r);
  }
  const recoaterGroup = new THREE.Group();
  const rollerMesh = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 224, 20), alu);
  rollerMesh.rotation.x = Math.PI / 2;
  const endL = new THREE.Mesh(new THREE.BoxGeometry(16, 18, 10), dark);
  endL.position.set(0, 0, -112);
  const endR = endL.clone();
  endR.position.set(0, 0, 112);
  recoaterGroup.add(rollerMesh, endL, endR);
  recoaterGroup.position.set(-132, 9, 0);
  tagPart(recoaterGroup, {
    id: 'sls-recoater',
    printerType: 'sls',
    title: 'One-Direction X Recoater Roller',
    uses: 'Translates linearly strictly -X → +X (non-rotating) along horizontal tracks to spread fresh powder.',
    printImpact: 'Levels each thin powder layer evenly without dislodging fragile sintered cross-sections.',
  });
  root.add(recoaterGroup);

  // Sweep-synchronized zero-GC powder dust particles (240 matte grains)
  const DUST_COUNT = 240;
  const dustPos = new Float32Array(DUST_COUNT * 3);
  const dustVel = new Float32Array(DUST_COUNT * 3);
  const dustLife = new Float32Array(DUST_COUNT);
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xe2e8f0, size: 2.3, transparent: true, opacity: 0.78, depthWrite: false });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  root.add(dustPoints);

  // 4. Rigidly Bolted Overhead Optical Gantry Bridge + X-Y Galvo Laser Scanner (ZERO floating beams!)
  const bridge = new THREE.Group();
  const bracketMat = new THREE.MeshStandardMaterial({ color: 0x3b4252, metalness: 0.62, roughness: 0.34 });
  for (const [px, pz] of [[-194, -120], [194, -120], [-194, 120], [194, 120]]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(16, 214, 16), alu);
    col.position.set(px, 107, pz);
    addEdged(col, bridge);
    const footPlate = new THREE.Mesh(new THREE.BoxGeometry(28, 6, 28), bracketMat);
    footPlate.position.set(px, 3, pz);
    const topBracket = new THREE.Mesh(new THREE.BoxGeometry(24, 18, 24), bracketMat);
    topBracket.position.set(px, 210, pz);
    bridge.add(footPlate, topBracket);
  }
  // Full-depth side rails tying front & back columns rigidly together (z = -120 to +120)
  for (const sx of [-194, 194]) {
    const sideRail = new THREE.Mesh(new THREE.BoxGeometry(18, 16, 256), outer);
    sideRail.position.set(sx, 214, 0);
    addEdged(sideRail, bridge);
  }
  // Front & back top perimeter cross-beams tying left & right columns together
  for (const sz of [-120, 120]) {
    const endBeam = new THREE.Mesh(new THREE.BoxGeometry(404, 14, 16), outer);
    endBeam.position.set(0, 214, sz);
    addEdged(endBeam, bridge);
  }
  // Rigidly bolted central laser scanning bridge spanning full X width between the two side rails
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(404, 18, 48), outer);
  topBeam.position.set(0, 214, 0);
  addEdged(topBeam, bridge);
  // Diagonal structural gusset struts tying central beam cleanly into side rails
  for (const sx of [-182, 182]) {
    const gusset = new THREE.Mesh(new THREE.BoxGeometry(14, 28, 42), bracketMat);
    gusset.position.set(sx, 200, 0);
    bridge.add(gusset);
  }
  // Solid bolted mounting plate connecting galvo housing flush onto the underside of topBeam
  const galvoMount = new THREE.Mesh(new THREE.BoxGeometry(58, 8, 52), bracketMat);
  galvoMount.position.set(0, 203, 0);
  const galvo = new THREE.Mesh(new THREE.BoxGeometry(40, 22, 40), dark);
  galvo.position.set(0, 191, 0);
  const aperture = new THREE.Mesh(new THREE.CylinderGeometry(10, 12, 6, 16), alu);
  aperture.position.set(0, 179, 0);
  const mirror = new THREE.Mesh(new THREE.BoxGeometry(20, 3, 20), steel);
  mirror.position.set(0, 174, 0);
  mirror.rotation.x = 0.25;
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending });
  const laserBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.5, 1, 8), beamMat);
  laserBeam.visible = false;
  bridge.add(galvoMount, galvo, aperture, mirror, laserBeam);
  tagPart(bridge, {
    id: 'sls-galvo',
    printerType: 'sls',
    title: 'Laser Gantry Bridge & X-Y Galvo Scanner',
    uses: 'Rigidly mounted overhead bridge holding the X-Y galvanometer mirror that steers the sintering laser.',
    printImpact: 'Laser power and scan speed govern fuse density and metallic surface finish.',
  });
  root.add(bridge);

  let dustCursor = 0;
  let lastRollerX = -132;
  const beamOrigin = new THREE.Vector3(0, 174, 0);
  const beamTarget = new THREE.Vector3();
  const beamDir = new THREE.Vector3();
  const beamUp = new THREE.Vector3(0, 1, 0);

  return {
    root,
    piston,
    update(sim, slsCfg, dt) {
      const drop = clamp(sim.nozzlePoseMm[2] || 0, 0, 180);
      piston.position.y = -6 - drop;
      powderBed.position.y = -drop;

      // Continuous full -X -> +X and +X -> -X linear translation with ZERO self-rotation
      const targetX = clamp(sim.recoaterXMm ?? -132, -132, 132);
      const isRecoating = sim.processStage === 2;
      const isForward = targetX >= lastRollerX - 0.05;
      recoaterGroup.position.x = targetX;
      recoaterGroup.position.y = 9; // stays smoothly on X rails both -X -> +X and +X -> -X
      rollerMesh.rotation.set(Math.PI / 2, 0, 0);
      const isMoving = isRecoating && Math.abs(targetX - lastRollerX) > 0.02;
      lastRollerX = targetX;

      const matInfo = SLS_MATERIALS[slsCfg?.material] || SLS_MATERIALS.PA12;
      powderMat.color.setHex(matInfo.powderHex);
      dustMat.color.setHex(matInfo.powderHex);

      const tx = clamp(sim.nozzlePoseMm[0], 0, 200) - 100;
      const tz = 100 - clamp(sim.nozzlePoseMm[1], 0, 200);
      if (sim.processActiveFlag === 1) {
        beamTarget.set(tx, 1, tz);
        beamDir.subVectors(beamTarget, beamOrigin);
        laserBeam.visible = true;
        laserBeam.scale.set(1, beamDir.length(), 1);
        laserBeam.position.addVectors(beamOrigin, beamTarget).multiplyScalar(0.5);
        laserBeam.quaternion.setFromUnitVectors(beamUp, beamDir.normalize());
        mirror.lookAt(beamTarget);
      } else {
        laserBeam.visible = false;
      }

      if (isMoving) {
        const edgeOffset = isForward ? 8.5 : -8.5;
        const driftDir = isForward ? 1 : -1;
        for (let k = 0; k < 10; k++) {
          const i = dustCursor++ % DUST_COUNT;
          dustPos[i * 3] = recoaterGroup.position.x + edgeOffset;
          dustPos[i * 3 + 1] = 2 + Math.random() * 4;
          dustPos[i * 3 + 2] = (Math.random() - 0.5) * 196;
          dustVel[i * 3] = driftDir * (18 + Math.random() * 24);
          dustVel[i * 3 + 1] = 9 + Math.random() * 14;
          dustVel[i * 3 + 2] = (Math.random() - 0.5) * 8;
          dustLife[i] = 0.65;
        }
      }
      for (let i = 0; i < DUST_COUNT; i++) {
        if (dustLife[i] > 0) {
          dustLife[i] -= dt;
          dustPos[i * 3] = clamp(dustPos[i * 3] + dustVel[i * 3] * dt, -104, 104);
          dustPos[i * 3 + 1] = Math.max(0.5, dustPos[i * 3 + 1] + dustVel[i * 3 + 1] * dt);
          dustPos[i * 3 + 2] = clamp(dustPos[i * 3 + 2] + dustVel[i * 3 + 2] * dt, -104, 104);
          dustVel[i * 3 + 1] -= 48 * dt;
        } else {
          dustPos[i * 3 + 1] = -999;
        }
      }
      dustGeo.attributes.position.needsUpdate = true;
      lcd.update(matInfo.id, slsCfg?.laserPowerW ?? matInfo.recommendedLaserPowerW, slsCfg?.bedPreheatC ?? matInfo.recommendedBedPreheatC, sim.currentLayer || 0, sim.processActiveFlag === 1 ? 'SINTERING' : isRecoating ? 'RECOATING' : 'READY');
    },
    dispose() {
      lcd.dispose();
      const geos = new Set();
      const mats = new Set();
      root.traverse((o) => {
        if (o.geometry) geos.add(o.geometry);
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => mats.add(m));
          else mats.add(o.material);
        }
      });
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
