import * as THREE from 'three';
import { FEATURE_CODE } from '../../core/constants.js';
import { clamp } from '../../core/math-utils.js';

function tagPart(obj, info) {
  obj.userData.partInfo = info;
  obj.traverse((c) => { if (!c.userData.partInfo) c.userData.partInfo = info; });
}

function createMaskController() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  let lastKey = '';

  const render = (plan, layerIdx, uvLit) => {
    const key = `${plan?.segments?.length || 0}|${layerIdx}|${uvLit ? 1 : 0}`;
    if (key === lastKey || !ctx) return;
    lastKey = key;
    ctx.fillStyle = uvLit ? '#1a1040' : '#07090f';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = uvLit ? 'rgba(167,139,250,0.85)' : 'rgba(100,116,139,0.35)';
    ctx.lineWidth = uvLit ? 4 : 2;
    ctx.strokeRect(4, 4, size - 8, size - 8);

    if (uvLit && plan && layerIdx >= 0 && layerIdx < plan.layerStartSegment.length) {
      const start = plan.layerStartSegment[layerIdx];
      const end = plan.layerEndSegment[layerIdx];
      const scaleX = size / 192;
      const scaleY = size / 120;
      ctx.strokeStyle = '#ddd6fe';
      ctx.shadowColor = '#a78bfa';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      for (let i = start; i <= end; i++) {
        const seg = plan.segments[i];
        if (!seg || seg.featureType === FEATURE_CODE.TRAVEL) continue;
        ctx.moveTo(seg.x0 * scaleX, seg.y0 * scaleY);
        ctx.lineTo(seg.x1 * scaleX, seg.y1 * scaleY);
      }
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else if (uvLit) {
      ctx.strokeStyle = '#c4b5fd';
      ctx.lineWidth = 6;
      ctx.strokeRect(90, 90, size - 180, size - 180);
    }
    texture.needsUpdate = true;
  };
  render(null, -1, false);
  return { texture, render, dispose: () => texture.dispose() };
}

function createSlaStatusLcd() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  let lastKey = '';
  const update = (matId, layer, total, expS, uvOn) => {
    const key = `${matId}|${layer}/${total}|${expS.toFixed(1)}|${uvOn ? 1 : 0}`;
    if (key === lastKey || !ctx) return;
    lastKey = key;
    ctx.fillStyle = '#0b1018';
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 504, 184);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('SLA 405NM UV RESIN PRINTER', 20, 34);
    ctx.fillStyle = '#8b5cf6';
    ctx.fillRect(20, 44, 472, 2);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '19px monospace';
    ctx.fillText(`RESIN: ${matId}`, 20, 84);
    ctx.fillText(`EXP: ${expS.toFixed(1)}s`, 20, 122);
    ctx.fillText(`L: ${layer}/${total}`, 260, 122);
    ctx.fillStyle = uvOn ? '#c4b5fd' : '#34d399';
    ctx.font = 'bold 19px monospace';
    ctx.fillText(`UV LED: ${uvOn ? 'CURING (ON)' : 'STANDBY'}`, 20, 164);
    tex.needsUpdate = true;
  };
  update('STANDARD', 0, 0, 2.2, false);
  return { texture: tex, update, dispose: () => tex.dispose() };
}

export function buildSlaRig() {
  const root = new THREE.Group();
  root.name = 'SLAPrinterRig';

  const dark = new THREE.MeshStandardMaterial({ color: 0x222630, metalness: 0.62, roughness: 0.34 });
  const alu = new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.86, roughness: 0.22 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 0.94, roughness: 0.14 });
  const clearChassisMat = new THREE.MeshPhysicalMaterial({
    color: 0xcbd5e1, transparent: true, opacity: 0.2, roughness: 0.1, depthWrite: false, side: THREE.DoubleSide,
  });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.45 });
  const uvGlowMat = new THREE.MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.22 });
  const uvRayMat = new THREE.MeshBasicMaterial({
    color: 0x7c3aed, transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });

  // 1. Transparent Lower Optical Body (Exposes UV LED matrix, collimated cone & Z drive coupler)
  const baseChassis = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.BoxGeometry(300, 10, 248), dark);
  floor.position.set(0, -104, 0);
  floor.renderOrder = 0;
  baseChassis.add(floor);
  for (const [w, h, d, x, y, z] of [
    [300, 98, 5, 0, -50, 122],
    [300, 98, 5, 0, -50, -122],
    [5, 98, 244, -148, -50, 0],
    [5, 98, 244, 148, -50, 0],
  ]) {
    const g = new THREE.BoxGeometry(w, h, d);
    const p = new THREE.Mesh(g, clearChassisMat);
    p.position.set(x, y, z);
    p.renderOrder = 4;
    p.raycast = () => {};
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), edgeMat);
    e.position.set(x, y, z);
    e.renderOrder = 4;
    e.raycast = () => {};
    baseChassis.add(p, e);
  }
  const statusLcd = createSlaStatusLcd();
  const lcdBezel = new THREE.Mesh(new THREE.BoxGeometry(118, 42, 6), dark);
  lcdBezel.position.set(0, -78, 127);
  const lcdMesh = new THREE.Mesh(new THREE.PlaneGeometry(108, 34), new THREE.MeshBasicMaterial({ map: statusLcd.texture }));
  lcdMesh.position.set(0, -78, 130.5);
  baseChassis.add(lcdBezel, lcdMesh);
  root.add(baseChassis);

  // 2. Pulsing 405nm UV LED Matrix & Collimated Optical Rays
  const uvGroup = new THREE.Group();
  const pcb = new THREE.Mesh(new THREE.BoxGeometry(200, 4, 140), dark);
  pcb.position.set(0, -76, 0);
  uvGroup.add(pcb);
  for (let gx = -64; gx <= 64; gx += 32) {
    for (let gz = -40; gz <= 40; gz += 40) {
      const led = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 10.5, 6, 12), uvGlowMat);
      led.position.set(gx, -71, gz);
      led.renderOrder = 1;
      uvGroup.add(led);
    }
  }
  const uvCone = new THREE.Mesh(new THREE.CylinderGeometry(102, 86, 70, 4, 1, true), uvRayMat);
  uvCone.rotation.y = Math.PI / 4;
  uvCone.position.set(0, -35, 0);
  uvCone.renderOrder = 2;
  uvGroup.add(uvCone);
  tagPart(uvGroup, {
    id: 'sla-uv-matrix',
    printerType: 'sla',
    title: '405 nm UV LED Matrix & Optics',
    uses: 'Projects collimated ultraviolet light upward through the masking LCD screen.',
    printImpact: 'Exposure duration (s) controls crosslink cure depth and detail sharpness.',
  });
  root.add(uvGroup);

  // 3. Visible Z-Axis Stepper & Coupler
  const zCoupler = new THREE.Group();
  zCoupler.position.set(0, -56, -102);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(10, 10, 22, 16), alu);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 64, 12), steel);
  shaft.position.set(0, 34, 0);
  zCoupler.add(hub, shaft);
  tagPart(zCoupler, {
    id: 'sla-z-drive',
    printerType: 'sla',
    title: 'Z-Axis Stepper & Drive Coupler',
    uses: 'Rotates the precision leadscrew to plunge and peel cured resin layers.',
    printImpact: 'Zero-backlash motion ensures crisp, repeatable micron-level layer steps.',
  });
  root.add(zCoupler);

  // 4. Monochrome Masking LCD Screen (UNOBSTRUCTED — no solid base box covering it!)
  const maskCtrl = createMaskController();
  const maskMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(196, 124),
    new THREE.MeshBasicMaterial({ map: maskCtrl.texture }),
  );
  maskMesh.rotation.x = -Math.PI / 2;
  maskMesh.position.set(0, 0.3, 0);
  maskMesh.renderOrder = 2;
  tagPart(maskMesh, {
    id: 'sla-lcd-mask',
    printerType: 'sla',
    title: 'Monochrome Masking LCD Screen',
    uses: 'Dynamic optical shutter flashing exact 2D layer silhouettes for UV curing.',
    printImpact: 'Determines crisp X-Y pixel accuracy on every cured photopolymer layer.',
  });
  root.add(maskMesh);

  // 5. Enlarged Resin Vat with Crystal-Clear See-Through Photopolymer Resin
  const vat = new THREE.Group();
  const clearVatWallMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe, transparent: true, opacity: 0.16, roughness: 0.08, depthWrite: false, side: THREE.DoubleSide,
  });
  const resinMat = new THREE.MeshPhysicalMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.30,
    roughness: 0.06,
    metalness: 0.02,
    depthWrite: false,
  });
  const meniscusMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  // Generous 236 x 164 x 36 mm liquid inside 252 x 180 x 44 mm clear walls (well clear of 192 x 120 mm plate)
  const resin = new THREE.Mesh(new THREE.BoxGeometry(236, 36, 164), resinMat);
  resin.position.set(0, 18.6, 0);
  resin.renderOrder = 3;
  resin.raycast = () => {};
  const meniscus = new THREE.Mesh(new THREE.PlaneGeometry(236, 164), meniscusMat);
  meniscus.rotation.x = -Math.PI / 2;
  meniscus.position.set(0, 36.6, 0);
  meniscus.renderOrder = 3;
  meniscus.raycast = () => {};
  vat.add(resin, meniscus);

  // 4-bar hollow base gasket frame (NEVER covers the monochrome LCD mask!)
  for (const [w, d, x, z] of [[256, 10, 0, 86], [256, 10, 0, -86], [10, 162, -123, 0], [10, 162, 123, 0]]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 4, d), dark);
    bar.position.set(x, 0.5, z);
    bar.renderOrder = 1;
    vat.add(bar);
  }
  for (const [w, d, x, z] of [[252, 8, 0, 86], [252, 8, 0, -86], [8, 164, -122, 0], [8, 164, 122, 0]]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 44, d), clearVatWallMat);
    wall.position.set(x, 22, z);
    wall.renderOrder = 4;
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(wall.geometry), edgeMat);
    e.raycast = () => {};
    wall.add(e);
    vat.add(wall);
  }
  tagPart(vat, {
    id: 'sla-vat',
    printerType: 'sla',
    title: 'Enlarged Clear Resin Vat & FEP Film',
    uses: 'Holds crystal-clear liquid photopolymer resin atop a low-stick release film.',
    printImpact: 'Generous tank clearance prevents wall clipping & lowers suction peel forces.',
  });
  root.add(vat);

  // 6. Rigid Z Column, Dual Guide Rails & Inverted Build Plate
  const zCol = new THREE.Mesh(new THREE.BoxGeometry(46, 260, 24), dark);
  zCol.position.set(0, 130, -112);
  const zScrew = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 250, 14), steel);
  zScrew.position.set(0, 125, -98);
  for (const rx of [-16, 16]) {
    const r = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 250, 12), steel);
    r.position.set(rx, 125, -98);
    root.add(r);
  }
  root.add(zCol, zScrew);

  const buildArm = new THREE.Group();
  buildArm.position.set(0, 56, 0);
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(46, 26, 22), alu);
  saddle.position.set(0, 28, -98);
  const boom = new THREE.Mesh(new THREE.BoxGeometry(32, 16, 108), dark);
  boom.position.set(0, 28, -46);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(188, 7, 116), alu);
  plate.position.set(0, 3.5, 0);
  const undersideAnchor = new THREE.Object3D();
  undersideAnchor.position.set(0, 0, 0);
  buildArm.add(saddle, boom, plate, undersideAnchor);
  tagPart(buildArm, {
    id: 'sla-build-plate',
    printerType: 'sla',
    title: 'Inverted Metallic Z Build Plate',
    uses: 'Submerges upside down into the clear resin vat and lifts cured layers step by step.',
    printImpact: 'Bottom exposure bonds Layer 0 firmly to avoid print detachment.',
  });
  root.add(buildArm);

  // 7. Ultra-Clear Amber UV Hood
  const hoodMat = new THREE.MeshStandardMaterial({
    color: 0xd97706, transparent: true, opacity: 0.08, roughness: 0.1, depthWrite: false, side: THREE.DoubleSide,
  });
  const uvHood = new THREE.Group();
  const hFront = new THREE.Mesh(new THREE.BoxGeometry(298, 264, 3), hoodMat);
  hFront.position.set(0, 132, 120);
  hFront.raycast = () => {};
  const hTop = new THREE.Mesh(new THREE.BoxGeometry(298, 3, 244), hoodMat);
  hTop.position.set(0, 264, 0);
  hTop.raycast = () => {};
  uvHood.add(hFront, hTop);
  uvHood.renderOrder = 5;
  root.add(uvHood);

  return {
    root,
    undersideAnchor,
    update(sim, slaCfg, plan) {
      const z = clamp(sim.nozzlePoseMm[2] || 56, 0.5, 200);
      buildArm.position.y = z;
      const rot = (z / 4) * Math.PI * 2;
      zScrew.rotation.y = rot;
      zCoupler.rotation.y = rot;
      uvHood.visible = slaCfg?.uvHoodClosed !== false;
      const flash = 0.5 + 0.5 * Math.sin(performance.now() * 0.028);
      uvGlowMat.opacity = sim.uvActive ? 0.44 + 0.56 * flash : 0.16;
      uvRayMat.opacity = sim.uvActive ? 0.2 + 0.42 * flash : 0.0;
      maskCtrl.render(plan, sim.activeMaskLayer, sim.uvActive);
      statusLcd.update(
        slaCfg?.material || 'STANDARD',
        sim.currentLayer || 0,
        plan?.totalLayers || 0,
        slaCfg?.exposureTimeS ?? 2.2,
        sim.uvActive,
      );
    },
    dispose() {
      maskCtrl.dispose();
      statusLcd.dispose();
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
