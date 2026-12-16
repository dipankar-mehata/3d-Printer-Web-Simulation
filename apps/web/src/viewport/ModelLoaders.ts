import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { MeshBVH } from 'three-mesh-bvh';
import type {
  StlWorkerError,
  StlWorkerProgress,
  StlWorkerRequest,
  StlWorkerResponse,
} from '../workers/meshParser.worker';

export interface ParsedMeshResult {
  geometry: THREE.BufferGeometry;
  /** Lightweight stride-clustered display LOD when triangleCount > 250k; null otherwise */
  displayGeometry: THREE.BufferGeometry | null;
  bvh: MeshBVH | null;
  triangleCount: number;
  vertexCount: number;
  isWatertight: boolean;
  precomputedMetrics?: OverhangStats;
  autoScaleReason?: string | null;
}

let stlWorker: Worker | null = null;
let nextStlReqId = 1;

function getStlWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!stlWorker) {
    stlWorker = new Worker(new URL('../workers/meshParser.worker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return stlWorker;
}

function buildDisplayLodGeometry(
  positions: Float32Array,
  normals: Float32Array,
  triCount: number,
  maxDisplayTris = 220_000,
): THREE.BufferGeometry | null {
  if (triCount <= maxDisplayTris) return null;
  const stride = Math.ceil(triCount / maxDisplayTris);
  const outTris = Math.ceil(triCount / stride);
  const outPos = new Float32Array(outTris * 9);
  const outNorm = new Float32Array(outTris * 9);
  let dst = 0;
  for (let t = 0; t < triCount; t += stride) {
    const src = t * 9;
    outPos.set(positions.subarray(src, src + 9), dst);
    outNorm.set(normals.subarray(src, src + 9), dst);
    dst += 9;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(outPos.subarray(0, dst), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(outNorm.subarray(0, dst), 3));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export function createIndependentGeometryView(
  src: THREE.BufferGeometry,
): THREE.BufferGeometry {
  const posAttr = src.attributes.position as THREE.BufferAttribute;
  const normAttr = src.attributes.normal as THREE.BufferAttribute | undefined;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(posAttr.array as Float32Array), 3));
  if (normAttr) {
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normAttr.array as Float32Array), 3));
  }
  if (src.index) {
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(src.index.array as Uint32Array), 1));
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export function scheduleAsyncBvh(geometry: THREE.BufferGeometry, triCount: number): void {
  if (triCount > 450_000) return;
  const run = () => {
    try {
      if (!geometry.boundsTree) {
        geometry.boundsTree = new MeshBVH(geometry);
      }
    } catch {
      // Optional spatial acceleration failure never blocks display or slicing
    }
  };
  if (triCount <= 80_000) {
    run();
  } else if (typeof requestIdleCallback !== 'undefined') {
    requestIdleCallback(run, { timeout: 250 });
  } else {
    setTimeout(run, 32);
  }
}

function mergeGroupGeometries(root: THREE.Object3D): THREE.BufferGeometry {
  const geometries: THREE.BufferGeometry[] = [];
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      const g = mesh.geometry.clone();
      g.applyMatrix4(mesh.matrixWorld);
      const nonIndexed = g.index ? g.toNonIndexed() : g;
      if (!nonIndexed.attributes.normal) {
        nonIndexed.computeVertexNormals();
      }
      geometries.push(nonIndexed);
    }
  });

  if (geometries.length === 0) {
    throw new Error('No triangle mesh geometry found in uploaded file.');
  }
  if (geometries.length === 1) {
    return geometries[0]!;
  }

  let totalVerts = 0;
  for (const g of geometries) {
    totalVerts += g.attributes.position!.count;
  }
  const mergedPositions = new Float32Array(totalVerts * 3);
  const mergedNormals = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of geometries) {
    const pos = g.attributes.position!;
    const norm = g.attributes.normal!;
    for (let i = 0; i < pos.count; i++) {
      mergedPositions[offset * 3] = pos.getX(i);
      mergedPositions[offset * 3 + 1] = pos.getY(i);
      mergedPositions[offset * 3 + 2] = pos.getZ(i);
      mergedNormals[offset * 3] = norm.getX(i);
      mergedNormals[offset * 3 + 1] = norm.getY(i);
      mergedNormals[offset * 3 + 2] = norm.getZ(i);
      offset += 1;
    }
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(mergedPositions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(mergedNormals, 3));
  return merged;
}

function hashVertex32(x: number, y: number, z: number): number {
  const ix = Math.round(x * 1000) | 0;
  const iy = Math.round(y * 1000) | 0;
  const iz = Math.round(z * 1000) | 0;
  let h = 2166136261 >>> 0;
  h = Math.imul(h ^ ix, 16777619) >>> 0;
  h = Math.imul(h ^ iy, 16777619) >>> 0;
  h = Math.imul(h ^ iz, 16777619) >>> 0;
  return h;
}

function checkWatertightHeuristic(geometry: THREE.BufferGeometry): boolean {
  const pos = geometry.attributes.position;
  if (!pos) return false;
  const idx = geometry.index;
  const triCount = idx ? idx.count / 3 : pos.count / 3;
  if (triCount < 4) return false;

  if (triCount > 80_000) {
    // O(1) memory symmetric edge checksum for massive meshes (avoids millions of heap strings)
    let edgeXor = 0;
    for (let t = 0; t < triCount; t++) {
      const a = idx ? idx.getX(t * 3) : t * 3;
      const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      const ha = hashVertex32(pos.getX(a), pos.getY(a), pos.getZ(a));
      const hb = hashVertex32(pos.getX(b), pos.getY(b), pos.getZ(b));
      const hc = hashVertex32(pos.getX(c), pos.getY(c), pos.getZ(c));
      edgeXor ^= (ha ^ hb) ^ (hb ^ hc) ^ (hc ^ ha);
    }
    return edgeXor === 0;
  }

  const quantize = (x: number, y: number, z: number): string =>
    `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;

  const edges = new Map<string, number>();
  for (let t = 0; t < triCount; t++) {
    const a = idx ? idx.getX(t * 3) : t * 3;
    const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    const ka = quantize(pos.getX(a), pos.getY(a), pos.getZ(a));
    const kb = quantize(pos.getX(b), pos.getY(b), pos.getZ(b));
    const kc = quantize(pos.getX(c), pos.getY(c), pos.getZ(c));
    for (const [u, v] of [
      [ka, kb],
      [kb, kc],
      [kc, ka],
    ] as const) {
      const forward = u < v;
      const key = forward ? `${u}|${v}` : `${v}|${u}`;
      edges.set(key, (edges.get(key) ?? 0) + (forward ? 1 : -1));
    }
  }
  for (const val of edges.values()) {
    if (val !== 0) return false;
  }
  return true;
}

function normalizeToYUpAndCenter(geometry: THREE.BufferGeometry, alreadyYUp = false): ParsedMeshResult {
  // CAD formats (STL/3MF) are Z-up; rotate -90 deg around X to map (x,y,z) -> (x,z,-y)
  if (!alreadyYUp) {
    geometry.rotateX(-Math.PI / 2);
  }
  geometry.computeBoundingBox();
  let box = geometry.boundingBox!;
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z);
  let autoScaleReason: string | null = null;
  // Unit heuristic: meter-exported (< 1.5 mm) -> x1000; oversized (> 220 mm) -> fit 200 mm
  if (maxDim > 0 && maxDim < 1.5) {
    geometry.scale(1000, 1000, 1000);
    autoScaleReason = 'Auto-scaled meter model to millimeters (×1000).';
    geometry.computeBoundingBox();
    box = geometry.boundingBox!;
  } else if (maxDim > 220) {
    const s = 200 / maxDim;
    geometry.scale(s, s, s);
    autoScaleReason = `Auto-scaled oversized model (${maxDim.toFixed(0)}mm) to fit 220×220 mm bed.`;
    geometry.computeBoundingBox();
    box = geometry.boundingBox!;
  }
  const center = new THREE.Vector3();
  box.getCenter(center);
  // Center X/Z around local origin and place minY at 0
  geometry.translate(-center.x, -box.min.y, -center.z);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const pos = geometry.attributes.position!;
  const norm = geometry.attributes.normal!;
  const triCount = Math.floor((geometry.index ? geometry.index.count : pos.count) / 3);
  const bvh = triCount <= 120_000 ? new MeshBVH(geometry) : null;
  if (!bvh) {
    scheduleAsyncBvh(geometry, triCount);
  }
  const displayGeometry =
    !geometry.index && triCount > 250_000
      ? buildDisplayLodGeometry(
          pos.array as Float32Array,
          norm.array as Float32Array,
          triCount,
        )
      : null;

  return {
    geometry,
    displayGeometry,
    bvh,
    triangleCount: triCount,
    vertexCount: pos.count,
    isWatertight: checkWatertightHeuristic(geometry),
    autoScaleReason,
  };
}

export function parseModelArrayBuffer(buffer: ArrayBuffer, filename: string): ParsedMeshResult {
  const ext = filename.split('.').pop()?.toLowerCase() ?? 'stl';
  if (ext === 'stl') {
    const loader = new STLLoader();
    const geom = loader.parse(buffer);
    return normalizeToYUpAndCenter(geom);
  }
  if (ext === 'obj') {
    const loader = new OBJLoader();
    const text = new TextDecoder().decode(buffer);
    const group = loader.parse(text);
    const geom = mergeGroupGeometries(group);
    return normalizeToYUpAndCenter(geom);
  }
  if (ext === '3mf') {
    const loader = new ThreeMFLoader();
    const group = loader.parse(buffer);
    const geom = mergeGroupGeometries(group);
    return normalizeToYUpAndCenter(geom);
  }
  throw new Error(`Unsupported 3D model format ".${ext}". Supported: .stl, .obj, .3mf, .glb, .gltf`);
}

function parseStlOffThread(
  buffer: ArrayBuffer,
  overhangThresholdDeg: number,
  onProgress?: (progress: number, detail: string) => void,
): Promise<ParsedMeshResult> {
  const worker = getStlWorker();
  if (!worker) {
    return Promise.resolve(parseModelArrayBuffer(buffer, 'model.stl'));
  }

  return new Promise((resolve, reject) => {
    const reqId = ++nextStlReqId;
    // Clone slice only if caller might still own buffer, otherwise transfer zero-copy
    const copyBuf = buffer.slice(0);
    const onMsg = (ev: MessageEvent<StlWorkerResponse | StlWorkerProgress | StlWorkerError>) => {
      const data = ev.data;
      if (data.requestId !== reqId) return;
      if (data.type === 'PARSE_PROGRESS') {
        onProgress?.(data.progress, data.detail);
        return;
      }
      cleanup();
      if (data.type === 'PARSE_ERROR') {
        reject(new Error(data.message));
        return;
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();

      const displayGeometry = buildDisplayLodGeometry(
        data.positions,
        data.normals,
        data.triangleCount,
      );
      scheduleAsyncBvh(displayGeometry ?? geometry, data.triangleCount);

      resolve({
        geometry,
        displayGeometry,
        bvh: null,
        triangleCount: data.triangleCount,
        vertexCount: data.vertexCount,
        isWatertight: data.isWatertight,
        precomputedMetrics: {
          overhangRatio: data.overhangRatio,
          contactAreaMm2: data.contactAreaMm2,
          boundsPrinterMm: data.boundsPrinterMm,
        },
        autoScaleReason: data.autoScaleReason,
      });
    };
    const onErr = (err: ErrorEvent) => {
      cleanup();
      reject(new Error(err.message || 'Off-thread STL worker failure'));
    };
    const cleanup = () => {
      worker.removeEventListener('message', onMsg);
      worker.removeEventListener('error', onErr);
    };
    worker.addEventListener('message', onMsg);
    worker.addEventListener('error', onErr);

    const req: StlWorkerRequest = {
      type: 'PARSE_STL',
      requestId: reqId,
      buffer: copyBuf,
      overhangThresholdDeg,
    };
    worker.postMessage(req, [copyBuf]);
  });
}

export async function parseModelArrayBufferAsync(
  buffer: ArrayBuffer,
  filename: string,
  opts?: {
    overhangThresholdDeg?: number;
    onProgress?: (progress: number, detail: string) => void;
  },
): Promise<ParsedMeshResult> {
  const ext = filename.split('.').pop()?.toLowerCase() ?? 'stl';
  if (ext === 'stl') {
    return parseStlOffThread(buffer, opts?.overhangThresholdDeg ?? 45, opts?.onProgress);
  }
  if (ext === 'glb' || ext === 'gltf') {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.parseAsync(buffer, '');
    const geom = mergeGroupGeometries(gltf.scene);
    return normalizeToYUpAndCenter(geom, true);
  }
  return parseModelArrayBuffer(buffer, filename);
}

export interface OverhangStats {
  overhangRatio: number;
  contactAreaMm2: number;
  boundsPrinterMm: [number, number, number, number, number, number];
}

export function evaluateMeshMetrics(
  geometry: THREE.BufferGeometry,
  worldMatrix: THREE.Matrix4,
  overhangThresholdDeg: number,
  bedSizeMm: [number, number] = [220, 220],
): OverhangStats {
  const pos = geometry.attributes.position;
  if (!pos) {
    return { overhangRatio: 0, contactAreaMm2: 0, boundsPrinterMm: [0, 0, 0, 0, 0, 0] };
  }
  const idx = geometry.index;
  const triCount = Math.floor((idx ? idx.count : pos.count) / 3);
  const sinLimit = Math.sin(THREE.MathUtils.degToRad(THREE.MathUtils.clamp(overhangThresholdDeg, 5, 85)));

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const normal = new THREE.Vector3();

  let totalArea = 0;
  let overhangArea = 0;
  let contactAreaMm2 = 0;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  const halfX = bedSizeMm[0] * 0.5;
  const halfY = bedSizeMm[1] * 0.5;

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

    a.fromBufferAttribute(pos, i0).applyMatrix4(worldMatrix);
    b.fromBufferAttribute(pos, i1).applyMatrix4(worldMatrix);
    c.fromBufferAttribute(pos, i2).applyMatrix4(worldMatrix);

    // Track printer coordinates: px = worldX + halfX, py = halfY - worldZ, pz = worldY
    for (const v of [a, b, c]) {
      const px = v.x + halfX;
      const py = halfY - v.z;
      const pz = v.y;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (pz < minZ) minZ = pz;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
      if (pz > maxZ) maxZ = pz;
    }

    ab.subVectors(b, a);
    ac.subVectors(c, a);
    normal.crossVectors(ab, ac);
    const len = normal.length();
    if (len < 1e-8) continue;
    const area = 0.5 * len;
    totalArea += area;

    const ny = normal.y / len; // dot with (0, 1, 0)
    const minWorldY = Math.min(a.y, b.y, c.y);
    const maxWorldY = Math.max(a.y, b.y, c.y);

    if (ny < -0.95 && maxWorldY <= 0.35) {
      contactAreaMm2 += area;
    } else if (-ny > sinLimit && minWorldY > 0.35) {
      overhangArea += area;
    }
  }

  return {
    overhangRatio: totalArea > 0 ? overhangArea / totalArea : 0,
    contactAreaMm2,
    boundsPrinterMm: Number.isFinite(minX)
      ? [minX, minY, minZ, maxX, maxY, maxZ]
      : [0, 0, 0, 0, 0, 0],
  };
}

/**
 * Computes a quaternion aligning the most stable planar face (or largest downward/flat cluster)
 * cleanly onto the print bed (normal -> (0, -1, 0)).
 */
export function computeLayFlatQuaternion(
  geometry: THREE.BufferGeometry,
  currentQuaternion: THREE.Quaternion,
  preferredFaceNormalWorld?: THREE.Vector3,
): THREE.Quaternion {
  const down = new THREE.Vector3(0, -1, 0);
  if (preferredFaceNormalWorld && preferredFaceNormalWorld.lengthSq() > 0.5) {
    const delta = new THREE.Quaternion().setFromUnitVectors(
      preferredFaceNormalWorld.clone().normalize(),
      down,
    );
    return delta.multiply(currentQuaternion);
  }

  const pos = geometry.attributes.position;
  if (!pos) return currentQuaternion.clone();
  const idx = geometry.index;
  const triCount = Math.floor((idx ? idx.count : pos.count) / 3);

  const buckets = new Map<string, { normalSum: THREE.Vector3; area: number; minProj: number }>();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const n = new THREE.Vector3();
  const rotMat = new THREE.Matrix4().makeRotationFromQuaternion(currentQuaternion);

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

    a.fromBufferAttribute(pos, i0).applyMatrix4(rotMat);
    b.fromBufferAttribute(pos, i1).applyMatrix4(rotMat);
    c.fromBufferAttribute(pos, i2).applyMatrix4(rotMat);

    ab.subVectors(b, a);
    ac.subVectors(c, a);
    n.crossVectors(ab, ac);
    const len = n.length();
    if (len < 1e-7) continue;
    const area = 0.5 * len;
    n.divideScalar(len);

    // Bucket normals at ~6-degree quantization
    const key = `${Math.round(n.x * 16)},${Math.round(n.y * 16)},${Math.round(n.z * 16)}`;
    const existing = buckets.get(key);
    const centroid = a.clone().add(b).add(c).divideScalar(3);
    const proj = centroid.dot(n);
    if (existing) {
      existing.normalSum.addScaledVector(n, area);
      existing.area += area;
      existing.minProj = Math.max(existing.minProj, proj);
    } else {
      buckets.set(key, {
        normalSum: n.clone().multiplyScalar(area),
        area,
        minProj: proj,
      });
    }
  }

  let bestBucket: { normalSum: THREE.Vector3; score: number } | null = null;
  for (const bucket of buckets.values()) {
    const avgN = bucket.normalSum.clone().normalize();
    // Prefer large flat faces and slightly favor faces already oriented near downward
    const downwardBias = 1.0 + Math.max(0, avgN.dot(down)) * 0.25;
    const score = bucket.area * downwardBias;
    if (!bestBucket || score > bestBucket.score) {
      bestBucket = { normalSum: avgN, score };
    }
  }

  if (!bestBucket) return currentQuaternion.clone();
  const delta = new THREE.Quaternion().setFromUnitVectors(bestBucket.normalSum, down);
  return delta.multiply(currentQuaternion);
}

/**
 * Extracts world-transformed triangles converted to Z-up printer bed space (mm)
 * for zero-copy transfer to slicer.worker.ts.
 */
export function extractPrinterSpaceBuffers(
  geometry: THREE.BufferGeometry,
  worldMatrix: THREE.Matrix4,
  bedSizeMm: [number, number] = [220, 220],
): { positions: Float32Array; indices: Uint32Array } {
  const pos = geometry.attributes.position!;
  const idx = geometry.index;
  const halfX = bedSizeMm[0] * 0.5;
  const halfY = bedSizeMm[1] * 0.5;
  const count = pos.count;
  const positions = new Float32Array(count * 3);

  const e = worldMatrix.elements;
  const e0 = e[0]!, e1 = e[1]!, e2 = e[2]!, e3 = e[3]!;
  const e4 = e[4]!, e5 = e[5]!, e6 = e[6]!, e7 = e[7]!;
  const e8 = e[8]!, e9 = e[9]!, e10 = e[10]!, e11 = e[11]!;
  const e12 = e[12]!, e13 = e[13]!, e14 = e[14]!, e15 = e[15]!;

  const arr = pos.array as ArrayLike<number>;
  if (pos.itemSize === 3 && !('isInterleavedBufferAttribute' in pos && pos.isInterleavedBufferAttribute)) {
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const x = arr[i3]!;
      const y = arr[i3 + 1]!;
      const z = arr[i3 + 2]!;
      const w = 1 / (e3 * x + e7 * y + e11 * z + e15 || 1);
      const wx = (e0 * x + e4 * y + e8 * z + e12) * w;
      const wy = (e1 * x + e5 * y + e9 * z + e13) * w;
      const wz = (e2 * x + e6 * y + e10 * z + e14) * w;
      positions[i3] = wx + halfX;
      positions[i3 + 1] = halfY - wz;
      positions[i3 + 2] = wy;
    }
  } else {
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(worldMatrix);
      const i3 = i * 3;
      positions[i3] = v.x + halfX;
      positions[i3 + 1] = halfY - v.z;
      positions[i3 + 2] = v.y;
    }
  }

  let indices: Uint32Array;
  if (idx) {
    indices = new Uint32Array(idx.count);
    const idxArr = idx.array;
    for (let i = 0; i < idx.count; i++) {
      indices[i] = idxArr[i]!;
    }
  } else {
    indices = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
      indices[i] = i;
    }
  }

  return { positions, indices };
}
