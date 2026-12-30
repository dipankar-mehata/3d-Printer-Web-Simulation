import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function norm(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  // Strip extra attributes so mergeGeometries never fails on mismatched UV/color attributes
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal') g.deleteAttribute(key);
  }
  g.computeVertexNormals();
  return g;
}

function mergeAndDispose(parts) {
  const merged = mergeGeometries(parts.map(norm));
  parts.forEach((p) => p.dispose());
  return merged;
}

function makeExtrudedBoxWithHole(width, height, depth, holeShape) {
  const shape = new THREE.Shape();
  const hw = width * 0.5;
  const hh = height * 0.5;
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();
  if (holeShape) shape.holes.push(holeShape);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 24 });
  g.translate(0, hh, -depth * 0.5);
  return g;
}

export function buildProceduralSampleGeometry(id) {
  if (id === 'cylinder') {
    const g = new THREE.CylinderGeometry(12, 12, 26, 36);
    g.translate(0, 13, 0);
    const out = norm(g);
    g.dispose();
    return out;
  }

  if (id === 'stepped-block') {
    const s1 = new THREE.BoxGeometry(36, 8, 22);
    s1.translate(0, 4, 0);
    const s2 = new THREE.BoxGeometry(24, 8, 22);
    s2.translate(-6, 12, 0);
    const s3 = new THREE.BoxGeometry(12, 8, 22);
    s3.translate(-12, 20, 0);
    return mergeAndDispose([s1, s2, s3]);
  }

  if (id === 'pyramid') {
    const g = new THREE.ConeGeometry(18, 26, 4);
    g.rotateY(Math.PI / 4);
    g.translate(0, 13, 0);
    const out = norm(g);
    g.dispose();
    return out;
  }

  if (id === 'l-bracket') {
    const base = new THREE.BoxGeometry(36, 6, 26);
    base.translate(0, 3, 0);
    const arm = new THREE.BoxGeometry(8, 32, 26);
    arm.translate(-14, 16, 0);
    const overhang = new THREE.BoxGeometry(24, 6, 20);
    overhang.translate(2, 29, 0);
    return mergeAndDispose([base, arm, overhang]);
  }

  if (id === 'flanged-bushing') {
    const base = new THREE.CylinderGeometry(18, 18, 5, 32);
    base.translate(0, 2.5, 0);
    const shaft = new THREE.CylinderGeometry(9.5, 9.5, 22, 28);
    shaft.translate(0, 13, 0);
    const upperFlange = new THREE.CylinderGeometry(16.5, 16.5, 5, 32);
    upperFlange.translate(0, 24.5, 0);
    return mergeAndDispose([base, shaft, upperFlange]);
  }

  if (id === 'stepped-shaft-housing') {
    const parts = [];
    const base = new THREE.BoxGeometry(44, 6, 26);
    base.translate(0, 3, 0);
    const legL = new THREE.BoxGeometry(8, 22, 26);
    legL.translate(-18, 14, 0);
    const legR = new THREE.BoxGeometry(8, 22, 26);
    legR.translate(18, 14, 0);
    const bridge = new THREE.BoxGeometry(44, 8, 22);
    bridge.translate(0, 26, 0);
    const collar = new THREE.CylinderGeometry(9, 9, 10, 24);
    collar.translate(0, 34, 0);
    parts.push(base, legL, legR, bridge, collar);
    return mergeAndDispose(parts);
  }

  if (id === 'impeller') {
    const parts = [];
    const hub = new THREE.CylinderGeometry(8, 9, 18, 24);
    hub.translate(0, 9, 0);
    const plate = new THREE.CylinderGeometry(24, 24, 3, 32);
    plate.translate(0, 1.5, 0);
    parts.push(hub, plate);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const blade = new THREE.BoxGeometry(16, 13, 2.8);
      blade.rotateY(a + 0.35);
      blade.translate(Math.cos(a) * 14, 9.5, Math.sin(a) * 14);
      parts.push(blade);
      const lip = new THREE.BoxGeometry(7, 2.2, 6);
      lip.rotateY(a + 0.35);
      lip.translate(Math.cos(a) * 19, 16.5, Math.sin(a) * 19);
      parts.push(lip);
    }
    return mergeAndDispose(parts);
  }

  if (id === 'pipe-manifold') {
    const parts = [];
    const base = new THREE.BoxGeometry(34, 5, 22);
    base.translate(0, 2.5, 0);
    const trunk = new THREE.CylinderGeometry(6.5, 7, 22, 20);
    trunk.translate(0, 13.5, 0);
    const crossBar = new THREE.CylinderGeometry(5.5, 5.5, 38, 20);
    crossBar.rotateZ(Math.PI / 2);
    crossBar.translate(0, 23, 0);
    parts.push(base, trunk, crossBar);
    for (const sx of [-19, 19]) {
      const flange = new THREE.CylinderGeometry(8.5, 8.5, 3.5, 20);
      flange.rotateZ(Math.PI / 2);
      flange.translate(sx, 23, 0);
      parts.push(flange);
    }
    const topPort = new THREE.CylinderGeometry(5.5, 5.5, 10, 20);
    topPort.translate(0, 30, 0);
    parts.push(topPort);
    return mergeAndDispose(parts);
  }

  if (id === 'organic-bracket') {
    const parts = [];
    const base = new THREE.BoxGeometry(40, 5, 22);
    base.translate(0, 2.5, 0);
    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-16, 4, 0),
      new THREE.Vector3(-12, 22, 0),
      new THREE.Vector3(0, 30, 0),
      new THREE.Vector3(14, 24, 0),
      new THREE.Vector3(18, 18, 0),
    ]);
    const arch = new THREE.TubeGeometry(archCurve, 28, 4.2, 12, false);
    const mount = new THREE.CylinderGeometry(7, 7, 14, 20);
    mount.rotateX(Math.PI / 2);
    mount.translate(18, 18, 0);
    parts.push(base, arch, mount);
    return mergeAndDispose(parts);
  }

  if (id === 'intricate-housing') {
    const parts = [];
    const floor = new THREE.BoxGeometry(40, 4, 30);
    floor.translate(0, 2, 0);
    parts.push(floor);
    for (const [x, z] of [[-17, -12], [17, -12], [-17, 12], [17, 12]]) {
      const post = new THREE.BoxGeometry(6, 22, 6);
      post.translate(x, 14, z);
      parts.push(post);
    }
    const roof = new THREE.BoxGeometry(42, 4, 32);
    roof.translate(0, 26, 0);
    const dome = new THREE.SphereGeometry(10, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    dome.translate(0, 28, 0);
    const ribL = new THREE.BoxGeometry(36, 4, 3);
    ribL.translate(0, 15, -13);
    const ribR = new THREE.BoxGeometry(36, 4, 3);
    ribR.translate(0, 15, 13);
    parts.push(roof, dome, ribL, ribR);
    return mergeAndDispose(parts);
  }

  if (id === 'lattice-part') {
    const parts = [];
    const base = new THREE.BoxGeometry(32, 3, 32);
    base.translate(0, 1.5, 0);
    parts.push(base);
    const xs = [-12, 0, 12];
    const zs = [-12, 0, 12];
    for (const x of xs) {
      for (const z of zs) {
        const strut = new THREE.CylinderGeometry(1.8, 1.8, 28, 10);
        strut.translate(x, 16, z);
        parts.push(strut);
      }
    }
    for (const y of [10, 20, 30]) {
      for (const z of zs) {
        const bx = new THREE.BoxGeometry(27, 2.6, 2.6);
        bx.translate(0, y, z);
        parts.push(bx);
      }
      for (const x of xs) {
        const bz = new THREE.BoxGeometry(2.6, 2.6, 27);
        bz.translate(x, y, 0);
        parts.push(bz);
      }
    }
    return mergeAndDispose(parts);
  }

  if (id === 'fluidic-manifold') {
    const parts = [];
    const base = new THREE.BoxGeometry(42, 6, 26);
    base.translate(0, 3, 0);
    parts.push(base);
    for (const offset of [-11, 0, 11]) {
      const c = new THREE.CatmullRomCurve3([
        new THREE.Vector3(offset, 5, -9),
        new THREE.Vector3(offset, 20, -5),
        new THREE.Vector3(offset * 0.5, 28, 0),
        new THREE.Vector3(offset, 20, 7),
        new THREE.Vector3(offset, 6, 9),
      ]);
      parts.push(new THREE.TubeGeometry(c, 24, 3.2, 10, false));
    }
    const header = new THREE.BoxGeometry(34, 4, 8);
    header.translate(0, 29, 0);
    parts.push(header);
    return mergeAndDispose(parts);
  }

  if (id === 'interlocking-assembly') {
    const link1 = new THREE.TorusGeometry(13, 3.2, 14, 32);
    link1.translate(-8, 16.2, 0);
    const link2 = new THREE.TorusGeometry(13, 3.2, 14, 32);
    link2.rotateX(Math.PI / 2);
    link2.translate(7, 16.2, 0);
    const pad1 = new THREE.BoxGeometry(10, 2.4, 8);
    pad1.translate(-8, 1.2, 0);
    const pad2 = new THREE.BoxGeometry(10, 2.4, 8);
    pad2.translate(7, 1.2, 0);
    return mergeAndDispose([link1, link2, pad1, pad2]);
  }

  if (id === 'conformal-block') {
    const parts = [];
    const body = new THREE.BoxGeometry(36, 22, 28);
    body.translate(0, 11, 0);
    parts.push(body);
    for (const sx of [-10, 10]) {
      const port = new THREE.CylinderGeometry(4.5, 4.5, 10, 18);
      port.translate(sx, 25, 0);
      parts.push(port);
      const collar = new THREE.CylinderGeometry(6.5, 6.5, 3, 18);
      collar.translate(sx, 29, 0);
      parts.push(collar);
    }
    return mergeAndDispose(parts);
  }

  if (id === 'sloped-gauge') {
    const parts = [];
    const base = new THREE.BoxGeometry(48, 4, 22);
    base.translate(0, 2, 0);
    parts.push(base);
    const angles = [30, 45, 60, 75];
    angles.forEach((deg, idx) => {
      const slab = new THREE.BoxGeometry(8, 26, 14);
      slab.rotateZ((deg * Math.PI) / 180 - Math.PI * 0.5 + 0.2);
      slab.translate(-17 + idx * 11.2, 14, 0);
      parts.push(slab);
    });
    return mergeAndDispose(parts);
  }

  if (id === 'overhang-90-block') {
    const stem = new THREE.BoxGeometry(14, 30, 22);
    stem.translate(-11, 15, 0);
    const arm = new THREE.BoxGeometry(24, 6, 22);
    arm.translate(8, 27, 0);
    return mergeAndDispose([stem, arm]);
  }

  if (id === 'chamfered-45-block') {
    const shape = new THREE.Shape();
    shape.moveTo(-18, 0);
    shape.lineTo(-4, 0);
    shape.lineTo(20, 24);
    shape.lineTo(20, 30);
    shape.lineTo(-18, 30);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 22, bevelEnabled: false });
    g.translate(0, 0, -11);
    const out = norm(g);
    g.dispose();
    return out;
  }

  if (id === 'round-hole-block') {
    const hole = new THREE.Path();
    hole.absarc(0, 0, 8.5, 0, Math.PI * 2, true);
    const g = makeExtrudedBoxWithHole(34, 28, 18, hole);
    const out = norm(g);
    g.dispose();
    return out;
  }

  if (id === 'teardrop-hole-block') {
    const r = 8.5;
    const hole = new THREE.Path();
    const aStart = Math.PI * 0.25;
    const aEnd = Math.PI * 0.75;
    hole.absarc(0, 0, r, aStart, aEnd - Math.PI * 2, true);
    hole.lineTo(0, r * Math.SQRT2);
    hole.closePath();
    const g = makeExtrudedBoxWithHole(34, 28, 18, hole);
    const out = norm(g);
    g.dispose();
    return out;
  }

  const cube = new THREE.BoxGeometry(20, 20, 20);
  cube.translate(0, 10, 0);
  const out = norm(cube);
  cube.dispose();
  return out;
}
