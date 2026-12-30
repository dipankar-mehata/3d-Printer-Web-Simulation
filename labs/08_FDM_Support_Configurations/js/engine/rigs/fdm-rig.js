import * as THREE from 'three';
import { clamp } from '../../core/math-utils.js';

function tagPart(obj, info) {
  obj.userData.partInfo = info;
  obj.traverse((c) => {
    if (!c.userData.partInfo) c.userData.partInfo = info;
  });
}

function createPeiGridTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#3f4551';
    ctx.fillRect(0, 0, size, size);
    const step = size / 22;
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 22; i++) {
      const p = i * step;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, size - 20, size - 20);
    ctx.beginPath(); ctx.moveTo(size * 0.5, 0); ctx.lineTo(size * 0.5, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, size * 0.5); ctx.lineTo(size, size * 0.5); ctx.stroke();
    ctx.fillStyle = 'rgba(248, 250, 252, 0.55)';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('PEI 220×220', 22, size - 22);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return tex;
}

function createLcdController() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  let lastKey = '';
  const update = (noz, nozT, bed, bedT, fan, status) => {
    const key = `${Math.round(noz)}/${Math.round(nozT)}|${Math.round(bed)}/${Math.round(bedT)}|${Math.round(fan)}|${status}`;
    if (key === lastKey || !ctx) return;
    lastKey = key;
    ctx.fillStyle = '#0b1018';
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 504, 184);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('FDM PRECISION CARTESIAN', 20, 34);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(20, 44, 472, 2);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '20px monospace';
    ctx.fillText(`NOZ: ${Math.round(noz)}/${Math.round(nozT)}C`, 20, 86);
    ctx.fillText(`BED: ${Math.round(bed)}/${Math.round(bedT)}C`, 265, 86);
    ctx.fillText(`FAN: ${Math.round(fan)}%`, 20, 128);
    ctx.fillStyle = status === 'PRINTING' ? '#38bdf8' : '#34d399';
    ctx.font = 'bold 19px monospace';
    ctx.fillText(`STATE: ${status}`, 20, 166);
    tex.needsUpdate = true;
  };
  update(24, 205, 24, 60, 100, 'READY');
  return { texture: tex, update, dispose: () => tex.dispose() };
}

function createSpringGeo() {
  const pts = [];
  for (let i = 0; i <= 48; i++) {
    const t = i / 48;
    const a = t * 6 * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * 4.2, t * 14, Math.sin(a) * 4.2));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.85, 6, false);
}

function addNemaMotor(parent, x, y, z, matBody, matShaft) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const body = new THREE.Mesh(new THREE.BoxGeometry(36, 36, 36), matBody);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 4, 16), matShaft);
  cap.position.y = 20;
  const coupler = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 6.5, 16, 16), matShaft);
  coupler.position.y = 28;
  g.add(body, cap, coupler);
  parent.add(g);
}

// Zero-GC flexing PTFE tube (pre-allocated cylindrical segments around a quadratic Bezier spline)
function createFlexingPtfeTube(mat) {
  const segs = 20;
  const radial = 6;
  const radius = 2.0;
  const verts = new Float32Array((segs + 1) * radial * 3);
  const norms = new Float32Array((segs + 1) * radial * 3);
  const indices = [];
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      const c = (i + 1) * radial + ((j + 1) % radial);
      const d = (i + 1) * radial + j;
      indices.push(a, d, c, a, c, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(norms, 3));
  geo.setIndex(indices);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const up = new THREE.Vector3(0, 0, 1);
  const n1 = new THREE.Vector3();
  const n2 = new THREE.Vector3();
  const radialV = new THREE.Vector3();

  const update = (sx, sy, sz, ex, ey, ez) => {
    p0.set(sx, sy, sz);
    p2.set(ex, ey, ez);
    p1.set((sx + ex) * 0.5 - 24, Math.max(sy, ey) + 64, (sz + ez) * 0.5);
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const inv = 1 - t;
      pt.set(
        inv * inv * p0.x + 2 * inv * t * p1.x + t * t * p2.x,
        inv * inv * p0.y + 2 * inv * t * p1.y + t * t * p2.y,
        inv * inv * p0.z + 2 * inv * t * p1.z + t * t * p2.z,
      );
      tan.set(
        2 * inv * (p1.x - p0.x) + 2 * t * (p2.x - p1.x),
        2 * inv * (p1.y - p0.y) + 2 * t * (p2.y - p1.y),
        2 * inv * (p1.z - p0.z) + 2 * t * (p2.z - p1.z),
      ).normalize();
      if (Math.abs(tan.dot(up)) > 0.92) n1.set(1, 0, 0);
      else n1.copy(up);
      n1.cross(tan).normalize();
      n2.crossVectors(tan, n1).normalize();
      for (let j = 0; j < radial; j++) {
        const ang = (j / radial) * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        radialV.set(n1.x * ca + n2.x * sa, n1.y * ca + n2.y * sa, n1.z * ca + n2.z * sa);
        const off = (i * radial + j) * 3;
        verts[off] = pt.x + radialV.x * radius;
        verts[off + 1] = pt.y + radialV.y * radius;
        verts[off + 2] = pt.z + radialV.z * radius;
        norms[off] = radialV.x;
        norms[off + 1] = radialV.y;
        norms[off + 2] = radialV.z;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.normal.needsUpdate = true;
  };
  return { mesh, update };
}

export function buildFdmRig() {
  const root = new THREE.Group();
  root.name = 'FDMPrinterRig';

  const anodized = new THREE.MeshStandardMaterial({ color: 0x222630, metalness: 0.68, roughness: 0.34 });
  const bracketMat = new THREE.MeshStandardMaterial({ color: 0x3f4656, metalness: 0.55, roughness: 0.38 });
  const aluminum = new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.86, roughness: 0.22 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 0.94, roughness: 0.14 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9933b, metalness: 0.94, roughness: 0.18 });
  const beltMat = new THREE.MeshStandardMaterial({ color: 0x16181e, roughness: 0.85, metalness: 0.05 });
  const ptfeMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.32, metalness: 0.05 });
  const peiTex = createPeiGridTexture();
  const plateMat = new THREE.MeshStandardMaterial({ map: peiTex, roughness: 0.5, metalness: 0.18 });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.3 });

  const addEdged = (mesh, parent) => {
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 24), edgeMat);
    e.raycast = () => {};
    mesh.add(e);
    parent.add(mesh);
  };

  // 1. Frame, Corner L-Brackets, Rubber Feet, X Linear Rails, Belt & LCD
  const frameStatic = new THREE.Group();
  for (const z of [-158, 158]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(506, 24, 24), anodized);
    beam.position.set(0, -36, z);
    addEdged(beam, frameStatic);
  }
  for (const x of [-241, 241]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(24, 24, 340), anodized);
    side.position.set(x, -36, 0);
    addEdged(side, frameStatic);
  }
  for (const [fx, fz] of [[-241, -158], [241, -158], [-241, 158], [241, 158]]) {
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(10, 12, 8, 16), beltMat);
    foot.position.set(fx, -52, fz);
    frameStatic.add(foot);
    const brk = new THREE.Mesh(new THREE.BoxGeometry(30, 28, 30), bracketMat);
    brk.position.set(fx, -36, fz);
    frameStatic.add(brk);
  }
  for (const rz of [-64, 64]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 466, 16), steel);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, -23, rz);
    frameStatic.add(rail);
  }
  const xBelt = new THREE.Mesh(new THREE.BoxGeometry(456, 2.5, 6), beltMat);
  xBelt.position.set(0, -28, 0);
  const pulleyL = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 10, 16), aluminum);
  pulleyL.rotation.x = Math.PI / 2;
  pulleyL.position.set(-228, -28, 0);
  const pulleyR = pulleyL.clone();
  pulleyR.position.set(228, -28, 0);
  frameStatic.add(xBelt, pulleyL, pulleyR);
  addNemaMotor(frameStatic, 228, -50, -34, anodized, aluminum);

  const lcd = createLcdController();
  const lcdBezel = new THREE.Mesh(new THREE.BoxGeometry(118, 48, 8), anodized);
  lcdBezel.position.set(0, -36, 170);
  const lcdMesh = new THREE.Mesh(new THREE.PlaneGeometry(108, 40), new THREE.MeshBasicMaterial({ map: lcd.texture }));
  lcdMesh.position.set(0, -36, 174.5);
  frameStatic.add(lcdBezel, lcdMesh);
  tagPart(frameStatic, {
    id: 'fdm-frame',
    printerType: 'fdm',
    title: 'Anodized Frame, X-Rails & LCD',
    uses: 'Supports the Cartesian gantry, twin X linear rails, belt drive, and status display.',
    printImpact: 'High frame rigidity eliminates ringing/ghosting and keeps X-Y axes square.',
  });
  root.add(frameStatic);

  // 2. Straight Vertical Z Standing Poles, Gussets, NEMA Steppers & Leadscrews
  // Poles sit at z = ±136 and leadscrews at z = ±152 so the Y-saddle (max ±122) NEVER clips bearings!
  const pillars = new THREE.Group();
  const POLE_X = -168;
  const SCREW_X = -148;
  const leftScrew = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 294, 14), aluminum);
  leftScrew.position.set(SCREW_X, 120, -152);
  const rightScrew = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 294, 14), aluminum);
  rightScrew.position.set(SCREW_X, 120, 152);
  pillars.add(leftScrew, rightScrew);

  for (const z of [-144, 144]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(24, 306, 24), anodized);
    col.position.set(POLE_X, 122, z);
    addEdged(col, pillars);
    const zPole = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 298, 16), steel);
    zPole.position.set(SCREW_X, 122, z > 0 ? 136 : -136);
    pillars.add(zPole);
    const gusset = new THREE.Mesh(new THREE.BoxGeometry(28, 28, 14), bracketMat);
    gusset.position.set(POLE_X, -14, z);
    pillars.add(gusset);
  }
  addNemaMotor(pillars, SCREW_X, -38, -152, anodized, aluminum);
  addNemaMotor(pillars, SCREW_X, -38, 152, anodized, aluminum);
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(26, 20, 324), anodized);
  topBar.position.set(POLE_X, 278, 0);
  addEdged(topBar, pillars);
  tagPart(pillars, {
    id: 'fdm-pillars-z',
    printerType: 'fdm',
    title: 'Z-Axis Standing Poles & Leadscrews',
    uses: 'Dual straight chrome guide poles and NEMA-driven leadscrews lift the Z carriage accurately.',
    printImpact: 'Zero play on the vertical poles prevents Z-wobble banding between stacked layers.',
  });
  root.add(pillars);

  // 3. BedCarriage_X + BedTiltGroup + 4 Elongating Leveling Screws
  const bedCarriageX = new THREE.Group();
  const xSpider = new THREE.Mesh(new THREE.BoxGeometry(200, 5, 200), anodized);
  xSpider.position.set(0, -18, 0);
  bedCarriageX.add(xSpider);
  for (const [bx, bz] of [[-68, -64], [68, -64], [-68, 64], [68, 64]]) {
    const blk = new THREE.Mesh(new THREE.BoxGeometry(26, 12, 16), aluminum);
    blk.position.set(bx, -23, bz);
    bedCarriageX.add(blk);
  }

  const bedTiltGroup = new THREE.Group();
  const buildSheet = new THREE.Mesh(new THREE.BoxGeometry(220, 2, 220), plateMat);
  buildSheet.position.set(0, -1, 0);
  const heaterPlate = new THREE.Mesh(new THREE.BoxGeometry(228, 3, 228), aluminum);
  heaterPlate.position.set(0, -3.5, 0);
  addEdged(heaterPlate, bedTiltGroup);
  bedTiltGroup.add(buildSheet);
  tagPart(bedTiltGroup, {
    id: 'fdm-bed',
    printerType: 'fdm',
    title: 'Heated PEI Build Plate (X-Axis Bed)',
    uses: 'Moves strictly along X linear rails while anchoring molten first-layer plastic thermally.',
    printImpact: 'Uniform bed heat (60–110°C) prevents corner warping and detachment.',
  });
  bedCarriageX.add(bedTiltGroup);

  const corners = {};
  const springGeo = createSpringGeo();
  const screwGeo = new THREE.CylinderGeometry(2.3, 2.3, 22, 10);
  const knobGeo = new THREE.CylinderGeometry(11, 11, 4, 16);
  for (const [wx, wz, key] of [[-92, 92, 'fl'], [92, 92, 'fr'], [-92, -92, 'bl'], [92, -92, 'br']]) {
    const screw = new THREE.Mesh(screwGeo, steel);
    const spring = new THREE.Mesh(springGeo, aluminum);
    const knob = new THREE.Mesh(knobGeo, anodized);
    knob.position.set(wx, -22.5, wz);
    spring.position.set(wx, -15.5, wz);
    screw.position.set(wx, -16, wz);
    const info = {
      id: `fdm-screw-${key}`,
      printerType: 'fdm',
      title: `Leveling Screw & Spring (${key.toUpperCase()})`,
      uses: 'Elongates or compresses as the thumbwheel turns to level the bed corner.',
      printImpact: 'Maintains even nozzle-to-bed squish and eliminates first-layer lifting.',
    };
    tagPart(knob, info);
    tagPart(spring, info);
    tagPart(screw, info);
    corners[key] = { knob, spring, screw };
    bedCarriageX.add(screw, spring, knob);
  }
  root.add(bedCarriageX);

  // 4. ZCarriageBridge (Rigidly locked around straight Z poles with linear bearing sleeves)
  const zBridge = new THREE.Group();
  for (const pz of [-136, 136]) {
    const zBearing = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 30, 16), aluminum);
    zBearing.position.set(SCREW_X, 22, pz);
    zBridge.add(zBearing);
  }
  for (const sz of [-152, 152]) {
    const brassNut = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 14, 12), brass);
    brassNut.position.set(SCREW_X, 22, sz);
    zBridge.add(brassNut);
  }
  const yRail = new THREE.Mesh(new THREE.BoxGeometry(16, 16, 304), aluminum);
  yRail.position.set(SCREW_X, 22, 0);
  addEdged(yRail, zBridge);
  const yGuideF = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 290, 12), steel);
  yGuideF.rotation.x = Math.PI / 2;
  yGuideF.position.set(SCREW_X, 31, 0);
  const yGuideB = yGuideF.clone();
  yGuideB.position.set(SCREW_X, 13, 0);
  const yBelt = new THREE.Mesh(new THREE.BoxGeometry(2.5, 6, 286), beltMat);
  yBelt.position.set(SCREW_X + 10, 22, 0);
  zBridge.add(yGuideF, yGuideB, yBelt);

  // 5. PrintHeadCarriage_Y (Bearing-wrapped Y-saddle + rigid boom + heatsink fins + dual fan ducts)
  const headY = new THREE.Group();
  const ySaddle = new THREE.Mesh(new THREE.BoxGeometry(26, 32, 24), bracketMat);
  ySaddle.position.set(SCREW_X, 22, 0);
  const boomArm = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(SCREW_X) + 12, 14, 16), anodized);
  boomArm.position.set(SCREW_X * 0.5, 22, 0);
  addEdged(boomArm, headY);
  const shroud = new THREE.Mesh(new THREE.BoxGeometry(38, 36, 36), anodized);
  shroud.position.set(0, 28, 0);
  addEdged(shroud, headY);
  const fitting = new THREE.Mesh(new THREE.CylinderGeometry(4, 4.5, 8, 12), brass);
  fitting.position.set(0, 49, 0);
  // 5 machined heatsink cooling fins above heatblock
  const heatsinkGroup = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const fin = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 1.4, 16), aluminum);
    fin.position.set(0, 14 + i * 2.8, 0);
    heatsinkGroup.add(fin);
  }
  const heatblock = new THREE.Mesh(new THREE.BoxGeometry(18, 9, 18), aluminum);
  heatblock.position.set(0, 9.2, 0);
  const nozzleMat = brass.clone();
  const nozzle = new THREE.Mesh(new THREE.ConeGeometry(4.2, 8.8, 16), nozzleMat);
  nozzle.rotation.x = Math.PI;
  nozzle.position.set(0, 4.4, 0);
  const ductL = new THREE.Mesh(new THREE.BoxGeometry(12, 11, 14), bracketMat);
  ductL.position.set(-16, 12, 12);
  ductL.rotation.z = -0.35;
  const ductR = new THREE.Mesh(new THREE.BoxGeometry(12, 11, 14), bracketMat);
  ductR.position.set(16, 12, 12);
  ductR.rotation.z = 0.35;
  const fan = new THREE.Mesh(new THREE.BoxGeometry(22, 22, 5), steel);
  fan.position.set(0, 28, 20.5);
  headY.add(ySaddle, fitting, heatsinkGroup, heatblock, nozzle, ductL, ductR, fan);
  tagPart(headY, {
    id: 'fdm-printhead',
    printerType: 'fdm',
    title: 'Printhead Carriage, Dual Ducts & Brass Nozzle',
    uses: 'Slides strictly on the Y/Z straight rails, melting filament and extruding layers with dual cooling.',
    printImpact: 'Nozzle temperature & cooling duct airflow govern layer bonding and overhang crispness.',
  });
  zBridge.add(headY);
  root.add(zBridge);

  // 6. Machined Filament Spool (flanges + hub + stacked wound filament coils — NO torus donut!) & PTFE Tube
  const spoolArm = new THREE.Mesh(new THREE.BoxGeometry(14, 34, 14), anodized);
  spoolArm.position.set(POLE_X, 294, 0);
  const spoolGroup = new THREE.Group();
  spoolGroup.position.set(POLE_X, 322, 0);
  const flangeGeo = new THREE.CylinderGeometry(36, 36, 2.6, 36);
  const flangeMat = new THREE.MeshStandardMaterial({ color: 0x1f242e, roughness: 0.4, metalness: 0.45 });
  const flangeL = new THREE.Mesh(flangeGeo, flangeMat);
  flangeL.rotation.z = Math.PI / 2;
  flangeL.position.x = -13;
  const flangeR = new THREE.Mesh(flangeGeo, flangeMat);
  flangeR.rotation.z = Math.PI / 2;
  flangeR.position.x = 13;
  const hubCore = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 27, 24), anodized);
  hubCore.rotation.z = Math.PI / 2;
  const coilMat = new THREE.MeshStandardMaterial({ color: 0xf1f0ea, roughness: 0.46, metalness: 0.04 });
  const filamentPack = new THREE.Mesh(new THREE.CylinderGeometry(28, 28, 23, 36), coilMat);
  filamentPack.rotation.z = Math.PI / 2;
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 40, 16), steel);
  axle.rotation.z = Math.PI / 2;
  spoolGroup.add(flangeL, flangeR, hubCore, filamentPack, axle);
  // Subtle thin filament strand rings for realistic wound spool look
  for (let i = -9; i <= 9; i += 3) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(28.05, 0.55, 6, 36), new THREE.MeshStandardMaterial({ color: 0xd4d2c8, roughness: 0.55 }));
    ring.rotation.y = Math.PI / 2;
    ring.position.x = i;
    spoolGroup.add(ring);
  }
  const ptfe = createFlexingPtfeTube(ptfeMat);
  const spoolMeta = {
    id: 'fdm-spool',
    printerType: 'fdm',
    title: 'Filament Spool & PTFE Guide Tube',
    uses: 'Supplies 1.75 mm thermoplastic filament through a low-friction PTFE tube as ΔE advances.',
    printImpact: 'Consistent filament diameter and dry storage prevent under-extrusion and stringing.',
  };
  tagPart(spoolGroup, spoolMeta);
  tagPart(ptfe.mesh, spoolMeta);
  root.add(spoolArm, spoolGroup, ptfe.mesh);

  const dispose = () => {
    lcd.dispose();
    peiTex.dispose();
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
  };

  return {
    root,
    bedTiltGroup,
    update(sim, machine, dt) {
      const x = clamp(sim.nozzlePoseMm[0], 0, 220);
      const y = clamp(sim.nozzlePoseMm[1], 0, 220);
      const z = clamp(sim.nozzlePoseMm[2], 0, 250);
      const headZ = clamp(110 - y, -110, 110);
      bedCarriageX.position.set(110 - x, 0, 0);
      zBridge.position.set(0, z, 0);
      headY.position.set(0, 0, headZ);
      leftScrew.rotation.y = (z / 8) * Math.PI * 2;
      rightScrew.rotation.y = leftScrew.rotation.y;
      fan.rotation.z += (sim.fanPercent / 100) * 18 * dt;
      spoolGroup.rotation.x = -sim.ePosMm * 0.032;
      ptfe.update(POLE_X + 12, 298, 0, 0, z + 52, headZ);

      const c = machine?.bedCornerOffsets || { frontLeftMm: 0, frontRightMm: 0, backLeftMm: 0, backRightMm: 0 };
      const avg = (c.frontLeftMm + c.frontRightMm + c.backLeftMm + c.backRightMm) * 0.25;
      const zShift = clamp(-(machine?.zOffsetMm || 0) * 2.5, -1.6, 1.6);
      const visY = avg * 14 + zShift;
      const tiltX = ((c.frontLeftMm + c.frontRightMm) - (c.backLeftMm + c.backRightMm)) * 0.5;
      const tiltZ = ((c.frontRightMm + c.backRightMm) - (c.frontLeftMm + c.backLeftMm)) * 0.5;
      const rx = clamp(Math.atan2(tiltX * 14, 184), -0.08, 0.08);
      const rz = clamp(Math.atan2(-tiltZ * 14, 184), -0.08, 0.08);
      bedTiltGroup.position.set(0, visY, 0);
      bedTiltGroup.rotation.set(rx, 0, rz);

      for (const [key, offsetMm, wx, wz] of [
        ['fl', c.frontLeftMm, -92, 92], ['fr', c.frontRightMm, 92, 92],
        ['bl', c.backLeftMm, -92, -92], ['br', c.backRightMm, 92, -92],
      ]) {
        const asm = corners[key];
        const underY = Math.max(-11, visY - 5 + wz * Math.sin(rx) - wx * Math.sin(rz));
        const gapH = clamp(underY + 15.5, 4.5, 24);
        asm.knob.rotation.y = -offsetMm * 32;
        asm.spring.scale.set(1, gapH / 14, 1);
        const shaftLen = Math.max(12, underY + 27.5);
        asm.screw.scale.set(1, shaftLen / 22, 1);
        asm.screw.position.y = underY - shaftLen * 0.5;
      }

      const heatNorm = clamp((sim.nozzleTempActual - 110) / 140, 0, 1);
      nozzleMat.emissive.setHex(0xd97706);
      nozzleMat.emissiveIntensity = heatNorm * 0.35;
      lcd.update(sim.nozzleTempActual, sim.nozzleTempTarget, sim.bedTempActual, sim.bedTempTarget, sim.fanPercent, sim.lifecycleState === 4 ? 'PRINTING' : 'READY');
    },
    dispose,
  };
}
