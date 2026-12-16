import * as THREE from 'three';
import Module, { type Manifold, type ManifoldToplevel } from 'manifold-3d';
import manifoldWasmUrl from 'manifold-3d/manifold.wasm?url';

export type CustomShapeKind =
  | 'box'
  | 'cylinder'
  | 'cone'
  | 'sphere'
  | 'torus'
  | 'tube'
  | 'prism'
  | 'wedge'
  | 'arch'
  | 'plate'
  | 'baked';

export type CustomObjectRole = 'solid' | 'hole';

export type BooleanOperationType = 'union' | 'subtract' | 'intersect';

export interface CustomObjectItem {
  id: string;
  name: string;
  kind: CustomShapeKind;
  role: CustomObjectRole;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  wallThicknessMm: number;
  sides: number;
  /** Printer XY offset relative to bed center (0,0) and bottom Z in mm */
  positionMm: [number, number, number];
  rotationDeg: [number, number, number];
  scale: [number, number, number];
  visible: boolean;
  locked: boolean;
  bakedPositions?: Float32Array;
}

export interface LegacyCreatorShapeParams {
  kind: 'cube' | 'cylinder' | 'cone' | 'sphere' | 'arch' | 'bracket';
  widthMm: number;
  depthMm: number;
  heightMm: number;
  wallThicknessMm: number;
}

export interface CustomAssemblyResult {
  buffer: ArrayBuffer;
  displayName: string;
  triangleCount: number;
  centerOffsetMm: [number, number];
  boundsPrinterMm: [number, number, number, number, number, number];
  usedCsg: boolean;
}

const SHAPE_LABELS: Record<CustomShapeKind, string> = {
  box: 'Box',
  cylinder: 'Cylinder',
  cone: 'Cone',
  sphere: 'Sphere',
  torus: 'Torus',
  tube: 'Hollow Tube',
  prism: 'Prism',
  wedge: 'Wedge Ramp',
  arch: 'Overhang Arch',
  plate: 'Rounded Plate',
  baked: 'Boolean Mesh',
};

let manifoldInitPromise: Promise<ManifoldToplevel | null> | null = null;

async function getManifoldModule(): Promise<ManifoldToplevel | null> {
  if (!manifoldInitPromise) {
    manifoldInitPromise = (async () => {
      try {
        const isVitest =
          typeof process !== 'undefined' && Boolean((process as { env?: Record<string, string> }).env?.VITEST);
        const mod = await Module(
          isVitest
            ? undefined
            : {
                locateFile: () => manifoldWasmUrl,
              },
        );
        mod.setup();
        return mod;
      } catch {
        return null;
      }
    })();
  }
  return manifoldInitPromise;
}

export function createDefaultCustomObject(
  kind: CustomShapeKind,
  indexNumber: number,
  role: CustomObjectRole = 'solid',
): CustomObjectItem {
  const label = SHAPE_LABELS[kind] ?? 'Shape';
  const offset = ((indexNumber - 1) % 5) * 6;
  return {
    id: `obj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: `${label}${role === 'hole' ? ' Hole' : ''} ${indexNumber}`,
    kind,
    role,
    widthMm: kind === 'plate' ? 48 : kind === 'torus' ? 36 : 28,
    depthMm: kind === 'plate' ? 40 : kind === 'torus' ? 36 : 28,
    heightMm: kind === 'plate' ? 6 : kind === 'torus' ? 12 : 22,
    wallThicknessMm: 3,
    sides: 6,
    positionMm: [offset - (offset > 0 ? 10 : 0), 0, 0],
    rotationDeg: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
  };
}

function createExtrudedShapeZUp(shape: THREE.Shape, depthMm: number, curveSegments = 24): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: depthMm,
    bevelEnabled: false,
    curveSegments,
    steps: 1,
  });
  return geo;
}

/**
 * Builds local closed watertight Z-up geometry centered horizontally on (0, 0)
 * with base resting at local z = 0..heightMm.
 */
export function buildPrimitiveLocalZUp(item: CustomObjectItem): THREE.BufferGeometry {
  const w = Math.max(2, Math.min(200, Number.isFinite(item.widthMm) ? item.widthMm : 28));
  const d = Math.max(2, Math.min(200, Number.isFinite(item.depthMm) ? item.depthMm : 28));
  const h = Math.max(2, Math.min(220, Number.isFinite(item.heightMm) ? item.heightMm : 22));
  const wall = Math.max(1.2, Math.min(Math.min(w, d) * 0.44, Number.isFinite(item.wallThicknessMm) ? item.wallThicknessMm : 3));
  const sides = Math.max(3, Math.min(32, Math.round(Number.isFinite(item.sides) ? item.sides : 6)));

  if (item.kind === 'baked' && item.bakedPositions && item.bakedPositions.length >= 9) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(item.bakedPositions), 3));
    geo.computeVertexNormals();
    return geo;
  }

  if (item.kind === 'cylinder') {
    const r = Math.min(w, d) * 0.5;
    const g = new THREE.CylinderGeometry(r, r, h, 36);
    g.rotateX(Math.PI / 2);
    g.scale(w / (2 * r), d / (2 * r), 1);
    g.translate(0, 0, h * 0.5);
    return g;
  }

  if (item.kind === 'cone') {
    const r = Math.min(w, d) * 0.5;
    const g = new THREE.CylinderGeometry(0.25, r, h, 36);
    g.rotateX(Math.PI / 2);
    g.scale(w / (2 * r), d / (2 * r), 1);
    g.translate(0, 0, h * 0.5);
    return g;
  }

  if (item.kind === 'sphere') {
    const r = 10;
    const g = new THREE.SphereGeometry(r, 28, 18);
    g.scale(w / (2 * r), d / (2 * r), h / (2 * r));
    g.translate(0, 0, h * 0.5);
    return g;
  }

  if (item.kind === 'torus') {
    const minorR = Math.max(1.2, Math.min(h * 0.5, Math.min(w, d) * 0.22, wall));
    const majorR = Math.max(minorR + 1.5, Math.min(w, d) * 0.5 - minorR);
    const g = new THREE.TorusGeometry(majorR, minorR, 18, 40);
    g.scale(w / (2 * (majorR + minorR)), d / (2 * (majorR + minorR)), h / (2 * minorR));
    g.translate(0, 0, h * 0.5);
    return g;
  }

  if (item.kind === 'tube') {
    const outerR = Math.max(3, Math.min(w, d) * 0.5);
    const innerR = Math.max(0.8, outerR - wall);
    const outer = new THREE.Shape();
    outer.absarc(0, 0, outerR, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
    outer.holes.push(hole);
    const g = createExtrudedShapeZUp(outer, h, 36);
    g.scale(w / (2 * outerR), d / (2 * outerR), 1);
    return g;
  }

  if (item.kind === 'prism') {
    const r = Math.min(w, d) * 0.5;
    const g = new THREE.CylinderGeometry(r, r, h, sides);
    g.rotateX(Math.PI / 2);
    g.scale(w / (2 * r), d / (2 * r), 1);
    g.translate(0, 0, h * 0.5);
    return g;
  }

  if (item.kind === 'wedge') {
    const s = new THREE.Shape();
    s.moveTo(-w * 0.5, 0);
    s.lineTo(w * 0.5, 0);
    s.lineTo(w * 0.5, h);
    s.closePath();
    const g = createExtrudedShapeZUp(s, d, 4);
    g.translate(0, 0, -d * 0.5);
    g.rotateX(Math.PI / 2); // XY tri extruded Z -> XZ slope extruded along Y, minZ = 0
    return g;
  }

  if (item.kind === 'arch') {
    // Watertight U-arch outline extruded cleanly in 1 piece
    const pillarW = Math.min(w * 0.3, Math.max(3.5, wall * 2.1));
    const bridgeH = Math.max(2.5, Math.min(h * 0.34, wall * 1.6));
    const pillarH = Math.max(2, h - bridgeH);
    const s = new THREE.Shape();
    s.moveTo(-w * 0.5, 0);
    s.lineTo(-w * 0.5 + pillarW, 0);
    s.lineTo(-w * 0.5 + pillarW, pillarH);
    s.lineTo(w * 0.5 - pillarW, pillarH);
    s.lineTo(w * 0.5 - pillarW, 0);
    s.lineTo(w * 0.5, 0);
    s.lineTo(w * 0.5, h);
    s.lineTo(-w * 0.5, h);
    s.closePath();
    const g = createExtrudedShapeZUp(s, d, 4);
    g.translate(0, 0, -d * 0.5);
    g.rotateX(Math.PI / 2);
    return g;
  }

  if (item.kind === 'plate') {
    const cr = Math.min(w, d) * 0.16;
    const hw = w * 0.5;
    const hd = d * 0.5;
    const s = new THREE.Shape();
    s.moveTo(-hw + cr, -hd);
    s.lineTo(hw - cr, -hd);
    s.quadraticCurveTo(hw, -hd, hw, -hd + cr);
    s.lineTo(hw, hd - cr);
    s.quadraticCurveTo(hw, hd, hw - cr, hd);
    s.lineTo(-hw + cr, hd);
    s.quadraticCurveTo(-hw, hd, -hw, hd - cr);
    s.lineTo(-hw, -hd + cr);
    s.quadraticCurveTo(-hw, -hd, -hw + cr, -hd);
    return createExtrudedShapeZUp(s, h, 16);
  }

  // Default 'box'
  const g = new THREE.BoxGeometry(w, d, h);
  g.translate(0, 0, h * 0.5);
  return g;
}

/**
 * Converts a Three.js Y-up transform state or Z-up CustomObjectItem into a Z-up Matrix4.
 * Rotation order mirrors Y-up Three.js transforms mapped cleanly onto Z-up geometry.
 */
export function buildZUpMatrixForObject(item: CustomObjectItem): THREE.Matrix4 {
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(Number.isFinite(item.rotationDeg[0]) ? item.rotationDeg[0] : 0),
    THREE.MathUtils.degToRad(Number.isFinite(item.rotationDeg[2]) ? item.rotationDeg[2] : 0),
    THREE.MathUtils.degToRad(Number.isFinite(item.rotationDeg[1]) ? item.rotationDeg[1] : 0),
    'XYZ',
  );
  const q = new THREE.Quaternion().setFromEuler(euler);
  const scale = new THREE.Vector3(
    Math.max(0.1, Number.isFinite(item.scale[0]) ? item.scale[0] : 1),
    Math.max(0.1, Number.isFinite(item.scale[2]) ? item.scale[2] : 1),
    Math.max(0.1, Number.isFinite(item.scale[1]) ? item.scale[1] : 1),
  );
  const pos = new THREE.Vector3(
    Number.isFinite(item.positionMm[0]) ? item.positionMm[0] : 0,
    Number.isFinite(item.positionMm[1]) ? item.positionMm[1] : 0,
    Number.isFinite(item.positionMm[2]) ? item.positionMm[2] : 0,
  );
  return new THREE.Matrix4().compose(pos, q, scale);
}

/**
 * Welds split triangle vertices cleanly into indexed position + triVerts arrays for Manifold CSG.
 */
function weldGeometryToManifoldBuffers(geometry: THREE.BufferGeometry): {
  vertProperties: Float32Array;
  triVerts: Uint32Array;
} {
  const nonIdx = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = nonIdx.attributes.position!;
  const triCount = Math.floor(pos.count / 3);

  const vertMap = new Map<string, number>();
  const verts: number[] = [];
  const tris: number[] = [];
  const SCALE = 2000;

  const getIndex = (x: number, y: number, z: number): number => {
    const key = `${Math.round(x * SCALE)},${Math.round(y * SCALE)},${Math.round(z * SCALE)}`;
    const existing = vertMap.get(key);
    if (existing !== undefined) return existing;
    const idx = verts.length / 3;
    vertMap.set(key, idx);
    verts.push(x, y, z);
    return idx;
  };

  for (let t = 0; t < triCount; t++) {
    const base = t * 3;
    const i0 = getIndex(pos.getX(base), pos.getY(base), pos.getZ(base));
    const i1 = getIndex(pos.getX(base + 1), pos.getY(base + 1), pos.getZ(base + 1));
    const i2 = getIndex(pos.getX(base + 2), pos.getY(base + 2), pos.getZ(base + 2));
    if (i0 !== i1 && i1 !== i2 && i0 !== i2) {
      tris.push(i0, i1, i2);
    }
  }

  if (nonIdx !== geometry) nonIdx.dispose();
  return {
    vertProperties: new Float32Array(verts),
    triVerts: new Uint32Array(tris),
  };
}

function manifoldToPositionsAndStl(
  manifold: Manifold,
): { positions: Float32Array; buffer: ArrayBuffer; triangleCount: number } {
  const out = manifold.getMesh();
  const triCount = Math.floor(out.triVerts.length / 3);
  const positions = new Float32Array(triCount * 9);
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = out.triVerts[t * 3 + k]!;
      const dst = (t * 3 + k) * 3;
      const src = vi * out.numProp;
      positions[dst] = out.vertProperties[src]!;
      positions[dst + 1] = out.vertProperties[src + 1]!;
      positions[dst + 2] = out.vertProperties[src + 2]!;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const buffer = geometryToBinaryStl(geo);
  geo.dispose();
  return { positions, buffer, triangleCount: triCount };
}

function tryBuildManifoldForItem(
  mod: ManifoldToplevel,
  item: CustomObjectItem,
): Manifold | null {
  const local = buildPrimitiveLocalZUp(item);
  local.applyMatrix4(buildZUpMatrixForObject(item));
  const welded = weldGeometryToManifoldBuffers(local);
  local.dispose();
  if (welded.triVerts.length < 12) return null;

  try {
    const mesh = new mod.Mesh({
      numProp: 3,
      vertProperties: welded.vertProperties,
      triVerts: welded.triVerts,
    });
    mesh.merge();
    const m = new mod.Manifold(mesh);
    if (m.isEmpty() || m.numTri() === 0) {
      m.delete();
      return null;
    }
    return m;
  } catch {
    return null;
  }
}

export function geometryToBinaryStl(geometry: THREE.BufferGeometry): ArrayBuffer {
  const nonIdx = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = nonIdx.attributes.position!;
  const triCount = Math.floor(pos.count / 3);
  const buf = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buf);
  view.setUint32(80, triCount, true);

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const n = new THREE.Vector3();

  let offset = 84;
  for (let t = 0; t < triCount; t++) {
    const i = t * 3;
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    n.crossVectors(ab, ac).normalize();

    view.setFloat32(offset, n.x, true);
    view.setFloat32(offset + 4, n.y, true);
    view.setFloat32(offset + 8, n.z, true);
    offset += 12;

    for (const v of [a, b, c]) {
      view.setFloat32(offset, v.x, true);
      view.setFloat32(offset + 4, v.y, true);
      view.setFloat32(offset + 8, v.z, true);
      offset += 12;
    }
    view.setUint16(offset, 0, true);
    offset += 2;
  }

  if (nonIdx !== geometry) nonIdx.dispose();
  return buf;
}

function mergeNonIndexedGeometriesFallback(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIdxList = geos.map((g) => {
    const ni = g.index ? g.toNonIndexed() : g;
    totalVerts += ni.attributes.position!.count;
    return ni;
  });
  const merged = new Float32Array(totalVerts * 3);
  let off = 0;
  for (const ni of nonIdxList) {
    const arr = ni.attributes.position!.array as Float32Array;
    merged.set(arr, off);
    off += arr.length;
    ni.dispose();
  }
  for (const g of geos) {
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(merged, 3));
  return out;
}

/**
 * Evaluates full Solid (+) Union minus Hole (-) Subtract CSG using Manifold-3D WASM,
 * grounding minZ strictly to 0.0 and returning a watertight printable Binary STL + center offset.
 */
export async function buildCustomObjectsAssemblyStl(
  objects: CustomObjectItem[],
): Promise<CustomAssemblyResult> {
  const visibleSolids = objects.filter((o) => o.visible && o.role === 'solid');
  const visibleHoles = objects.filter((o) => o.visible && o.role === 'hole');
  const sourceSolids =
    visibleSolids.length > 0 ? visibleSolids : [createDefaultCustomObject('box', 1)];

  const mod = await getManifoldModule();
  if (mod) {
    const solidManifolds: Manifold[] = [];
    const holeManifolds: Manifold[] = [];
    let combined: Manifold | null = null;
    try {
      for (const item of sourceSolids) {
        const m = tryBuildManifoldForItem(mod, item);
        if (m) solidManifolds.push(m);
      }
      if (solidManifolds.length > 0) {
        combined = mod.Manifold.union(solidManifolds);
        for (const item of visibleHoles) {
          const hm = tryBuildManifoldForItem(mod, item);
          if (hm) holeManifolds.push(hm);
        }
        if (holeManifolds.length > 0) {
          const holesUnion = mod.Manifold.union(holeManifolds);
          const next = combined.subtract(holesUnion);
          holesUnion.delete();
          combined.delete();
          combined = next;
        }
        if (!combined.isEmpty() && combined.numTri() > 0) {
          const bb = combined.boundingBox();
          const groundShiftZ = -bb.min[2];
          if (Math.abs(groundShiftZ) > 0.001) {
            const grounded = combined.translate([0, 0, groundShiftZ]);
            combined.delete();
            combined = grounded;
          }
          const finalBb = combined.boundingBox();
          const cx = (finalBb.min[0] + finalBb.max[0]) * 0.5;
          const cy = (finalBb.min[1] + finalBb.max[1]) * 0.5;
          const { buffer, triangleCount } = manifoldToPositionsAndStl(combined);
          const name =
            sourceSolids.length === 1 && holeManifolds.length === 0
              ? sourceSolids[0]!.name
              : `Custom Assembly (${sourceSolids.length} solid${holeManifolds.length > 0 ? ` - ${holeManifolds.length} hole` : ''})`;
          return {
            buffer,
            displayName: name,
            triangleCount,
            centerOffsetMm: [cx, cy],
            boundsPrinterMm: [
              finalBb.min[0],
              finalBb.min[1],
              finalBb.min[2],
              finalBb.max[0],
              finalBb.max[1],
              finalBb.max[2],
            ],
            usedCsg: true,
          };
        }
      }
    } finally {
      for (const m of solidManifolds) m.delete();
      for (const m of holeManifolds) m.delete();
      combined?.delete();
    }
  }

  // Fallback raw geometry union when running in environments without Manifold WASM
  const fallbackGeos = sourceSolids.map((item) => {
    const g = buildPrimitiveLocalZUp(item);
    g.applyMatrix4(buildZUpMatrixForObject(item));
    return g;
  });
  const merged = mergeNonIndexedGeometriesFallback(fallbackGeos);
  merged.computeBoundingBox();
  const box = merged.boundingBox!;
  if (Math.abs(box.min.z) > 0.001) {
    merged.translate(0, 0, -box.min.z);
    merged.computeBoundingBox();
  }
  const fbox = merged.boundingBox!;
  const pos = merged.attributes.position!;
  const triCount = Math.floor(pos.count / 3);
  const buffer = geometryToBinaryStl(merged);
  merged.dispose();

  return {
    buffer,
    displayName: sourceSolids.length === 1 ? sourceSolids[0]!.name : `Custom Assembly (${sourceSolids.length})`,
    triangleCount: triCount,
    centerOffsetMm: [(fbox.min.x + fbox.max.x) * 0.5, (fbox.min.y + fbox.max.y) * 0.5],
    boundsPrinterMm: [fbox.min.x, fbox.min.y, fbox.min.z, fbox.max.x, fbox.max.y, fbox.max.z],
    usedCsg: false,
  };
}

/**
 * Applies an explicit destructive CSG Boolean bake ('union', 'subtract', 'intersect')
 * on visible scene objects (or explicit target subset), returning a watertight 'baked' CustomObjectItem.
 */
export async function applyBooleanBakeAsync(
  objects: CustomObjectItem[],
  selectedId: string | null,
  op: BooleanOperationType,
): Promise<CustomObjectItem | null> {
  const mod = await getManifoldModule();
  if (!mod) return null;

  const visible = objects.filter((o) => o.visible);
  if (visible.length < 2) return null;

  const manifolds: Manifold[] = [];
  let result: Manifold | null = null;
  try {
    if (op === 'subtract') {
      const solids = visible.filter((o) => o.role === 'solid');
      const holes = visible.filter((o) => o.role === 'hole');
      const baseList = solids.length > 0 ? solids : [visible[0]!];
      const cutList = holes.length > 0 ? holes : visible.filter((o) => o.id !== baseList[0]!.id);
      if (cutList.length === 0) return null;

      const baseMs: Manifold[] = [];
      const cutMs: Manifold[] = [];
      for (const s of baseList) {
        const m = tryBuildManifoldForItem(mod, s);
        if (m) {
          baseMs.push(m);
          manifolds.push(m);
        }
      }
      for (const c of cutList) {
        const m = tryBuildManifoldForItem(mod, c);
        if (m) {
          cutMs.push(m);
          manifolds.push(m);
        }
      }
      if (baseMs.length === 0 || cutMs.length === 0) return null;
      const uBase = mod.Manifold.union(baseMs);
      const uCut = mod.Manifold.union(cutMs);
      result = uBase.subtract(uCut);
      uBase.delete();
      uCut.delete();
    } else if (op === 'intersect') {
      const targets = selectedId
        ? visible.filter((o) => o.id === selectedId || o.role === 'solid').slice(0, 2)
        : visible.slice(0, 2);
      for (const t of targets) {
        const m = tryBuildManifoldForItem(mod, t);
        if (m) {
          manifolds.push(m);
        }
      }
      if (manifolds.length < 2) return null;
      result = mod.Manifold.intersection(manifolds);
    } else {
      for (const item of visible) {
        const m = tryBuildManifoldForItem(mod, item);
        if (m) manifolds.push(m);
      }
      if (manifolds.length === 0) return null;
      result = mod.Manifold.union(manifolds);
    }

    if (!result || result.isEmpty() || result.numTri() === 0) return null;
    const bb = result.boundingBox();
    const cx = (bb.min[0] + bb.max[0]) * 0.5;
    const cy = (bb.min[1] + bb.max[1]) * 0.5;
    const minZ = bb.min[2];
    // Re-center local baked positions horizontally around (0,0) with bottom at 0 so item positionMm stays exact
    const centered = result.translate([-cx, -cy, -minZ]);
    result.delete();
    result = centered;

    const { positions } = manifoldToPositionsAndStl(result);
    return {
      id: `baked-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Boolean ${op.charAt(0).toUpperCase() + op.slice(1)}`,
      kind: 'baked',
      role: 'solid',
      widthMm: Math.max(4, Math.round((bb.max[0] - bb.min[0]) * 10) / 10),
      depthMm: Math.max(4, Math.round((bb.max[1] - bb.min[1]) * 10) / 10),
      heightMm: Math.max(2, Math.round((bb.max[2] - bb.min[2]) * 10) / 10),
      wallThicknessMm: 3,
      sides: 6,
      positionMm: [Math.round(cx * 10) / 10, Math.round(cy * 10) / 10, Math.max(0, Math.round(minZ * 10) / 10)],
      rotationDeg: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      locked: false,
      bakedPositions: positions,
    };
  } finally {
    for (const m of manifolds) m.delete();
    result?.delete();
  }
}

/**
 * Legacy single-object STL builder preserved for existing benchmark tests and callers.
 */
export function buildParametricShapeStl(params: LegacyCreatorShapeParams): {
  buffer: ArrayBuffer;
  displayName: string;
} {
  const mappedKind: CustomShapeKind =
    params.kind === 'cube' ? 'box' : params.kind === 'bracket' ? 'arch' : params.kind;
  const item: CustomObjectItem = {
    id: 'legacy-shape',
    name: mappedKind,
    kind: mappedKind,
    role: 'solid',
    widthMm: params.widthMm,
    depthMm: params.depthMm,
    heightMm: params.heightMm,
    wallThicknessMm: params.wallThicknessMm,
    sides: 6,
    positionMm: [0, 0, 0],
    rotationDeg: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
  };
  const geo = buildPrimitiveLocalZUp(item);
  const buffer = geometryToBinaryStl(geo);
  geo.dispose();
  const labelMap: Record<LegacyCreatorShapeParams['kind'], string> = {
    cube: 'Custom Block',
    cylinder: 'Custom Cylinder',
    cone: 'Custom Cone',
    sphere: 'Custom Dome',
    arch: 'Overhang Arch',
    bracket: 'Cantilever Bracket',
  };
  return {
    buffer,
    displayName: `${labelMap[params.kind]} (${Math.round(params.widthMm)}×${Math.round(params.depthMm)}×${Math.round(params.heightMm)}mm)`,
  };
}
