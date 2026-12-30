import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const CREATOR_SHAPES = [
  { id: 'box', label: 'Cube / Box' },
  { id: 'cylinder', label: 'Cylinder' },
  { id: 'cone', label: 'Cone' },
  { id: 'sphere', label: 'Sphere' },
  { id: 'torus', label: 'Ring / Torus' },
  { id: 'arch', label: 'Overhang Arch' },
  { id: 'l-bracket', label: 'L-Bracket' },
  { id: 'pyramid', label: 'Pyramid' },
  { id: 'pipe', label: 'Hollow Tube' },
  { id: 'prism', label: 'Hex Prism' },
];

let nextObjSeq = 1;

export function createParametricObject(shape, role = 'solid', offsetMm = [0, 0, 0]) {
  const id = `obj-${nextObjSeq++}`;
  const label = `${CREATOR_SHAPES.find((s) => s.id === shape)?.label || shape} ${role === 'hole' ? '(Hole)' : ''}`.trim();
  return {
    id,
    name: label,
    shape,
    role,
    positionMm: [offsetMm[0], offsetMm[1], offsetMm[2]],
    rotationDeg: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
  };
}

export function buildCreatorPrimitiveGeometry(shape) {
  let g;
  switch (shape) {
    case 'cylinder':
      g = new THREE.CylinderGeometry(10, 10, 22, 24);
      g.translate(0, 11, 0);
      break;
    case 'cone':
      g = new THREE.ConeGeometry(12, 26, 24);
      g.translate(0, 13, 0);
      break;
    case 'sphere':
      g = new THREE.SphereGeometry(12, 24, 16);
      g.translate(0, 12, 0);
      break;
    case 'torus':
      g = new THREE.TorusGeometry(10, 3.6, 12, 28);
      g.rotateX(Math.PI / 2);
      g.translate(0, 3.6, 0);
      break;
    case 'arch': {
      const l = new THREE.BoxGeometry(8, 22, 16);
      l.translate(-12, 11, 0);
      const r = new THREE.BoxGeometry(8, 22, 16);
      r.translate(12, 11, 0);
      const t = new THREE.BoxGeometry(32, 6, 16);
      t.translate(0, 25, 0);
      const merged = mergeGeometries([
        l.toNonIndexed(),
        r.toNonIndexed(),
        t.toNonIndexed(),
      ]);
      l.dispose();
      r.dispose();
      t.dispose();
      merged.computeVertexNormals();
      return merged;
    }
    case 'l-bracket': {
      const b = new THREE.BoxGeometry(28, 6, 18);
      b.translate(0, 3, 0);
      const v = new THREE.BoxGeometry(6, 24, 18);
      v.translate(-11, 12, 0);
      const merged = mergeGeometries([b.toNonIndexed(), v.toNonIndexed()]);
      b.dispose();
      v.dispose();
      merged.computeVertexNormals();
      return merged;
    }
    case 'pyramid':
      g = new THREE.ConeGeometry(13, 24, 4);
      g.rotateY(Math.PI / 4);
      g.translate(0, 12, 0);
      break;
    case 'pipe':
      g = new THREE.CylinderGeometry(11, 11, 22, 24, 1, true);
      g.translate(0, 11, 0);
      break;
    case 'prism':
      g = new THREE.CylinderGeometry(11, 11, 22, 6);
      g.translate(0, 11, 0);
      break;
    default:
      g = new THREE.BoxGeometry(20, 20, 20);
      g.translate(0, 10, 0);
      break;
  }
  const out = g.index ? g.toNonIndexed() : g.clone();
  g.dispose();
  out.computeVertexNormals();
  return out;
}

export function bakeCreatorAssemblyGeometry(objects) {
  const solids = objects.filter((o) => o.visible !== false && o.role !== 'hole');
  if (solids.length === 0) return null;
  const parts = [];
  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();

  for (const obj of solids) {
    const g = buildCreatorPrimitiveGeometry(obj.shape);
    pos.set(obj.positionMm[0], obj.positionMm[2], -obj.positionMm[1]);
    euler.set(
      (obj.rotationDeg[0] * Math.PI) / 180,
      (obj.rotationDeg[1] * Math.PI) / 180,
      (obj.rotationDeg[2] * Math.PI) / 180,
    );
    quat.setFromEuler(euler);
    scl.set(Math.max(0.1, obj.scale[0]), Math.max(0.1, obj.scale[1]), Math.max(0.1, obj.scale[2]));
    mat.compose(pos, quat, scl);
    g.applyMatrix4(mat);
    parts.push(g);
  }

  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!merged) return null;
  merged.computeVertexNormals();
  merged.computeBoundingBox();
  return merged;
}
